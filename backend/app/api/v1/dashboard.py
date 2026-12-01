from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.audit import AuditLog
from app.models.identity import UserCompanyRole
from app.models.organization import Branch, Company, Department
from app.schemas.dashboard import (
    DashboardSummaryResponse,
    EmiratePresenceItem,
    PlatformModuleStatus,
    RecentAuditSummary,
)

router = APIRouter(prefix="/dashboard", tags=["Executive Command Centre"])

PLATFORM_MODULES: list[tuple[str, str, str, str, str]] = [
    ("executive", "Executive Command Centre", "R1", "active", "Group & Emirate KPI overview and operational posture"),
    ("crm", "CRM & Customer Intelligence", "R2", "planned", "Corporate accounts, fleet tenders, and sales pipeline"),
    ("fleet", "Fleet & Asset Management", "R2", "planned", "Vehicle registry, Mulkiya/Salik tracking, and utilization"),
    ("rentals", "Rental & Contract Management", "R2", "planned", "Daily/monthly rentals and corporate lease contracts"),
    ("finance", "Finance & Accounting (Odoo ERP)", "R2", "planned", "Odoo GL/AR/AP integration, AED invoicing, UAE VAT"),
    ("maintenance", "Maintenance & Workshop", "R3", "planned", "Job cards, preventive service schedules, and bay utilization"),
    ("procurement", "Procurement & Suppliers", "R3", "planned", "Spare parts vendors, PO approvals, and stock control"),
    ("hr", "HR & Workforce Management", "R1", "active", "Department cost centers, employee roles, and branch scopes"),
    ("documents", "Intelligent Document Processing", "R4", "planned", "OCR ingestion for Emirates ID, trade licences, and invoices"),
    ("automation", "Workflow Automation Centre", "R3", "planned", "n8n orchestrations, webhook triggers, and escalations"),
    ("ai_agents", "AI BI & Operations Agents", "R4", "planned", "LangGraph agents with human-in-the-loop approvals"),
    ("admin", "Admin, Security & Audit", "R1", "active", "Multi-company isolation, RBAC, and compliance audit logs"),
]


@router.get("/summary", response_model=DashboardSummaryResponse, summary="Executive Command Centre summary")
async def get_dashboard_summary(
    ctx: TenantContext = Depends(require_permission("dashboard:read")),
    db: AsyncSession = Depends(get_db),
) -> DashboardSummaryResponse:
    total_companies = await db.scalar(select(func.count()).select_from(Company).where(Company.is_active.is_(True))) or 0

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

    active_users = (
        await db.scalar(
            select(func.count())
            .select_from(UserCompanyRole)
            .where(
                UserCompanyRole.company_id == ctx.company.id,
                UserCompanyRole.is_active.is_(True),
            )
        )
        or 0
    )

    since_24h = datetime.now(timezone.utc) - timedelta(hours=24)
    denied_24h = (
        await db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(
                AuditLog.company_id == ctx.company.id,
                AuditLog.status == "denied",
                AuditLog.created_at >= since_24h,
            )
        )
        or 0
    )

    total_audit = (
        await db.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(AuditLog.company_id == ctx.company.id)
        )
        or 0
    )

    recent_logs = (
        await db.scalars(
            select(AuditLog)
            .where(AuditLog.company_id == ctx.company.id)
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
        emirate_distribution=emirate_distribution,
        modules=[
            PlatformModuleStatus(
                code=code, name=name, release=release, status=mod_status, description=desc_text
            )
            for code, name, release, mod_status, desc_text in PLATFORM_MODULES
        ],
        recent_audit_events=[RecentAuditSummary.model_validate(log) for log in recent_logs],
    )
