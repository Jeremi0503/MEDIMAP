"""Branch-scoped stock observations. Inventory history is written by the database trigger."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select, text
from sqlalchemy.orm.attributes import flag_modified

from app.catalog.search import eligible
from app.core.access import Actor, Database, settings
from app.db.models import BranchInventory as Stock
from app.db.models import BranchMembership, InventoryHistory, MedicineProduct, PharmacyBranch
from app.pharmacies.service import branch

router = APIRouter(tags=["Inventory"])
base = "/pharmacy/branches/{branch_id}/reports"
Status = Literal["IN_STOCK", "LOW_STOCK", "OUT_OF_STOCK", "UNCONFIRMED"]
stored = {
    "IN_STOCK": "available",
    "LOW_STOCK": "low_stock",
    "OUT_OF_STOCK": "out_of_stock",
    "UNCONFIRMED": "unconfirmed",
}
labels = {value: key for key, value in stored.items()}
Count = Annotated[int, Field(strict=True, ge=0, le=2147483647)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=100000)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Report(Input):
    expected_version: Count
    tracking_enabled: bool = Field(strict=True)
    quantity: Count | None = None
    status: Status | None = None
    low_stock_threshold: Count | None = None

    @model_validator(mode="after")
    def validate_mode(self) -> "Report":
        if self.tracking_enabled:
            if self.quantity is None or self.status is not None:
                raise ValueError(
                    "Tracked reports require a quantity and derive status automatically"
                )
        elif self.status is None or self.quantity is not None:
            raise ValueError("Manual reports require a status and omit quantity")
        return self


class Version(Input):
    expected_version: Annotated[int, Field(strict=True, gt=0)]


class Selection(Version):
    product_id: UUID


class Bulk(Input):
    products: list[Selection] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def distinct(self) -> "Bulk":
        if len({item.product_id for item in self.products}) != len(self.products):
            raise ValueError("Select each product once")
        return self


class Threshold(Version):
    low_stock_threshold: Count


def scoped(branch_id: UUID, request: Request, db: Database, actor: Actor) -> PharmacyBranch:
    org, row = branch(db, branch_id, actor, settings(request).app_env == "production", write=False)
    membership = db.scalar(
        select(BranchMembership.id)
        .where(
            BranchMembership.branch_id == branch_id,
            BranchMembership.user_id == actor.id,
            BranchMembership.revoked_at.is_(None),
        )
        .with_for_update(read=True)
    )
    if not membership or not org.active or not row.active:
        raise HTTPException(404, "Branch unavailable")
    return row


Scope = Annotated[PharmacyBranch, Depends(scoped)]


def require_adjust(db: Database, scope: Scope, uid: UUID) -> None:
    if not db.scalar(
        select(BranchMembership.can_adjust).where(
            BranchMembership.branch_id == scope.id,
            BranchMembership.user_id == uid,
            BranchMembership.revoked_at.is_(None),
        )
    ):
        raise HTTPException(403, "Inventory adjustment permission required")


def sync_balance(db: Database, row: Stock) -> None:
    if row.tracking_enabled:
        row.quantity = db.scalar(
            text("SELECT usable FROM stock_balances WHERE id=:id"), {"id": row.id}
        )
        if row.quantity is not None:
            row.availability = calculated(row.quantity, row.low_stock_threshold)


def calculated(quantity: int, threshold: int) -> str:
    if quantity == 0:
        return "out_of_stock"
    return "low_stock" if quantity <= threshold else "available"


def observation(row: Stock | InventoryHistory) -> dict[str, object]:
    return dict(
        status=labels[row.availability],
        quantity=row.quantity,
        tracking_enabled=row.tracking_enabled,
        low_stock_threshold=row.low_stock_threshold,
        last_confirmed_at=row.reported_at,
        updated_by=row.reporter_id,
        version=row.version,
        update_source=row.update_source,
    )


def save(db: Database, row: Stock) -> dict[str, object]:
    flag_modified(row, "update_source")
    db.flush()
    db.refresh(row)
    result = observation(row)
    db.commit()
    return result


def existing(db: Database, branch_id: UUID, product_id: UUID, version: int) -> Stock | None:
    row = db.scalar(
        select(Stock)
        .where(Stock.branch_id == branch_id, Stock.product_id == product_id)
        .with_for_update()
    )
    if (row.version if row else 0) != version:
        raise HTTPException(409, "Inventory version changed. Reload the record.")
    return row


def approved(db: Database, scope: PharmacyBranch, product_id: UUID) -> None:
    eligible = db.scalar(
        select(MedicineProduct.id)
        .where(
            MedicineProduct.id == product_id,
            MedicineProduct.approval == "approved",
            MedicineProduct.archived_at.is_(None),
            MedicineProduct.is_demo == scope.pharmacy.is_demo,
        )
        .with_for_update(read=True)
    )
    if not eligible:
        raise HTTPException(404, "Approved product unavailable")


@router.put(base + "/{product_id}")
def report(
    product_id: UUID, body: Report, scope: Scope, actor: Actor, db: Database
) -> dict[str, object]:
    row = apply_report(product_id, body, scope, actor, db)
    return save(db, row)


def apply_report(product_id: UUID, body: Report, scope: Scope, actor: Actor, db: Database) -> Stock:
    approved(db, scope, product_id)
    row = existing(db, scope.id, product_id, body.expected_version)
    return write_observation(row, product_id, body, scope, actor, db)


def write_observation(
    row: Stock | None, product_id: UUID, body: Report, scope: Scope, actor: Actor, db: Database
) -> Stock:
    """Caller holds branch and catalog locks and has checked the expected version."""
    require_adjust(db, scope, actor.id)
    if row and db.scalar(text("SELECT batched FROM stock_balances WHERE id=:id"), {"id": row.id}):
        raise HTTPException(409, "Use batch adjustments for this product")
    if row is None:
        row = Stock(
            branch_id=scope.id,
            product_id=product_id,
            low_stock_threshold=db.info["policy"]["threshold"],
        )
        db.add(row)
    if body.low_stock_threshold is not None:
        row.low_stock_threshold = body.low_stock_threshold
    row.quantity = body.quantity
    row.tracking_enabled = body.tracking_enabled
    if body.quantity is not None:
        row.availability = calculated(body.quantity, row.low_stock_threshold)
    else:
        assert body.status is not None
        row.availability = stored[body.status]
    row.reported_at = datetime.now(UTC) if row.availability != "unconfirmed" else None
    row.reporter_id = actor.id
    row.update_source = "quantity" if body.tracking_enabled else "manual"
    return row


def confirm(
    db: Database, scope: PharmacyBranch, product_id: UUID, version: int, actor_id: UUID, source: str
) -> Stock:
    approved(db, scope, product_id)
    row = existing(db, scope.id, product_id, version)
    if row is None or row.availability == "unconfirmed" or row.reported_at is None:
        raise HTTPException(409, "Provide a stock observation first")
    require_adjust(db, scope, actor_id)
    sync_balance(db, row)
    row.reported_at = datetime.now(UTC)
    row.reporter_id = actor_id
    row.update_source = source
    return row


@router.post(base + "/{product_id}/reconfirm")
def reconfirm(
    product_id: UUID, body: Version, scope: Scope, actor: Actor, db: Database
) -> dict[str, object]:
    row = confirm(db, scope, product_id, body.expected_version, actor.id, "reconfirmed")
    return save(db, row)


@router.post(base + "/reconfirm")
def bulk_confirm(body: Bulk, scope: Scope, actor: Actor, db: Database) -> dict[str, int]:
    for item in sorted(body.products, key=lambda item: item.product_id):
        confirm(db, scope, item.product_id, item.expected_version, actor.id, "bulk_reconfirmed")
    db.commit()
    return {"confirmed": len(body.products)}


@router.patch(base + "/{product_id}/threshold")
def threshold(
    product_id: UUID, body: Threshold, scope: Scope, actor: Actor, db: Database
) -> dict[str, object]:
    row = existing(db, scope.id, product_id, body.expected_version)
    assert row is not None
    require_adjust(db, scope, actor.id)
    sync_balance(db, row)
    row.low_stock_threshold = body.low_stock_threshold
    if row.tracking_enabled and row.quantity is not None:
        row.availability = calculated(row.quantity, row.low_stock_threshold)
    row.update_source = "settings"
    row.reporter_id = actor.id
    return save(db, row)


@router.get(base)
def inventory(
    scope: Scope,
    db: Database,
    status: Status | None = None,
    stale: bool | None = None,
    q: Annotated[str, Query(max_length=100)] = "",
    barcode: Annotated[str, Query(max_length=80)] = "",
    sort: Literal[
        "name", "quantity", "confirmed", "updated", "expiry", "frequency", "status", "product"
    ] = "product",
    descending: bool = False,
    mode: Literal["all", "manual", "tracked", "batched", "low"] = "all",
    limit: Limit = 25,
    offset: Offset = 0,
) -> list[dict[str, object]]:
    return stock_list(
        db, scope.id, status, stale, q, sort, descending, mode, limit, offset, barcode
    )


def stock_list(
    db: Database,
    branch: UUID,
    status: Status | None,
    stale: bool | None,
    q: str,
    sort: str,
    descending: bool,
    mode: str,
    limit: int,
    offset: int,
    barcode: str = "",
) -> list[dict[str, object]]:
    order = {
        "name": "m.generic_name",
        "quantity": "i.usable",
        "confirmed": "i.reported_at",
        "updated": "last_update",
        "expiry": "i.nearest",
        "frequency": "frequency",
        "status": "effective",
        "product": "i.product_id",
    }[sort]
    conditions = ["i.branch_id=:branch"]
    if q.strip():
        conditions.append(
            "strpos(lower(concat_ws(' ',m.generic_name,m.brand_name,m.classification,m.strength,m.dosage_form,c.codes)),lower(:q))>0"
        )
    if barcode:
        conditions.append(
            "m.approval='approved' AND m.archived_at IS NULL AND EXISTS(SELECT FROM branch_codes sc WHERE sc.inventory_id=i.id AND sc.barcode=:code)"
        )
    if status:
        conditions.append(
            "inventory_status(i.observed,i.reported_at,statement_timestamp())=:status"
        )
    if stale is not None:
        conditions.append(
            "(inventory_status('available',i.reported_at,statement_timestamp())='unconfirmed')=:stale"
        )
    if mode in ("manual", "tracked"):
        conditions.append("i.tracking_enabled" if mode == "tracked" else "NOT i.tracking_enabled")
    if mode == "batched":
        conditions.append("i.batched")
    if mode == "low":
        conditions.append("i.observed IN ('low_stock','out_of_stock')")
    sql = f"""SELECT i.product_id,i.branch_id,i.version,i.tracking_enabled,i.low_stock_threshold,i.reporter_id updated_by,
        i.reported_at last_confirmed_at,i.update_source,i.observed,i.usable quantity,i.unit,i.safety_stock,i.batched,i.nearest,
        m.generic_name,m.brand_name,m.strength,m.dosage_form,m.classification,c.packages,
        inventory_status(i.observed,i.reported_at,statement_timestamp()) effective,
        inventory_status('available',i.reported_at,statement_timestamp())='unconfirmed' stale,
        (SELECT max(h.created_at) FROM inventory_history h WHERE h.inventory_id=i.id) last_update,
        (SELECT count(*) FROM inventory_history h WHERE h.inventory_id=i.id AND h.created_at>=now()-interval '30 days') frequency
        FROM stock_balances i JOIN medicine_catalog m ON m.id=i.product_id
        LEFT JOIN LATERAL (SELECT string_agg(barcode,' ') codes,coalesce(json_agg(json_build_object('barcode',barcode,'packaging',packaging,'factor',factor) ORDER BY barcode),'[]') packages FROM branch_codes WHERE inventory_id=i.id) c ON true
        WHERE {" AND ".join(conditions)} ORDER BY {order} {"DESC" if descending else "ASC"} NULLS LAST,i.product_id LIMIT :lim OFFSET :off"""
    return [
        dict(**r, status=labels[r["observed"]], effective_status=labels[r["effective"]])
        for r in db.execute(
            text(sql),
            dict(
                branch=branch,
                q=q.strip(),
                status=stored[status] if status else None,
                stale=stale,
                lim=limit,
                off=offset,
                code=barcode,
            ),
        ).mappings()
    ]


@router.get(base + "/{product_id}/history")
def history(
    product_id: UUID, scope: Scope, db: Database, limit: Limit = 25, offset: Offset = 0
) -> list[dict[str, object]]:
    stmt = (
        select(InventoryHistory)
        .join(Stock, InventoryHistory.inventory_id == Stock.id)
        .where(Stock.branch_id == scope.id, Stock.product_id == product_id)
    )
    return [
        dict(**observation(row), recorded_at=row.created_at)
        for row in db.scalars(
            stmt.order_by(InventoryHistory.created_at.desc(), InventoryHistory.id)
            .limit(limit)
            .offset(offset)
        )
    ]


class PublicAvailability(BaseModel):
    branch_id: UUID
    product_id: UUID
    last_confirmed_at: datetime | None
    availability: Status
    is_demo: bool


@router.get("/public/products/{product_id}/availability", response_model=list[PublicAvailability])
def availability(
    product_id: UUID,
    request: Request,
    db: Database,
    demo: bool = False,
    latitude: Annotated[float | None, Query(ge=-90, le=90)] = None,
    longitude: Annotated[float | None, Query(ge=-180, le=180)] = None,
    radius_km: Annotated[float | None, Query(ge=0.1, le=50)] = None,
    limit: Limit = 25,
    offset: Offset = 0,
) -> list[dict[str, object]]:
    if demo and settings(request).app_env == "production":
        raise HTTPException(404, "Product unavailable")
    if (latitude is None) != (longitude is None) or (radius_km is not None and latitude is None):
        raise HTTPException(422, "Supply both coordinates when filtering by distance")
    if not db.scalar(
        eligible(select(MedicineProduct))
        .with_only_columns(MedicineProduct.public_id)
        .where(
            MedicineProduct.public_id == product_id,
            MedicineProduct.is_demo == demo,
        )
    ):
        raise HTTPException(404, "Product unavailable")
    query = """SELECT i.* FROM public_inventory i
        JOIN pharmacy_branches b ON b.public_id=i.branch_id
        WHERE i.product_id=:id AND i.is_demo=:demo """
    if latitude is not None:
        point = "ST_SetSRID(ST_MakePoint(:lon,:lat),4326)::geography"
        query += f"AND ST_DWithin(b.location,{point},:meters) ORDER BY ST_Distance(b.location,{point}),b.public_id"
    else:
        query += "ORDER BY b.name,b.public_id"
    rows = db.execute(
        text(query + " LIMIT :limit OFFSET :offset"),
        dict(
            id=product_id,
            demo=demo,
            limit=limit,
            offset=offset,
            lat=latitude,
            lon=longitude,
            meters=(radius_km or 10) * 1000,
        ),
    )
    return [
        dict(
            branch_id=r.branch_id,
            product_id=r.product_id,
            last_confirmed_at=r.reported_at,
            availability=labels[r.availability],
            is_demo=r.is_demo,
        )
        for r in rows
    ]
