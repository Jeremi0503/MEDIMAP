"""Restricted branch metrics. No customer searches, identities or coordinates."""

from datetime import date, timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request

from app.alerts import relay_enabled
from app.api.errors import PrivateInputRoute
from app.api.v1.admin import REPORTS, Number, Size, collection
from app.catalog.schemas import Page
from app.core.access import Admin, Database, settings
from app.db.database import postgis_is_ready
from app.stock.service import Row, get, rows, today

router = APIRouter(prefix="/admin", route_class=PrivateInputRoute, tags=["Monitoring"])


@router.get("/investigators")
def investigators(actor: Admin, db: Database) -> list[Row]:
    return rows(
        db,
        "SELECT id,email FROM users WHERE is_demo=:demo AND active AND is_admin ORDER BY email",
        demo=actor.is_demo,
    )


@router.get("/accuracy-reports/{rid}/history")
def report_history(
    rid: UUID, actor: Admin, db: Database, page: Number = 1, page_size: Size = 10
) -> Page[dict[str, object]]:
    get(
        db,
        "SELECT r.id" + REPORTS + "WHERE r.id=:id AND p.is_demo=:demo",
        id=rid,
        demo=actor.is_demo,
    )
    return collection(
        db,
        """SELECT h.id,h.action,h.created_at,h.priority,h.note,u.email actor,a.email assigned FROM report_history h
     JOIN users u ON u.id=h.actor_id LEFT JOIN users a ON a.id=h.assignee_id WHERE report_id=:id ORDER BY h.created_at DESC,h.id""",
        {"id": rid},
        page,
        page_size,
    )


@router.get("/trends")
def trends(
    actor: Admin, db: Database, start: date | None = None, end: date | None = None
) -> list[Row]:
    last = end or today(db)
    if last < date(2000, 1, 1) or last > today(db):
        raise HTTPException(422, "Choose a recent time range")
    first = start or last - timedelta(days=13)
    if not 0 <= (last - first).days < 93:
        raise HTTPException(422, "Use a range of one to 93 days")
    return rows(
        db,
        """WITH days AS (SELECT generate_series(CAST(:first AS date),CAST(:last AS date),interval '1 day')::date AS d),
    activity AS (SELECT (a.created_at AT TIME ZONE 'Asia/Manila')::date d,count(*) actions,
      count(*) FILTER(WHERE a.action LIKE 'inventory.%') updates,
      count(*) FILTER(WHERE a.action LIKE 'verification.%') reviews
      FROM audit_logs a JOIN users u ON u.id=a.actor_id
      WHERE u.is_demo=:demo AND a.created_at>=CAST(:first AS timestamp) AT TIME ZONE 'Asia/Manila'
      AND a.created_at<(CAST(:last AS timestamp)+interval '1 day') AT TIME ZONE 'Asia/Manila' GROUP BY 1)
    SELECT days.d,coalesce(actions,0) actions,coalesce(updates,0) updates,coalesce(reviews,0) reviews FROM days LEFT JOIN activity USING(d) ORDER BY d""",
        first=first,
        last=last,
        demo=actor.is_demo,
    )


Mode = Literal[
    "all", "verified", "pending", "suspended", "stale", "unresolved", "expired", "active"
]


@router.get("/coverage")
def coverage(
    actor: Admin,
    db: Database,
    mode: Mode = "all",
    q: Annotated[str, Query(max_length=100)] = "",
    location: UUID | None = None,
    radius: Annotated[int, Query(ge=1, le=250)] = 25,
    page: Number = 1,
    page_size: Size = 25,
) -> Page[dict[str, object]]:
    filters = {
        "all": "true",
        "verified": "eligible",
        "pending": "status IN ('pending','under_review')",
        "suspended": "status='suspended'",
        "stale": "stale>0",
        "unresolved": "unresolved>0",
        "expired": "status='expired'",
        "active": "active AND records>0",
    }
    return collection(
        db,
        f"""WITH branches AS (
      SELECT b.id,b.name,b.address,p.id organization_id,p.name organization,
        ST_X(b.location::geometry) longitude,ST_Y(b.location::geometry) latitude,b.active AND p.active active,
        CASE WHEN p.verification_state='suspended' OR b.verification_state='suspended' THEN 'suspended'
        WHEN (p.verification_state='verified' AND coalesce(p.revalidate_at,now())<=now()) OR
         (b.verification_state='verified' AND coalesce(b.revalidate_at,now())<=now()) THEN 'expired'
        WHEN p.verification_state<>'verified' THEN p.verification_state::text ELSE b.verification_state::text END status,
        EXISTS(SELECT FROM public_pharmacy_branches v WHERE v.id=b.public_id) eligible
        FROM pharmacy_branches b JOIN pharmacies p ON p.id=b.pharmacy_id
        WHERE p.is_demo=:demo AND strpos(lower(concat_ws(' ',b.name,p.name,b.address)),lower(:q))>0
        AND (CAST(:loc AS uuid) IS NULL OR EXISTS(SELECT FROM supported_locations l WHERE l.id=:loc AND l.is_demo=:demo
          AND ST_DWithin(b.location,ST_SetSRID(ST_MakePoint(l.longitude,l.latitude),4326)::geography,:radius)))),
      stock AS (SELECT i.branch_id,count(*) records,count(*) FILTER(WHERE inventory_status('available',reported_at,statement_timestamp())='unconfirmed') stale,
        max(reported_at) latest FROM branch_inventory i JOIN medicine_catalog m ON m.id=i.product_id JOIN branches b ON b.id=i.branch_id
        WHERE m.approval='approved' AND m.is_demo=:demo GROUP BY i.branch_id),
      activity AS (SELECT i.branch_id,count(*) FILTER(WHERE h.update_source<>'settings') changes,
        count(*) FILTER(WHERE h.update_source IN ('reconfirmed','bulk_reconfirmed')) confirmations
        FROM inventory_history h JOIN branch_inventory i ON i.id=h.inventory_id JOIN branches b ON b.id=i.branch_id
        WHERE h.created_at>=now()-interval '7 days' GROUP BY i.branch_id),
      cases AS (SELECT b.id,count(*) FILTER(WHERE r.state IN ('open','reviewed')) unresolved,
        count(*) FILTER(WHERE r.state IN ('reviewed','resolved','dismissed')) investigated,
        count(*) FILTER(WHERE r.state='resolved') resolved
        FROM accuracy_reports r LEFT JOIN branch_inventory i ON i.id=r.inventory_id
        JOIN branches b ON b.id=coalesce(r.branch_id,i.branch_id) GROUP BY b.id),
      metrics AS (SELECT b.*,s.latest,coalesce(s.records,0) records,coalesce(stale,0) stale,round(100.0*(records-stale)/nullif(records,0),1) freshness,
        coalesce(changes,0) changes,coalesce(confirmations,0) confirmations,coalesce(unresolved,0) unresolved,
        coalesce(investigated,0) investigated,coalesce(resolved,0) resolved FROM branches b LEFT JOIN stock s ON s.branch_id=b.id
        LEFT JOIN activity a ON a.branch_id=b.id LEFT JOIN cases c ON c.id=b.id)
      SELECT * FROM metrics WHERE {filters[mode]} ORDER BY stale DESC,name,id""",
        dict(demo=actor.is_demo, q=q.strip(), loc=location, radius=radius * 1000),
        page,
        page_size,
    )


@router.get("/demand")
def demand(actor: Admin, db: Database) -> list[Row]:
    # Fixed half-degree cells and bands. Never return small groups or product-level cuts.
    return rows(
        db,
        """SELECT floor(b.latitude*2)/2+0.25 latitude,floor(b.longitude*2)/2+0.25 longitude,
      CASE WHEN count(DISTINCT c.id)>=100 THEN '100+' WHEN count(DISTINCT c.id)>=30 THEN '30–99' ELSE '10–29' END band
      FROM customer_saved s JOIN customers c ON c.id=s.customer_id JOIN public_pharmacy_branches b ON b.id=s.branch_id
      JOIN medicine_catalog m ON m.public_id=s.product_ids[1] AND m.is_demo=:demo
      WHERE b.is_demo=:demo AND c.is_demo=:demo AND NOT s.dismissed AND cardinality(s.product_ids)=1 AND s.delivered_at IS NULL
      AND m.approval='approved' AND m.listed AND m.archived_at IS NULL
      GROUP BY 1,2 HAVING count(DISTINCT c.id)>=10 ORDER BY 1,2 LIMIT 500""",
        demo=actor.is_demo,
    )


@router.get("/system")
def system(actor: Admin, db: Database, request: Request) -> Row:
    config = settings(request)
    jobs = (
        []
        if actor.is_demo
        else rows(
            db,
            "SELECT job,finished_at,failures,processed FROM job_runs WHERE job='alerts' ORDER BY finished_at DESC LIMIT 1",
        )
    )
    notifications = get(
        db,
        """SELECT count(*) FILTER(WHERE s.delivered_at IS NOT NULL) delivered,
        count(*) FILTER(WHERE s.delivered_at IS NULL AND NOT s.dismissed) watching FROM customer_saved s
        JOIN customers c ON c.id=s.customer_id WHERE cardinality(s.product_ids)=1 AND s.branch_id IS NOT NULL AND c.is_demo=:demo""",
        demo=actor.is_demo,
    )
    return dict(
        database=postgis_is_ready(
            request.app.state.db_engine, pilot=config.app_env == "production"
        ),
        server_errors=request.app.state.server_errors,
        job=jobs[0] if jobs else None,
        **notifications,
        relay=relay_enabled(config) and not actor.is_demo,
        push=bool(config.push_public_key) and relay_enabled(config) and not actor.is_demo,
        alerts_enabled=db.info["policy"]["alerts_enabled"],
    )
