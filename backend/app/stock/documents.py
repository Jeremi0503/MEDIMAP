"""Drafts reserve nothing. Movement, audit, receipt and state transition commit together."""

from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy import text

from app.api.errors import PrivateInputRoute
from app.api.v1.inventory import Count, Input, Limit, Offset, Scope, Selection, require_adjust
from app.api.v1.workspace import manager, root
from app.core.access import Actor, Database
from app.stock.routes import audit
from app.stock.service import (
    Lot,
    Reason,
    Row,
    balances,
    ensure,
    get,
    locked,
    move,
    rows,
    supplier,
    today,
)

router = APIRouter(
    prefix=root + "/stock", route_class=PrivateInputRoute, tags=["Pharmacy operations"]
)
Kind = Literal["transfer", "order", "count"]


class Line(Selection):
    quantity: Count
    batch_id: UUID | None = None


class Draft(Input):
    id: UUID
    kind: Kind
    supplier_id: UUID | None = None
    expected: date | None = None
    destination: UUID | None = None
    items: list[Line] = Field(max_length=100)


class Action(Input):
    id: UUID
    action: Literal["approve", "dispatch", "receive", "cancel", "count"]
    line_id: UUID | None = None
    quantity: Count | None = None
    expected_received: Count | None = None
    batch: Lot | None = None
    reason: Reason | None = None
    item: Line | None = None


def event(db: Database, actor: Actor, key: UUID, doc: UUID, action: str) -> None:
    ensure(
        rows(
            db,
            "INSERT INTO stock_events VALUES(:key,:doc,:actor,:action,clock_timestamp()) ON CONFLICT DO NOTHING RETURNING id",
            key=key,
            doc=doc,
            actor=actor.id,
            action=action,
        ),
        "Already processed",
    )
    audit(db, actor, action, doc)


def destination(db: Database, scope: Scope, target: UUID | None) -> None:
    get(
        db,
        "SELECT id FROM pharmacy_branches WHERE id=:target AND pharmacy_id=:org AND active AND id<>:b FOR SHARE",
        target=target,
        org=scope.pharmacy_id,
        b=scope.id,
    )


@router.get("/destinations")
def destinations(scope: Scope, db: Database) -> list[Row]:
    return rows(
        db,
        "SELECT id,name FROM pharmacy_branches WHERE pharmacy_id=:org AND active AND id<>:b ORDER BY name",
        org=scope.pharmacy_id,
        b=scope.id,
    )


def add_line(
    db: Database, scope: Scope, actor: Actor, doc: UUID, kind: str, item: Line, sid: UUID | None
) -> None:
    row = locked(db, scope, actor, item.product_id, item.expected_version)
    current = balances(db, row)
    if kind == "order":
        ensure(not item.batch_id, "Choose lots at receipt")
        get(
            db, "SELECT FROM supply_links WHERE supplier_id=:s AND inventory_id=:i", s=sid, i=row.id
        )
    elif current["batched"] or item.batch_id:
        lot = get(
            db,
            "SELECT remaining FROM lot_balances WHERE inventory_id=:i AND id=:lot AND status='active'",
            i=row.id,
            lot=item.batch_id,
        )
        current["usable"] = lot["remaining"]
    ensure(item.quantity > 0 or kind == "count", "Specify a positive amount")
    ensure(kind != "transfer" or item.quantity <= current["usable"], "Insufficient stock")
    ensure(
        not rows(
            db,
            "SELECT FROM stock_lines WHERE document_id=:doc AND inventory_id=:i AND batch_id IS NOT DISTINCT FROM :lot",
            doc=doc,
            i=row.id,
            lot=item.batch_id,
        ),
        "Already included",
    )
    db.execute(
        text("""INSERT INTO stock_lines(document_id,branch_id,inventory_id,batch_id,requested,snapshot,version,unit)
        VALUES(:doc,:b,:i,:lot,:qty,:snapshot,:version,:unit)"""),
        dict(
            doc=doc,
            b=scope.id,
            i=row.id,
            lot=item.batch_id,
            qty=item.quantity,
            snapshot=current["usable"],
            version=row.version,
            unit=row.unit,
        ),
    )


@router.post("/documents")
def draft(body: Draft, scope: Scope, db: Database, actor: Actor) -> Row:
    require_adjust(db, scope, actor.id)
    if body.kind == "order":
        ensure(
            body.supplier_id and body.expected and body.items,
            "Choose a supplier, products and delivery date",
        )
        assert body.supplier_id
        supplier(db, scope, body.supplier_id)
    if body.kind == "transfer":
        destination(db, scope, body.destination)
        ensure(len(body.items) == 1, "Transfer one product and lot per request")
    ensure(
        (body.kind == "order") == bool(body.supplier_id)
        and (body.kind == "transfer") == bool(body.destination),
        "Check document details",
    )
    ensure(
        rows(
            db,
            """INSERT INTO stock_documents(id,branch_id,actor_id,kind,state,supplier_id,destination,expected)
      VALUES(:id,:b,:actor,:kind,'draft',:supplier_id,:destination,:expected) ON CONFLICT DO NOTHING RETURNING id""",
            b=scope.id,
            actor=actor.id,
            **body.model_dump(exclude={"items"}),
        ),
        "Already created",
    )
    for item in body.items:
        add_line(db, scope, actor, body.id, body.kind, item, body.supplier_id)
    event(db, actor, body.id, body.id, "created")
    db.commit()
    return {"id": body.id}


LINES = """SELECT l.*,i.product_id,m.generic_name,m.strength,m.dosage_form,b.lot,b.expiry,b.manufactured
   FROM stock_lines l JOIN branch_inventory i ON i.id=l.inventory_id JOIN medicine_catalog m ON m.id=i.product_id
   LEFT JOIN stock_batches b ON b.id=l.batch_id WHERE l.document_id=:doc ORDER BY l.inventory_id,l.id"""


@router.get("/documents")
def documents(
    scope: Scope,
    db: Database,
    kind: Kind,
    limit: Limit = 15,
    offset: Offset = 0,
    supplier_id: UUID | None = None,
    pending: bool = False,
) -> list[Row]:
    return rows(
        db,
        f"""SELECT d.id,d.branch_id,d.destination,d.kind,d.created_at,d.note,d.expected,d.state,s.name supplier,b.name origin,t.name target,
        (SELECT json_agg(jsonb_build_object('id',x.id,'product_id',x.product_id,'generic_name',x.generic_name,
           'strength',x.strength,'dosage_form',x.dosage_form,'lot',x.lot,'expiry',x.expiry,'unit',x.unit,
           'requested',x.requested,'received',x.received,'snapshot',CASE WHEN d.branch_id=:b THEN x.snapshot END)) FROM ({LINES.replace(":doc", "d.id")}) x) items,
        (SELECT json_agg(json_build_object('action',e.action,'at',e.created_at,'by',CASE WHEN (e.action='receive' AND d.destination IS NOT NULL AND d.destination<>:b) OR (e.action<>'receive' AND d.branch_id<>:b) THEN 'Partner branch' ELSE a.email END) ORDER BY e.created_at) FROM stock_events e JOIN users a ON a.id=e.actor_id WHERE document_id=d.id) events
        FROM stock_documents d LEFT JOIN suppliers s ON s.id=d.supplier_id JOIN pharmacy_branches b ON b.id=d.branch_id
        LEFT JOIN pharmacy_branches t ON t.id=d.destination
        WHERE (d.branch_id=:b OR d.destination=:b) AND d.kind=:kind
        AND (CAST(:sid AS uuid) IS NULL OR d.supplier_id=:sid)
        AND (NOT :pending OR d.state NOT IN ('completed','cancelled'))
        ORDER BY d.created_at DESC,d.id LIMIT :lim OFFSET :off""",
        b=scope.id,
        kind=kind,
        sid=supplier_id,
        pending=pending,
        lim=limit,
        off=offset,
    )


def receive(
    db: Database, scope: Scope, actor: Actor, d: Row, body: Action, lines: list[Row]
) -> str:
    transfer = d["kind"] == "transfer"
    ensure(
        (transfer and d["state"] == "transit")
        or (d["kind"] == "order" and d["state"] in ("approved", "partial")),
        "Document cannot receive stock",
    )
    line = next((r for r in lines if r["id"] == body.line_id), None)
    ensure(
        line and body.expected_received == line["received"],
        "Receipt changed. Reload before continuing",
    )
    assert line
    qty = body.quantity
    ensure(
        qty is not None and qty + line["received"] <= line["requested"] and (qty or transfer),
        "Invalid received amount",
    )
    assert qty is not None
    batch = body.batch
    if transfer:
        ensure(
            not batch and (qty == line["requested"] or body.reason),
            "Record the transfer discrepancy",
        )
        if line["batch_id"]:
            batch = Lot(
                lot=line["lot"],
                expiry=line["expiry"],
                manufactured=line["manufactured"],
                received_on=today(db),
            )
    elif batch:
        ensure(
            not batch.supplier_id or batch.supplier_id == d["supplier_id"], "Mismatched supplier"
        )
        batch.supplier_id = d["supplier_id"]
        if batch.verified_unit_cost is not None:
            manager(scope, db, actor)
    if qty:
        target = get(
            db,
            "SELECT version,unit FROM branch_inventory WHERE product_id=:p AND branch_id=:b",
            p=line["product_id"],
            b=scope.id,
        )
        ensure(target["unit"] == line["unit"], "Units must match at both branches")
        row = locked(db, scope, actor, line["product_id"], target["version"])
        ensure(batch or not balances(db, row)["batched"], "Supply the actual received batch")
        move(
            db,
            scope,
            actor,
            row,
            "transfer_in" if transfer else "delivery",
            qty,
            body.reason or "Receipt",
            str(d["id"]),
            batch=batch,
        )
    db.execute(
        text("UPDATE stock_lines SET received=received+:qty WHERE id=:id"),
        dict(qty=qty, id=line["id"]),
    )
    if not transfer and rows(
        db, "SELECT FROM stock_lines WHERE document_id=:doc AND received<requested", doc=d["id"]
    ):
        return "partial"
    return "completed"


@router.post("/documents/{doc}")
def act(doc: UUID, body: Action, scope: Scope, db: Database, actor: Actor) -> Row:
    require_adjust(db, scope, actor.id)
    d = get(
        db,
        "SELECT * FROM stock_documents WHERE id=:id AND (branch_id=:b OR destination=:b) FOR UPDATE",
        id=doc,
        b=scope.id,
    )
    kind, state = d["kind"], d["state"]
    receiver = kind == "transfer" and body.action == "receive"
    ensure(
        scope.id == (d["destination"] if receiver else d["branch_id"]),
        "Wrong branch for this action",
    )
    lines = rows(db, LINES, doc=doc)
    if body.action in ("approve", "cancel"):
        manager(scope, db, actor)
    if body.action == "cancel":
        ensure(
            state in ("draft", "approved", "partial") and body.reason,
            "Give a cancellation reason for an open request",
        )
        state = "cancelled"
    elif body.action == "count":
        ensure(
            kind == "count" and state == "draft" and body.item and len(lines) < 100,
            "Count unavailable or full",
        )
        assert body.item
        add_line(db, scope, actor, doc, kind, body.item, None)
    elif body.action == "approve":
        ensure(state == "draft" and lines, "Only populated drafts can be approved")
        state = "approved"
        if kind == "order":
            supplier(db, scope, d["supplier_id"])
        if kind == "count":
            checked = {
                line["product_id"]: locked(db, scope, actor, line["product_id"], line["version"])
                for line in lines
            }
            for line in lines:
                difference = line["requested"] - line["snapshot"]
                if difference:
                    move(
                        db,
                        scope,
                        actor,
                        checked[line["product_id"]],
                        "count",
                        difference,
                        "Approved physical count",
                        str(doc),
                        line["batch_id"],
                    )
            state = "completed"
    elif body.action == "dispatch":
        ensure(kind == "transfer" and state == "approved", "Transfer must be approved first")
        destination(db, scope, d["destination"])
        line = lines[0]
        row = locked(db, scope, actor, line["product_id"], line["version"])
        target = get(
            db,
            "SELECT unit,tracked.tracking_enabled,batched,usable FROM stock_balances tracked WHERE branch_id=:b AND product_id=:p",
            b=d["destination"],
            p=line["product_id"],
        )
        ensure(
            target["tracking_enabled"]
            and target["unit"] == row.unit
            and (
                target["batched"] == bool(line["batch_id"])
                or (line["batch_id"] and not target["usable"])
            ),
            "Set up matching tracking and units at the destination first",
        )
        move(
            db,
            scope,
            actor,
            row,
            "transfer_out",
            -line["requested"],
            "Dispatched",
            str(doc),
            line["batch_id"],
        )
        state = "transit"
    else:
        state = receive(db, scope, actor, d, body, lines)
    db.execute(
        text("UPDATE stock_documents SET state=:state,note=coalesce(:note,note) WHERE id=:id"),
        dict(state=state, id=doc, note=body.reason),
    )
    event(db, actor, body.id, doc, body.action)
    db.commit()
    return {"state": state}
