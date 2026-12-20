"""Private verification evidence and catalog safety controls."""

from datetime import UTC, datetime
from io import BytesIO
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from PIL import Image, ImageOps
from pydantic import Field
from sqlalchemy import select

from app.api.errors import PrivateInputRoute
from app.api.v1.admin import Number, Size, collection
from app.api.v1.catalog import save
from app.api.v1.inventory import Input
from app.api.v1.platform import audit
from app.catalog.schemas import AdminProduct, Page
from app.core.access import Admin, Database
from app.db.models import MedicineProduct, Pharmacy, PharmacyBranch
from app.pharmacies.schemas import ReviewInfo
from app.pharmacies.service import info, invalidate
from app.stock.service import Amount, Name, Reason, Row, ensure, get, lock_barcode, rows

router = APIRouter(prefix="/admin", route_class=PrivateInputRoute, tags=["Review tools"])
Kind = Literal["organizations", "branches"]


def subject(db: Database, actor: Admin, kind: Kind, identity: UUID) -> Pharmacy | PharmacyBranch:
    if kind == "organizations":
        row: Pharmacy | PharmacyBranch | None = db.scalar(
            select(Pharmacy)
            .where(Pharmacy.id == identity, Pharmacy.is_demo == actor.is_demo)
            .with_for_update()
        )
    else:
        row = db.scalar(
            select(PharmacyBranch)
            .join(Pharmacy, Pharmacy.id == PharmacyBranch.pharmacy_id)
            .where(PharmacyBranch.id == identity, Pharmacy.is_demo == actor.is_demo)
            .with_for_update()
        )
    if not row:
        raise HTTPException(404, "Registration unavailable")
    return row


class Revision(Input):
    expected_revision: Amount
    reason: Reason


class Reference(Revision):
    license_reference: Name


@router.patch("/{kind}/{identity}/license")
def license_edit(
    kind: Kind, identity: UUID, body: Reference, actor: Admin, db: Database
) -> ReviewInfo:
    row = subject(db, actor, kind, identity)
    ensure(
        row.revision == body.expected_revision and row.license_reference != body.license_reference,
        "Review the current license and revision",
    )
    row.license_reference = body.license_reference
    invalidate(db, row, actor)
    audit(db, actor, row.id, row.__tablename__, "verification.license_changed", body.reason)
    result = info(row)
    db.commit()
    return result


def safe_image(content: bytes, mime: str) -> bytes:
    if len(content) > 1048576:
        raise HTTPException(413, "Image exceeds 1 MiB")
    try:
        with Image.open(BytesIO(content), formats=["JPEG", "PNG"]) as source:
            if (
                mime != Image.MIME.get(source.format or "")
                or source.width * source.height > 6000000
                or getattr(source, "n_frames", 1) != 1
            ):
                raise ValueError
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.info.clear()
            output = BytesIO()
            image.save(output, "JPEG", quality=90)
    except (ValueError, OSError, Image.DecompressionBombError, SyntaxError) as exc:
        raise HTTPException(422, "Upload one valid PNG or JPEG up to six megapixels") from exc
    if output.tell() > 1048576:
        raise HTTPException(413, "Reduce image size and try again")
    return output.getvalue()


@router.post("/{kind}/{identity}/evidence")
async def upload(
    kind: Kind,
    identity: UUID,
    request: Request,
    actor: Admin,
    db: Database,
    label: Annotated[str, Query(min_length=1, max_length=80, pattern=r"\S")],
) -> Row:
    request.app.state.evidence_limit.check(request)
    mime = request.headers.get("content-type", "").split(";")[0]
    if mime not in ("image/png", "image/jpeg"):
        raise HTTPException(415, "Only PNG and JPEG images are accepted")
    raw = await run_in_threadpool(safe_image, await request.body(), mime)
    return await run_in_threadpool(store_document, db, actor, raw, label, kind, identity)


def store_document(
    db: Database, actor: Admin, raw: bytes, label: str, kind: Kind, identity: UUID
) -> Row:
    target = subject(db, actor, kind, identity)
    branch = target.id if isinstance(target, PharmacyBranch) else None
    org = target.pharmacy_id if isinstance(target, PharmacyBranch) else target.id
    result = get(
        db,
        """INSERT INTO verification_files(organization_id,branch_id,uploaded_by,label,content)
    VALUES(:org,:branch,:actor,:label,:content) RETURNING id""",
        org=org,
        branch=branch,
        actor=actor.id,
        label=label,
        content=raw,
    )
    audit(db, actor, identity, target.__tablename__, "verification.evidence_added")
    db.commit()
    return result


@router.get("/{kind}/{identity}/evidence")
def documents(
    kind: Kind, identity: UUID, actor: Admin, db: Database, page: Number = 1, page_size: Size = 10
) -> Page[dict[str, object]]:
    row = subject(db, actor, kind, identity)
    return collection(
        db,
        """SELECT f.id,f.label,f.created_at,u.email,
      (SELECT json_agg(json_build_object('at',r.created_at,'outcome',r.outcome,'note',r.note,'reviewer',a.email) ORDER BY r.created_at DESC)
       FROM file_reviews r JOIN users a ON a.id=r.actor_id WHERE r.file_id=f.id) decisions
      FROM verification_files f JOIN users u ON u.id=f.uploaded_by WHERE organization_id=:org AND branch_id IS NOT DISTINCT FROM :branch
      ORDER BY f.created_at DESC,f.id""",
        dict(
            org=row.pharmacy_id if isinstance(row, PharmacyBranch) else row.id,
            branch=row.id if kind == "branches" else None,
        ),
        page,
        page_size,
    )


def evidence(db: Database, actor: Admin, identity: UUID) -> Row:
    return get(
        db,
        """SELECT f.content,f.branch_id,f.organization_id FROM verification_files f JOIN pharmacies p ON p.id=f.organization_id
    WHERE f.id=:id AND p.is_demo=:demo""",
        id=identity,
        demo=actor.is_demo,
    )


@router.get("/evidence/{identity}")
def image_file(identity: UUID, actor: Admin, db: Database) -> Response:
    f = evidence(db, actor, identity)
    audit(
        db,
        actor,
        f["branch_id"] or f["organization_id"],
        "pharmacy_branches" if f["branch_id"] else "pharmacies",
        "verification.evidence_viewed",
    )
    db.commit()
    return Response(
        bytes(f["content"]),
        media_type="image/jpeg",
        headers={
            "Cache-Control": "private,no-store",
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
        },
    )


class Review(Input):
    outcome: Literal["accepted", "insufficient"]
    note: Reason


@router.post("/evidence/{identity}/reviews")
def review_file(identity: UUID, body: Review, actor: Admin, db: Database) -> Row:
    f = evidence(db, actor, identity)
    result = get(
        db,
        "INSERT INTO file_reviews(file_id,actor_id,outcome,note) VALUES(:id,:actor,:outcome,:note) RETURNING id",
        id=identity,
        actor=actor.id,
        **body.model_dump(),
    )
    audit(
        db,
        actor,
        f["branch_id"] or f["organization_id"],
        "pharmacy_branches" if f["branch_id"] else "pharmacies",
        "verification.evidence_" + body.outcome,
    )
    db.commit()
    return result


def product(db: Database, actor: Admin, pid: UUID, body: Revision | None = None) -> MedicineProduct:
    stmt = select(MedicineProduct).where(
        MedicineProduct.id == pid, MedicineProduct.is_demo == actor.is_demo
    )
    p = db.scalar(stmt.with_for_update() if body else stmt)
    if p is None:
        raise HTTPException(404, "Product unavailable")
    if body:
        ensure(
            p.revision == body.expected_revision and not p.archived_at,
            "Refresh the product and verify its state",
        )
    return p


class Recall(Revision):
    active: bool = Field(strict=True)


@router.patch("/products/{pid}/recall")
def recall(pid: UUID, body: Recall, actor: Admin, db: Database) -> AdminProduct:
    p = product(db, actor, pid, body)
    ensure(bool(p.recalled_at) != body.active, "Recall already in this state")
    p.recalled_at = datetime.now(UTC) if body.active else None
    p.listed = False
    p.approval = "suspended" if body.active else "draft"
    return save(
        db, p, actor, "catalog.recalled" if body.active else "catalog.released", body.reason
    )


class Barcode(Revision):
    code: Name
    unit: Annotated[Name, Field(max_length=32)]
    packaging: Annotated[Name, Field(max_length=60)]
    factor: Amount


@router.get("/products/{pid}/barcodes")
def codes(pid: UUID, actor: Admin, db: Database) -> list[Row]:
    product(db, actor, pid)
    return rows(
        db,
        "SELECT id,code,packaging,unit,factor FROM catalog_barcodes WHERE product_id=:id AND retired_at IS NULL ORDER BY code",
        id=pid,
    )


@router.post("/products/{pid}/barcodes")
def add_code(pid: UUID, body: Barcode, actor: Admin, db: Database) -> AdminProduct:
    p = product(db, actor, pid, body)
    ensure(not p.recalled_at, "Recalled product")
    lock_barcode(db, body.code)
    ensure(
        not rows(
            db,
            """SELECT FROM stock_codes c JOIN branch_inventory i ON i.id=c.inventory_id JOIN medicine_catalog m ON m.id=i.product_id
       WHERE m.is_demo=:demo AND c.barcode=:code AND (i.product_id<>:id OR c.factor<>:factor OR i.unit<>:unit) LIMIT 1""",
            demo=actor.is_demo,
            id=pid,
            code=body.code,
            factor=body.factor,
            unit=body.unit,
        ),
        "Conflicting package in a branch",
    )
    ensure(
        rows(
            db,
            """INSERT INTO catalog_barcodes(product_id,is_demo,code,packaging,unit,factor)
    VALUES(:id,:demo,:code,:packaging,:unit,:factor) ON CONFLICT DO NOTHING RETURNING id""",
            id=pid,
            demo=actor.is_demo,
            **body.model_dump(),
        ),
        "Barcode already assigned",
    )
    return save(db, p, actor, "catalog.barcode_added", body.reason)


@router.patch("/products/{pid}/barcodes/{cid}")
def retire(pid: UUID, cid: UUID, body: Revision, actor: Admin, db: Database) -> AdminProduct:
    p = product(db, actor, pid, body)
    get(
        db,
        "UPDATE catalog_barcodes SET retired_at=now() WHERE id=:cid AND product_id=:id AND retired_at IS NULL RETURNING id",
        cid=cid,
        id=pid,
    )
    return save(db, p, actor, "catalog.barcode_retired", body.reason)


@router.get("/products/{pid}/history")
def timeline(
    pid: UUID, actor: Admin, db: Database, page: Number = 1, page_size: Size = 10
) -> Page[dict[str, object]]:
    product(db, actor, pid)
    return collection(
        db,
        """SELECT h.id,h.revision,h.action,h.reason,h.snapshot,h.created_at,u.email
      FROM product_history h LEFT JOIN users u ON u.id=h.actor_id WHERE product_id=:pid ORDER BY revision DESC""",
        {"pid": pid},
        page,
        page_size,
    )
