"""Private, branch-filtered read models. All periods use Manila calendar boundaries."""

from datetime import date, timedelta
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response

from app.api.errors import PrivateInputRoute
from app.api.v1.imports import export_csv
from app.api.v1.inventory import Limit, Offset, Scope
from app.api.v1.workspace import root
from app.core.access import Database
from app.stock.service import Row, get, rows, today
from app.stock.sheets import MIME, write_excel

router = APIRouter(
    prefix=root + "/stock", route_class=PrivateInputRoute, tags=["Pharmacy operations"]
)


@router.get("/summary")
def summary(scope: Scope, db: Database) -> Row:
    return get(
        db,
        """WITH items AS (
        SELECT *,inventory_status(observed,reported_at,statement_timestamp()) effective FROM stock_balances WHERE branch_id=:b
    ), docs AS (SELECT * FROM stock_documents WHERE branch_id=:b OR destination=:b)
    SELECT count(*) total,count(*) FILTER(WHERE effective='available') in_stock,
    count(*) FILTER(WHERE effective='low_stock') low_stock,count(*) FILTER(WHERE effective='out_of_stock') out_of_stock,
    count(*) FILTER(WHERE effective='unconfirmed') unconfirmed,
    round(100.0*count(*) FILTER(WHERE inventory_status('available',reported_at,statement_timestamp())='available')/nullif(count(*),0),1) freshness,
    (SELECT count(*) FROM lot_balances WHERE branch_id=:b AND remaining>0 AND days_left BETWEEN 1 AND 90) expiring,
    (SELECT count(*) FROM lot_balances WHERE branch_id=:b AND remaining>0 AND days_left<=0) expired,
    (SELECT count(*) FROM lot_balances WHERE branch_id=:b AND remaining>0 AND days_left BETWEEN 1 AND 7) due7,
    (SELECT count(*) FROM lot_balances WHERE branch_id=:b AND remaining>0 AND days_left BETWEEN 1 AND 30) due30,
    (SELECT count(*) FROM lot_balances WHERE branch_id=:b AND remaining>0 AND days_left BETWEEN 1 AND 60) due60,
    (SELECT count(*) FROM docs WHERE kind='order' AND state IN ('approved','partial')) deliveries,
    (SELECT count(*) FROM docs WHERE kind='order' AND state='draft') drafts,
    (SELECT count(*) FROM docs WHERE kind='transfer' AND state NOT IN ('completed','cancelled')) transfers,
    (SELECT count(*) FROM stock_lines l JOIN docs d ON d.id=l.document_id WHERE
      (d.kind='count' AND d.state='draft' AND l.snapshot<>l.requested) OR
      (d.kind='transfer' AND d.state='completed' AND l.requested<>l.received)) discrepancies
    FROM items""",
        b=scope.id,
    )


Report = Literal[
    "inventory",
    "movements",
    "batches",
    "reorder",
    "fast",
    "slow",
    "low",
    "stockouts",
    "period",
    "freshness",
    "losses",
    "discrepancies",
    "deliveries",
    "orders",
    "counts",
    "transfers",
]
Period = Literal["day", "week", "month"]

PRODUCT = "m.generic_name,m.brand_name,m.strength,m.dosage_form"
BASE = (
    " JOIN branch_inventory i ON i.id=x.inventory_id JOIN medicine_catalog m ON m.id=i.product_id "
)
RANGE = " x.created_at>=:start AND x.created_at<:end "
VALID = "x.kind='outgoing' AND NOT EXISTS(SELECT FROM stock_movements v WHERE v.reversal_of=x.id)"
DAY = "(x.created_at AT TIME ZONE 'Asia/Manila')::date"


def query(report: Report, period: Period) -> str:
    if report == "batches":
        return f"""SELECT {PRODUCT},x.lot,x.received,x.remaining,i.unit,x.expiry,x.days_left,x.status,x.manufactured,x.received_on,s.name supplier,x.verified_unit_cost,x.id,i.product_id,i.version,x.state
        FROM lot_balances x {BASE} LEFT JOIN suppliers s ON s.id=x.supplier_id
        WHERE x.branch_id=:b AND (:product IS NULL OR i.product_id=:product)
        AND (:bucket='all' OR (x.remaining>0 AND CASE :bucket WHEN 'expired' THEN x.days_left<=0 WHEN '7' THEN x.days_left BETWEEN 1 AND 7 WHEN '30' THEN x.days_left BETWEEN 1 AND 30 WHEN '60' THEN x.days_left BETWEEN 1 AND 60 WHEN '90' THEN x.days_left BETWEEN 1 AND 90 ELSE x.status='active' END))
        ORDER BY x.expiry,x.received_on,x.id"""
    if report == "movements":
        return f"""SELECT {PRODUCT},l.lot,x.previous,x.delta,x.balance,i.unit,x.kind,x.reason,x.reference,u.email,x.created_at,x.id,i.product_id,i.version,
        EXISTS(SELECT FROM stock_movements v WHERE v.reversal_of=x.id) reversed
        FROM stock_movements x {BASE} JOIN users u ON u.id=x.actor_id LEFT JOIN stock_batches l ON l.id=x.batch_id
        WHERE x.branch_id=:b AND {RANGE} AND (:product IS NULL OR i.product_id=:product)
        AND strpos(lower(concat_ws(' ',m.generic_name,m.brand_name,x.kind,x.reason,x.reference,l.lot,u.email)),lower(:q))>0 ORDER BY x.created_at DESC,x.id"""
    if report in ("inventory", "low"):
        condition = " AND i.observed IN ('low_stock','out_of_stock')" if report == "low" else ""
        return f"""SELECT {PRODUCT},m.classification,i.tracking_enabled,i.usable quantity,i.unit,i.low_stock_threshold,i.nearest,
          i.observed,inventory_status(i.observed,i.reported_at,statement_timestamp()) effective,i.reported_at,
          (SELECT string_agg(barcode,', ') FROM branch_codes WHERE inventory_id=i.id) barcodes,i.product_id
          FROM stock_balances i JOIN medicine_catalog m ON m.id=i.product_id WHERE i.branch_id=:b AND strpos(lower(concat_ws(' ',m.generic_name,m.brand_name,m.strength,m.dosage_form,m.classification)),lower(:q))>0 {condition} ORDER BY m.generic_name,i.id"""
    if report in ("fast", "slow", "reorder", "stockouts"):
        sort = {
            "fast": "outgoing DESC",
            "slow": "outgoing",
            "stockouts": "stockouts DESC",
            "reorder": "m.generic_name",
        }[report]
        return f"""WITH flow AS (SELECT x.inventory_id,sum(-x.delta) FILTER(WHERE {VALID}) outgoing,
            count(DISTINCT {DAY}) FILTER(WHERE {VALID}) days
            FROM stock_movements x WHERE x.branch_id=:b AND {RANGE} GROUP BY x.inventory_id),
        outages AS (
            SELECT h.inventory_id,count(*) zeroes FROM inventory_history h
            JOIN branch_inventory inv ON inv.id=h.inventory_id
            JOIN inventory_history prev ON prev.inventory_id=h.inventory_id AND prev.version=h.version-1
            WHERE inv.branch_id=:b AND h.created_at>=:start AND h.created_at<:end
              AND h.availability='out_of_stock' AND prev.availability IN ('available','low_stock')
            GROUP BY h.inventory_id)
        SELECT {PRODUCT},i.usable quantity,i.unit,coalesce(f.outgoing,0) outgoing,coalesce(a.zeroes,0) stockouts,i.safety_stock,s.name supplier,s.lead_days,
         CASE WHEN f.days>=3 AND :span>=7 AND EXISTS(SELECT FROM stock_movements z WHERE z.inventory_id=i.id AND z.created_at<=:start) THEN round(f.outgoing/cast(:span AS numeric),4) END daily,
         i.product_id,s.id supplier_id,i.version FROM stock_balances i JOIN medicine_catalog m ON m.id=i.product_id
         LEFT JOIN flow f ON f.inventory_id=i.id LEFT JOIN outages a ON a.inventory_id=i.id LEFT JOIN LATERAL (
          SELECT sup.* FROM supply_links sl JOIN suppliers sup ON sup.id=sl.supplier_id WHERE sl.inventory_id=i.id AND sup.active ORDER BY sup.lead_days,sup.id LIMIT 1
         ) s ON true WHERE i.branch_id=:b AND i.tracking_enabled ORDER BY {sort},i.id"""
    if report == "period":
        return f"""SELECT date_trunc('{period}',x.created_at AT TIME ZONE 'Asia/Manila')::date period,
        count(*) movements,count(DISTINCT x.inventory_id) products,coalesce(sum(-x.delta) FILTER(WHERE {VALID}),0) outgoing,
        count(*) FILTER(WHERE x.kind='delivery') receipts,count(*) FILTER(WHERE x.kind IN ('correction','count')) corrections
        FROM stock_movements x WHERE x.branch_id=:b AND {RANGE} GROUP BY 1 ORDER BY 1 DESC"""
    if report == "freshness":
        return """SELECT (t AT TIME ZONE 'Asia/Manila')::date AS day,
          round(100.0*count(*) FILTER(WHERE inventory_status('available',h.reported_at,t)='available')/nullif(count(*),0),1) fresh_percent,
          count(*) products FROM (SELECT least(now(),g-interval '1 microsecond') t FROM generate_series(CAST(:start AS timestamptz)+interval '1 day',least(:end,now()+interval '1 day'),interval '1 day') g) dates
          JOIN branch_inventory i ON i.branch_id=:b AND i.created_at<=t
          JOIN LATERAL (SELECT reported_at FROM inventory_history WHERE inventory_id=i.id AND created_at<=t ORDER BY created_at DESC,version DESC LIMIT 1) h ON true GROUP BY 1 ORDER BY 1 DESC"""
    if report == "losses":
        return f"""SELECT {PRODUCT},l.lot,-x.delta discarded,i.unit,l.verified_unit_cost,
          -x.delta*l.verified_unit_cost verified_loss_php,x.created_at FROM stock_movements x {BASE}
          LEFT JOIN stock_batches l ON l.id=x.batch_id WHERE x.branch_id=:b AND x.kind='expired' AND {RANGE} ORDER BY x.created_at DESC,x.id"""
    choice = {
        "transfers": "d.kind='transfer'",
        "orders": "d.kind='order'",
        "deliveries": "d.kind='order' AND x.received>0",
        "counts": "d.kind='count'",
        "discrepancies": "((d.kind='count' AND x.snapshot<>x.requested) OR (d.kind='transfer' AND d.state='completed' AND x.received<>x.requested))",
    }[report]
    return f"""SELECT d.id reference,d.kind,d.state,s.name supplier,o.name origin,t.name destination,{PRODUCT},l.lot,x.unit,
       CASE WHEN d.branch_id=:b THEN x.snapshot END snapshot,x.requested,x.received,CASE WHEN d.kind='count' THEN x.requested-x.snapshot ELSE x.received-x.requested END variance,
       d.expected,d.created_at,(SELECT max(created_at) FROM stock_events WHERE document_id=d.id AND action='receive') last_receipt,d.note
       FROM stock_lines x {BASE} JOIN stock_documents d ON d.id=x.document_id LEFT JOIN suppliers s ON s.id=d.supplier_id
       JOIN pharmacy_branches o ON o.id=d.branch_id LEFT JOIN pharmacy_branches t ON t.id=d.destination
       LEFT JOIN stock_batches l ON l.id=x.batch_id WHERE (d.branch_id=:b OR d.destination=:b) AND {choice}
       AND ((:doc IS NULL AND d.created_at>=:start AND d.created_at<:end) OR d.id=:doc) ORDER BY d.created_at DESC,x.id"""


def forecast(r: Row, span: int) -> None:
    from math import ceil

    r.update(days_left=None, reorder_point=None, suggested=None)
    if r["daily"]:
        rate = r["outgoing"] / span
        r["days_left"] = round(r["quantity"] / rate, 1)
        if r["lead_days"] is not None:
            point = ceil(rate * r["lead_days"] + r["safety_stock"])
            r["reorder_point"] = point
            r["suggested"] = (
                max(0, ceil(rate * (r["lead_days"] + 7) + r["safety_stock"]) - r["quantity"])
                if r["quantity"] <= point
                else 0
            )


@router.get("/reports/{report}", response_model=None)
def report_data(
    report: Report,
    scope: Scope,
    db: Database,
    start: date | None = None,
    end: date | None = None,
    period: Period = "day",
    product: UUID | None = None,
    doc: UUID | None = None,
    bucket: Literal["all", "active", "expired", "7", "30", "60", "90"] = "all",
    q: Annotated[str, Query(max_length=100)] = "",
    format: Literal["json", "csv", "xlsx"] = "json",
    limit: Limit = 25,
    offset: Offset = 0,
) -> list[Row] | Response:
    from datetime import datetime, time, timezone

    end = end or today(db)
    if end < date(1900, 1, 1) or start and start < date(1900, 1, 1):
        raise HTTPException(422, "Choose a valid reporting period")
    start = start or end - timedelta(days=29)
    span = (end - start).days + 1
    if not 1 <= span <= 366 or end > today(db):
        raise HTTPException(422, "Choose up to 366 days ending today or earlier")
    zone = timezone(timedelta(hours=8))
    sql = (
        query(report, period)
        .replace(":product IS NULL", "CAST(:product AS uuid) IS NULL")
        .replace(":doc IS NULL", "CAST(:doc AS uuid) IS NULL")
    )
    data = rows(
        db,
        sql + " LIMIT :lim OFFSET :off",
        b=scope.id,
        q=q,
        span=span,
        bucket=bucket,
        product=product,
        doc=doc,
        start=datetime.combine(start, time.min, zone),
        end=datetime.combine(end + timedelta(days=1), time.min, zone),
        lim=limit if format == "json" else 10001,
        off=offset if format == "json" else 0,
    )
    if report in ("reorder", "fast", "slow"):
        for r in data:
            forecast(r, span)
    if format == "json":
        return data
    if len(data) > 10000:
        raise HTTPException(413, "Narrow the report to 10,000 rows")

    def cell(v: Any) -> str:
        return (
            v.astimezone(zone).isoformat()
            if isinstance(v, datetime)
            else ""
            if v is None
            else str(v)
        )

    table = (
        [list(data[0])] + [[cell(v) for v in r.values()] for r in data]
        if data
        else [["No matching records"]]
    )
    return Response(
        export_csv(table) if format == "csv" else write_excel(table),
        media_type="text/csv" if format == "csv" else MIME,
        headers={
            "Content-Disposition": f'attachment; filename="{report}.{format}"',
            "Cache-Control": "private,no-store",
        },
    )
