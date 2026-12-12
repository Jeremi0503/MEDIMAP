"""Session issuance and branch-scoped workspace projections."""

import base64
import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from threading import BoundedSemaphore
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy import select, text, update

from app.api.errors import PrivateInputRoute
from app.api.v1.inventory import Limit, Offset, Scope
from app.core.access import Actor, Database, settings
from app.db.models import AuthSession, BranchMembership, User
from app.pharmacies.schemas import Activation
from app.pharmacies.service import audit

router = APIRouter(route_class=PrivateInputRoute, tags=["Pharmacy workspace"])
root = "/pharmacy/branches/{branch_id}"
password_slots = BoundedSemaphore(2)


class Credentials(BaseModel):
    email: str = Field(max_length=320)
    password: SecretStr = Field(min_length=1, max_length=256)


@router.post("/session")
def login(body: Credentials, request: Request, response: Response, db: Database) -> dict[str, str]:
    config = settings(request)
    if request.headers.get("origin") not in config.allowed_origins:
        raise HTTPException(403, "Origin unavailable")
    request.app.state.login_limit.check(request)
    user = db.scalar(
        select(User).where(User.email == body.email.strip().lower()).with_for_update(read=True)
    )
    if not password_slots.acquire(blocking=False):
        raise HTTPException(429, "Sign-in busy. Try again shortly.")
    try:
        raw = user.password_hash if user and user.password_hash else ""
        parts = raw.split("$")
        valid = len(parts) == 6 and parts[:4] == ["scrypt", "131072", "8", "1"]
        salt = base64.b64decode(parts[4]) if valid else bytes(16)
        digest = hashlib.scrypt(
            body.password.get_secret_value().encode(),
            salt=salt,
            n=2**17,
            r=8,
            p=1,
            maxmem=256 * 1024**2,
        )
        if not (
            valid
            and hmac.compare_digest(digest, base64.b64decode(parts[5]))
            and user
            and user.active
            and not (user.is_demo and config.app_env == "production")
        ):
            raise HTTPException(401, "Invalid credentials")
    finally:
        password_slots.release()
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    db.add(
        AuthSession(
            user_id=user.id,
            token_digest=hashlib.sha256(token.encode()).hexdigest(),
            csrf_digest=hashlib.sha256(csrf.encode()).hexdigest(),
            expires_at=datetime.now(UTC) + timedelta(hours=8),
        )
    )
    db.commit()
    for name, value, http_only in [
        ("medicinemap_session", token, True),
        ("medicinemap_csrf", csrf, False),
    ]:
        response.set_cookie(
            name,
            value,
            max_age=28800,
            httponly=http_only,
            secure=config.app_env == "production",
            samesite="strict",
        )
    return {"email": user.email, "workspace": "admin" if user.is_admin else "pharmacy"}


@router.delete("/session", status_code=204)
def logout(request: Request, db: Database, actor: Actor) -> Response:
    digest = hashlib.sha256(request.cookies["medicinemap_session"].encode()).hexdigest()
    db.execute(
        update(AuthSession)
        .where(AuthSession.token_digest == digest)
        .values(revoked_at=datetime.now(UTC))
    )
    db.commit()
    response = Response(status_code=204)
    for name in ("medicinemap_session", "medicinemap_csrf"):
        response.delete_cookie(name)
    return response


@router.get("/pharmacy/workspaces")
def workspaces(request: Request, db: Database, actor: Actor) -> list[dict[str, object]]:
    return [
        dict(r)
        for r in db.execute(
            text(
                """select b.id,b.name,m.role,u.email from branch_memberships m join users u on u.id=m.user_id join pharmacy_branches b on b.id=m.branch_id join pharmacies p on p.id=b.pharmacy_id where m.user_id=:uid and m.revoked_at is null and b.active and p.active and (not :prod or not p.is_demo) and (not :demo or p.is_demo) order by b.name,b.id"""
            ),
            dict(uid=actor.id, prod=settings(request).app_env == "production", demo=actor.is_demo),
        ).mappings()
    ]


@router.get(root + "/overview")
def overview(scope: Scope, db: Database) -> dict[str, object]:
    return dict(
        db.execute(
            text(
                """select count(*) total,count(*) filter(where effective='available') in_stock,count(*) filter(where effective='low_stock') low_stock,count(*) filter(where effective='out_of_stock') out_of_stock,count(*) filter(where inventory_status('available',reported_at,statement_timestamp())='unconfirmed') stale from (select reported_at,inventory_status(availability::text,reported_at,statement_timestamp()) effective from branch_inventory where branch_id=:id) obs"""
            ),
            {"id": scope.id},
        )
        .mappings()
        .one()
    )


@router.get(root + "/activity")
def activity(
    scope: Scope, db: Database, limit: Limit = 25, offset: Offset = 0
) -> list[dict[str, object]]:
    return [
        dict(r)
        for r in db.execute(
            text(
                """select h.id,p.generic_name,p.strength,p.dosage_form,h.availability::text status,lag(h.availability::text) over(partition by h.inventory_id order by h.created_at,h.version,h.id) previous,h.update_source,u.email,h.created_at from inventory_history h join branch_inventory i on i.id=h.inventory_id join medicine_catalog p on p.id=i.product_id join users u on u.id=h.reporter_id where i.branch_id=:id order by h.created_at desc,h.version desc,h.id desc limit :lim offset :off"""
            ),
            dict(id=scope.id, lim=limit, off=offset),
        ).mappings()
    ]


@router.get(root + "/catalog")
def catalog(
    scope: Scope, db: Database, q: Annotated[str, Query(min_length=2, max_length=100)]
) -> list[dict[str, object]]:
    return [
        dict(r)
        for r in db.execute(
            text(
                """select id product_id,generic_name,strength,dosage_form from medicine_catalog p where approval='approved' and archived_at is null and is_demo=:demo and strpos(lower(concat_ws(' ',generic_name,brand_name,strength,dosage_form)),lower(:q))>0 and not exists(select 1 from branch_inventory i where i.product_id=p.id and i.branch_id=:id) order by generic_name,strength,id limit 30"""
            ),
            dict(demo=scope.pharmacy.is_demo, id=scope.id, q=q),
        ).mappings()
    ]


def manager(scope: Scope, db: Database, actor: Actor) -> None:
    if (
        db.scalar(
            select(BranchMembership.role).where(
                BranchMembership.branch_id == scope.id,
                BranchMembership.user_id == actor.id,
                BranchMembership.revoked_at.is_(None),
            )
        )
        != "manager"
    ):
        raise HTTPException(403, "Branch manager required")


@router.get(root + "/team")
def team(scope: Scope, db: Database, actor: Actor) -> list[dict[str, object]]:
    manager(scope, db, actor)
    return [
        dict(r)
        for r in db.execute(
            text(
                """select u.id,u.email,u.active,m.role,m.revoked_at, (not u.is_admin and not u.platform_suspended and m.role='staff' and not exists(select 1 from branch_memberships other where other.user_id=u.id and other.branch_id<>:id)) account_editable from branch_memberships m join users u on u.id=m.user_id where m.branch_id=:id order by u.email"""
            ),
            {"id": scope.id},
        ).mappings()
    ]


@router.patch(root + "/team/{user_id}", status_code=204)
def activate(user_id: UUID, body: Activation, scope: Scope, db: Database, actor: Actor) -> Response:
    manager(scope, db, actor)
    user = db.scalar(select(User).where(User.id == user_id).with_for_update())
    roles = db.scalars(select(BranchMembership).where(BranchMembership.user_id == user_id)).all()
    if (
        not user
        or user.is_admin
        or user.platform_suspended
        or len(roles) != 1
        or roles[0].branch_id != scope.id
        or roles[0].role != "staff"
        or user.is_demo != scope.pharmacy.is_demo
    ):
        raise HTTPException(403, "Account outside branch authority")
    user.active = body.active
    if not body.active:
        db.execute(
            update(AuthSession)
            .where(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(UTC))
        )
    audit(db, actor, user, "staff.activated" if body.active else "staff.suspended", body.reason)
    db.commit()
    return Response(status_code=204)


@router.get(root + "/corrections")
def corrections(
    scope: Scope, db: Database, limit: Limit = 25, offset: Offset = 0
) -> list[dict[str, object]]:
    return [
        dict(r)
        for r in db.execute(
            text(
                """select r.id,r.issue,r.state,r.reconfirmation_requested_at,r.created_at,p.generic_name from accuracy_reports r left join branch_inventory i on i.id=r.inventory_id left join medicine_catalog p on p.id=i.product_id where r.branch_id=:id or i.branch_id=:id order by r.created_at desc,r.id limit :lim offset :off"""
            ),
            dict(id=scope.id, lim=limit, off=offset),
        ).mappings()
    ]
