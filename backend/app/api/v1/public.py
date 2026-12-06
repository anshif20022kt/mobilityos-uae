from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.core.config import get_settings

router = APIRouter(prefix="/public", tags=["Public"])


@router.get("/config", summary="Public deployment feature flags & metadata (unauthenticated, cacheable)")
async def get_public_config() -> JSONResponse:
    settings = get_settings()
    return JSONResponse(
        content={
            "version": settings.APP_VERSION,
            "demo_mode": bool(settings.DEMO_MODE),
            "environment": settings.APP_ENV,
            "features": {
                "customer_portal": bool(settings.CUSTOMER_PORTAL_ENABLED),
            },
        },
        headers={"Cache-Control": "public, max-age=60"},
    )
