"""One versioned, transactional write path for counts, lots, transfers and adjustments."""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import HTTPException
from pydantic import Field, StringConstraints
from sqlalchemy import text
from sqlalchemy.orm.attributes import flag_modified

from app.api.v1.inventory import (
    Input,
    Scope,
    approved,
    calculated,
    existing,
    require_adjust,
)
from app.core.access import Actor, Database
from app.db.models import BranchInventory as Stock


def lock_barcode(db: Database, code: str) -> None:
    """Serialize central and branch assignments across the two unique indexes."""
    db.execute(text("SELECT pg_advisory_xact_lock(15739,hashtext(:code))"), {"code": code})


Name = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=80, pattern=r"^[^\x00-\x1f]+$"
    ),
]
Reason = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=200, pattern=r"^[^\x00-\x1f]+$"
    ),
]
Amount = Annotated[int, Field(strict=True, gt=0, le=2147483647)]
Row = dict[str, Any]


def rows(db: Database, statement: str, **values: Any) -> list[Row]:
    return [dict(r) for r in db.execute(text(statement), values).mappings()]


def get(db: Database, statement: str, **values: Any) -> Row:
    result = rows(db, statement, **values)
    if not result:
        raise HTTPException(404, "Record unavailable in this branch")
    return result[0]


def ensure(condition: object, message: str) -> None:
    if not condition:
        raise HTTPException(409, message)


def today(db: Database) -> date:
    return get(db, "SELECT (statement_timestamp() AT TIME ZONE 'Asia/Manila')::date d")["d"]  # type: ignore[no-any-return]


class Lot(Input):
    lot: Name
    expiry: date
    manufactured: date | None = None
    received_on: date
    supplier_id: UUID | None = None
    verified_unit_cost: (
        Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2, allow_inf_nan=False)] | None
    ) = None


class Adjustment(Input):
    product_id: UUID
    expected_version: Amount
    kind: Literal[
        "add",
        "deduct",
        "delivery",
        "outgoing",
        "damaged",
        "expired",
        "return",
        "correction",
        "opening",
    ]
    amount: Amount
    decrease: bool = Field(default=False, strict=True)
    reason: Reason
    reference: Name | None = None
    barcode: Name | None = None
    batch_id: UUID | None = None
    batch: Lot | None = None


def locked(db: Database, scope: Scope, actor: Actor, product: UUID, version: int) -> Stock:
    require_adjust(db, scope, actor.id)
    approved(db, scope, product)
    row = existing(db, scope.id, product, version)
    if not row or not row.tracking_enabled or row.quantity is None:
        raise HTTPException(409, "Enable quantity tracking and report a count first")
    return row


def balances(db: Database, row: Stock) -> Row:
    return get(db, "SELECT usable,batched FROM stock_balances WHERE id=:id", id=row.id)


def lots(db: Database, row: Stock, batch_id: UUID | None = None) -> list[Row]:
    return rows(
        db,
        """SELECT * FROM lot_balances WHERE inventory_id=:id AND
    (id=:batch OR (CAST(:batch AS uuid) IS NULL AND status='active')) ORDER BY expiry,received_on,id FOR UPDATE""",
        id=row.id,
        batch=batch_id,
    )


def supplier(db: Database, scope: Scope, sid: UUID) -> Row:
    return get(
        db,
        "SELECT * FROM suppliers WHERE id=:id AND branch_id=:branch AND active",
        id=sid,
        branch=scope.id,
    )


def finish(
    db: Database, row: Stock, actor: Actor, source: str, quantity: int, confirm: bool = True
) -> None:
    ensure(0 <= quantity <= 2147483647, "Quantity outside supported range")
    row.quantity = quantity
    row.availability = calculated(quantity, row.low_stock_threshold)
    row.reporter_id = actor.id
    row.update_source = source
    flag_modified(row, "update_source")
    if confirm:
        row.reported_at = datetime.now(UTC)
    db.flush()
    db.refresh(row)


def record(
    db: Database,
    row: Stock,
    actor: Actor,
    kind: str,
    previous: int,
    delta: int,
    reason: str,
    reference: str | None,
    batch: UUID | None = None,
    reverse: UUID | None = None,
) -> None:
    ensure(0 <= previous + delta <= 2147483647, "Insufficient stock or quantity too large")
    db.execute(
        text("""INSERT INTO stock_movements(inventory_id,branch_id,actor_id,kind,previous,delta,balance,reason,reference,batch_id,reversal_of)
    VALUES(:id,:branch,:actor,:kind,:previous,:delta,:balance,:reason,:reference,:batch,:reverse)"""),
        dict(
            id=row.id,
            branch=row.branch_id,
            actor=actor.id,
            kind=kind,
            previous=previous,
            delta=delta,
            balance=previous + delta,
            reason=reason,
            reference=reference,
            batch=batch,
            reverse=reverse,
        ),
    )


def move(
    db: Database,
    scope: Scope,
    actor: Actor,
    row: Stock,
    kind: str,
    delta: int,
    reason: str,
    reference: str | None = None,
    batch_id: UUID | None = None,
    batch: Lot | None = None,
    reverse: UUID | None = None,
) -> None:
    balance = balances(db, row)
    previous = int(balance["usable"])
    ensure(delta != 0 and abs(delta) <= 2147483647, "Invalid quantity")
    if batch:
        ensure(
            not batch_id and delta > 0 and kind in ("delivery", "opening", "transfer_in"),
            "New lots require a receipt",
        )
        ensure(
            balance["batched"] or previous == 0 or (kind == "opening" and delta == previous),
            "Assign the whole existing count to its actual lot before receiving a new batch",
        )
        ensure(
            kind != "opening" or (not balance["batched"] and previous == delta),
            "Opening quantity must match the existing count",
        )
        if batch.supplier_id:
            supplier(db, scope, batch.supplier_id)
        ensure(
            batch.received_on <= today(db)
            and (
                not batch.manufactured
                or batch.manufactured <= batch.received_on
                and batch.manufactured < batch.expiry
            ),
            "Check manufacturing and receipt dates",
        )
        ensure(
            batch.expiry > today(db) or kind in ("opening", "transfer_in"),
            "Cannot receive expired stock",
        )
        added = get(
            db,
            """INSERT INTO stock_batches(inventory_id,branch_id,lot,received,remaining,manufactured,expiry,received_on,supplier_id,verified_unit_cost)
           VALUES(:id,:branch,:lot,:qty,:qty,:manufactured,:expiry,:received_on,:supplier_id,:verified_unit_cost) RETURNING id""",
            id=row.id,
            branch=scope.id,
            qty=delta,
            **batch.model_dump(),
        )
        record(db, row, actor, kind, 0, delta, reason, reference, added["id"])
    elif balance["batched"]:
        ensure(kind != "opening" and (delta < 0 or batch_id), "Choose a batch or receive a new lot")
        ensure(
            kind not in ("expired", "damaged", "correction", "count") or batch_id,
            "Choose the affected lot",
        )
        candidates = lots(db, row, batch_id)
        if batch_id and kind in ("outgoing", "deduct", "transfer_out"):
            eligible = lots(db, row)
            ensure(
                eligible and eligible[0]["id"] == batch_id, "Use the earliest eligible batch first"
            )
        left = abs(delta)
        for lot in candidates:
            if kind == "expired":
                ensure(
                    lot["status"] == "expired", "Only expired batches can be written off as expired"
                )
            elif kind == "damaged":
                ensure(
                    lot["status"] in ("active", "damaged"), "Lot unavailable for damage write-off"
                )
            else:
                ensure(
                    lot["state"] == "active" and lot["days_left"] > 0, "Unavailable or expired lot"
                )
            change = left if delta > 0 else -min(left, lot["remaining"])
            ensure(change and lot["remaining"] + change <= 2147483647, "Invalid lot balance")
            db.execute(
                text("UPDATE stock_batches SET remaining=remaining+:change WHERE id=:id"),
                dict(change=change, id=lot["id"]),
            )
            record(
                db,
                row,
                actor,
                kind,
                lot["remaining"],
                change,
                reason,
                reference,
                lot["id"],
                reverse,
            )
            left -= abs(change)
            if not left:
                break
        ensure(left == 0, "Insufficient eligible stock in the selected batches")
    else:
        ensure(not batch_id and kind != "opening", "Batch unavailable")
        record(db, row, actor, kind, previous, delta, reason, reference, None, reverse)
    after = int(balances(db, row)["usable"]) if batch or balance["batched"] else previous + delta
    finish(db, row, actor, kind, after, kind not in ("opening", "reversal") and after != previous)


def adjust(db: Database, scope: Scope, actor: Actor, item: Adjustment) -> None:
    row = locked(db, scope, actor, item.product_id, item.expected_version)
    amount = item.amount
    if item.barcode:
        package = get(
            db,
            "SELECT factor FROM branch_codes WHERE inventory_id=:id AND barcode=:code",
            id=row.id,
            code=item.barcode,
        )
        amount *= package["factor"]
    ensure(not item.decrease or item.kind in ("correction", "return"), "Invalid movement direction")
    if item.kind in ("outgoing", "deduct", "damaged", "expired") or item.decrease:
        amount = -amount
    move(
        db,
        scope,
        actor,
        row,
        item.kind,
        amount,
        item.reason,
        item.reference,
        item.batch_id,
        item.batch,
    )
