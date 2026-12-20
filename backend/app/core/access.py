"""Session, role and CSRF dependencies shared by protected API modules."""

from hashlib import sha256
from hmac import compare_digest
from typing import Annotated, cast

from fastapi import Depends, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.policy import apply_policy
from app.db.models import AuthSession, User
from app.db.session import get_session

Database = Annotated[Session, Depends(get_session)]


def settings(request: Request) -> Settings:
    return cast(Settings, request.app.state.settings)


def require_user(request: Request, db: Database) -> User:
    token = request.cookies.get("medicinemap_session")
    if not token:
        raise HTTPException(401, "Session required")
    stmt = (
        select(AuthSession, User)
        .join(User)
        .where(
            AuthSession.token_digest == sha256(token.encode()).hexdigest(),
            AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > func.now(),
            User.active,
        )
    )
    row = db.execute(stmt.with_for_update(read=True)).tuples().one_or_none()
    if row is None:
        raise HTTPException(401, "Invalid session")
    session, user = row
    config = settings(request)
    if user.is_demo and config.app_env == "production":
        raise HTTPException(403, "Account unavailable")
    if request.method != "GET":
        origin = request.headers.get("origin")
        csrf = request.headers.get("x-csrf-token", "")
        if (
            not origin
            or origin not in config.allowed_origins
            or not csrf
            or not compare_digest(session.csrf_digest, sha256(csrf.encode()).hexdigest())
        ):
            raise HTTPException(403, "Invalid write authorization")
    apply_policy(
        db,
        user.is_demo,
        allow_maintenance=user.is_admin
        or request.url.path.endswith(("/session", "/workspace/notices")),
    )
    return user


Actor = Annotated[User, Depends(require_user)]


def require_admin(user: Actor) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Administrator required")
    return user


Admin = Annotated[User, Depends(require_admin)]
