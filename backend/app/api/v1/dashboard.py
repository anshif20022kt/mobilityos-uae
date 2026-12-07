from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import (
    TenantContext,
    apply_audit_scope,
    get_scoped_company_user_ids,
    require_permission,
)
from app.db.session import get_db
from app.models.audit import AuditLog
from app.models.identity import UserCompanyRole
from app.models.operations import FleetVehicle, RentalContract, WorkshopJobCard
from app.models.organization import Branch, Company, Department
from app.models.portal import PortalEnquiry
from app.modules.operations.availability import (
    evaluate_vehicle_availability,
    group_by_vehicle_id,
)
from app.modules.operations.helpers import apply_branch_scope
from app.modules.operations.overdue_service import run_overdue_scan
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    EmiratePresenceItem,
    PlatformModuleStatus,
    RecentAuditSummary,
)

router = APIRouter(prefix="/dashboard", tags=["Executive Command Centre"])

PLATFORM_MODULES: list[tuple[str, str, str, str, str]] = [
    ("executive", "Executive Command Centre", "R1", "active", "Group & Emirate KPI overview and operational posture"),
    ("crm", "CRM & Customer Intelligence", "R1.2", "active", "Corporate 360 profiles, pipeline, churn scoring & WhatsApp adapter"),
    ("fleet", "Fleet & Asset Management", "R1.2", "active", "Vehicle registry, Mulkiya/Salik tracking, transfers & telemetry"),
    ("rentals", "Rental & Contract Management", "R1.2", "active", "Reservations, contracts, extensions, returns & AED/VAT billing"),
    ("finance", "Finance & Accounting (Odoo ERP)", "R1.2", "active", "AR/AP, payments, bank reconciliation, UAE 5% VAT & Odoo connector"),
    ("maintenance", "Maintenance & Workshop", "R1.2", "active", "Job cards, technician costing, warranty & QA signoff"),
    ("procurement", "Procurement & Suppliers", "R1.2", "active", "Supplier onboarding, PO approvals, GRN & three-way matching"),
    ("hr", "HR & UAE Compliance", "R1.3", "active", "Employees, shifts, leave, EOSB, Emiratisation & WPS SIF prep"),
    ("documents", "Intelligent Document Processing", "R1.4", "active", "Arabic/English OCR extraction, mismatch flagging & verification"),
    ("automation", "Workflow Automation Centre", "R1.4", "active", "n8n signed webhooks, retries, DLQ & human approval queues"),
    ("ai_agents", "AI BI & Operations Agents", "R1.5", "active", "6 LangGraph agents, RAG citations, Scikit-learn ML & SAP/Odoo Hub"),
    ("admin", "Admin, Security & Audit", "R1", "active", "Multi-company isolation, RBAC, and compliance audit logs"),
]


@router.get("/summary", response_model=DashboardSummaryResponse, summary="Executive Command Centre summary")
async def get_dashboard_summary(
    ctx: TenantContext = Depends(require_permission("dashboard:read")),
    db: AsyncSession = Depends(get_db),
) -> DashboardSummaryResponse:
    if ctx.user.is_superadmin:
        total_companies = (
            await db.scalar(select(func.count()).select_from(Company).where(Company.is_active.is_(True)))
            or 0
        )
    else:
        total_companies = (
            await db.scalar(
                select(func.count(func.distinct(UserCompanyRole.company_id)))
                .select_from(UserCompanyRole)
                .join(Company, Company.id == UserCompanyRole.company_id)
                .where(
                    UserCompanyRole.user_id == ctx.user.id,
                    UserCompanyRole.is_active.is_(True),
                    Company.is_active.is_(True),
                )
            )
            or 0
        )

    all_company_branches = (
        await db.scalars(
            select(Branch)
            .where(Branch.company_id == ctx.company.id, Branch.is_active.is_(True))
            .order_by(Branch.code)
        )
    ).all()

    visible_branches = [
        b
        for b in all_company_branches
        if (ctx.active_branch and b.id == ctx.active_branch.id)
        or (ctx.active_branch is None and b.id in ctx.allowed_branch_ids)
    ]

    dept_stmt = select(Department).where(
        Department.company_id == ctx.company.id, Department.is_active.is_(True)
    )
    if ctx.active_branch is not None:
        dept_stmt = dept_stmt.where(
            (Department.branch_id == ctx.active_branch.id) | (Department.branch_id.is_(None))
        )
    elif not ctx.scope_all_branches:
        dept_stmt = dept_stmt.where(
            (Department.branch_id.in_(ctx.allowed_branch_ids)) | (Department.branch_id.is_(None))
        )
    departments = (await db.scalars(dept_stmt)).all()

    active_users = len(await get_scoped_company_user_ids(db, ctx))

    since_24h = datetime.now(UTC) - timedelta(hours=24)
    denied_24h = (
        await db.scalar(
            apply_audit_scope(
                select(func.count())
                .select_from(AuditLog)
                .where(AuditLog.status == "denied", AuditLog.created_at >= since_24h),
                ctx,
            )
        )
        or 0
    )

    total_audit = (
        await db.scalar(
            apply_audit_scope(select(func.count()).select_from(AuditLog), ctx)
        )
        or 0
    )

    recent_logs = (
        await db.scalars(
            apply_audit_scope(select(AuditLog), ctx)
            .order_by(desc(AuditLog.created_at))
            .limit(8)
        )
    ).all()

    emirate_buckets: dict[str, dict] = {}
    branch_to_emirate = {b.id: b.emirate for b in visible_branches}
    for b in visible_branches:
        bucket = emirate_buckets.setdefault(
            b.emirate, {"branch_count": 0, "department_count": 0, "branch_codes": []}
        )
        bucket["branch_count"] += 1
        bucket["branch_codes"].append(b.code)

    for d in departments:
        emirate = branch_to_emirate.get(d.branch_id, ctx.company.emirate) if d.branch_id else ctx.company.emirate
        if emirate in emirate_buckets:
            emirate_buckets[emirate]["department_count"] += 1

    emirate_distribution = [
        EmiratePresenceItem(
            emirate=emirate,
            branch_count=data["branch_count"],
            department_count=data["department_count"],
            branch_codes=data["branch_codes"],
        )
        for emirate, data in emirate_buckets.items()
    ]

    today = date.today()
    tomorrow = today + timedelta(days=1)
    scoped_vehicles = (
        await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))
    ).all()
    await run_overdue_scan(
        db,
        company_id=ctx.company.id,
        branch_id=ctx.active_branch.id if ctx.active_branch else None,
        actor_email=ctx.user.email,
    )
    await db.commit()

    scoped_contracts = (
        await db.scalars(apply_branch_scope(select(RentalContract), RentalContract, ctx))
    ).all()
    overdue_returns_count = sum(
        1
        for c in scoped_contracts
        if c.status == "overdue" or (c.status == "active" and c.end_date < today)
    )
    scoped_jobs = (
        await db.scalars(apply_branch_scope(select(WorkshopJobCard), WorkshopJobCard, ctx))
    ).all()
    contracts_by_veh = group_by_vehicle_id(scoped_contracts)
    jobs_by_veh = group_by_vehicle_id(scoped_jobs)
    available_now = sum(
        1
        for v in scoped_vehicles
        if evaluate_vehicle_availability(
            v,
            contracts=contracts_by_veh.get(v.id, []),
            workshop_jobs=jobs_by_veh.get(v.id, []),
            check_start=today,
            check_end=tomorrow,
        )[0]
        == "available"
    )

    scoped_enquiries = (
        await db.scalars(apply_branch_scope(select(PortalEnquiry), PortalEnquiry, ctx))
    ).all()
    open_enquiries_count = sum(
        1 for e in scoped_enquiries if e.status in ("submitted", "under_review")
    )
    response_hours = [
        max(0.0, (e.decided_at - e.created_at).total_seconds() / 3600.0)
        for e in scoped_enquiries
        if e.decided_at is not None
    ]
    avg_response_hours = (
        round(sum(response_hours) / len(response_hours), 1) if response_hours else None
    )

    return DashboardSummaryResponse(
        company_id=ctx.company.id,
        company_code=ctx.company.code,
        company_name=ctx.company.name,
        trade_license_no=ctx.company.trade_license_no,
        trn=ctx.company.trn,
        currency=ctx.company.currency,
        vat_rate=float(ctx.company.vat_rate),
        active_branch_scope_name=(
            f"{ctx.active_branch.name} ({ctx.active_branch.code})"
            if ctx.active_branch
            else ("All Company Branches" if ctx.scope_all_branches else f"{len(visible_branches)} Assigned Branch(es)")
        ),
        total_companies_in_group=total_companies,
        total_branches=len(all_company_branches),
        accessible_branches=len(visible_branches),
        total_departments=len(departments),
        active_users=active_users,
        security_denied_events_24h=denied_24h,
        total_audit_events=total_audit,
        available_vehicles_now=available_now,
        total_vehicles_in_scope=len(scoped_vehicles),
        open_enquiries_count=open_enquiries_count,
        overdue_returns_count=overdue_returns_count,
        avg_enquiry_response_hours=avg_response_hours,
        emirate_distribution=emirate_distribution,
        modules=[
            PlatformModuleStatus(
                code=code, name=name, release=release, status=mod_status, description=desc_text
            )
            for code, name, release, mod_status, desc_text in PLATFORM_MODULES
        ],
        recent_audit_events=[RecentAuditSummary.model_validate(log) for log in recent_logs],
    )
