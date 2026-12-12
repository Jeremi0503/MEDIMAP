"""Operational aggregates only; there is no customer-search event collection."""

from uuid import UUID

from fastapi import APIRouter
from sqlalchemy import text

from app.api.v1.inventory import Scope
from app.core.access import Admin, Database

router = APIRouter(tags=["Operational analytics"])


def metrics(db: Database, demo: bool, branch: UUID | None) -> dict[str, object]:
    predicate = " AND b.id=:branch" if branch else ""
    result = (
        db.execute(
            text(
                """WITH branches AS (
      SELECT b.id,b.active AND p.active AS active FROM pharmacy_branches b JOIN pharmacies p ON p.id=b.pharmacy_id
      WHERE p.is_demo=:demo"""
                + predicate
                + """
    ), stock AS (
      SELECT i.id,i.reported_at,inventory_status(i.availability::text,i.reported_at,statement_timestamp()) status
      FROM branch_inventory i JOIN branches b ON b.id=i.branch_id JOIN medicine_catalog m ON m.id=i.product_id
      WHERE b.active AND m.approval='approved' AND m.is_demo=:demo
    )
    SELECT count(*) records,
      round(100.0*count(*) FILTER(WHERE inventory_status('available',reported_at,statement_timestamp())='available')/nullif(count(*),0),1)::float8 fresh_percent,
      count(*) FILTER(WHERE status='available') in_stock,
      count(*) FILTER(WHERE status='low_stock') low_stock,
      count(*) FILTER(WHERE status='out_of_stock') out_of_stock,
      count(*) FILTER(WHERE status='unconfirmed') unconfirmed,
      (SELECT count(*) FROM inventory_history h JOIN branch_inventory i ON i.id=h.inventory_id JOIN branches b ON b.id=i.branch_id
       WHERE h.created_at>=statement_timestamp()-interval '7 days') updates_week,
      (SELECT count(*) FROM branches WHERE active) active_branches,
      (SELECT count(*) FROM accuracy_reports r LEFT JOIN branch_inventory i ON i.id=r.inventory_id JOIN branches b ON b.id=coalesce(r.branch_id,i.branch_id)
       WHERE r.state IN ('open','reviewed')) unresolved_reports
    FROM stock"""
            ),
            dict(demo=demo, branch=branch),
        )
        .mappings()
        .one()
    )
    return dict(result)


@router.get("/pharmacy/branches/{branch_id}/analytics")
def branch_metrics(scope: Scope, db: Database) -> dict[str, object]:
    return metrics(db, scope.pharmacy.is_demo, scope.id)


@router.get("/admin/analytics")
def platform_metrics(actor: Admin, db: Database) -> dict[str, object]:
    return metrics(db, actor.is_demo, None)
