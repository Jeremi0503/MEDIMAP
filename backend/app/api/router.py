from fastapi import APIRouter

from app.api.v1 import monitoring, platform, review_tools
from app.api.v1.admin import router as admin_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.catalog import router as catalog_router
from app.api.v1.customer import router as customer_router
from app.api.v1.discovery import router as discovery_router
from app.api.v1.health import router as health_router
from app.api.v1.imports import router as imports_router
from app.api.v1.inventory import router as inventory_router
from app.api.v1.pharmacies import router as pharmacy_router
from app.api.v1.workspace import router as workspace_router
from app.stock import documents, reports, routes

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health_router)
api_router.include_router(discovery_router)
api_router.include_router(customer_router)
api_router.include_router(catalog_router)
api_router.include_router(pharmacy_router)
api_router.include_router(inventory_router)
api_router.include_router(workspace_router)
api_router.include_router(admin_router)
api_router.include_router(analytics_router)
api_router.include_router(imports_router)
api_router.include_router(documents.router)
api_router.include_router(reports.router)
api_router.include_router(routes.router)
api_router.include_router(platform.router)
api_router.include_router(review_tools.router)
api_router.include_router(monitoring.router)
