from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.platform_r16 import ApprovalPolicy, BackgroundJobRun, TenantConfiguration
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
