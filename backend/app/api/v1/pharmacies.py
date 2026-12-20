from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response
from sqlalchemy import select, text, true

from app.api.errors import PrivateInputRoute
from app.catalog.schemas import Page
from app.core.access import Actor, Admin, Database, settings
from app.db.models import BranchMembership, Pharmacy, PharmacyBranch, PharmacyVerification, User
from app.pharmacies import service
from app.pharmacies.schemas import (
    Activation,
    BranchDetails,
    History,
    MemberInfo,
    Membership,
    NewBranch,
    OrganizationDetails,
    PrivateBranch,
    PrivateOrganization,
    PublicBranch,
    Receipt,
    Registration,
    Review,
    ReviewInfo,
    Schedule,
)

router = APIRouter(tags=["pharmacy onboarding"], route_class=PrivateInputRoute)
Number = Annotated[int, Query(ge=1, le=100)]
Size = Annotated[int, Query(ge=1, le=50)]


def production(request: Request) -> bool:
    return settings(request).app_env == "production"


@router.post("/pharmacy/registrations", status_code=201)
def register(body: Registration, db: Database, request: Request) -> Receipt:
    from app.core.policy import apply_policy

    request.app.state.application_limit.check(request)
    apply_policy(db, False)
    org = Pharmacy(**body.model_dump(exclude={"branches"}))
    db.add(org)
    db.flush()
    service.audit(db, None, org, "organization.registered")
    rows = [service.add_branch(db, org, b, None) for b in body.branches]
    receipt = Receipt(organization_id=org.id, branch_ids=[b.id for b in rows])
    db.commit()
    return receipt


@router.get("/admin/organizations")
def list_organizations(
    request: Request,
    db: Database,
    actor: Admin,
    page: Number = 1,
    page_size: Size = 20,
    demo: bool = False,
) -> Page[PrivateOrganization]:
    if (demo and production(request)) or (actor.is_demo and not demo):
        raise HTTPException(404, "Collection unavailable")
    rows = db.scalars(
        select(Pharmacy)
        .where(Pharmacy.is_demo == demo)
        .order_by(Pharmacy.created_at, Pharmacy.id)
        .offset((page - 1) * page_size)
        .limit(page_size + 1)
    ).all()
    return Page(
        items=[service.org_details(o) for o in rows[:page_size]],
        page=page,
        page_size=page_size,
        has_more=len(rows) > page_size,
    )


@router.get("/admin/organizations/{org_id}")
def get_org(org_id: UUID, request: Request, db: Database, actor: Admin) -> PrivateOrganization:
    return service.org_details(service.organization(db, org_id, actor, production(request)))


@router.put("/admin/organizations/{org_id}")
def correct_org(
    org_id: UUID, body: OrganizationDetails, request: Request, db: Database, actor: Admin
) -> PrivateOrganization:
    org = service.organization(db, org_id, actor, production(request))
    for field, value in body.model_dump().items():
        setattr(org, field, value)
    service.invalidate(db, org, actor)
    result = service.org_details(org)
    db.commit()
    return result


@router.post("/pharmacy/organizations/{org_id}/branches", status_code=201)
def create_branch(
    org_id: UUID, body: NewBranch, request: Request, db: Database, actor: Actor
) -> PrivateBranch:
    org = service.organization(db, org_id, actor, production(request))
    if not actor.is_admin:
        member = db.scalar(
            select(BranchMembership.id)
            .join(PharmacyBranch)
            .where(
                PharmacyBranch.pharmacy_id == org.id,
                PharmacyBranch.active,
                BranchMembership.user_id == actor.id,
                BranchMembership.revoked_at.is_(None),
                BranchMembership.role == "manager",
            )
            .limit(1)
        )
        if not org.active or not member:
            raise HTTPException(404, "Organization unavailable")
    row = service.add_branch(db, org, body, actor)
    if not actor.is_admin:
        assignment = BranchMembership(branch_id=row.id, user_id=actor.id, role="manager")
        db.add(assignment)
        db.flush()
        service.audit(db, actor, assignment, "membership.created", "Initial branch manager")
    result = service.branch_details(db, row)
    db.commit()
    return result


@router.get("/pharmacy/branches")
def branches(
    request: Request,
    db: Database,
    actor: Actor,
    organization_id: UUID | None = None,
    page: Number = 1,
    page_size: Size = 20,
) -> Page[ReviewInfo]:
    stmt = select(PharmacyBranch).join(Pharmacy)
    if not actor.is_admin:
        stmt = stmt.join(BranchMembership).where(
            BranchMembership.user_id == actor.id,
            BranchMembership.revoked_at.is_(None),
            Pharmacy.active,
            PharmacyBranch.active,
        )
    if production(request) or actor.is_demo:
        stmt = stmt.where(Pharmacy.is_demo == actor.is_demo)
    if organization_id:
        stmt = stmt.where(Pharmacy.id == organization_id)
    rows = db.scalars(
        stmt.order_by(PharmacyBranch.name, PharmacyBranch.id)
        .offset((page - 1) * page_size)
        .limit(page_size + 1)
    ).all()
    return Page(
        items=[service.info(b) for b in rows[:page_size]],
        page=page,
        page_size=page_size,
        has_more=len(rows) > page_size,
    )


@router.get("/pharmacy/branches/{branch_id}")
def details(branch_id: UUID, request: Request, db: Database, actor: Actor) -> PrivateBranch:
    _, row = service.branch(db, branch_id, actor, production(request), write=False)
    return service.branch_details(db, row)


@router.put("/pharmacy/branches/{branch_id}")
def edit_branch(
    branch_id: UUID, body: BranchDetails, request: Request, db: Database, actor: Actor
) -> PrivateBranch:
    _, row = service.branch(db, branch_id, actor, production(request))
    service.apply_branch(row, body)
    service.invalidate(db, row, actor)
    db.flush()
    result = service.branch_details(db, row)
    db.commit()
    return result


@router.put("/pharmacy/branches/{branch_id}/hours", status_code=204)
def hours(
    branch_id: UUID, body: Schedule, request: Request, db: Database, actor: Actor
) -> Response:
    _, row = service.branch(db, branch_id, actor, production(request))
    service.set_hours(db, row, body.hours)
    row.revision += 1
    service.audit(db, actor, row, "hours.replaced")
    db.commit()
    return Response(status_code=204)


@router.get("/pharmacy/branches/{branch_id}/members")
def list_members(
    branch_id: UUID,
    request: Request,
    db: Database,
    actor: Actor,
    page: Number = 1,
    page_size: Size = 20,
) -> Page[MemberInfo]:
    _, row = service.branch(db, branch_id, actor, production(request))
    items = db.scalars(
        select(BranchMembership)
        .where(BranchMembership.branch_id == row.id, BranchMembership.revoked_at.is_(None))
        .order_by(BranchMembership.id)
        .offset((page - 1) * page_size)
        .limit(page_size + 1)
    ).all()
    return Page(
        items=[MemberInfo.model_validate(i) for i in items[:page_size]],
        page=page,
        page_size=page_size,
        has_more=len(items) > page_size,
    )


@router.put("/pharmacy/branches/{branch_id}/members/{user_id}", status_code=204)
def assign(
    branch_id: UUID, user_id: UUID, body: Membership, request: Request, db: Database, actor: Actor
) -> Response:
    org, row = service.branch(db, branch_id, actor, production(request))
    user = db.scalar(select(User).where(User.id == user_id).with_for_update())
    if user is None or not user.active or user.is_demo != org.is_demo:
        raise HTTPException(404, "Account unavailable")
    member = db.scalar(
        select(BranchMembership).where(
            BranchMembership.branch_id == row.id, BranchMembership.user_id == user_id
        )
    )
    if not actor.is_admin and (
        body.role == "manager" or (member and member.role == "manager" and not member.revoked_at)
    ):
        raise HTTPException(403, "Administrator required for manager assignment")
    if member is None:
        member = BranchMembership(branch_id=row.id, user_id=user_id, role=body.role)
        db.add(member)
        db.flush()
    else:
        member.role, member.revoked_at = body.role, None
    service.audit(db, actor, member, "membership." + body.role, body.reason)
    db.commit()
    return Response(status_code=204)


@router.delete("/pharmacy/branches/{branch_id}/members/{user_id}", status_code=204)
def revoke(
    branch_id: UUID, user_id: UUID, request: Request, db: Database, actor: Actor
) -> Response:
    _, row = service.branch(db, branch_id, actor, production(request))
    reason = request.headers.get("X-Change-Reason", "").strip()
    if not 1 <= len(reason) <= 450:
        raise HTTPException(422, "Provide a change reason (1–450 characters)")
    member = db.scalar(
        select(BranchMembership).where(
            BranchMembership.branch_id == row.id,
            BranchMembership.user_id == user_id,
            BranchMembership.revoked_at.is_(None),
        )
    )
    if not member:
        raise HTTPException(404, "Membership unavailable")
    if not actor.is_admin and member.role == "manager":
        raise HTTPException(403, "Administrator required for manager revocation")
    member.revoked_at = datetime.now(UTC)
    service.audit(db, actor, member, "membership.revoked", reason)
    db.commit()
    return Response(status_code=204)


@router.patch("/admin/organizations/{org_id}/verification")
def review_org(
    org_id: UUID, body: Review, request: Request, db: Database, actor: Admin
) -> ReviewInfo:
    org = service.organization(db, org_id, actor, production(request))
    return service.decide(db, org, org, actor, body, settings(request).verification_valid_days)


@router.patch("/admin/branches/{branch_id}/verification")
def review_branch(
    branch_id: UUID, body: Review, request: Request, db: Database, actor: Admin
) -> ReviewInfo:
    org, row = service.branch(db, branch_id, actor, production(request))
    return service.decide(db, row, org, actor, body, settings(request).verification_valid_days)


@router.get("/admin/organizations/{org_id}/verification-history")
def history(
    org_id: UUID,
    request: Request,
    db: Database,
    actor: Admin,
    page: Number = 1,
    page_size: Size = 20,
    branch_id: UUID | None = None,
    organization_only: bool = False,
) -> Page[History]:
    service.organization(db, org_id, actor, production(request))
    items = db.scalars(
        select(PharmacyVerification)
        .where(PharmacyVerification.pharmacy_id == org_id)
        .where(
            PharmacyVerification.branch_id == branch_id
            if branch_id or organization_only
            else true()
        )
        .order_by(PharmacyVerification.created_at.desc(), PharmacyVerification.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size + 1)
    ).all()
    return Page(
        items=[History.model_validate(i) for i in items[:page_size]],
        page=page,
        page_size=page_size,
        has_more=len(items) > page_size,
    )


def activate(db: Database, row: service.Subject, actor: User, body: Activation) -> ReviewInfo:
    row.active = body.active
    row.revision += 1
    service.audit(db, actor, row, "activated" if body.active else "deactivated", body.reason)
    result = service.info(row)
    db.commit()
    return result


@router.patch("/admin/organizations/{org_id}/activation")
def activate_org(
    org_id: UUID, body: Activation, request: Request, db: Database, actor: Admin
) -> ReviewInfo:
    return activate(db, service.organization(db, org_id, actor, production(request)), actor, body)


@router.patch("/admin/branches/{branch_id}/activation")
def activate_branch(
    branch_id: UUID, body: Activation, request: Request, db: Database, actor: Admin
) -> ReviewInfo:
    _, row = service.branch(db, branch_id, actor, production(request))
    return activate(db, row, actor, body)


@router.get("/public/branches")
def directory(
    request: Request,
    db: Database,
    page: Number = 1,
    page_size: Size = 20,
    q: Annotated[str, Query(max_length=160)] = "",
    demo: bool = False,
) -> Page[PublicBranch]:
    if demo and production(request):
        raise HTTPException(404, "Collection unavailable")
    rows = (
        db.execute(
            text(
                "SELECT * FROM public_pharmacy_branches WHERE is_demo=:demo AND strpos(lower(name),lower(:q))>0 ORDER BY name,id LIMIT :limit OFFSET :offset"
            ),
            {
                "demo": demo,
                "q": q.strip(),
                "limit": page_size + 1,
                "offset": (page - 1) * page_size,
            },
        )
        .mappings()
        .all()
    )
    return Page(
        items=[PublicBranch.model_validate(r) for r in rows[:page_size]],
        page=page,
        page_size=page_size,
        has_more=len(rows) > page_size,
    )


@router.get("/public/branches/{public_id}")
def public_branch(
    public_id: UUID, request: Request, db: Database, demo: bool = False
) -> PublicBranch:
    if demo and production(request):
        raise HTTPException(404, "Branch unavailable")
    row = (
        db.execute(
            text("SELECT * FROM public_pharmacy_branches WHERE id=:id AND is_demo=:demo"),
            {"id": public_id, "demo": demo},
        )
        .mappings()
        .one_or_none()
    )
    if not row:
        raise HTTPException(404, "Branch unavailable")
    return PublicBranch.model_validate(row)
