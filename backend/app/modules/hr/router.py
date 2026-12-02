import re
from datetime import date, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.hr import HrAttendanceLog, HrEmployee, HrLeaveRequest, HrPayrollRun
from app.modules.operations.helpers import (
    apply_branch_scope,
    apply_optional_branch_scope,
    resolve_target_branch_id,
)
from app.services.audit_service import record_audit_event
from app.services.pdf_export import generate_enterprise_pdf

router = APIRouter(prefix="/hr", tags=["HR & UAE Compliance"])


class EmployeeCreate(BaseModel):
    branch_id: UUID | None = None
    employee_code: str = Field(min_length=3, max_length=32)
    full_name: str = Field(min_length=2, max_length=160)
    nationality: str = Field(min_length=2, max_length=64)
    is_emirati: bool = False
    job_title: str = Field(min_length=2, max_length=120)
    contract_type: str = "limited"
    contract_start: date
    contract_end: date | None = None
    basic_salary_aed: Decimal = Field(gt=0)
    allowances_aed: Decimal = Decimal("0.00")
    emirates_id_no: str = Field(min_length=10, max_length=32)
    emirates_id_expiry: date
    visa_no: str | None = None
    visa_expiry: date | None = None
    bank_iban: str | None = None
    wps_routing_code: str | None = None

    @field_validator("emirates_id_no")
    @classmethod
    def check_emirates_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not re.match(r"^784-\d{4}-\d{7}-\d$", cleaned):
            raise ValueError("Emirates ID must match UAE format 784-YYYY-NNNNNNN-C.")
        return cleaned


class EmployeeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    employee_code: str
    full_name: str
    nationality: str
    is_emirati: bool
    job_title: str
    contract_type: str
    contract_start: date
    contract_end: date | None
    basic_salary_aed: Decimal
    allowances_aed: Decimal
    emirates_id_no: str
    emirates_id_expiry: date
    visa_no: str | None
    visa_expiry: date | None
    labour_card_no: str | None
    labour_card_expiry: date | None
    bank_iban: str | None
    wps_routing_code: str | None
    status: str


class AttendanceCreate(BaseModel):
    employee_id: UUID
    work_date: date
    shift_name: str = "Standard UAE (08:30-17:30)"
    hours_worked: Decimal = Decimal("8.00")
    status: str = "present"


class LeaveCreate(BaseModel):
    employee_id: UUID
    leave_type: str
    start_date: date
    end_date: date
    reason: str | None = None


class PayrollPrepareRequest(BaseModel):
    period_month: str = Field(pattern=r"^\d{4}-\d{2}$")


@router.get("/summary", summary="HR, Emiratisation, WPS & UAE compliance summary")
async def hr_summary(
    ctx: TenantContext = Depends(require_permission("hr:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    employees = (await db.scalars(apply_branch_scope(select(HrEmployee), HrEmployee, ctx))).all()
    leaves = (await db.scalars(apply_branch_scope(select(HrLeaveRequest), HrLeaveRequest, ctx))).all()
    today = date.today()
    horizon_45 = today + timedelta(days=45)

    emirati_count = sum(1 for e in employees if e.is_emirati)
    emiratisation_pct = round((emirati_count / len(employees) * 100.0), 1) if employees else 0.0

    expiring_compliance = [
        {
            "employee_code": e.employee_code,
            "full_name": e.full_name,
            "emirates_id_expiry": e.emirates_id_expiry.isoformat(),
            "visa_expiry": e.visa_expiry.isoformat() if e.visa_expiry else None,
        }
        for e in employees
        if e.emirates_id_expiry <= horizon_45 or (e.visa_expiry is not None and e.visa_expiry <= horizon_45)
    ]

    monthly_payroll_aed = sum(float(e.basic_salary_aed + e.allowances_aed) for e in employees if e.status == "active")
    return {
        "total_employees": len(employees),
        "emirati_nationals": emirati_count,
        "emiratisation_pct": emiratisation_pct,
        "monthly_gross_payroll_aed": round(monthly_payroll_aed, 2),
        "pending_leave_requests": sum(1 for leave in leaves if leave.status == "pending"),
        "expiring_documents_45d": expiring_compliance,
        "compliance_disclaimer": "UAE Labour Law EOSB, Emiratisation & MoHRE WPS SIF preparations are configurable decision-support tools requiring HR/Finance review prior to official portal submission.",
    }


@router.get("/employees", response_model=list[EmployeeRead])
async def list_employees(
    ctx: TenantContext = Depends(require_permission("hr:read")),
    db: AsyncSession = Depends(get_db),
) -> list[EmployeeRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(HrEmployee), HrEmployee, ctx).order_by(HrEmployee.employee_code)
        )
    ).all()
    return [EmployeeRead.model_validate(r) for r in rows]


@router.post("/employees", response_model=EmployeeRead, status_code=status.HTTP_201_CREATED)
async def create_employee(
    payload: EmployeeCreate,
    ctx: TenantContext = Depends(require_permission("hr:write")),
    db: AsyncSession = Depends(get_db),
) -> EmployeeRead:
    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id)
    existing = await db.scalar(select(HrEmployee).where(HrEmployee.employee_code == payload.employee_code))
    if existing:
        raise AppError(code="EMPLOYEE_CODE_EXISTS", message="Employee code already exists.", status_code=409)

    emp = HrEmployee(
        company_id=ctx.company.id,
        branch_id=branch_id,
        labour_card_no=f"LC-{payload.employee_code}",
        labour_card_expiry=payload.visa_expiry,
        **payload.model_dump(exclude={"branch_id"}),
    )
    db.add(emp)
    await db.flush()
    await record_audit_event(
        db,
        action="hr:employee_onboarded",
        resource_type="hr_employee",
        resource_id=emp.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"employee_code": emp.employee_code, "is_emirati": emp.is_emirati},
    )
    await db.commit()
    await db.refresh(emp)
    return EmployeeRead.model_validate(emp)


@router.get("/employees/{employee_id}/eosb", summary="Calculate UAE End-of-Service Benefit (Gratuity)")
async def calculate_eosb(
    employee_id: UUID,
    ctx: TenantContext = Depends(require_permission("hr:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    emp = await db.scalar(
        apply_branch_scope(select(HrEmployee).where(HrEmployee.id == employee_id), HrEmployee, ctx)
    )
    if emp is None:
        raise AppError(code="EMPLOYEE_NOT_FOUND", message="Employee not found.", status_code=404)

    days_served = max(0, (date.today() - emp.contract_start).days)
    years_served = days_served / 365.0
    basic = float(emp.basic_salary_aed)
    daily_basic = basic / 30.0

    if years_served < 1.0:
        gratuity = 0.0
    elif years_served <= 5.0:
        gratuity = years_served * 21.0 * daily_basic
    else:
        gratuity = (5.0 * 21.0 * daily_basic) + ((years_served - 5.0) * 30.0 * daily_basic)

    total_cap = (basic + float(emp.allowances_aed)) * 24.0
    capped_gratuity = min(gratuity, total_cap)

    return {
        "employee_code": emp.employee_code,
        "full_name": emp.full_name,
        "years_of_service": round(years_served, 2),
        "basic_salary_aed": basic,
        "estimated_gratuity_aed": round(capped_gratuity, 2),
        "rule_basis": "UAE Federal Decree-Law No. 33 (21 days/yr <=5y, 30 days/yr >5y, capped at 2 years total wage). Requires HR/Finance verification before settlement.",
    }


@router.get("/attendance")
async def list_attendance(
    ctx: TenantContext = Depends(require_permission("hr:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(HrAttendanceLog), HrAttendanceLog, ctx).order_by(desc(HrAttendanceLog.work_date))
        )
    ).all()
    return [
        {
            "id": str(r.id),
            "employee_id": str(r.employee_id),
            "work_date": r.work_date.isoformat(),
            "shift_name": r.shift_name,
            "hours_worked": float(r.hours_worked),
            "status": r.status,
        }
        for r in rows
    ]


@router.post("/attendance", status_code=status.HTTP_201_CREATED)
async def log_attendance(
    payload: AttendanceCreate,
    ctx: TenantContext = Depends(require_permission("hr:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    emp = await db.scalar(
        apply_branch_scope(select(HrEmployee).where(HrEmployee.id == payload.employee_id), HrEmployee, ctx)
    )
    if emp is None:
        raise AppError(code="EMPLOYEE_NOT_FOUND", message="Employee not found.", status_code=404)
    log = HrAttendanceLog(
        company_id=ctx.company.id,
        branch_id=emp.branch_id,
        employee_id=emp.id,
        work_date=payload.work_date,
        shift_name=payload.shift_name,
        hours_worked=payload.hours_worked,
        status=payload.status,
    )
    db.add(log)
    await db.commit()
    return {"id": str(log.id), "status": log.status}


@router.get("/leaves")
async def list_leaves(
    ctx: TenantContext = Depends(require_permission("hr:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(HrLeaveRequest), HrLeaveRequest, ctx).order_by(desc(HrLeaveRequest.created_at))
        )
    ).all()
    return [
        {
            "id": str(r.id),
            "employee_id": str(r.employee_id),
            "leave_type": r.leave_type,
            "start_date": r.start_date.isoformat(),
            "end_date": r.end_date.isoformat(),
            "days_count": r.days_count,
            "reason": r.reason,
            "status": r.status,
        }
        for r in rows
    ]


@router.post("/leaves", status_code=status.HTTP_201_CREATED)
async def create_leave(
    payload: LeaveCreate,
    ctx: TenantContext = Depends(require_permission("hr:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    emp = await db.scalar(
        apply_branch_scope(select(HrEmployee).where(HrEmployee.id == payload.employee_id), HrEmployee, ctx)
    )
    if emp is None:
        raise AppError(code="EMPLOYEE_NOT_FOUND", message="Employee not found.", status_code=404)
    days = max(1, (payload.end_date - payload.start_date).days + 1)
    lr = HrLeaveRequest(
        company_id=ctx.company.id,
        branch_id=emp.branch_id,
        employee_id=emp.id,
        leave_type=payload.leave_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        days_count=days,
        reason=payload.reason,
        status="pending",
    )
    db.add(lr)
    await db.commit()
    return {"id": str(lr.id), "status": lr.status, "days_count": days}


@router.post("/leaves/{leave_id}/decide")
async def decide_leave(
    leave_id: UUID,
    decision: str,
    ctx: TenantContext = Depends(require_permission("hr:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    lr = await db.scalar(
        apply_branch_scope(select(HrLeaveRequest).where(HrLeaveRequest.id == leave_id), HrLeaveRequest, ctx)
    )
    if lr is None:
        raise AppError(code="LEAVE_NOT_FOUND", message="Leave request not found.", status_code=404)
    if decision not in ("approved", "rejected"):
        raise AppError(code="INVALID_DECISION", message="Decision must be 'approved' or 'rejected'.", status_code=400)
    lr.status = decision
    lr.approved_by_id = ctx.user.id
    await record_audit_event(
        db,
        action=f"hr:leave_{decision}",
        resource_type="hr_leave_request",
        resource_id=lr.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=lr.branch_id,
    )
    await db.commit()
    return {"id": str(lr.id), "status": lr.status}


@router.get("/payroll-runs")
async def list_payroll_runs(
    ctx: TenantContext = Depends(require_permission("hr:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            apply_optional_branch_scope(
                select(HrPayrollRun),
                HrPayrollRun,
                ctx,
                allow_company_wide_null=False,
            ).order_by(desc(HrPayrollRun.created_at))
        )
    ).all()
    seen_keys: set[tuple[UUID | None, str]] = set()
    unique_rows: list[HrPayrollRun] = []
    for r in rows:
        key = (r.branch_id, r.period_month)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        unique_rows.append(r)

    return [
        {
            "id": str(r.id),
            "branch_id": str(r.branch_id) if r.branch_id else None,
            "period_month": r.period_month,
            "employee_count": r.employee_count,
            "total_gross_aed": float(r.total_gross_aed),
            "total_net_aed": float(r.total_net_aed),
            "emiratisation_pct": float(r.emiratisation_pct),
            "wps_validation_status": r.wps_validation_status,
            "wps_sif_preview": r.wps_sif_preview,
        }
        for r in unique_rows
    ]


@router.post("/payroll-runs/prepare", status_code=status.HTTP_201_CREATED, response_model=None)
async def prepare_wps_payroll(
    payload: PayrollPrepareRequest,
    ctx: TenantContext = Depends(require_permission("hr:write")),
    db: AsyncSession = Depends(get_db),
) -> dict | JSONResponse:
    target_branch_id = ctx.active_branch.id if ctx.active_branch else None
    branch_cond = (
        HrPayrollRun.branch_id.is_(None)
        if target_branch_id is None
        else HrPayrollRun.branch_id == target_branch_id
    )
    existing_run = await db.scalar(
        select(HrPayrollRun)
        .where(
            HrPayrollRun.company_id == ctx.company.id,
            branch_cond,
            HrPayrollRun.period_month == payload.period_month,
        )
        .order_by(desc(HrPayrollRun.created_at))
        .limit(1)
    )
    if existing_run is not None:
        return JSONResponse(
            status_code=status.HTTP_200_OK,
            content={
                "id": str(existing_run.id),
                "period_month": existing_run.period_month,
                "wps_validation_status": existing_run.wps_validation_status,
                "missing_iban_employees": [],
                "total_net_aed": float(existing_run.total_net_aed),
                "duplicate_prevented": True,
                "message": f"WPS payroll run already prepared for {payload.period_month} in this scope; returning existing run.",
            },
        )
    employees = (
        await db.scalars(
            apply_branch_scope(select(HrEmployee).where(HrEmployee.status == "active"), HrEmployee, ctx)
        )
    ).all()
    if not employees:
        raise AppError(code="NO_ACTIVE_EMPLOYEES", message="No active employees in scope.", status_code=400)

    total_gross = sum((e.basic_salary_aed + e.allowances_aed) for e in employees)
    emirati_cnt = sum(1 for e in employees if e.is_emirati)
    em_pct = Decimal(str(round(emirati_cnt / len(employees) * 100.0, 2)))

    sif_lines = []
    missing_iban = []
    for e in employees:
        if not e.bank_iban:
            missing_iban.append(e.employee_code)
        sif_lines.append(
            f"EDR,{e.employee_code},{e.wps_routing_code or '2026100'},{e.bank_iban or 'MISSING_IBAN'},{e.basic_salary_aed},{e.allowances_aed},0.00"
        )
    sif_lines.append(f"SCR,{ctx.company.trade_license_no},{datetime.now().strftime('%Y-%m-%d')},{len(employees)},{total_gross},AED")
    wps_status = "validation_warnings" if missing_iban else "ready_for_submission"

    run = HrPayrollRun(
        company_id=ctx.company.id,
        branch_id=ctx.active_branch.id if ctx.active_branch else None,
        period_month=payload.period_month,
        employee_count=len(employees),
        total_gross_aed=total_gross,
        total_deductions_aed=Decimal("0.00"),
        total_net_aed=total_gross,
        emiratisation_pct=em_pct,
        wps_validation_status=wps_status,
        wps_sif_preview="\n".join(sif_lines),
        created_by_id=ctx.user.id,
    )
    db.add(run)
    await db.flush()
    await record_audit_event(
        db,
        action="hr:wps_payroll_prepared",
        resource_type="hr_payroll_run",
        resource_id=run.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        after_state={"period": payload.period_month, "total_net_aed": str(total_gross), "status": wps_status},
    )
    await db.commit()
    return {
        "id": str(run.id),
        "period_month": run.period_month,
        "wps_validation_status": run.wps_validation_status,
        "missing_iban_employees": missing_iban,
        "total_net_aed": float(run.total_net_aed),
    }


@router.get("/payroll-runs/{run_id}/pdf", summary="Export WPS Payroll Preview & SIF Summary PDF")
async def export_payroll_pdf(
    run_id: UUID,
    ctx: TenantContext = Depends(require_permission("hr:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    run = await db.scalar(
        apply_optional_branch_scope(
            select(HrPayrollRun).where(HrPayrollRun.id == run_id),
            HrPayrollRun,
            ctx,
            allow_company_wide_null=False,
        )
    )
    if run is None:
        raise AppError(
            code="PAYROLL_RUN_NOT_FOUND",
            message="Payroll run not found in active company/branch scope.",
            status_code=404,
        )

    sif_lines = (run.wps_sif_preview or "").splitlines()
    pdf_bytes = generate_enterprise_pdf(
        title=f"UAE WPS PAYROLL SIF PREVIEW: {run.period_month}",
        subtitle=f"MoHRE Establishment Lic: {ctx.company.trade_license_no} | Status: {run.wps_validation_status}",
        company_name=ctx.company.name,
        metadata=[
            ("Payroll Period", run.period_month),
            ("WPS Status", run.wps_validation_status),
            ("Employees Paid", str(run.employee_count)),
            ("Emiratisation Rate", f"{float(run.emiratisation_pct):.2f}%"),
            ("Total Gross (AED)", f"AED {float(run.total_gross_aed):,.2f}"),
            ("Total Net (AED)", f"AED {float(run.total_net_aed):,.2f}"),
        ],
        lines=[
            "UAE WAGE PROTECTION SYSTEM (WPS) SIF RECORDS",
            "--------------------------------------------------------------------------------",
            *sif_lines,
        ],
        footer_note=f"CONFIDENTIAL WPS PAYROLL EXPORT | {ctx.company.code} {run.period_month}",
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="WPS-{ctx.company.code}-{run.period_month}.pdf"'},
    )
