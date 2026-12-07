import hmac
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.seed import seed_database
from app.db.seed_demo_uae import seed_demo_uae_records
from app.db.session import get_db
from app.models.operations import OverdueAlertEvent, RentalContract
from app.models.platform_r16 import ApprovalPolicy, BackgroundJobRun, TenantConfiguration
from app.models.portal import (
    PortalChatMessage,
    PortalCustomer,
    PortalEnquiry,
    PortalEnquiryEvent,
    PortalGarageVehicle,
)
from app.modules.operations.overdue_service import run_overdue_scan
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/admin", tags=["Enterprise Administration"])

DEFAULT_FEATURE_FLAGS = {
    "enable_ai_agents": True,
    "enable_predictive_ml": True,
    "enable_n8n_webhooks": True,
    "enable_ocr_extraction": True,
    "enable_odoo_sync": False,
    "enable_sap_adapter": False,
    "enforce_mfa_for_approvals": False,
}

DEFAULT_THRESHOLDS = {
    "po_approval_aed": 15000.0,
    "invoice_writeoff_aed": 5000.0,
    "payroll_dual_signoff": True,
}


class TenantConfigUpdate(BaseModel):
    environment_mode: str | None = None
    rate_limit_rpm: int | None = Field(default=None, ge=30, le=5000)
    pdpl_retention_days: int | None = Field(default=None, ge=30, le=3650)
    feature_flags: dict[str, bool] | None = None
    approval_thresholds: dict | None = None


class ApprovalPolicyCreate(BaseModel):
    policy_code: str = Field(min_length=3, max_length=64)
    domain: str = Field(min_length=2, max_length=48)
    min_amount_aed: Decimal = Decimal("0.00")
    required_role_hierarchy: int = Field(default=50, ge=10, le=100)
    auto_escalate_hours: int = Field(default=24, ge=1, le=168)


@router.get("/tenant-config", summary="Get active company tenant configuration & feature flags")
async def get_tenant_config(
    ctx: TenantContext = Depends(require_permission("companies:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cfg = await db.scalar(select(TenantConfiguration).where(TenantConfiguration.company_id == ctx.company.id))
    if cfg is None:
        cfg = TenantConfiguration(
            company_id=ctx.company.id,
            environment_mode="sandbox",
            release_version="1.6.0",
            rate_limit_rpm=240,
            pdpl_retention_days=2555,
            feature_flags=DEFAULT_FEATURE_FLAGS,
            approval_thresholds=DEFAULT_THRESHOLDS,
        )
        db.add(cfg)
        await db.commit()
        await db.refresh(cfg)

    return {
        "company_id": str(ctx.company.id),
        "company_code": ctx.company.code,
        "environment_mode": cfg.environment_mode,
        "release_version": cfg.release_version,
        "rate_limit_rpm": cfg.rate_limit_rpm,
        "pdpl_retention_days": cfg.pdpl_retention_days,
        "feature_flags": cfg.feature_flags,
        "approval_thresholds": cfg.approval_thresholds,
    }


@router.patch("/tenant-config", summary="Update tenant feature flags, PDPL retention & approval thresholds")
async def update_tenant_config(
    payload: TenantConfigUpdate,
    ctx: TenantContext = Depends(require_permission("companies:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cfg = await db.scalar(select(TenantConfiguration).where(TenantConfiguration.company_id == ctx.company.id))
    if cfg is None:
        cfg = TenantConfiguration(
            company_id=ctx.company.id,
            feature_flags=DEFAULT_FEATURE_FLAGS,
            approval_thresholds=DEFAULT_THRESHOLDS,
        )
        db.add(cfg)
        await db.flush()

    if payload.environment_mode is not None:
        cfg.environment_mode = payload.environment_mode
    if payload.rate_limit_rpm is not None:
        cfg.rate_limit_rpm = payload.rate_limit_rpm
    if payload.pdpl_retention_days is not None:
        cfg.pdpl_retention_days = payload.pdpl_retention_days
    if payload.feature_flags is not None:
        cfg.feature_flags = {**cfg.feature_flags, **payload.feature_flags}
    if payload.approval_thresholds is not None:
        cfg.approval_thresholds = {**cfg.approval_thresholds, **payload.approval_thresholds}

    await record_audit_event(
        db,
        action="admin:tenant_config_updated",
        resource_type="tenant_configuration",
        resource_id=cfg.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        after_state={"feature_flags": cfg.feature_flags, "mode": cfg.environment_mode},
    )
    await db.commit()
    return {
        "company_code": ctx.company.code,
        "environment_mode": cfg.environment_mode,
        "release_version": cfg.release_version,
        "rate_limit_rpm": cfg.rate_limit_rpm,
        "pdpl_retention_days": cfg.pdpl_retention_days,
        "feature_flags": cfg.feature_flags,
        "approval_thresholds": cfg.approval_thresholds,
    }


@router.get("/approval-policies", summary="List configurable approval policies")
async def list_approval_policies(
    ctx: TenantContext = Depends(require_permission("roles:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            select(ApprovalPolicy)
            .where(ApprovalPolicy.company_id == ctx.company.id)
            .order_by(ApprovalPolicy.domain, ApprovalPolicy.min_amount_aed)
        )
    ).all()
    if not rows:
        defaults = [
            ApprovalPolicy(company_id=ctx.company.id, policy_code="PO-L1", domain="procurement", min_amount_aed=Decimal("15000.00"), required_role_hierarchy=60, auto_escalate_hours=24),
            ApprovalPolicy(company_id=ctx.company.id, policy_code="FIN-L1", domain="finance", min_amount_aed=Decimal("5000.00"), required_role_hierarchy=50, auto_escalate_hours=12),
            ApprovalPolicy(company_id=ctx.company.id, policy_code="HR-WPS", domain="hr_payroll", min_amount_aed=Decimal("0.00"), required_role_hierarchy=80, auto_escalate_hours=24),
        ]
        db.add_all(defaults)
        await db.commit()
        rows = defaults
    return [
        {
            "id": str(p.id),
            "policy_code": p.policy_code,
            "domain": p.domain,
            "min_amount_aed": float(p.min_amount_aed),
            "required_role_hierarchy": p.required_role_hierarchy,
            "auto_escalate_hours": p.auto_escalate_hours,
            "is_active": p.is_active,
        }
        for p in rows
    ]


@router.post("/approval-policies", status_code=status.HTTP_201_CREATED)
async def create_approval_policy(
    payload: ApprovalPolicyCreate,
    ctx: TenantContext = Depends(require_permission("companies:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    pol = ApprovalPolicy(company_id=ctx.company.id, **payload.model_dump())
    db.add(pol)
    await db.flush()
    await record_audit_event(
        db,
        action="admin:approval_policy_created",
        resource_type="approval_policy",
        resource_id=pol.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        after_state={"policy_code": pol.policy_code, "domain": pol.domain},
    )
    await db.commit()
    return {"id": str(pol.id), "policy_code": pol.policy_code}


@router.get("/jobs", summary="List background job executions for active company")
async def list_background_jobs(
    ctx: TenantContext = Depends(require_permission("audit:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            select(BackgroundJobRun)
            .where(BackgroundJobRun.company_id == ctx.company.id)
            .order_by(desc(BackgroundJobRun.started_at))
            .limit(25)
        )
    ).all()
    return [
        {
            "id": str(j.id),
            "job_name": j.job_name,
            "job_type": j.job_type,
            "status": j.status,
            "records_processed": j.records_processed,
            "details": j.details,
            "started_at": j.started_at.isoformat(),
        }
        for j in rows
    ]


@router.patch("/approval-policies/{policy_id}/toggle")
async def toggle_approval_policy(
    policy_id: UUID,
    ctx: TenantContext = Depends(require_permission("companies:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    pol = await db.scalar(
        select(ApprovalPolicy).where(ApprovalPolicy.id == policy_id, ApprovalPolicy.company_id == ctx.company.id)
    )
    if pol is None:
        raise AppError(code="POLICY_NOT_FOUND", message="Policy not found.", status_code=404)
    pol.is_active = not pol.is_active
    await db.commit()
    return {"id": str(pol.id), "is_active": pol.is_active}


@router.post("/demo/reset", summary="Prune portal data >7 days old and refresh idempotent demo seeds")
async def reset_demo_portal_data(
    x_demo_reset_token: str | None = Header(default=None, alias="X-Demo-Reset-Token"),
    db: AsyncSession = Depends(get_db),
) -> dict:
    settings = get_settings()
    configured = settings.DEMO_RESET_TOKEN
    if not configured:
        raise AppError(
            code="DEMO_RESET_NOT_CONFIGURED",
            message="DEMO_RESET_TOKEN is not configured on this server.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    if not x_demo_reset_token or not hmac.compare_digest(x_demo_reset_token, configured):
        await record_audit_event(
            db,
            action="admin:demo_reset_denied",
            resource_type="portal",
            actor_email="system:demo_reset",
            status="denied",
            after_state={"reason": "invalid_or_missing_reset_token"},
        )
        await db.commit()
        raise AppError(
            code="DEMO_RESET_DENIED",
            message="Invalid or missing X-Demo-Reset-Token header.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    cutoff = datetime.now(UTC) - timedelta(days=7)

    old_enq_ids = list(
        (await db.scalars(select(PortalEnquiry.id).where(PortalEnquiry.created_at < cutoff))).all()
    )
    deleted_events = 0
    if old_enq_ids:
        res_ev = await db.execute(
            delete(PortalEnquiryEvent).where(PortalEnquiryEvent.enquiry_id.in_(old_enq_ids))
        )
        deleted_events = res_ev.rowcount or 0

    res_enq = await db.execute(delete(PortalEnquiry).where(PortalEnquiry.created_at < cutoff))
    res_chat = await db.execute(delete(PortalChatMessage).where(PortalChatMessage.created_at < cutoff))
    res_garage = await db.execute(delete(PortalGarageVehicle).where(PortalGarageVehicle.created_at < cutoff))

    active_cust_ids = set(
        (await db.scalars(select(PortalEnquiry.customer_id))).all()
    ) | set(
        (await db.scalars(select(PortalGarageVehicle.customer_id))).all()
    ) | set(
        (await db.scalars(select(PortalChatMessage.customer_id))).all()
    )
    old_cust_stmt = delete(PortalCustomer).where(PortalCustomer.last_login_at < cutoff)
    if active_cust_ids:
        old_cust_stmt = old_cust_stmt.where(PortalCustomer.id.notin_(active_cust_ids))
    res_cust = await db.execute(old_cust_stmt)
    await db.commit()

    await seed_database(db)
    uae_counts = await seed_demo_uae_records(db)

    now_dt = datetime.now(UTC)
    tracker_refresh = {
        "CNT-R23-ONTIME-01": (now_dt - timedelta(days=3), now_dt + timedelta(days=4), "active"),
        "CNT-R23-DUETODAY-02": (now_dt - timedelta(days=4), now_dt + timedelta(hours=2), "active"),
        "CNT-R23-OVERDUE1H-03": (now_dt - timedelta(days=5), now_dt - timedelta(hours=3), "overdue"),
        "CNT-R23-OVERDUE24H-04": (now_dt - timedelta(days=6), now_dt - timedelta(hours=36), "overdue"),
        "CNT-R23-RETURNED-05": (now_dt - timedelta(days=5), now_dt - timedelta(days=1), "completed"),
    }
    seeded_cnts = (
        await db.scalars(select(RentalContract).where(RentalContract.contract_number.in_(list(tracker_refresh.keys()))))
    ).all()
    seeded_ids = [c.id for c in seeded_cnts]
    if seeded_ids:
        await db.execute(delete(OverdueAlertEvent).where(OverdueAlertEvent.contract_id.in_(seeded_ids)))
    for cnt in seeded_cnts:
        p_dt, d_dt, target_st = tracker_refresh[cnt.contract_number]
        cnt.pickup_datetime = p_dt
        cnt.start_date = p_dt.date()
        cnt.due_return_datetime = d_dt
        cnt.end_date = d_dt.date()
        cnt.status = target_st
        cnt.actual_returned_at = (now_dt - timedelta(days=1)) if target_st == "completed" else None
    await run_overdue_scan(db, now=now_dt, actor_email="system:demo_reset")
    await db.commit()

    await record_audit_event(
        db,
        action="admin:demo_reset",
        resource_type="portal",
        actor_email="system:demo_reset",
        status="success",
        after_state={
            "cutoff": cutoff.isoformat(),
            "deleted_enquiries": res_enq.rowcount or 0,
            "deleted_events": deleted_events,
            "deleted_chat_messages": res_chat.rowcount or 0,
            "deleted_garage_vehicles": res_garage.rowcount or 0,
            "deleted_portal_customers": res_cust.rowcount or 0,
        },
    )
    await db.commit()

    return {
        "status": "reset_complete",
        "cutoff": cutoff.isoformat(),
        "deleted": {
            "enquiries": res_enq.rowcount or 0,
            "enquiry_events": deleted_events,
            "chat_messages": res_chat.rowcount or 0,
            "garage_vehicles": res_garage.rowcount or 0,
            "portal_customers": res_cust.rowcount or 0,
        },
        "reseeded": uae_counts,
    }
