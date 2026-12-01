from fastapi import APIRouter

from app.api.v1 import audit, auth, dashboard, health, organization, users
from app.modules.analytics.routers.analytics import router as analytics_router

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(dashboard.router)
api_router.include_router(organization.router)
api_router.include_router(users.router)
api_router.include_router(audit.router)
api_router.include_router(analytics_router)
