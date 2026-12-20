"""Private platform administration, partitioned by the administrator's dataset."""

from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, text, update

from app.api.errors import PrivateInputRoute
from app.catalog.schemas import Page
from app.core.access import Admin, Database, settings
from app.db.models import AccuracyReport, AuditLog, AuthSession, User

router = APIRouter(prefix="/admin", tags=["Administration"], route_class=PrivateInputRoute)
Number = Annotated[int, Query(ge=1, le=10000)]
Size = Annotated[int, Query(ge=1, le=50)]
REPORTS = """ FROM accuracy_reports r LEFT JOIN branch_inventory i ON i.id=r.inventory_id
 JOIN pharmacy_branches b ON b.id=coalesce(r.branch_id,i.branch_id)
 JOIN pharmacies p ON p.id=b.pharmacy_id """


def collection(
    db: Database, sql: str, params: dict[str, object], page: int, size: int
) -> Page[dict[str, object]]:
    rows = (
        db.execute(
            text(sql + " LIMIT :lim OFFSET :off"),
            {**params, "lim": size + 1, "off": (page - 1) * size},
        )
        .mappings()
        .all()
    )
    return Page(
        items=[dict(r) for r in rows[:size]], page=page, page_size=size, has_more=len(rows) > size
    )


@router.get("/profile")
def profile(actor: Admin, request: Request, db: Database) -> dict[str, object]:
    conf = settings(request)
    return dict(
        email=actor.email,
        demo=actor.is_demo,
        freshness_hours=int(db.info["policy"]["hours"]),
        verification_days=conf.verification_valid_days,
    )


@router.get("/overview")
def overview(actor: Admin, db: Database) -> dict[str, object]:
    return dict(
        db.execute(
            text(
                """WITH branches AS (
        SELECT b.* FROM pharmacy_branches b JOIN pharmacies p ON p.id=b.pharmacy_id WHERE p.is_demo=:demo
    ), inventory AS (
        SELECT i.reported_at FROM branch_inventory i JOIN branches b ON b.id=i.branch_id
        JOIN pharmacies p ON p.id=b.pharmacy_id JOIN medicine_catalog m ON m.id=i.product_id
        WHERE b.active AND p.active AND m.approval='approved' AND m.is_demo=:demo
    ) SELECT (SELECT count(*) FROM pharmacies WHERE is_demo=:demo) organizations,
      (SELECT count(*) FROM branches) total_branches,
      (SELECT count(*) FROM pharmacies WHERE is_demo=:demo AND active AND verification_state='verified' AND revalidate_at>now()) verified_organizations,
      (SELECT count(*) FROM pharmacies WHERE is_demo=:demo AND verification_state='suspended') suspended_organizations,
      (SELECT count(*) FROM pharmacies WHERE is_demo=:demo AND verification_state='pending')+(SELECT count(*) FROM branches WHERE verification_state='pending') pending_applications,
      (SELECT count(*) FROM pharmacies WHERE is_demo=:demo AND verification_state='verified' AND revalidate_at>now() AND revalidate_at<=now()+interval '30 days')+
      (SELECT count(*) FROM branches WHERE verification_state='verified' AND revalidate_at>now() AND revalidate_at<=now()+interval '30 days') due,
      (SELECT count(*) FROM users WHERE is_demo=:demo) workforce,
      (SELECT count(*) FROM customers WHERE is_demo=:demo) customers,
      (SELECT count(*) FROM public_pharmacy_branches WHERE is_demo=:demo) verified_branches,
      (SELECT count(*) FROM branches WHERE verification_state='pending') pending_branches,
      (SELECT count(*) FROM medicine_catalog WHERE approval='approved' AND is_demo=:demo) approved_products,
      count(*) active_inventory,
      round(100.0*count(*) FILTER(WHERE inventory_status('available',reported_at,statement_timestamp())='unconfirmed')/nullif(count(*),0),1) stale_percent,
      (SELECT count(*) """
                + REPORTS
                + """ WHERE p.is_demo=:demo AND r.state='open') pending_reports FROM inventory"""
            ),
            {"demo": actor.is_demo},
        )
        .mappings()
        .one()
    )


@router.get("/registrations")
def registrations(
    actor: Admin,
    db: Database,
    kind: Literal["organizations", "branches"] | None = None,
    status: str = "",
    q: Annotated[str, Query(max_length=100)] = "",
    page: Number = 1,
    page_size: Size = 15,
) -> Page[dict[str, object]]:
    return collection(
        db,
        """WITH registrations AS (
        SELECT p.id,p.name,p.verification_state,p.revalidate_at,p.id organization_id,'organizations' kind FROM pharmacies p WHERE p.is_demo=:demo
        UNION ALL SELECT b.id,b.name,b.verification_state,b.revalidate_at,p.id,'branches' FROM pharmacy_branches b JOIN pharmacies p ON p.id=b.pharmacy_id WHERE p.is_demo=:demo
    ), current AS (SELECT *,CASE WHEN verification_state='verified' AND (revalidate_at IS NULL OR revalidate_at<=now()) THEN 'expired' ELSE verification_state::text END status FROM registrations)
    SELECT id,name,kind,status,organization_id,revalidate_at FROM current WHERE strpos(lower(name),lower(:q))>0 AND (:kind='' OR kind=:kind) AND (:status='' OR status=:status OR (:status='due' AND status='verified' AND revalidate_at<=now()+interval '30 days')) ORDER BY name,id""",
        dict(demo=actor.is_demo, kind=kind or "", status=status, q=q),
        page,
        page_size,
    )


@router.get("/accuracy-reports")
def reports(
    actor: Admin,
    db: Database,
    branch_id: UUID | None = None,
    priority: Literal["normal", "high", "urgent", ""] = "",
    reason: str = "",
    status: str = "",
    q: Annotated[str, Query(max_length=100)] = "",
    page: Number = 1,
    page_size: Size = 15,
) -> Page[dict[str, object]]:
    return collection(
        db,
        """SELECT r.id,r.issue,r.state,r.priority,r.assignee_id,r.revision,r.created_at,r.reconfirmation_requested_at,b.name branch,b.id branch_id,m.generic_name product"""
        + REPORTS
        + """LEFT JOIN medicine_catalog m ON m.id=i.product_id WHERE p.is_demo=:demo AND (:branch='' OR b.id::text=:branch) AND strpos(lower(b.name),lower(:q))>0 AND (:priority='' OR r.priority=:priority) AND (:reason='' OR r.issue::text=:reason) AND (:status='' OR r.state::text=:status) ORDER BY CASE r.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,r.created_at DESC,r.id""",
        dict(
            demo=actor.is_demo,
            branch=str(branch_id or ""),
            reason=reason,
            status=status,
            q=q,
            priority=priority,
        ),
        page,
        page_size,
    )


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["reviewed", "resolved", "request_reconfirmation", "investigate", "dismissed"]
    priority: Literal["normal", "high", "urgent"] | None = None
    assignee_id: UUID | None = None
    note: str | None = Field(default=None, min_length=1, max_length=600, pattern=r"\S")
    expected_revision: int | None = Field(default=None, gt=0)


@router.patch("/accuracy-reports/{rid}", status_code=204)
def triage(rid: UUID, body: Decision, actor: Admin, db: Database) -> Response:
    found = db.scalar(
        text("SELECT r.id" + REPORTS + "WHERE r.id=:id AND p.is_demo=:demo FOR UPDATE OF r"),
        dict(id=rid, demo=actor.is_demo),
    )
    row = db.get(AccuracyReport, found) if found else None
    if not row:
        raise HTTPException(404, "Report unavailable")
    if row.state in ("resolved", "dismissed"):
        raise HTTPException(409, "Report already closed")
    if body.expected_revision is not None and body.expected_revision != row.revision:
        raise HTTPException(409, "Report changed. Refresh first.")
    if body.action == "investigate":
        if not body.note or not body.priority or body.expected_revision is None:
            raise HTTPException(422, "Add a priority, revision and investigation note")
        if body.assignee_id:
            if not db.scalar(
                select(User.id)
                .where(
                    User.id == body.assignee_id,
                    User.active,
                    User.is_admin,
                    User.is_demo == actor.is_demo,
                )
                .with_for_update(read=True)
            ):
                raise HTTPException(404, "Administrator unavailable")
        row.priority, row.assignee_id = body.priority, body.assignee_id
    elif body.action == "request_reconfirmation":
        if not row.inventory_id or row.reconfirmation_requested_at:
            raise HTTPException(409, "Request unavailable")
        row.reconfirmation_requested_at = datetime.now(UTC)
    else:
        if row.state == body.action:
            raise HTTPException(409, "Report already reviewed")
        row.state = body.action
    row.revision += 1
    db.execute(
        text("""INSERT INTO report_history(report_id,actor_id,action,priority,assignee_id,note)
    VALUES(:r,:a,:action,:priority,:uid,:note)"""),
        dict(
            r=rid,
            a=actor.id,
            action=body.action,
            priority=row.priority,
            uid=row.assignee_id,
            note=body.note,
        ),
    )
    db.add(
        AuditLog(
            actor_id=actor.id,
            resource_id=row.id,
            resource_type="accuracy_reports",
            action="accuracy." + body.action,
        )
    )
    db.commit()
    return Response(status_code=204)


@router.get("/users")
def users(
    actor: Admin,
    db: Database,
    q: Annotated[str, Query(max_length=100)] = "",
    page: Number = 1,
    page_size: Size = 15,
) -> Page[dict[str, object]]:
    return collection(
        db,
        """SELECT u.id,u.email,u.active,u.is_admin,coalesce((SELECT json_agg(json_build_object('branch',b.name,'role',m.role,'active',m.revoked_at IS NULL) ORDER BY b.name)
        FROM branch_memberships m JOIN pharmacy_branches b ON b.id=m.branch_id JOIN pharmacies p ON p.id=b.pharmacy_id WHERE m.user_id=u.id AND p.is_demo=:demo),'[]') assignments
        FROM users u WHERE u.is_demo=:demo AND strpos(lower(u.email),lower(:q))>0 ORDER BY u.email,u.id""",
        dict(demo=actor.is_demo, q=q),
        page,
        page_size,
    )


class AccountState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    active: bool


@router.patch("/users/{uid}", status_code=204)
def account(uid: UUID, body: AccountState, actor: Admin, db: Database) -> Response:
    row = db.scalar(
        select(User).where(User.id == uid, User.is_demo == actor.is_demo).with_for_update()
    )
    if not row:
        raise HTTPException(404, "Account unavailable")
    if row.is_admin:
        raise HTTPException(403, "Administrator accounts are protected")
    if row.active != body.active or row.platform_suspended != (not body.active):
        row.active = body.active
        row.platform_suspended = not body.active
        if not row.active:
            db.execute(
                update(AuthSession)
                .where(AuthSession.user_id == uid, AuthSession.revoked_at.is_(None))
                .values(revoked_at=datetime.now(UTC))
            )
        db.add(
            AuditLog(
                actor_id=actor.id,
                resource_id=uid,
                resource_type="users",
                action="account.activated" if row.active else "account.suspended",
            )
        )
    db.commit()
    return Response(status_code=204)


@router.get("/audit")
def audit(
    actor: Admin,
    db: Database,
    action: str = "",
    actor_id: UUID | None = None,
    entity: str = "",
    start: date | None = None,
    end: date | None = None,
    page: Number = 1,
    page_size: Size = 15,
) -> Page[dict[str, object]]:
    if start and end and start > end:
        raise HTTPException(422, "Invalid date range")
    filters = [
        "(t.is_demo=:demo OR (a.resource_type IN ('platform_policies','stock','supported_locations','notices') AND operator_account.is_demo=:demo))"
    ]
    params: dict[str, object] = {"demo": actor.is_demo}
    for column, value, key in [
        ("a.action", action, "action"),
        ("a.actor_id", actor_id, "actor"),
        ("a.resource_type", entity, "entity"),
    ]:
        if value:
            filters.append(f"{column}=:{key}")
            params[key] = value
    for operator, day, key in [(">=", start, "start"), ("<", end, "end")]:
        if day:
            offset = " + interval '1 day'" if key == "end" else ""
            filters.append(
                f"a.created_at {operator} (CAST(:{key} AS timestamp){offset}) AT TIME ZONE 'Asia/Manila'"
            )
            params[key] = day
    return collection(
        db,
        """WITH targets AS (
      SELECT id,is_demo,'pharmacies' kind FROM pharmacies UNION ALL SELECT id,is_demo,'medicine_catalog' FROM medicine_catalog
      UNION ALL SELECT id,is_demo,'users' FROM users
      UNION ALL SELECT b.id,p.is_demo,'pharmacy_branches' FROM pharmacy_branches b JOIN pharmacies p ON p.id=b.pharmacy_id
      UNION ALL SELECT m.id,p.is_demo,'branch_memberships' FROM branch_memberships m JOIN pharmacy_branches b ON b.id=m.branch_id JOIN pharmacies p ON p.id=b.pharmacy_id
      UNION ALL SELECT i.id,p.is_demo,'branch_inventory' FROM branch_inventory i JOIN pharmacy_branches b ON b.id=i.branch_id JOIN pharmacies p ON p.id=b.pharmacy_id
      UNION ALL SELECT i.id,p.is_demo,'inventory_imports' FROM inventory_imports i JOIN pharmacy_branches b ON b.id=i.branch_id JOIN pharmacies p ON p.id=b.pharmacy_id
      UNION ALL SELECT r.id,p.is_demo,'accuracy_reports' """
        + REPORTS
        + """)
      SELECT a.id,a.created_at,a.actor_id,a.action,a.resource_type,a.resource_id FROM audit_logs a LEFT JOIN users operator_account ON operator_account.id=a.actor_id LEFT JOIN targets t ON t.id=a.resource_id AND t.kind=a.resource_type WHERE """
        + " AND ".join(filters)
        + " ORDER BY a.created_at DESC,a.id",
        params,
        page,
        page_size,
    )
