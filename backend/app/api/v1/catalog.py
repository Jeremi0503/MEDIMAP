from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.api.errors import CatalogRoute
from app.catalog.schemas import (
    AdminProduct,
    Aliases,
    Archive,
    Page,
    Product,
    ProductInput,
    ProductPatch,
    Review,
    ReviewState,
    Suggestions,
)
from app.catalog.search import eligible, matching, spellings
from app.core.access import Admin, Database, settings
from app.db.models import AuditLog, BranchInventory, MedicineAlias, User
from app.db.models import MedicineProduct as P

router = APIRouter(tags=["catalog"], route_class=CatalogRoute)
PageNumber = Annotated[int, Query(ge=1, le=100)]
PageSize = Annotated[int, Query(ge=1, le=50)]
Search = Annotated[str, Query(min_length=2, max_length=100)]


def normalized(q: str) -> str:
    value = q.strip()
    if len(value) < 2:
        raise HTTPException(422, "Enter at least two search characters")
    return value


def scope(request: Request, demo: bool, actor: User | None = None) -> None:
    if (demo and settings(request).app_env == "production") or (
        actor and actor.is_demo and not demo
    ):
        raise HTTPException(404, "Catalog unavailable")


def public_product(row: P) -> Product:
    return Product.model_validate(row).model_copy(update={"id": row.public_id})


def admin_product(row: P) -> AdminProduct:
    return AdminProduct(
        **Product.model_validate(row).model_dump(),
        public_id=row.public_id,
        revision=row.revision,
        approval=row.approval,
        listed=row.listed,
        reviewer_id=row.reviewer_id,
        reviewed_at=row.reviewed_at,
        archived_at=row.archived_at,
        recalled_at=row.recalled_at,
        aliases=[a.alias for a in row.aliases],
    )


@router.get("/public/products")
def search_public(
    request: Request,
    db: Database,
    q: Search,
    page: PageNumber = 1,
    page_size: PageSize = 20,
    demo: bool = False,
    strength: Annotated[str | None, Query(max_length=80)] = None,
    form: Annotated[str | None, Query(max_length=80)] = None,
) -> Page[Product]:
    scope(request, demo)
    stmt = matching(eligible(select(P).where(P.is_demo == demo)), normalized(q))
    if strength:
        stmt = stmt.where(P.strength.icontains(strength.strip(), autoescape=True))
    if form:
        stmt = stmt.where(P.dosage_form.icontains(form.strip(), autoescape=True))
    rows = db.scalars(stmt.offset((page - 1) * page_size).limit(page_size + 1)).all()
    return Page(
        items=[public_product(r) for r in rows[:page_size]],
        page=page,
        page_size=page_size,
        has_more=len(rows) > page_size,
    )


@router.get("/public/products/suggestions")
def suggestions(request: Request, db: Database, q: Search, demo: bool = False) -> Suggestions:
    scope(request, demo)
    return Suggestions(spelling_suggestions=spellings(db, normalized(q), demo))


@router.get("/public/products/{product_id}")
def detail_public(product_id: UUID, request: Request, db: Database, demo: bool = False) -> Product:
    scope(request, demo)
    row = db.scalar(eligible(select(P).where(P.public_id == product_id, P.is_demo == demo)))
    if row is None:
        raise HTTPException(404, "Product unavailable")
    return public_product(row)


@router.get("/admin/products")
def search_admin(
    request: Request,
    db: Database,
    actor: Admin,
    q: str | None = Query(default=None, min_length=2, max_length=100),
    approval: ReviewState | None = None,
    listed: bool | None = None,
    classification: str | None = None,
    archived: bool | None = None,
    demo: bool = False,
    page: PageNumber = 1,
    page_size: PageSize = 20,
) -> Page[AdminProduct]:
    scope(request, demo, actor)
    stmt = select(P).options(selectinload(P.aliases)).where(P.is_demo == demo)
    if approval is not None:
        stmt = stmt.where(P.approval == approval)
    if listed is not None:
        stmt = stmt.where(P.listed == listed)
    if classification is not None:
        stmt = stmt.where(P.classification == classification)
    if archived is not None:
        stmt = stmt.where(P.archived_at.is_not(None) if archived else P.archived_at.is_(None))
    rows = db.scalars(
        matching(stmt, normalized(q) if q else None)
        .offset((page - 1) * page_size)
        .limit(page_size + 1)
    ).all()
    return Page(
        items=[admin_product(r) for r in rows[:page_size]],
        page=page,
        page_size=page_size,
        has_more=len(rows) > page_size,
    )


@router.get("/admin/products/{product_id}")
def detail_admin(product_id: UUID, request: Request, db: Database, actor: Admin) -> AdminProduct:
    row = db.get(P, product_id)
    if row is None:
        raise HTTPException(404, "Product unavailable")
    scope(request, row.is_demo, actor)
    return admin_product(row)


def editable(
    product_id: UUID, request: Request, db: Database, actor: User, revision: int | None
) -> P:
    row = db.scalar(select(P).where(P.id == product_id).with_for_update())
    if row is None:
        raise HTTPException(404, "Product unavailable")
    scope(request, row.is_demo, actor)
    if revision is not None and row.revision != revision:
        raise HTTPException(409, "Catalog record changed. Review the current revision.")
    if row.recalled_at:
        raise HTTPException(409, "Product has an active recall")
    if row.archived_at:
        raise HTTPException(409, "Product is archived")
    return row


def save(db: Database, row: P, actor: User, action: str, reason: str | None = None) -> AdminProduct:
    try:
        if row.id is not None:
            row.revision += 1
        db.flush()
        db.add(
            AuditLog(
                actor_id=actor.id,
                action=action,
                resource_type="medicine_catalog",
                resource_id=row.id,
                reason=reason,
            )
        )
        result = admin_product(row)
        from sqlalchemy import text

        db.execute(
            text("""INSERT INTO product_history(product_id,revision,actor_id,action,reason,snapshot)
          VALUES(:id,:rev,:actor,:action,:reason,CAST(:snapshot AS jsonb) || jsonb_build_object('barcodes',
          coalesce((SELECT jsonb_agg(jsonb_build_object('code',code,'packaging',packaging,'unit',unit,'factor',factor))
          FROM catalog_barcodes WHERE product_id=:id AND retired_at IS NULL),'[]'::jsonb)))"""),
            dict(
                id=row.id,
                rev=row.revision,
                actor=actor.id,
                action=action,
                reason=reason,
                snapshot=result.model_dump_json(),
            ),
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if getattr(exc.orig, "sqlstate", None) == "23505":
            raise HTTPException(409, "Duplicate catalog record") from exc
        raise
    return result


@router.post("/admin/products", status_code=201)
def create_product(
    body: ProductInput, request: Request, db: Database, actor: Admin, demo: bool = False
) -> AdminProduct:
    scope(request, demo, actor)
    row = P(**body.model_dump(), is_demo=demo)
    db.add(row)
    return save(db, row, actor, "catalog.created")


@router.patch("/admin/products/{product_id}")
def edit_product(
    product_id: UUID, body: ProductPatch, request: Request, db: Database, actor: Admin
) -> AdminProduct:
    row = editable(product_id, request, db, actor, body.expected_revision)
    updates = body.model_dump(exclude_unset=True, exclude={"expected_revision"})
    if not updates:
        raise HTTPException(422, "Provide a catalog field")
    for key, value in updates.items():
        if value is None and key not in {"brand_name", "manufacturer", "regulatory_reference"}:
            raise HTTPException(422, "A required catalog field cannot be cleared")
        if (
            key in {"brand_name", "generic_name", "strength", "dosage_form"}
            and value != getattr(row, key)
            and (
                row.reviewed_at
                or db.scalar(
                    select(BranchInventory.id).where(BranchInventory.product_id == row.id).limit(1)
                )
            )
        ):
            raise HTTPException(409, "Create a separate product for a reviewed identity")
    for key, value in updates.items():
        setattr(row, key, value)
    row.approval, row.listed = "draft", False
    return save(db, row, actor, "catalog.edited")


@router.put("/admin/products/{product_id}/aliases")
def replace_aliases(
    product_id: UUID, body: Aliases, request: Request, db: Database, actor: Admin
) -> AdminProduct:
    row = editable(product_id, request, db, actor, body.expected_revision)
    if len({a.casefold() for a in body.aliases}) != len(body.aliases):
        raise HTTPException(409, "Duplicate alias")
    for alias in row.aliases:
        db.delete(alias)
    db.flush()
    db.add_all(MedicineAlias(product_id=row.id, alias=a) for a in body.aliases)
    db.expire(row, ["aliases"])
    row.approval, row.listed = "draft", False
    return save(db, row, actor, "catalog.aliases.updated")


@router.patch("/admin/products/{product_id}/approval")
def approve(
    product_id: UUID, body: Review, request: Request, db: Database, actor: Admin
) -> AdminProduct:
    row = editable(product_id, request, db, actor, body.expected_revision)
    if not row.active_ingredients or not row.classification:
        raise HTTPException(409, "Complete ingredient and classification information before review")
    if (row.manufacturer or row.regulatory_reference) and not body.verified_optional_fields:
        raise HTTPException(
            422, "Confirm verification of the manufacturer and regulatory reference before approval"
        )
    row.approval, row.listed = "approved", body.listed
    row.reviewed_at, row.reviewer_id = datetime.now(UTC), actor.id
    return save(db, row, actor, "catalog.approved", body.reason)


@router.post("/admin/products/{product_id}/archive")
def archive(
    product_id: UUID, body: Archive, request: Request, db: Database, actor: Admin
) -> AdminProduct:
    row = editable(product_id, request, db, actor, body.expected_revision)
    row.approval, row.listed, row.archived_at = "suspended", False, datetime.now(UTC)
    return save(db, row, actor, "catalog.archived", body.reason)
