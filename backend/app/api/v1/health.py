from typing import Literal, cast

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel
from sqlalchemy.engine import Engine

from app.db.database import postgis_is_ready

router = APIRouter(tags=["health"])


class HealthStatus(BaseModel):
    status: Literal["ok"]


class ReadinessStatus(BaseModel):
    status: Literal["ready", "unavailable"]


@router.get("/health")
def health(response: Response) -> HealthStatus:
    response.headers["Cache-Control"] = "no-store"
    return HealthStatus(status="ok")


@router.get("/ready", responses={503: {"model": ReadinessStatus}})
def readiness(request: Request, response: Response) -> ReadinessStatus:
    response.headers["Cache-Control"] = "no-store"
    engine = cast(Engine | None, request.app.state.db_engine)
    if postgis_is_ready(engine, pilot=request.app.state.settings.app_env == "production"):
        return ReadinessStatus(status="ready")
    response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return ReadinessStatus(status="unavailable")
