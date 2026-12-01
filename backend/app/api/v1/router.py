from fastapi import APIRouter

from app.api.v1 import audit, auth, dashboard, health, organization, users

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(dashboard.router)
api_router.include_router(organization.router)
api_router.include_router(users.router)
api_router.include_router(audit.router)
