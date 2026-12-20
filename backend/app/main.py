from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.router import api_router
from app.api.v1.discovery import RateLimit
from app.core.config import Settings
from app.core.request_limits import RequestLimits
from app.core.telemetry import observe
from app.db.database import make_engine


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings if settings is not None else Settings()
    local_docs = config.app_env != "production"

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        database_url = config.database_url
        engine = (
            make_engine(database_url, config.inventory_freshness_hours)
            if database_url is not None
            else None
        )
        application.state.db_engine = engine
        try:
            yield
        finally:
            if engine is not None:
                engine.dispose()

    application = FastAPI(
        title="MedicineMap API",
        version="0.1.0",
        docs_url="/docs" if local_docs else None,
        redoc_url="/redoc" if local_docs else None,
        openapi_url="/openapi.json" if local_docs else None,
        lifespan=lifespan,
    )

    @application.exception_handler(RequestValidationError)
    async def invalid_input(request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": "Invalid request fields"})

    if config.allowed_origins:
        application.add_middleware(
            CORSMiddleware,
            allow_origins=config.allowed_origins,
            allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
            allow_credentials=True,
            allow_headers=["X-CSRF-Token", "Content-Type", "X-Change-Reason"],
        )
    application.state.server_errors = 0
    application.state.settings = config
    application.add_middleware(RequestLimits)
    application.state.discovery_limit = RateLimit()
    application.state.login_limit = RateLimit(10)
    application.state.correction_limit = RateLimit(6)
    application.state.application_limit = RateLimit(5)
    application.state.evidence_limit = RateLimit(20)
    application.state.platform_limit = RateLimit(90)

    @application.middleware("http")
    async def api_cache_control(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.url.path.startswith("/api/v1/public/"):
            try:
                application.state.discovery_limit.check(request)
            except HTTPException as exc:
                return JSONResponse(
                    status_code=exc.status_code,
                    content={"detail": exc.detail},
                    headers={"Cache-Control": "no-store", "Retry-After": "60"},
                )
        try:
            response = await call_next(request)
        except Exception:
            application.state.server_errors += 1
            raise
        if response.status_code >= 500:
            application.state.server_errors += 1
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
            if response.status_code == 429:
                response.headers.setdefault("Retry-After", "60")
        return response

    if config.app_env == "production":
        application.middleware("http")(observe)
    application.include_router(api_router)
    return application


app = create_app()
