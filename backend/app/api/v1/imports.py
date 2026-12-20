"""Bounded, two-step branch CSV inventory imports."""

import csv
import hashlib
import io
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.orm.attributes import flag_modified
from starlette.concurrency import run_in_threadpool

from app.api.v1.inventory import (
    Limit,
    Offset,
    Report,
    Scope,
    calculated,
    labels,
    require_adjust,
    write_observation,
)
from app.core.access import Actor, Database
from app.db.models import AuditLog, BranchInventory, InventoryImport, MedicineProduct
from app.stock.sheets import MIME, read_excel

router = APIRouter(prefix="/pharmacy/branches/{branch_id}/imports", tags=["Inventory imports"])
HEADERS = ["product_id", "tracking_enabled", "status", "quantity", "low_stock_threshold"]
MAX_BYTES = 262144
MAX_ROWS = 500


async def upload(request: Request) -> bytes:
    mime = request.headers.get("content-type", "").split(";")[0]
    if mime not in ("text/csv", MIME):
        raise HTTPException(415, "Upload a UTF-8 CSV file or a plain Excel workbook")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "Maximum file size is 256 KiB")
        content.extend(chunk)
    return await run_in_threadpool(read_excel, bytes(content)) if mime == MIME else bytes(content)


Upload = Annotated[bytes, Depends(upload)]


def export_csv(rows: list[list[str]]) -> str:
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    for row in rows:
        writer.writerow(
            [
                "'" + s
                if s.lstrip().startswith(("=", "+", "-", "@")) or s.startswith(("\t", "\r", "\n"))
                else s
                for s in row
            ]
        )
    return output.getvalue()


@router.get("/template")
def template(scope: Scope) -> Response:
    return Response(
        export_csv([HEADERS]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="inventory-template.csv"'},
    )


@router.get("/products")
def products(
    scope: Scope, db: Database, q: Annotated[str, Query(min_length=2, max_length=100)]
) -> list[dict[str, object]]:
    p = MedicineProduct
    stmt = (
        select(p)
        .where(
            p.is_demo == scope.pharmacy.is_demo,
            p.approval == "approved",
            p.archived_at.is_(None),
            p.generic_name.icontains(q, autoescape=True)
            | p.brand_name.icontains(q, autoescape=True),
        )
        .order_by(p.generic_name, p.id)
        .limit(30)
    )
    return [
        dict(id=item.id, name=item.generic_name, strength=item.strength, form=item.dosage_form)
        for item in db.scalars(stmt)
    ]


def parse(content: bytes) -> tuple[list[tuple[int, UUID, Report]], list[dict[str, object]]]:
    rows = []
    errors: list[dict[str, object]] = []
    seen = set()
    try:
        reader = csv.reader(io.StringIO(content.decode("utf-8-sig"), newline=""), strict=True)
        if next(reader, None) != HEADERS:
            raise HTTPException(422, "Header must be " + ",".join(HEADERS))
        for line, fields in enumerate(reader, 2):
            if line > MAX_ROWS + 1:
                raise HTTPException(413, "Maximum 500 data rows")
            try:
                if len(fields) != 5:
                    raise ValueError("Expected five fields")
                identifier, tracking, status, qty, threshold = [s.strip() for s in fields]
                try:
                    pid = UUID(identifier)
                except ValueError:
                    raise ValueError("Invalid product_id") from None
                if pid in seen:
                    raise ValueError("Duplicate product_id")
                seen.add(pid)
                if tracking not in ("true", "false"):
                    raise ValueError("tracking_enabled must be true or false")
                if any(
                    s and (not s.isascii() or not s.isdigit() or len(s) > 10)
                    for s in (qty, threshold)
                ):
                    raise ValueError("Quantity and threshold must be nonnegative integers")
                report = Report.model_validate(
                    dict(
                        expected_version=0,
                        tracking_enabled=tracking == "true",
                        status=status or None,
                        quantity=int(qty) if qty else None,
                        low_stock_threshold=int(threshold) if threshold else None,
                    )
                )
                rows.append((line, pid, report))
            except ValidationError as exc:
                errors.append({"row": line, "message": exc.errors(include_input=False)[0]["msg"]})
            except ValueError as exc:
                errors.append({"row": line, "message": str(exc)})
        if not rows and not errors:
            raise HTTPException(422, "File contains no observations")
    except (UnicodeDecodeError, csv.Error) as exc:
        raise HTTPException(
            422, "Invalid UTF-8 or malformed CSV near row " + str(len(rows) + len(errors) + 2)
        ) from exc
    return rows, errors


def inspect(
    content: bytes, scope: Scope, db: Database
) -> tuple[
    list[tuple[int, UUID, Report]],
    list[dict[str, object]],
    list[dict[str, object]],
    str,
    dict[UUID, BranchInventory],
]:
    rows, errors = parse(content)
    ids = [pid for _, pid, _ in rows]
    products = {
        p.id: p
        for p in db.scalars(
            select(MedicineProduct)
            .where(
                MedicineProduct.id.in_(ids),
                MedicineProduct.approval == "approved",
                MedicineProduct.archived_at.is_(None),
                MedicineProduct.is_demo == scope.pharmacy.is_demo,
            )
            .order_by(MedicineProduct.id)
            .with_for_update(read=True)
        )
    }
    stocks = {
        s.product_id: s
        for s in db.scalars(
            select(BranchInventory)
            .with_for_update()
            .where(BranchInventory.branch_id == scope.id, BranchInventory.product_id.in_(ids))
        )
    }
    batched = set(
        db.scalars(
            text(
                "SELECT DISTINCT inventory_id FROM stock_batches WHERE branch_id=:b AND inventory_id=ANY(:ids)"
            ),
            {"b": scope.id, "ids": [s.id for s in stocks.values()]},
        )
    )
    digest = hashlib.sha256(content)
    preview: list[dict[str, object]] = []
    for line, pid, report in rows:
        product = products.get(pid)
        if not product:
            errors.append(
                {"row": line, "message": "Product unavailable in approved branch catalog"}
            )
            continue
        stock = stocks.get(pid)
        if stock and stock.id in batched:
            errors.append({"row": line, "message": "Use batch adjustments for this product"})
            continue
        report.expected_version = stock.version if stock else 0
        digest.update(f"|{pid}:{report.expected_version}:{product.revision}".encode())
        threshold = (
            report.low_stock_threshold
            if report.low_stock_threshold is not None
            else stock.low_stock_threshold
            if stock
            else db.info["policy"]["threshold"]
        )
        preview.append(
            dict(
                row=line,
                product_id=pid,
                name=product.generic_name,
                strength=product.strength,
                form=product.dosage_form,
                action="update" if stock else "create",
                quantity=report.quantity,
                threshold=threshold,
                status=labels[calculated(report.quantity, threshold)]
                if report.quantity is not None
                else report.status,
            )
        )
    return rows, preview, errors, digest.hexdigest(), stocks


@router.post("/preview")
def preview(scope: Scope, actor: Actor, db: Database, content: Upload) -> dict[str, object]:
    require_adjust(db, scope, actor.id)
    rows, details, errors, digest, _ = inspect(content, scope, db)
    receipt = None
    if not errors:
        receipt = InventoryImport(
            branch_id=scope.id,
            actor_id=actor.id,
            digest=digest,
            row_count=len(rows),
            created_count=sum(r["action"] == "create" for r in details),
        )
        db.add(receipt)
        db.flush()
        db.add(
            AuditLog(
                actor_id=actor.id,
                resource_type="inventory_imports",
                resource_id=receipt.id,
                action="import.previewed",
            )
        )
        db.commit()
    return dict(id=receipt.id if receipt else None, rows=details, errors=errors)


@router.post("/{receipt_id}/confirm")
def confirm(
    receipt_id: UUID, scope: Scope, actor: Actor, db: Database, content: Upload
) -> dict[str, int]:
    receipt = db.scalar(
        select(InventoryImport)
        .where(
            InventoryImport.id == receipt_id,
            InventoryImport.branch_id == scope.id,
            InventoryImport.actor_id == actor.id,
        )
        .with_for_update()
    )
    if not receipt:
        raise HTTPException(404, "Preview unavailable")
    summary = dict(created=receipt.created_count, updated=receipt.row_count - receipt.created_count)
    if receipt.applied_at:
        return summary
    if datetime.now(UTC) >= receipt.created_at + timedelta(minutes=15):
        raise HTTPException(409, "Preview expired. Preview the file again.")
    rows, _, errors, digest, stocks = inspect(content, scope, db)
    if errors or digest != receipt.digest:
        raise HTTPException(409, "File, stock or catalog changed. Preview again.")
    for _, pid, report in rows:
        stock = write_observation(stocks.get(pid), pid, report, scope, actor, db)
        stock.update_source = "csv_import"
        flag_modified(stock, "update_source")
    receipt.applied_at = datetime.now(UTC)
    db.add(
        AuditLog(
            actor_id=actor.id,
            resource_type="inventory_imports",
            resource_id=receipt.id,
            action="import.applied",
        )
    )
    db.commit()
    return summary


@router.get("")
def history(
    scope: Scope, db: Database, limit: Limit = 25, offset: Offset = 0
) -> list[dict[str, object]]:
    return [
        dict(
            id=r.id,
            created_at=r.created_at,
            applied_at=r.applied_at,
            rows=r.row_count,
            created=r.created_count,
            updated=r.row_count - r.created_count,
            actor_id=r.actor_id,
        )
        for r in db.scalars(
            select(InventoryImport)
            .where(InventoryImport.branch_id == scope.id)
            .order_by(InventoryImport.created_at.desc(), InventoryImport.id)
            .limit(limit)
            .offset(offset)
        )
    ]
