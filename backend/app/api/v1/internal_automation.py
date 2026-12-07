import hmac

from fastapi import APIRouter, Depends, Header, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.db.session import get_db
from app.modules.operations.overdue_service import run_overdue_scan

router = APIRouter(prefix="/internal/automation", tags=["Internal Cron Automation"])


@router.post("/overdue-scan", summary="Cron-protected idempotent rental overdue scan")
async def trigger_overdue_scan(
    x_cron_token: str | None = Header(default=None, alias="X-Cron-Token"),
    db: AsyncSession = Depends(get_db),
) -> dict:
    settings = get_settings()
    configured = settings.CRON_TOKEN
    if not configured:
        raise AppError(
            code="CRON_TOKEN_NOT_CONFIGURED",
            message="CRON_TOKEN is not configured on this server.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not x_cron_token or not hmac.compare_digest(x_cron_token, configured):
        raise AppError(
            code="CRON_TOKEN_INVALID",
            message="Invalid or missing X-Cron-Token header.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    summary = await run_overdue_scan(db, actor_email="cron:overdue_scan")
    await db.commit()
    return {"status": "ok", **summary}
