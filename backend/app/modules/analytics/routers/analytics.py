from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.modules.analytics.schemas.analytics import (
    BusinessPerformanceResponse,
    CrmAnalyticsResponse,
    FinancialAnalyticsResponse,
    FleetAnalyticsResponse,
    PredictiveAnalyticsResponse,
    StatLabRequest,
    StatLabResponse,
)
from app.modules.analytics.services.analytics_service import (
    generate_analytics_csv,
    get_business_performance,
    get_crm_analytics,
    get_financial_analytics,
    get_fleet_analytics,
    get_predictive_analytics,
    run_statistical_lab,
)
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/analytics", tags=["Analytics & Business Intelligence"])


@router.get("/overview", response_model=BusinessPerformanceResponse, summary="Business performance analytics")
async def analytics_overview(
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> BusinessPerformanceResponse:
    return await get_business_performance(ctx, db, date_from, date_to)


@router.get("/fleet", response_model=FleetAnalyticsResponse, summary="Fleet utilization & branch analytics")
async def analytics_fleet(
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> FleetAnalyticsResponse:
    return await get_fleet_analytics(ctx, db, date_from, date_to)


@router.get("/crm", response_model=CrmAnalyticsResponse, summary="CRM pipeline, segmentation & cohort analytics")
async def analytics_crm(
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> CrmAnalyticsResponse:
    return await get_crm_analytics(ctx, db, date_from, date_to)


@router.get("/finance", response_model=FinancialAnalyticsResponse, summary="Financial & UAE VAT analytics")
async def analytics_finance(
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> FinancialAnalyticsResponse:
    return await get_financial_analytics(ctx, db, date_from, date_to)


@router.get("/predictive", response_model=PredictiveAnalyticsResponse, summary="Scikit-learn predictive models & anomaly detection")
async def analytics_predictive(
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> PredictiveAnalyticsResponse:
    return await get_predictive_analytics(ctx, db, date_from, date_to)


@router.post("/lab/analyze", response_model=StatLabResponse, summary="Run Statistical Analysis Laboratory calculations")
async def analytics_statistical_lab(
    payload: StatLabRequest,
    ctx: TenantContext = Depends(require_permission("analytics:read")),
    db: AsyncSession = Depends(get_db),
) -> StatLabResponse:
    return await run_statistical_lab(ctx, db, payload)


@router.get("/export/csv", summary="Export tenant-scoped analytics dataset as CSV")
async def export_analytics_csv(
    section: Literal["overview", "fleet", "crm", "finance"] = Query(default="overview"),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("analytics:export")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    filename, csv_content = await generate_analytics_csv(ctx, db, section, date_from, date_to)
    await record_audit_event(
        db,
        action="analytics:csv_exported",
        resource_type="analytics_export",
        resource_id=section,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=ctx.active_branch.id if ctx.active_branch else None,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        after_state={"section": section, "filename": filename},
    )
    await db.commit()
    return Response(
        content=csv_content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
