from collections.abc import Iterator
from typing import cast

from fastapi import HTTPException, Request
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.core.policy import apply_policy


def get_session(request: Request) -> Iterator[Session]:
    """Provide one session per request. Callers own their transaction boundary."""
    engine = cast(Engine | None, request.app.state.db_engine)
    if engine is None:
        raise HTTPException(status_code=503, detail="Database unavailable")
    with Session(engine) as session:
        path = request.url.path.removeprefix("/api/v1/")
        if path.startswith(("public/", "medicines", "availability", "pharmacies/", "customer/")):
            demo = request.query_params.get("demo", "").lower() in {
                "1",
                "t",
                "true",
                "yes",
                "on",
                "y",
            }
            policy = apply_policy(
                session,
                demo,
                allow_maintenance=path in ("customer/session", "customer/profile")
                and request.method == "DELETE",
            )
            if path.endswith("/corrections") and not policy["reports_enabled"]:
                raise HTTPException(503, "Reporting is disabled")
        yield session
