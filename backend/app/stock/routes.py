from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy import text
from sqlalchemy.orm.attributes import flag_modified

from app.api.errors import PrivateInputRoute
from app.api.v1.inventory import Count, Input, Scope, Selection, approved, existing, sync_balance
from app.api.v1.workspace import manager, root
from app.core.access import Actor, Database
from app.stock.service import (
    Adjustment,
    Amount,
    Name,
    Reason,
    Row,
    adjust,
    balances,
    ensure,
    finish,
    get,
    lock_barcode,
    locked,
    move,
    record,
    rows,
)

router = APIRouter(
    prefix=root + "/stock", route_class=PrivateInputRoute, tags=["Pharmacy operations"]
)


def audit(db: Database, actor: Actor, action: str, identity: UUID) -> None:
    db.execute(
        text(
            "INSERT INTO audit_logs(actor_id,action,resource_type,resource_id) VALUES(:uid,:action,'stock',:id)"
        ),
        dict(uid=actor.id, action="stock." + action, id=identity),
    )


class Changes(Input):
    items: list[Adjustment] = Field(min_length=1, max_length=100)


@router.post("/adjust")
def apply(body: Changes, scope: Scope, actor: Actor, db: Database) -> Row:
    ensure(
        len({i.product_id for i in body.items}) == len(body.items),
        "Combine quantities for each product",
    )
    for item in sorted(body.items, key=lambda i: i.product_id):
        if item.kind == "opening" or (item.batch and item.batch.verified_unit_cost is not None):
            manager(scope, db, actor)
        adjust(db, scope, actor, item)
    db.commit()
    return {"updated": len(body.items)}


class Reverse(Input):
    reason: Reason
    expected_version: Amount


@router.post("/reverse/{movement}")
def reverse(movement: UUID, body: Reverse, scope: Scope, actor: Actor, db: Database) -> Row:
    manager(scope, db, actor)
    m = get(
        db,
        """SELECT s.*,i.product_id FROM stock_movements s JOIN branch_inventory i ON i.id=s.inventory_id
     WHERE s.id=:id AND s.branch_id=:branch AND NOT EXISTS(SELECT FROM stock_movements WHERE reversal_of=s.id)""",
        id=movement,
        branch=scope.id,
    )
    ensure(
        m["kind"] in ("add", "deduct", "outgoing", "return", "correction", "damaged", "count"),
        "Use a documented count correction for this movement",
    )
    row = locked(db, scope, actor, m["product_id"], body.expected_version)
    ensure(
        bool(m["batch_id"]) == balances(db, row)["batched"],
        "Use a count correction after enabling lot tracking",
    )
    move(
        db,
        scope,
        actor,
        row,
        "reversal",
        -m["delta"],
        body.reason,
        str(movement),
        m["batch_id"],
        reverse=movement,
    )
    db.commit()
    return {"reversed": movement}


class Settings(Selection):
    unit: Annotated[Name, Field(max_length=32)]
    safety_stock: Count
    barcode: Name | None = None
    packaging: Annotated[Name, Field(max_length=60)] | None = None
    factor: Amount | None = None


@router.post("/settings")
def configure(body: Settings, scope: Scope, actor: Actor, db: Database) -> Row:
    manager(scope, db, actor)
    approved(db, scope, body.product_id)
    row = existing(db, scope.id, body.product_id, body.expected_version)
    assert row
    ensure(not row.unit or row.unit == body.unit, "Existing stock cannot be relabeled")
    row.unit = body.unit
    row.safety_stock = body.safety_stock
    if body.barcode:
        lock_barcode(db, body.barcode)
        ensure(
            not rows(
                db,
                "SELECT FROM catalog_barcodes WHERE code=:code AND is_demo=:demo AND retired_at IS NULL",
                code=body.barcode,
                demo=scope.pharmacy.is_demo,
            ),
            "Catalog barcode exists. Set the matching base unit instead.",
        )
        ensure(body.factor and body.packaging, "Specify packaging and conversion factor")
        result = rows(
            db,
            """INSERT INTO stock_codes(branch_id,inventory_id,barcode,factor,packaging)
          VALUES(:b,:i,:code,:factor,:label) ON CONFLICT DO NOTHING RETURNING barcode""",
            b=scope.id,
            i=row.id,
            code=body.barcode,
            factor=body.factor,
            label=body.packaging,
        )
        ensure(result, "Barcode already assigned")

    sync_balance(db, row)
    row.reporter_id = actor.id
    row.update_source = "settings"

    flag_modified(row, "update_source")
    db.commit()
    return {"saved": True}


class State(Selection):
    state: Literal["active", "damaged", "quarantined", "recalled", "expired"]
    reason: Reason


@router.post("/batches/{batch}")
def quarantine(batch: UUID, body: State, scope: Scope, actor: Actor, db: Database) -> Row:
    manager(scope, db, actor)
    row = locked(db, scope, actor, body.product_id, body.expected_version)
    lot = get(
        db,
        "SELECT * FROM lot_balances WHERE id=:batch AND inventory_id=:id FOR UPDATE",
        batch=batch,
        id=row.id,
    )
    ensure(
        lot["remaining"]
        and lot["state"] != body.state
        and lot["days_left"] > 0
        and body.state != "expired",
        "Expired or depleted lots cannot be reactivated. Use a write-off for expired stock.",
    )
    before = balances(db, row)["usable"]
    db.execute(
        text("UPDATE stock_batches SET state=:state WHERE id=:id"), dict(state=body.state, id=batch)
    )
    after = balances(db, row)["usable"]
    record(db, row, actor, "state_" + body.state, before, after - before, body.reason, None, batch)
    finish(db, row, actor, "batch_state", after, False)
    db.commit()
    return {"state": body.state}


class Permission(Input):
    can_adjust: bool = Field(strict=True)


@router.post("/permissions/{user}")
def permission(user: UUID, body: Permission, scope: Scope, actor: Actor, db: Database) -> Row:
    manager(scope, db, actor)
    r = get(
        db,
        """UPDATE branch_memberships SET can_adjust=:allow WHERE branch_id=:b AND user_id=:u
       AND role='staff' AND revoked_at IS NULL RETURNING id""",
        b=scope.id,
        u=user,
        allow=body.can_adjust,
    )
    audit(db, actor, "permit" if body.can_adjust else "restrict", r["id"])
    db.commit()
    return {"saved": True}


class Supplier(Input):
    id: UUID | None = None
    name: Name
    contact: Reason
    lead_days: Annotated[Count, Field(le=365)]
    active: bool = Field(strict=True)
    products: list[UUID] = Field(default_factory=list, max_length=100)


@router.post("/suppliers")
def save_supplier(body: Supplier, scope: Scope, actor: Actor, db: Database) -> Row:
    manager(scope, db, actor)
    args = dict(b=scope.id, **body.model_dump(exclude={"products"}))
    if body.id:
        ensure(
            not rows(
                db, "SELECT FROM suppliers WHERE branch_id=:b AND name=:name AND id<>:id", **args
            ),
            "Duplicate supplier",
        )
        sid = get(
            db,
            "UPDATE suppliers SET name=:name,contact=:contact,lead_days=:lead_days,active=:active WHERE id=:id AND branch_id=:b RETURNING id",
            **args,
        )["id"]
    else:
        ids = rows(
            db,
            "INSERT INTO suppliers(branch_id,name,contact,lead_days,active) VALUES(:b,:name,:contact,:lead_days,:active) ON CONFLICT DO NOTHING RETURNING id",
            **args,
        )
        ensure(ids, "Supplier already exists")
        sid = ids[0]["id"]
    for product in body.products:
        approved(db, scope, product)
        i = get(
            db,
            "SELECT id FROM branch_inventory WHERE product_id=:p AND branch_id=:b",
            p=product,
            b=scope.id,
        )
        db.execute(
            text("INSERT INTO supply_links VALUES(:i,:s,:b) ON CONFLICT DO NOTHING"),
            dict(i=i["id"], s=sid, b=scope.id),
        )
    audit(db, actor, "supplier", sid)
    db.commit()
    return {"id": sid}


@router.get("/suppliers")
def suppliers(scope: Scope, db: Database) -> list[Row]:
    return rows(
        db,
        """SELECT s.*,coalesce(json_agg(json_build_object('id',i.product_id,'name',concat_ws(' ',m.generic_name,m.strength,m.dosage_form))) FILTER(WHERE i.id IS NOT NULL),'[]') products
    FROM suppliers s LEFT JOIN supply_links l ON l.supplier_id=s.id LEFT JOIN branch_inventory i ON i.id=l.inventory_id
    LEFT JOIN medicine_catalog m ON m.id=i.product_id WHERE s.branch_id=:b GROUP BY s.id ORDER BY s.name""",
        b=scope.id,
    )
