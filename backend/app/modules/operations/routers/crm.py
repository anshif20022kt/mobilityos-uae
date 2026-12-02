from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.operations import (
    CrmCustomer,
    CrmInteraction,
    CrmOpportunity,
    FinanceInvoice,
    RentalContract,
)
from app.modules.operations.helpers import (
    apply_branch_scope,
    resolve_target_branch_id,
    validate_scoped_fk,
)
from app.modules.operations.schemas import (
    CrmCustomerCreate,
    CrmCustomerRead,
    CrmInteractionCreate,
    CrmInteractionRead,
    CrmOpportunityCreate,
    CrmOpportunityRead,
    CrmOpportunityUpdate,
)
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/crm", tags=["CRM & Customer Intelligence"])


@router.get("/summary", summary="CRM KPIs & pipeline summary")
async def crm_summary(
    ctx: TenantContext = Depends(require_permission("crm:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    customers = (await db.scalars(apply_branch_scope(select(CrmCustomer), CrmCustomer, ctx))).all()
    opps = (await db.scalars(apply_branch_scope(select(CrmOpportunity), CrmOpportunity, ctx))).all()
    won_opps = [o for o in opps if o.stage == "won"]
    pipeline_val = sum(float(o.estimated_value_aed) for o in opps if o.stage not in ("won", "lost"))
    conversion_pct = round((len(won_opps) / len(opps) * 100.0), 1) if opps else 0.0
    avg_churn = round(sum(float(c.churn_risk_score) for c in customers) / len(customers), 1) if customers else 0.0
    return {
        "total_customers": len(customers),
        "corporate_customers": sum(1 for c in customers if c.customer_type == "corporate"),
        "open_opportunities": sum(1 for o in opps if o.stage not in ("won", "lost")),
        "pipeline_value_aed": round(pipeline_val, 2),
        "conversion_rate_pct": conversion_pct,
        "total_ltv_aed": round(sum(float(c.lifetime_value_aed) for c in customers), 2),
        "avg_churn_risk_score": avg_churn,
        "whatsapp_adapter_mode": "sandbox_ready",
    }


@router.get("/customers", response_model=list[CrmCustomerRead])
async def list_customers(
    ctx: TenantContext = Depends(require_permission("crm:read")),
    db: AsyncSession = Depends(get_db),
) -> list[CrmCustomerRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(CrmCustomer), CrmCustomer, ctx).order_by(desc(CrmCustomer.created_at))
        )
    ).all()
    return [CrmCustomerRead.model_validate(r) for r in rows]


@router.post("/customers", response_model=CrmCustomerRead, status_code=status.HTTP_201_CREATED)
async def create_customer(
    payload: CrmCustomerCreate,
    ctx: TenantContext = Depends(require_permission("crm:write")),
    db: AsyncSession = Depends(get_db),
) -> CrmCustomerRead:
    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id)
    cust = CrmCustomer(
        company_id=ctx.company.id,
        branch_id=branch_id,
        **payload.model_dump(exclude={"branch_id"}),
    )
    db.add(cust)
    await db.flush()
    await record_audit_event(
        db,
        action="crm:customer_created",
        resource_type="crm_customer",
        resource_id=cust.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"name": cust.name, "type": cust.customer_type},
    )
    await db.commit()
    await db.refresh(cust)
    return CrmCustomerRead.model_validate(cust)


@router.get("/customers/{customer_id}/360", summary="Customer 360-degree view")
async def customer_360(
    customer_id: UUID,
    ctx: TenantContext = Depends(require_permission("crm:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    cust = await db.scalar(
        apply_branch_scope(select(CrmCustomer).where(CrmCustomer.id == customer_id), CrmCustomer, ctx)
    )
    if cust is None:
        raise AppError(code="CUSTOMER_NOT_FOUND", message="Customer not found in active scope.", status_code=404)

    opps = (
        await db.scalars(
            apply_branch_scope(
                select(CrmOpportunity).where(CrmOpportunity.customer_id == cust.id),
                CrmOpportunity,
                ctx,
            )
        )
    ).all()
    interactions = (
        await db.scalars(
            apply_branch_scope(
                select(CrmInteraction).where(CrmInteraction.customer_id == cust.id),
                CrmInteraction,
                ctx,
            ).order_by(desc(CrmInteraction.created_at))
        )
    ).all()
    contracts = (
        await db.scalars(
            apply_branch_scope(
                select(RentalContract).where(RentalContract.customer_id == cust.id),
                RentalContract,
                ctx,
            )
        )
    ).all()
    invoices = (
        await db.scalars(
            apply_branch_scope(
                select(FinanceInvoice).where(FinanceInvoice.customer_id == cust.id),
                FinanceInvoice,
                ctx,
            )
        )
    ).all()

    return {
        "customer": CrmCustomerRead.model_validate(cust),
        "opportunities": [CrmOpportunityRead.model_validate(o) for o in opps],
        "interactions": [CrmInteractionRead.model_validate(i) for i in interactions],
        "contracts_count": len(contracts),
        "invoices_total_aed": round(sum(float(inv.total_aed) for inv in invoices), 2),
        "outstanding_aed": round(sum(float(inv.total_aed - inv.paid_aed) for inv in invoices), 2),
    }


@router.get("/opportunities", response_model=list[CrmOpportunityRead])
async def list_opportunities(
    ctx: TenantContext = Depends(require_permission("crm:read")),
    db: AsyncSession = Depends(get_db),
) -> list[CrmOpportunityRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(CrmOpportunity), CrmOpportunity, ctx).order_by(desc(CrmOpportunity.created_at))
        )
    ).all()
    return [CrmOpportunityRead.model_validate(r) for r in rows]


@router.post("/opportunities", response_model=CrmOpportunityRead, status_code=status.HTTP_201_CREATED)
async def create_opportunity(
    payload: CrmOpportunityCreate,
    ctx: TenantContext = Depends(require_permission("crm:write")),
    db: AsyncSession = Depends(get_db),
) -> CrmOpportunityRead:
    cust = await db.scalar(
        apply_branch_scope(select(CrmCustomer).where(CrmCustomer.id == payload.customer_id), CrmCustomer, ctx)
    )
    if cust is None:
        raise AppError(code="CUSTOMER_NOT_FOUND", message="Customer not found in active scope.", status_code=404)

    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id or cust.branch_id)
    opp = CrmOpportunity(
        company_id=ctx.company.id,
        branch_id=branch_id,
        assigned_user_id=ctx.user.id,
        **payload.model_dump(exclude={"branch_id"}),
    )
    db.add(opp)
    await db.flush()
    await record_audit_event(
        db,
        action="crm:opportunity_created",
        resource_type="crm_opportunity",
        resource_id=opp.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"title": opp.title, "stage": opp.stage, "value_aed": str(opp.estimated_value_aed)},
    )
    await db.commit()
    await db.refresh(opp)
    return CrmOpportunityRead.model_validate(opp)


@router.patch("/opportunities/{opp_id}", response_model=CrmOpportunityRead)
async def update_opportunity(
    opp_id: UUID,
    payload: CrmOpportunityUpdate,
    ctx: TenantContext = Depends(require_permission("crm:write")),
    db: AsyncSession = Depends(get_db),
) -> CrmOpportunityRead:
    opp = await db.scalar(
        apply_branch_scope(select(CrmOpportunity).where(CrmOpportunity.id == opp_id), CrmOpportunity, ctx)
    )
    if opp is None:
        raise AppError(code="OPPORTUNITY_NOT_FOUND", message="Opportunity not found.", status_code=404)

    before_stage = opp.stage
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(opp, k, v)
    if opp.stage == "won" and not opp.quotation_ref:
        opp.quotation_ref = f"QT-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M')}"

    await record_audit_event(
        db,
        action="crm:opportunity_updated",
        resource_type="crm_opportunity",
        resource_id=opp.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=opp.branch_id,
        before_state={"stage": before_stage},
        after_state={"stage": opp.stage},
    )
    await db.commit()
    await db.refresh(opp)
    return CrmOpportunityRead.model_validate(opp)


@router.post("/interactions", response_model=CrmInteractionRead, status_code=status.HTTP_201_CREATED)
async def create_interaction(
    payload: CrmInteractionCreate,
    ctx: TenantContext = Depends(require_permission("crm:write")),
    db: AsyncSession = Depends(get_db),
) -> CrmInteractionRead:
    cust = await db.scalar(
        apply_branch_scope(select(CrmCustomer).where(CrmCustomer.id == payload.customer_id), CrmCustomer, ctx)
    )
    if cust is None:
        raise AppError(code="CUSTOMER_NOT_FOUND", message="Customer not found in active scope.", status_code=404)
    await validate_scoped_fk(
        db,
        CrmOpportunity,
        payload.opportunity_id,
        ctx,
        error_code="OPPORTUNITY_NOT_FOUND",
        error_message="Opportunity not found in active scope.",
    )

    inter = CrmInteraction(
        company_id=ctx.company.id,
        branch_id=cust.branch_id,
        customer_id=cust.id,
        opportunity_id=payload.opportunity_id,
        channel=payload.channel,
        summary=payload.summary,
        created_by_id=ctx.user.id,
    )
    db.add(inter)
    await db.commit()
    await db.refresh(inter)
    return CrmInteractionRead.model_validate(inter)
