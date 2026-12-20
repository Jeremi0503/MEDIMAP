"""Opt-in customer sessions never authorize a pharmacy or administrator request."""

import json
import secrets
from datetime import datetime
from hashlib import sha256
from hmac import compare_digest
from typing import Annotated
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy import select, text

from app.alerts import relay_enabled
from app.api.errors import PrivateInputRoute
from app.api.v1.catalog import public_product, scope
from app.api.v1.discovery import limited
from app.catalog.schemas import Input, Product
from app.catalog.search import eligible
from app.core.access import Database, settings
from app.core.passwords import hash_password, matches_password, password_slots
from app.db.models import MedicineProduct


class CustomerRoute(PrivateInputRoute):
    domain = "customer"


router = APIRouter(
    prefix="/customer",
    route_class=CustomerRoute,
    tags=["Customer"],
    dependencies=[Depends(limited)],
)
COOKIE = "mm_customer"
CSRF = "mm_customer_csrf"


def digest(value: str) -> str:
    return sha256(value.encode()).hexdigest()


class Credentials(Input):
    email: str = Field(max_length=320, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
    password: SecretStr = Field(min_length=12, max_length=256)


def begin_session(
    body: Credentials,
    request: Request,
    response: Response,
    db: Database,
    demo: bool,
    register: bool,
) -> None:
    scope(request, demo)
    if request.headers.get("origin") not in settings(request).allowed_origins:
        raise HTTPException(403, "Invalid origin")
    request.app.state.login_limit.check(request)
    if not password_slots.acquire(blocking=False):
        raise HTTPException(429, "Try again shortly")
    try:
        params = dict(email=body.email.strip().lower(), demo=demo)
        password = body.password.get_secret_value()
        if register:
            uid = db.scalar(
                text("""INSERT INTO customers(email,is_demo,password_hash)
                VALUES (:email,:demo,:password) ON CONFLICT DO NOTHING RETURNING id"""),
                {**params, "password": hash_password(password)},
            )
            if uid is None:
                raise HTTPException(409, "Unable to register with those credentials")
        else:
            row = db.execute(
                text(
                    "SELECT id,password_hash FROM customers WHERE email=:email AND is_demo=:demo FOR SHARE"
                ),
                params,
            ).first()
            if not matches_password(password, row.password_hash if row else "") or not row:
                raise HTTPException(401, "Invalid credentials")
            uid = row.id
    finally:
        password_slots.release()
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    db.execute(
        text(
            "DELETE FROM customer_sessions WHERE token_digest=:old OR (customer_id=:uid AND expires_at<=now())"
        ),
        {"old": digest(request.cookies.get(COOKIE, "")), "uid": uid},
    )
    db.execute(
        text(
            "INSERT INTO customer_sessions(customer_id,token_digest,csrf_digest) VALUES (:uid,:token,:csrf)"
        ),
        {"uid": uid, "token": digest(token), "csrf": digest(csrf)},
    )
    db.commit()
    for key, value in ((COOKIE, token), (CSRF, csrf)):
        response.set_cookie(
            key,
            value,
            max_age=28800,
            httponly=key == COOKIE,
            secure=settings(request).app_env == "production",
            samesite="strict",
        )


@router.post("/register", status_code=204)
def register(
    body: Credentials, request: Request, response: Response, db: Database, demo: bool = False
) -> None:
    begin_session(body, request, response, db, demo, True)


@router.post("/session", status_code=204)
def login(
    body: Credentials, request: Request, response: Response, db: Database, demo: bool = False
) -> None:
    begin_session(body, request, response, db, demo, False)


def authorize(request: Request, db: Database, demo: bool = False) -> UUID:
    scope(request, demo)
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(401, "Sign in to continue")
    row = db.execute(
        text("""SELECT c.id,s.csrf_digest FROM customers c JOIN customer_sessions s ON s.customer_id=c.id
      WHERE s.token_digest=:token AND s.expires_at>now() AND c.is_demo=:demo FOR UPDATE OF c"""),
        {"token": digest(token), "demo": demo},
    ).first()
    if not row:
        raise HTTPException(401, "Sign in to continue")
    if request.method != "GET" and (
        request.headers.get("origin") not in settings(request).allowed_origins
        or not compare_digest(row.csrf_digest, digest(request.headers.get("x-csrf-token", "")))
    ):
        raise HTTPException(403, "Invalid authorization")
    return UUID(str(row.id))


Customer = Annotated[UUID, Depends(authorize)]


@router.delete("/session", status_code=204)
def logout(uid: Customer, request: Request, response: Response, db: Database) -> None:
    db.execute(
        text("DELETE FROM customer_sessions WHERE customer_id=:uid AND token_digest=:token"),
        {"uid": uid, "token": digest(request.cookies[COOKIE])},
    )
    db.commit()
    for key in (COOKIE, CSRF):
        response.delete_cookie(
            key, secure=settings(request).app_env == "production", samesite="strict"
        )


class Collection(Input):
    branch_id: UUID | None = None
    product_ids: list[UUID] = Field(default_factory=list, max_length=10)


def products(db: Database, ids: set[UUID], demo: bool) -> dict[UUID, Product]:
    if not ids:
        return {}
    stmt = eligible(
        select(MedicineProduct).where(
            MedicineProduct.is_demo == demo, MedicineProduct.public_id.in_(ids)
        )
    )
    return {p.public_id: public_product(p) for p in db.scalars(stmt)}


@router.post("/saved", status_code=204)
def save(body: Collection, uid: Customer, db: Database, demo: bool = False) -> None:
    ids = set(body.product_ids)
    if (
        len(ids) != len(body.product_ids)
        or (not body.branch_id and not ids)
        or (body.branch_id and len(ids) > 1)
    ):
        raise HTTPException(422, "Select a list, favorite or alert")
    if len(products(db, ids, demo)) != len(ids):
        raise HTTPException(404, "Product unavailable")
    if body.branch_id and not db.scalar(
        text("SELECT id FROM public_pharmacy_branches WHERE id=:id AND is_demo=:demo"),
        {"id": body.branch_id, "demo": demo},
    ):
        raise HTTPException(404, "Branch unavailable")
    if body.branch_id and ids:
        state = db.scalar(
            text(
                "SELECT availability FROM public_inventory WHERE branch_id=:branch AND product_id=:product AND is_demo=:demo"
            ),
            {"branch": body.branch_id, "product": body.product_ids[0], "demo": demo},
        )
        if state in ("available", "low_stock"):
            raise HTTPException(409, "This product already has a positive report")
    if db.scalar(
        text("SELECT count(*)>=50 FROM customer_saved WHERE customer_id=:uid"), {"uid": uid}
    ):
        raise HTTPException(409, "Remove an item before saving another")
    db.execute(
        text("""INSERT INTO customer_saved(customer_id,branch_id,product_ids)
      VALUES (:uid,:branch,CAST(:ids AS uuid[])) ON CONFLICT DO NOTHING"""),
        {"uid": uid, "branch": body.branch_id, "ids": sorted(ids)},
    )
    db.commit()


class Saved(BaseModel):
    id: UUID
    branch_id: UUID | None
    branch_name: str | None
    products: list[Product]
    unavailable: bool
    restocked_at: datetime | None
    dismissed: bool


class Profile(BaseModel):
    email: str
    saved: list[Saved]
    email_alerts: bool
    push_enabled: bool
    delivery_available: bool
    push_key: str


@router.get("/profile")
def profile(uid: Customer, db: Database, request: Request, demo: bool = False) -> Profile:
    account = db.execute(
        text(
            "SELECT email,email_alerts,push_subscription IS NOT NULL AS push FROM customers WHERE id=:id"
        ),
        {"id": uid},
    ).one()
    items = db.execute(
        text("""SELECT s.id,s.branch_id,b.name,s.product_ids,s.dismissed,
      CASE WHEN i.availability IN ('available','low_stock') AND i.reported_at>s.created_at THEN i.reported_at END AS restocked_at
      FROM customer_saved s LEFT JOIN public_pharmacy_branches b ON b.id=s.branch_id AND b.is_demo=:demo
      LEFT JOIN public_inventory i ON i.branch_id=b.id AND i.product_id=s.product_ids[1] AND i.is_demo=:demo
      WHERE s.customer_id=:uid ORDER BY s.created_at DESC"""),
        {"uid": uid, "demo": demo},
    ).all()
    catalog = products(db, {pid for item in items for pid in item.product_ids}, demo)
    saved = []
    for item in items:
        selected = [catalog[pid] for pid in item.product_ids if pid in catalog]
        unavailable = bool(
            (item.branch_id and not item.name) or len(selected) != len(item.product_ids)
        )
        saved.append(
            Saved(
                id=item.id,
                branch_id=item.branch_id if item.name else None,
                branch_name=item.name,
                products=selected,
                unavailable=unavailable,
                restocked_at=item.restocked_at,
                dismissed=item.dismissed,
            )
        )
    config = settings(request)
    delivery = relay_enabled(config) and not demo and db.info["policy"]["alerts_enabled"]
    return Profile(
        email=account.email,
        saved=saved,
        email_alerts=account.email_alerts,
        push_enabled=account.push,
        delivery_available=delivery,
        push_key=config.push_public_key if delivery else "",
    )


@router.delete("/saved/{item}", status_code=204)
def remove(item: UUID, uid: Customer, db: Database) -> None:
    db.execute(
        text("DELETE FROM customer_saved WHERE id=:item AND customer_id=:uid"),
        {"uid": uid, "item": item},
    )
    db.commit()


@router.post("/saved/{item}/read", status_code=204)
def dismiss(item: UUID, uid: Customer, db: Database) -> None:
    db.execute(
        text("UPDATE customer_saved SET dismissed=true WHERE id=:item AND customer_id=:uid"),
        {"uid": uid, "item": item},
    )
    db.commit()


class PushKeys(Input):
    auth: str = Field(min_length=12, max_length=256, pattern="^[A-Za-z0-9_-]+$")
    p256dh: str = Field(min_length=40, max_length=256, pattern="^[A-Za-z0-9_-]+$")


class Subscription(Input):
    endpoint: str = Field(max_length=2048)
    keys: PushKeys


class Channels(Input):
    email: bool | None = None
    push: Subscription | None = None


@router.patch("/channels", status_code=204)
def channels(
    body: Channels, uid: Customer, db: Database, request: Request, demo: bool = False
) -> None:
    config = settings(request)
    if (body.email or body.push) and (
        demo or not relay_enabled(config) or not db.info["policy"]["alerts_enabled"]
    ):
        raise HTTPException(409, "External delivery unavailable")
    if body.email is not None:
        db.execute(
            text("UPDATE customers SET email_alerts=:enabled WHERE id=:uid"),
            {"uid": uid, "enabled": body.email},
        )
    if "push" in body.model_fields_set:
        if body.push:
            try:
                endpoint = urlsplit(body.push.endpoint)
            except ValueError:
                raise HTTPException(422, "Unsupported push service") from None
            if (
                not config.push_public_key
                or endpoint.scheme != "https"
                or endpoint.netloc
                not in (
                    "fcm.googleapis.com",
                    "updates.push.services.mozilla.com",
                    "web.push.apple.com",
                )
            ):
                raise HTTPException(422, "Unsupported push service")
        db.execute(
            text("UPDATE customers SET push_subscription=CAST(:data AS jsonb) WHERE id=:uid"),
            {"uid": uid, "data": json.dumps(body.push.model_dump()) if body.push else None},
        )
    db.commit()


@router.delete("/profile", status_code=204)
def erase(uid: Customer, db: Database, response: Response, request: Request) -> None:
    db.execute(text("DELETE FROM customers WHERE id=:uid"), {"uid": uid})
    db.commit()
    for key in (COOKIE, CSRF):
        response.delete_cookie(
            key, secure=settings(request).app_env == "production", samesite="strict"
        )
