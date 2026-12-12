from sqlalchemy import Select, case, func, or_, select, union_all
from sqlalchemy.orm import Session

from app.db.models import MedicineAlias as A
from app.db.models import MedicineProduct as P


def eligible(stmt: Select[tuple[P]]) -> Select[tuple[P]]:
    return stmt.where(
        P.approval == "approved",
        P.listed,
        P.archived_at.is_(None),
        P.reviewed_at.is_not(None),
        P.reviewer_id.is_not(None),
    )


def matching(stmt: Select[tuple[P]], query: str | None) -> Select[tuple[P]]:
    order = []
    if query:
        q = query.lower()
        fields = [P.generic_name, P.brand_name, P.strength, P.dosage_form]
        for token in q.split():
            stmt = stmt.where(
                or_(
                    *(field.icontains(token, autoescape=True) for field in fields),
                    P.aliases.any(A.alias.icontains(token, autoescape=True)),
                )
            )
        order.append(
            case(
                (
                    or_(
                        func.lower(P.generic_name) == q,
                        func.lower(P.brand_name) == q,
                        P.aliases.any(func.lower(A.alias) == q),
                    ),
                    0,
                ),
                (
                    or_(
                        P.generic_name.istartswith(q, autoescape=True),
                        P.brand_name.istartswith(q, autoescape=True),
                        P.aliases.any(A.alias.istartswith(q, autoescape=True)),
                    ),
                    1,
                ),
                else_=2,
            )
        )
    return stmt.order_by(*order, func.lower(P.generic_name), P.public_id)


def spellings(db: Session, query: str, demo: bool) -> list[str]:
    ids = eligible(select(P).where(P.is_demo == demo)).with_only_columns(P.id)
    candidates = union_all(
        select(P.generic_name.label("name")).where(P.id.in_(ids), P.generic_name.op("%")(query)),
        select(P.brand_name.label("name")).where(P.id.in_(ids), P.brand_name.op("%")(query)),
        select(A.alias.label("name")).where(A.product_id.in_(ids), A.alias.op("%")(query)),
    ).subquery()
    name = candidates.c.name
    stmt = (
        select(func.min(name))
        .where(func.lower(name) != query.lower())
        .group_by(func.lower(name))
        .order_by(func.max(func.similarity(name, query)).desc(), func.lower(name))
        .limit(5)
    )
    return list(db.scalars(stmt))
