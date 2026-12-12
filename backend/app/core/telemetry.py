"""Allowlisted operational events for the single-origin pilot."""

import json
import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from time import monotonic
from uuid import uuid4

from fastapi import Request, Response
from fastapi.responses import JSONResponse

logger = logging.getLogger("medicinemap.http")


async def observe(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    started = monotonic()
    request_id = uuid4().hex
    try:
        response = await call_next(request)
    except Exception:
        response = JSONResponse({"detail": "Service unavailable"}, status_code=500)
    response.headers["X-Request-ID"] = request_id
    response.headers["Cache-Control"] = "no-store"
    status = response.status_code
    logger.log(
        logging.ERROR if status >= 500 else logging.INFO,
        json.dumps(
            {
                "event": "api_response",
                "at": datetime.now(UTC).isoformat(),
                "status": status,
                "request_id": request_id,
                "duration_ms": round((monotonic() - started) * 1000),
            }
        ),
    )
    return response
