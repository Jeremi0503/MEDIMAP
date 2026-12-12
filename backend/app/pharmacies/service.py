from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app.db.models import (
    AuditLog,
    BranchMembership,
    BusinessHours,
    Pharmacy,
    PharmacyBranch,
    PharmacyVerification,
    User,
)
from app.pharmacies.schemas import (
    BranchDetails,
    Interval,
    NewBranch,
    PrivateBranch,
    PrivateOrganization,
    Review,
    ReviewInfo,
)

type Subject = Pharmacy | PharmacyBranch


def audit(
    db: Session,
    actor: User | None,
    row: Subject | BranchMembership | User,
    action: str,
    reason: str | None = None,
) -> None:
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            resource_id=row.id,
            resource_type=row.__tablename__,
            action=action,
            reason=reason,
        )
    )


def organization(db: Session, org_id: UUID, actor: User, production: bool) -> Pharmacy:
    row = db.scalar(select(Pharmacy).where(Pharmacy.id == org_id).with_for_update())
    if not row or (row.is_demo and production) or (actor.is_demo and not row.is_demo):
        raise HTTPException(404, "Organization unavailable")
    return row


def branch(
    db: Session, branch_id: UUID, actor: User, production: bool, write: bool = True
) -> tuple[Pharmacy, PharmacyBranch]:
    org_id = db.scalar(select(PharmacyBranch.pharmacy_id).where(PharmacyBranch.id == branch_id))
    if org_id is None:
        raise HTTPException(404, "Branch unavailable")
    org = organization(db, org_id, actor, production)
    row = db.scalar(select(PharmacyBranch).where(PharmacyBranch.id == branch_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Branch unavailable")
    if not actor.is_admin:
        role = db.scalar(
            select(BranchMembership.role).where(
                BranchMembership.branch_id == row.id,
                BranchMembership.user_id == actor.id,
                BranchMembership.revoked_at.is_(None),
            )
        )
        if role is None or not org.active or not row.active:
            raise HTTPException(404, "Branch unavailable")
        if write and role != "manager":
            raise HTTPException(403, "Branch manager required")
    return org, row


def effective(row: Subject, now: datetime) -> str:
    if row.verification_state == "verified" and (
        row.revalidate_at is None or row.revalidate_at <= now
    ):
        return "expired"
    return row.verification_state


def info(row: Subject) -> ReviewInfo:
    return ReviewInfo(
        id=row.id,
        name=row.name,
        status=effective(row, datetime.now(UTC)),
        revision=row.revision,
        active=row.active,
        license_reference=row.license_reference,
        reviewed_by=row.reviewed_by,
        reviewed_at=row.reviewed_at,
        reason=row.decision_reason,
        revalidate_at=row.revalidate_at,
    )


def org_details(row: Pharmacy) -> PrivateOrganization:
    return PrivateOrganization(
        **info(row).model_dump(),
        representative=row.representative,
        contact_email=row.contact_email,
        contact_number=row.contact_number,
    )


def branch_details(db: Session, row: PharmacyBranch) -> PrivateBranch:
    lat, lon = db.execute(
        text(
            "SELECT ST_Y(location::geometry), ST_X(location::geometry) FROM pharmacy_branches WHERE id=:id"
        ),
        {"id": row.id},
    ).one()
    intervals = db.scalars(
        select(BusinessHours)
        .where(BusinessHours.branch_id == row.id)
        .order_by(BusinessHours.weekday, BusinessHours.opens_at)
    )
    return PrivateBranch(
        **info(row).model_dump(),
        organization_id=row.pharmacy_id,
        address=row.address,
        phone=row.phone,
        latitude=lat,
        longitude=lon,
        hours=[Interval.model_validate(h) for h in intervals],
    )


def set_hours(db: Session, row: PharmacyBranch, hours: list[Interval]) -> None:
    db.execute(delete(BusinessHours).where(BusinessHours.branch_id == row.id))
    db.add_all(BusinessHours(branch_id=row.id, **interval.model_dump()) for interval in hours)


def apply_branch(row: PharmacyBranch, data: BranchDetails) -> None:
    row.name, row.address, row.phone = data.name, data.address, data.phone
    row.license_reference = data.license_reference
    row.location = f"SRID=4326;POINT({data.longitude} {data.latitude})"


def add_branch(db: Session, org: Pharmacy, data: NewBranch, actor: User | None) -> PharmacyBranch:
    row = PharmacyBranch(pharmacy_id=org.id)
    apply_branch(row, data)
    db.add(row)
    db.flush()
    set_hours(db, row, data.hours)
    audit(db, actor, row, "branch.registered")
    return row


def record(
    db: Session, row: Subject, actor: User, state: str, reason: str, deadline: datetime | None
) -> None:
    row.verification_state = state
    row.reviewed_by = actor.id
    row.reviewed_at = datetime.now(UTC)
    row.decision_reason = reason
    row.revalidate_at = deadline
    row.revision += 1
    db.add(
        PharmacyVerification(
            pharmacy_id=row.pharmacy_id if isinstance(row, PharmacyBranch) else row.id,
            branch_id=row.id if isinstance(row, PharmacyBranch) else None,
            reviewer_id=actor.id,
            decision=state,
            reason=reason,
            license_reference=row.license_reference,
            revalidate_at=deadline,
        )
    )
    audit(db, actor, row, "verification." + state, reason)


def invalidate(db: Session, row: Subject, actor: User) -> None:
    # A manager correcting details cannot lift an administrative suspension or rejection.
    if row.verification_state in {"verified", "under_review", "expired"}:
        row.verification_state = "pending"
        row.reviewed_by = None
        row.reviewed_at = None
        row.revalidate_at = None
        row.decision_reason = None
        audit(db, actor, row, "verification.invalidated", "Registration details changed")
    row.revision += 1
    audit(db, actor, row, "registration.edited")


def decide(
    db: Session, row: Subject, org: Pharmacy, actor: User, data: Review, valid_days: int
) -> ReviewInfo:
    now = datetime.now(UTC)
    if row.revision != data.expected_revision:
        raise HTTPException(409, "Review the current registration revision")
    state = effective(row, now)
    transitions = {
        "under_review": {"pending", "rejected", "suspended", "expired", "verified"},
        "verified": {"under_review"},
        "rejected": {"under_review"},
        "suspended": {"verified", "under_review"},
    }
    if data.status == "expired":
        if row.verification_state != "verified" or state != "expired":
            raise HTTPException(409, "Verification is not due for expiry")
    elif state not in transitions[data.status]:
        raise HTTPException(409, "Invalid verification transition")
    deadline = None
    if data.status == "verified":
        if not row.active or not row.license_reference:
            raise HTTPException(409, "Active registration and license reference required")
        if not all(
            (org.representative, org.contact_email, org.contact_number, org.license_reference)
        ):
            raise HTTPException(409, "Complete organization registration first")
        if isinstance(row, PharmacyBranch) and (
            not org.active or effective(org, now) != "verified"
        ):
            raise HTTPException(409, "Organization requires current approval")
        maximum = now + timedelta(days=valid_days)
        deadline = data.revalidate_at or maximum
        if not now < deadline <= maximum:
            raise HTTPException(422, "Revalidation deadline falls outside the policy window")
    elif data.revalidate_at is not None:
        raise HTTPException(422, "Only approval accepts a revalidation deadline")
    record(db, row, actor, data.status, data.reason, deadline)
    result = info(row)
    db.commit()
    return result
