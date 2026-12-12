from collections.abc import Iterator
from typing import cast

from fastapi import HTTPException, Request
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session


def get_session(request: Request) -> Iterator[Session]:
    """Provide one session per request. Callers own their transaction boundary."""
    engine = cast(Engine | None, request.app.state.db_engine)
    if engine is None:
        raise HTTPException(status_code=503, detail="Database unavailable")
    with Session(engine) as session:
        yield session
