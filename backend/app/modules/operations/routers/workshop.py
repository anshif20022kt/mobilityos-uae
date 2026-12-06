from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.operations import FleetVehicle, WorkshopJobCard
from app.modules.operations.helpers import apply_branch_scope
from app.modules.operations.schemas import WorkshopJobCreate, WorkshopJobRead, WorkshopJobUpdate
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/workshop", tags=["Workshop & Service"])


@router.get("/summary", summary="Workshop jobs, profitability & QA summary")
async def workshop_summary(
    ctx: TenantContext = Depends(require_permission("workshop:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    jobs = (await db.scalars(apply_branch_scope(select(WorkshopJobCard), WorkshopJobCard, ctx))).all()
    return {
        "total_jobs": len(jobs),
        "in_progress": sum(1 for j in jobs if j.status == "in_progress"),
        "awaiting_qa": sum(1 for j in jobs if j.status == "qa_inspection"),
        "completed": sum(1 for j in jobs if j.status in ("completed", "invoiced")),
        "total_labor_aed": round(sum(float(j.labor_cost_aed) for j in jobs), 2),
        "total_parts_aed": round(sum(float(j.parts_cost_aed) for j in jobs), 2),
        "total_cost_aed": round(sum(float(j.total_cost_aed) for j in jobs), 2),
        "warranty_claims": sum(1 for j in jobs if j.warranty_claim),
    }


@router.get("/jobs", response_model=list[WorkshopJobRead])
async def list_jobs(
    ctx: TenantContext = Depends(require_permission("workshop:read")),
    db: AsyncSession = Depends(get_db),
) -> list[WorkshopJobRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(WorkshopJobCard), WorkshopJobCard, ctx).order_by(desc(WorkshopJobCard.created_at))
        )
    ).all()
    return [WorkshopJobRead.model_validate(r) for r in rows]


@router.post("/jobs", response_model=WorkshopJobRead, status_code=status.HTTP_201_CREATED)
async def create_job(
    payload: WorkshopJobCreate,
    ctx: TenantContext = Depends(require_permission("workshop:write")),
    db: AsyncSession = Depends(get_db),
) -> WorkshopJobRead:
    veh = await db.scalar(
        apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == payload.vehicle_id), FleetVehicle, ctx)
    )
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found in active scope.", status_code=404)

    total_cost = payload.labor_cost_aed + payload.parts_cost_aed
    job = WorkshopJobCard(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        job_number=f"JC-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        vehicle_id=veh.id,
        technician_name=payload.technician_name,
        appointment_date=payload.appointment_date,
        issue_description=payload.issue_description,
        status="in_progress",
        labor_hours=payload.labor_hours,
        labor_cost_aed=payload.labor_cost_aed,
        parts_cost_aed=payload.parts_cost_aed,
        total_cost_aed=total_cost,
        warranty_claim=payload.warranty_claim,
    )
    veh.status = "maintenance"
    veh.maintenance_expense_aed += total_cost
    db.add(job)
    await db.flush()

    await record_audit_event(
        db,
        action="workshop:job_created",
        resource_type="workshop_job_card",
        resource_id=job.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        after_state={"job_number": job.job_number, "plate": veh.plate_number, "cost_aed": str(total_cost)},
    )
    await db.commit()
    await db.refresh(job)
    return WorkshopJobRead.model_validate(job)


@router.patch("/jobs/{job_id}", response_model=WorkshopJobRead)
async def update_job(
    job_id: UUID,
    payload: WorkshopJobUpdate,
    ctx: TenantContext = Depends(require_permission("workshop:write")),
    db: AsyncSession = Depends(get_db),
) -> WorkshopJobRead:
    job = await db.scalar(
        apply_branch_scope(select(WorkshopJobCard).where(WorkshopJobCard.id == job_id), WorkshopJobCard, ctx)
    )
    if job is None:
        raise AppError(code="JOB_NOT_FOUND", message="Job card not found.", status_code=404)

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(job, k, v)
    job.total_cost_aed = job.labor_cost_aed + job.parts_cost_aed

    if job.status in ("completed", "invoiced") and job.qa_passed and job.vehicle_id is not None:
        veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == job.vehicle_id))
        if veh and veh.status == "maintenance":
            veh.status = "available"

    await record_audit_event(
        db,
        action="workshop:job_updated",
        resource_type="workshop_job_card",
        resource_id=job.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=job.branch_id,
        after_state={"status": job.status, "qa_passed": job.qa_passed},
    )
    await db.commit()
    await db.refresh(job)
    return WorkshopJobRead.model_validate(job)
