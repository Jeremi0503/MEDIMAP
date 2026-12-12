from collections.abc import Callable, Coroutine
from typing import Any
from uuid import uuid4

from fastapi import HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute


class PrivateInputRoute(APIRoute):
    """Produce structured errors without echoing request payloads."""

    domain = "pharmacy"

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                return await handler(request)
            except RequestValidationError:
                status, message = 422, f"Invalid {self.domain} request"
            except HTTPException as error:
                status, message = error.status_code, str(error.detail)
            codes = {
                401: "invalid_session",
                403: "forbidden",
                404: "not_found",
                409: f"{self.domain}_conflict",
                422: "invalid_request",
                503: "unavailable",
            }
            return JSONResponse(
                status_code=status,
                content={
                    "code": codes.get(status, f"{self.domain}_error"),
                    "message": message,
                    "request_id": str(uuid4()),
                },
            )

        return handle


class CatalogRoute(PrivateInputRoute):
    domain = "catalog"
