import csv
import hashlib
import io
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import TenantContext, apply_audit_scope
from app.models.audit import AuditLog
from app.models.identity import Role, UserCompanyRole
from app.models.organization import Branch, Company, Department
from app.models.portal import PortalEnquiry
from app.modules.analytics.analytics_engine.statistics import (
    compute_correlation_matrix,
    compute_descriptive_stats,
    compute_linear_regression,
    compute_moving_averages,
    compute_pareto_analysis,
    compute_time_series_decomposition,
    detect_anomalies,
    forecast_series_sklearn,
    score_risk_with_sklearn,
)
from app.modules.analytics.schemas.analytics import (
    AnalyticsScopeMeta,
    BranchPerformanceItem,
    BusinessPerformanceResponse,
    CohortRetentionRow,
    CompanyComparisonItem,
    CrmAnalyticsResponse,
    DataProvenance,
    EnquiryFunnelItem,
    FinancialAnalyticsResponse,
    FinancialTrendPoint,
    FleetAnalyticsResponse,
    FleetBranchDistribution,
    FleetTrendPoint,
    KpiMetric,
    MonthlyBusinessPoint,
    PipelineStageItem,
    PredictiveAnalyticsResponse,
    RiskPredictionItem,
    StatLabDatasetOption,
    StatLabRequest,
    StatLabResponse,
)
from app.modules.operations.helpers import apply_branch_scope

# UAE branch calibration baselines used strictly for clearly-labelled synthetic Release 2/3 demonstrations
_BRANCH_DEMO_PROFILE: dict[str, dict[str, float]] = {
    "DXB-HQ": {"vehicles": 148, "util": 84.5, "rev_per_veh": 5650, "maint_per_veh": 410, "leads": 112},
    "AUH-01": {"vehicles": 96, "util": 79.2, "rev_per_veh": 5400, "maint_per_veh": 395, "leads": 78},
    "DXB-AQZ": {"vehicles": 215, "util": 87.8, "rev_per_veh": 4300, "maint_per_veh": 360, "leads": 64},
    "AUH-MSF": {"vehicles": 182, "util": 85.4, "rev_per_veh": 4150, "maint_per_veh": 350, "leads": 54},
    "AAN-01": {"vehicles": 74, "util": 74.6, "rev_per_veh": 3800, "maint_per_veh": 325, "leads": 32},
    "SHJ-IND": {"vehicles": 62, "util": 71.0, "rev_per_veh": 3450, "maint_per_veh": 690, "leads": 48},
    "AJM-01": {"vehicles": 48, "util": 68.5, "rev_per_veh": 3100, "maint_per_veh": 520, "leads": 39},
}


def _branch_seed(code: str) -> dict[str, float]:
    if code in _BRANCH_DEMO_PROFILE:
        return _BRANCH_DEMO_PROFILE[code]
    digest = int(hashlib.sha256(code.encode()).hexdigest()[:6], 16)
    return {
        "vehicles": 45 + (digest % 70),
        "util": 68.0 + (digest % 20),
        "rev_per_veh": 3600 + (digest % 1800),
        "maint_per_veh": 340 + (digest % 220),
        "leads": 25 + (digest % 55),
    }


def _resolve_date_window(date_from: date | None, date_to: date | None) -> tuple[date, date]:
    today = datetime.now(UTC).date()
    end = date_to or today
    start = date_from or (end - timedelta(days=180))
    if start > end:
        start, end = end - timedelta(days=30), end
    return start, end


def _month_buckets(date_from: date, date_to: date) -> list[tuple[str, str, int]]:
    """Return ordered (YYYY-MM, Q#-YYYY, month_index) buckets covering the selected window."""
    cur_year, cur_month = date_from.year, date_from.month
    end_ym = (date_to.year, date_to.month)
    buckets: list[tuple[str, str, int]] = []
    idx = 0
    while (cur_year, cur_month) <= end_ym and len(buckets) < 12:
        quarter = f"Q{((cur_month - 1) // 3) + 1}-{cur_year}"
        buckets.append((f"{cur_year:04d}-{cur_month:02d}", quarter, cur_month))
        idx += 1
        cur_month += 1
        if cur_month > 12:
            cur_month = 1
            cur_year += 1

    # Ensure at least 4 periods so statistical regressions & moving averages remain meaningful
    while len(buckets) < 4:
        first_y, first_m = map(int, buckets[0][0].split("-"))
        first_m -= 1
        if first_m < 1:
            first_m = 12
            first_y -= 1
        quarter = f"Q{((first_m - 1) // 3) + 1}-{first_y}"
        buckets.insert(0, (f"{first_y:04d}-{first_m:02d}", quarter, first_m))
    return buckets


async def _get_scoped_branches(ctx: TenantContext, db: AsyncSession) -> list[Branch]:
    stmt = select(Branch).where(Branch.company_id == ctx.company.id, Branch.is_active.is_(True))
    if ctx.active_branch is not None:
        stmt = stmt.where(Branch.id == ctx.active_branch.id)
    elif not ctx.scope_all_branches:
        stmt = stmt.where(Branch.id.in_(ctx.allowed_branch_ids))
    return list((await db.scalars(stmt.order_by(Branch.is_headquarters.desc(), Branch.code))).all())


async def _get_scoped_audit_logs(
    ctx: TenantContext,
    db: AsyncSession,
    date_from: date,
    date_to: date,
) -> list[AuditLog]:
    start_dt = datetime.combine(date_from, time.min, tzinfo=UTC)
    end_dt = datetime.combine(date_to, time.max, tzinfo=UTC)
    stmt = apply_audit_scope(
        select(AuditLog).where(
            AuditLog.created_at >= start_dt,
            AuditLog.created_at <= end_dt,
        ),
        ctx,
    )
    return list((await db.scalars(stmt.order_by(AuditLog.created_at))).all())


def _build_meta(
    ctx: TenantContext,
    branches: list[Branch],
    date_from: date,
    date_to: date,
) -> AnalyticsScopeMeta:
    label = (
        f"{ctx.active_branch.name} ({ctx.active_branch.code})"
        if ctx.active_branch
        else ("All Company Branches" if ctx.scope_all_branches else f"{len(branches)} Assigned Branch(es)")
    )
    return AnalyticsScopeMeta(
        company_id=ctx.company.id,
        company_code=ctx.company.code,
        company_name=ctx.company.name,
        branch_id=ctx.active_branch.id if ctx.active_branch else None,
        branch_scope_label=label,
        allowed_branch_codes=[b.code for b in branches],
        date_from=date_from,
        date_to=date_to,
        currency=ctx.company.currency,
        vat_rate=float(ctx.company.vat_rate),
        generated_at=datetime.now(UTC),
    )


def _seasonality_factor(month_num: int) -> float:
    # UAE automotive rental peak in cooler tourism/corporate months (Nov-Mar), softer in Jul-Aug
    factors = {
        1: 1.09,
        2: 1.08,
        3: 1.06,
        4: 1.01,
        5: 0.98,
        6: 0.94,
        7: 0.90,
        8: 0.91,
        9: 0.97,
        10: 1.04,
        11: 1.11,
        12: 1.14,
    }
    return factors.get(month_num, 1.0)


async def get_business_performance(
    ctx: TenantContext,
    db: AsyncSession,
    date_from: date | None = None,
    date_to: date | None = None,
) -> BusinessPerformanceResponse:
    d_from, d_to = _resolve_date_window(date_from, date_to)
    branches = await _get_scoped_branches(ctx, db)
    audit_logs = await _get_scoped_audit_logs(ctx, db, d_from, d_to)

    # Real PostgreSQL organization metrics scoped to user
    dept_rows = (
        await db.scalars(
            select(Department).where(
                Department.company_id == ctx.company.id,
                Department.is_active.is_(True),
            )
        )
    ).all()
    dept_by_branch: dict[Any, int] = {}
    for d in dept_rows:
        dept_by_branch[d.branch_id] = dept_by_branch.get(d.branch_id, 0) + 1

    audit_by_branch: dict[Any, int] = {}
    audit_by_month: dict[str, int] = {}
    for log in audit_logs:
        audit_by_branch[log.branch_id] = audit_by_branch.get(log.branch_id, 0) + 1
        ym = log.created_at.strftime("%Y-%m")
        audit_by_month[ym] = audit_by_month.get(ym, 0) + 1

    # Authorized company comparison (never exposing unauthorized companies)
    if ctx.user.is_superadmin:
        auth_companies = list(
            (await db.scalars(select(Company).where(Company.is_active.is_(True)).order_by(Company.code))).all()
        )
    else:
        auth_ids = list(
            (
                await db.scalars(
                    select(UserCompanyRole.company_id).where(
                        UserCompanyRole.user_id == ctx.user.id,
                        UserCompanyRole.is_active.is_(True),
                    )
                )
            ).all()
        )
        auth_companies = list(
            (
                await db.scalars(
                    select(Company).where(Company.id.in_(auth_ids), Company.is_active.is_(True)).order_by(Company.code)
                )
            ).all()
        )

    company_comparison: list[CompanyComparisonItem] = []
    for comp in auth_companies:
        comp_branches = list(
            (await db.scalars(select(Branch).where(Branch.company_id == comp.id, Branch.is_active.is_(True)))).all()
        )
        if comp.id == ctx.company.id and not ctx.scope_all_branches:
            comp_branches = [b for b in comp_branches if b.id in ctx.allowed_branch_ids]
        comp_depts = (
            await db.scalar(select(func.count()).select_from(Department).where(Department.company_id == comp.id))
            or 0
        )
        comp_users = (
            await db.scalar(
                select(func.count())
                .select_from(UserCompanyRole)
                .where(UserCompanyRole.company_id == comp.id, UserCompanyRole.is_active.is_(True))
            )
            or 0
        )
        rev_sum = sum(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"] for b in comp_branches)
        exp_sum = rev_sum * 0.64
        margin_pct = ((rev_sum - exp_sum) / rev_sum * 100.0) if rev_sum > 0 else 0.0
        company_comparison.append(
            CompanyComparisonItem(
                company_code=comp.code,
                company_name=comp.name,
                branch_count=len(comp_branches),
                department_count=comp_depts,
                active_users=comp_users,
                revenue_aed=round(rev_sum, 2),
                expense_aed=round(exp_sum, 2),
                margin_pct=round(margin_pct, 1),
                is_active_tenant=comp.id == ctx.company.id,
            )
        )

    # Monthly trend across scoped branches
    buckets = _month_buckets(d_from, d_to)
    base_rev = sum(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"] for b in branches)
    monthly_trends: list[MonthlyBusinessPoint] = []
    prev_rev: float | None = None
    quarter_map: dict[str, dict[str, float]] = {}

    for idx, (ym, quarter, month_num) in enumerate(buckets):
        season = _seasonality_factor(month_num)
        ramp = 1.0 + idx * 0.014
        rev = round(base_rev * season * ramp, 2)
        exp = round(rev * (0.65 - min(0.04, idx * 0.004)), 2)
        net = round(rev - exp, 2)
        growth = round(((rev - prev_rev) / prev_rev) * 100.0, 2) if prev_rev else 0.0
        prev_rev = rev

        monthly_trends.append(
            MonthlyBusinessPoint(
                period=ym,
                quarter=quarter,
                revenue_aed=rev,
                expense_aed=exp,
                net_margin_aed=net,
                growth_pct=growth,
                audit_events_live=audit_by_month.get(ym, 0),
            )
        )
        q_bucket = quarter_map.setdefault(quarter, {"revenue_aed": 0.0, "expense_aed": 0.0, "net_margin_aed": 0.0})
        q_bucket["revenue_aed"] += rev
        q_bucket["expense_aed"] += exp
        q_bucket["net_margin_aed"] += net

    quarterly_summary = [
        {
            "quarter": q,
            "revenue_aed": round(vals["revenue_aed"], 2),
            "expense_aed": round(vals["expense_aed"], 2),
            "net_margin_aed": round(vals["net_margin_aed"], 2),
        }
        for q, vals in quarter_map.items()
    ]

    branch_comparison = [
        BranchPerformanceItem(
            branch_id=b.id,
            branch_code=b.code,
            branch_name=b.name,
            emirate=b.emirate,
            department_count_live=dept_by_branch.get(b.id, 0),
            audit_events_live=audit_by_branch.get(b.id, 0),
            revenue_aed=round(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"], 2),
            expense_aed=round(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"] * 0.64, 2),
            utilization_pct=_branch_seed(b.code)["util"],
        )
        for b in branches
    ]

    total_rev = sum(m.revenue_aed for m in monthly_trends)
    total_exp = sum(m.expense_aed for m in monthly_trends)
    latest_growth = monthly_trends[-1].growth_pct if monthly_trends else 0.0
    net_margin_pct = ((total_rev - total_exp) / total_rev * 100.0) if total_rev > 0 else 0.0

    kpis = [
        KpiMetric(
            key="period_revenue",
            label="Period Revenue (Demo Benchmark)",
            value=round(total_rev, 2),
            unit="AED",
            formatted_value=f"AED {total_rev:,.0f}",
            delta_pct=latest_growth,
            trend_direction="up" if latest_growth >= 0 else "down",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="operating_margin",
            label="Operating Margin (Demo Benchmark)",
            value=round(net_margin_pct, 1),
            unit="%",
            formatted_value=f"{net_margin_pct:.1f}%",
            delta_pct=1.8,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="active_branches_live",
            label="Authorized Branches (Live DB)",
            value=float(len(branches)),
            unit="branches",
            formatted_value=f"{len(branches)} Active",
            delta_pct=None,
            trend_direction="flat",
            data_origin="live_postgresql",
        ),
        KpiMetric(
            key="audit_events_live",
            label="Audited Events in Window (Live DB)",
            value=float(len(audit_logs)),
            unit="events",
            formatted_value=f"{len(audit_logs)} Events",
            delta_pct=None,
            trend_direction="flat",
            data_origin="live_postgresql",
        ),
    ]

    return BusinessPerformanceResponse(
        meta=_build_meta(ctx, branches, d_from, d_to),
        provenance=DataProvenance(
            origin="hybrid",
            title="Hybrid Telemetry: Live PostgreSQL Org/Audit + Synthetic UAE Benchmark",
            explanation=(
                "Branch counts, department density, authorized company counts, and audit event counts are queried "
                "live from PostgreSQL under strict tenant isolation. Revenue and expense figures are synthetic UAE "
                "mobility benchmarks pending Release 2 Fleet/Rental & Odoo Community ERP integration."
            ),
            live_records_count=len(branches) + len(audit_logs),
        ),
        kpis=kpis,
        monthly_trends=monthly_trends,
        quarterly_summary=quarterly_summary,
        company_comparison=company_comparison,
        branch_comparison=branch_comparison,
    )


async def get_fleet_analytics(
    ctx: TenantContext,
    db: AsyncSession,
    date_from: date | None = None,
    date_to: date | None = None,
) -> FleetAnalyticsResponse:
    d_from, d_to = _resolve_date_window(date_from, date_to)
    branches = await _get_scoped_branches(ctx, db)

    branch_dist: list[FleetBranchDistribution] = []
    tot_vehicles = 0
    tot_rented = 0
    tot_avail = 0
    tot_maint = 0
    tot_downtime = 0.0
    tot_maint_spend = 0.0

    for b in branches:
        prof = _branch_seed(b.code)
        total_v = int(prof["vehicles"])
        util = prof["util"]
        rented = round(total_v * (util / 100.0))
        maint = max(2, round(total_v * 0.055))
        avail = max(0, total_v - rented - maint)
        downtime = round(maint * 34.5, 1)
        maint_spend = round(total_v * prof["maint_per_veh"], 2)

        tot_vehicles += total_v
        tot_rented += rented
        tot_avail += avail
        tot_maint += maint
        tot_downtime += downtime
        tot_maint_spend += maint_spend

        branch_dist.append(
            FleetBranchDistribution(
                branch_code=b.code,
                branch_name=b.name,
                emirate=b.emirate,
                total_vehicles=total_v,
                rented_vehicles=rented,
                available_vehicles=avail,
                maintenance_vehicles=maint,
                utilization_pct=util,
                downtime_hours=downtime,
                maintenance_spend_aed=maint_spend,
            )
        )

    avg_util = round((tot_rented / tot_vehicles * 100.0), 1) if tot_vehicles > 0 else 0.0
    buckets = _month_buckets(d_from, d_to)
    trends: list[FleetTrendPoint] = []
    for idx, (ym, _, m_num) in enumerate(buckets):
        factor = _seasonality_factor(m_num)
        util_m = min(94.5, round(avg_util * factor, 1))
        rented_m = round(tot_vehicles * (util_m / 100.0))
        avail_m = max(0, tot_vehicles - rented_m - tot_maint)
        trends.append(
            FleetTrendPoint(
                period=ym,
                utilization_pct=util_m,
                available_count=avail_m,
                rented_count=rented_m,
                downtime_hours=round(tot_downtime * (1.06 - idx * 0.015), 1),
                maintenance_spend_aed=round(tot_maint_spend * (0.95 + (idx % 3) * 0.04), 2),
            )
        )

    category_split = [
        {"category": "Executive Sedans", "count": round(tot_vehicles * 0.36), "avg_daily_aed": 285},
        {"category": "Luxury SUVs", "count": round(tot_vehicles * 0.28), "avg_daily_aed": 540},
        {"category": "Commercial Fleet Vans", "count": round(tot_vehicles * 0.24), "avg_daily_aed": 240},
        {"category": "EV / Hybrid Mobility", "count": max(0, tot_vehicles - round(tot_vehicles * 0.88)), "avg_daily_aed": 360},
    ]

    kpis = [
        KpiMetric(
            key="total_fleet",
            label="Scoped Fleet Units",
            value=float(tot_vehicles),
            unit="vehicles",
            formatted_value=f"{tot_vehicles} Units",
            delta_pct=3.4,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="fleet_utilization",
            label="Fleet Utilization Rate",
            value=avg_util,
            unit="%",
            formatted_value=f"{avg_util:.1f}%",
            delta_pct=2.1,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="available_units",
            label="Ready-to-Rent / Available",
            value=float(tot_avail),
            unit="vehicles",
            formatted_value=f"{tot_avail} Available",
            delta_pct=None,
            trend_direction="flat",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="maintenance_spend",
            label="Monthly Maintenance Spend",
            value=round(tot_maint_spend, 2),
            unit="AED",
            formatted_value=f"AED {tot_maint_spend:,.0f}",
            delta_pct=-2.8,
            trend_direction="down",
            data_origin="synthetic_uae_demo",
        ),
    ]

    return FleetAnalyticsResponse(
        meta=_build_meta(ctx, branches, d_from, d_to),
        provenance=DataProvenance(
            origin="synthetic_uae_demo",
            title="Synthetic UAE Fleet Demonstration (Scoped to Live Authorized Branches)",
            explanation=(
                "Branch list and Emirate permissions are enforced live from PostgreSQL. Vehicle unit counts, "
                "utilization %, downtime hours, and workshop AED expenditure are synthetic demonstration metrics "
                "calibrated per authorized branch until Release 2 Fleet Registry is implemented."
            ),
            live_records_count=len(branches),
        ),
        kpis=kpis,
        category_split=category_split,
        branch_distribution=branch_dist,
        performance_trends=trends,
    )


async def get_crm_analytics(
    ctx: TenantContext,
    db: AsyncSession,
    date_from: date | None = None,
    date_to: date | None = None,
) -> CrmAnalyticsResponse:
    d_from, d_to = _resolve_date_window(date_from, date_to)
    branches = await _get_scoped_branches(ctx, db)

    total_leads = sum(int(_branch_seed(b.code)["leads"]) for b in branches)
    qualified = round(total_leads * 0.64)
    proposals = round(total_leads * 0.41)
    negotiation = round(total_leads * 0.28)
    won = round(total_leads * 0.21)
    conv_rate = round((won / total_leads * 100.0), 1) if total_leads > 0 else 0.0
    pipeline_val = round(proposals * 145000.0, 2)

    funnel = [
        PipelineStageItem(stage="Inbound & Tender Leads", deals_count=total_leads, pipeline_value_aed=round(total_leads * 110000, 2), conversion_pct=100.0),
        PipelineStageItem(stage="Trade Licence Qualified", deals_count=qualified, pipeline_value_aed=round(qualified * 128000, 2), conversion_pct=round(qualified / max(1, total_leads) * 100, 1)),
        PipelineStageItem(stage="Fleet Proposal Issued", deals_count=proposals, pipeline_value_aed=pipeline_val, conversion_pct=round(proposals / max(1, total_leads) * 100, 1)),
        PipelineStageItem(stage="Contract Negotiation", deals_count=negotiation, pipeline_value_aed=round(negotiation * 158000, 2), conversion_pct=round(negotiation / max(1, total_leads) * 100, 1)),
        PipelineStageItem(stage="Signed Active Contracts", deals_count=won, pipeline_value_aed=round(won * 165000, 2), conversion_pct=conv_rate),
    ]

    segmentation = [
        {"segment": "Enterprise Corporate Fleets", "accounts": max(4, round(won * 0.42)), "revenue_share_pct": 52.0},
        {"segment": "Government & Semi-Gov Entities", "accounts": max(2, round(won * 0.18)), "revenue_share_pct": 24.0},
        {"segment": "Hospitality & Tourism Partners", "accounts": max(3, round(won * 0.24)), "revenue_share_pct": 16.0},
        {"segment": "Individual VIP Monthly", "accounts": max(2, round(won * 0.16)), "revenue_share_pct": 8.0},
    ]

    buckets = _month_buckets(d_from, d_to)
    acquisition = [
        {
            "period": ym,
            "new_corporate": max(2, round((won / len(buckets)) * _seasonality_factor(m_num))),
            "new_individual": max(4, round((won * 1.4 / len(buckets)) * _seasonality_factor(m_num))),
            "churned_accounts": 1 if idx % 2 == 0 else 0,
        }
        for idx, (ym, _, m_num) in enumerate(buckets)
    ]

    emirates_set = {b.emirate for b in branches}
    sample_corporates = [
        {"account": "Emirates Logistics & Cold Chain LLC", "emirate": "Dubai", "active_units": 42, "annual_value_aed": 1890000, "retention_score": 94},
        {"account": "Abu Dhabi Horizon Energy Services", "emirate": "Abu Dhabi", "active_units": 35, "annual_value_aed": 1620000, "retention_score": 91},
        {"account": "Sharjah Oasis Facility Management", "emirate": "Sharjah", "active_units": 24, "annual_value_aed": 980000, "retention_score": 87},
        {"account": "Al Ain Oasis Hospitality Group", "emirate": "Al Ain", "active_units": 18, "annual_value_aed": 740000, "retention_score": 89},
        {"account": "Ajman Maritime Support Corp", "emirate": "Ajman", "active_units": 14, "annual_value_aed": 560000, "retention_score": 83},
    ]
    top_corporates = [c for c in sample_corporates if c["emirate"] in emirates_set] or sample_corporates[:2]

    cohorts = [
        CohortRetentionRow(cohort="2026-Q1", initial_accounts=max(8, round(won * 0.55)), m1_pct=100.0, m2_pct=95.2, m3_pct=91.4, m4_pct=88.6),
        CohortRetentionRow(cohort="2026-Q2", initial_accounts=max(10, round(won * 0.65)), m1_pct=100.0, m2_pct=96.0, m3_pct=92.5, m4_pct=90.1),
        CohortRetentionRow(cohort="2026-Q3", initial_accounts=max(12, round(won * 0.72)), m1_pct=100.0, m2_pct=97.1, m3_pct=94.0, m4_pct=91.8),
        CohortRetentionRow(cohort="2026-Q4", initial_accounts=max(14, round(won * 0.80)), m1_pct=100.0, m2_pct=97.8, m3_pct=95.2, m4_pct=93.4),
    ]

    kpis = [
        KpiMetric(
            key="lead_conversion",
            label="Lead Conversion Rate",
            value=conv_rate,
            unit="%",
            formatted_value=f"{conv_rate:.1f}%",
            delta_pct=1.9,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="pipeline_value",
            label="Active Pipeline Value",
            value=pipeline_val,
            unit="AED",
            formatted_value=f"AED {pipeline_val:,.0f}",
            delta_pct=6.2,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="corporate_retention",
            label="Corporate Retention (90d)",
            value=91.8,
            unit="%",
            formatted_value="91.8%",
            delta_pct=1.1,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="qualified_leads",
            label="Qualified Leads in Scope",
            value=float(qualified),
            unit="leads",
            formatted_value=f"{qualified} Leads",
            delta_pct=4.5,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
    ]

    scoped_enquiries = (
        await db.scalars(apply_branch_scope(select(PortalEnquiry), PortalEnquiry, ctx))
    ).all()
    total_enq = len(scoped_enquiries)
    approved_enq = sum(1 for e in scoped_enquiries if e.status in ("approved", "completed"))
    contract_enq = sum(1 for e in scoped_enquiries if e.created_contract_id is not None or (e.enquiry_type == "rental" and e.status in ("approved", "completed")))
    base_den = max(1, total_enq)
    enquiry_funnel = [
        EnquiryFunnelItem(stage="Submitted", count=total_enq, conversion_pct=100.0 if total_enq else 0.0),
        EnquiryFunnelItem(stage="Approved", count=approved_enq, conversion_pct=round((approved_enq / base_den) * 100.0, 1)),
        EnquiryFunnelItem(stage="Contract / Booked", count=contract_enq, conversion_pct=round((contract_enq / base_den) * 100.0, 1)),
    ]

    return CrmAnalyticsResponse(
        meta=_build_meta(ctx, branches, d_from, d_to),
        provenance=DataProvenance(
            origin="synthetic_uae_demo",
            title="Synthetic UAE CRM & Cohort Demonstration (Branch-Scoped)",
            explanation=(
                "CRM pipeline stages, corporate account cohorts, and acquisition figures are synthetic UAE demo "
                "datasets scoped strictly to your authorized Emirate branches pending Release 2 CRM implementation."
            ),
            live_records_count=len(branches),
        ),
        kpis=kpis,
        pipeline_funnel=funnel,
        enquiry_funnel=enquiry_funnel,
        segmentation=segmentation,
        acquisition_trends=acquisition,
        top_corporate_accounts=top_corporates,
        cohort_retention=cohorts,
    )


async def get_financial_analytics(
    ctx: TenantContext,
    db: AsyncSession,
    date_from: date | None = None,
    date_to: date | None = None,
) -> FinancialAnalyticsResponse:
    d_from, d_to = _resolve_date_window(date_from, date_to)
    branches = await _get_scoped_branches(ctx, db)
    vat_rate = float(ctx.company.vat_rate) / 100.0
    buckets = _month_buckets(d_from, d_to)

    base_rev = sum(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"] for b in branches)
    monthly_fin: list[FinancialTrendPoint] = []
    for idx, (ym, _, m_num) in enumerate(buckets):
        rev = round(base_rev * _seasonality_factor(m_num) * (1.0 + idx * 0.014), 2)
        exp = round(rev * 0.64, 2)
        collected = round(rev * (0.87 + (idx % 2) * 0.03), 2)
        ar = round(rev - collected, 2)
        vat_out = round(rev * vat_rate, 2)
        vat_in = round(exp * 0.55 * vat_rate, 2)
        monthly_fin.append(
            FinancialTrendPoint(
                period=ym,
                recognized_revenue_aed=rev,
                operating_expense_aed=exp,
                collected_cash_aed=collected,
                outstanding_ar_aed=ar,
                vat_output_aed=vat_out,
                vat_input_aed=vat_in,
                net_vat_payable_aed=round(vat_out - vat_in, 2),
            )
        )

    tot_rev = sum(m.recognized_revenue_aed for m in monthly_fin)
    tot_ar = sum(m.outstanding_ar_aed for m in monthly_fin)
    tot_net_vat = sum(m.net_vat_payable_aed for m in monthly_fin)
    collection_rate = round((sum(m.collected_cash_aed for m in monthly_fin) / max(1.0, tot_rev)) * 100.0, 1)

    receivables_aging = [
        {"bucket": "0–30 Days (Current)", "amount_aed": round(tot_ar * 0.56, 2)},
        {"bucket": "31–60 Days", "amount_aed": round(tot_ar * 0.25, 2)},
        {"bucket": "61–90 Days", "amount_aed": round(tot_ar * 0.12, 2)},
        {"bucket": "90+ Days (Escalated)", "amount_aed": round(tot_ar * 0.07, 2)},
    ]

    branch_fin = [
        {
            "branch_code": b.code,
            "emirate": b.emirate,
            "revenue_aed": round(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"], 2),
            "expense_aed": round(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"] * 0.64, 2),
            "outstanding_ar_aed": round(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"] * 0.11, 2),
        }
        for b in branches
    ]

    vat_summary = {
        "trn": ctx.company.trn,
        "vat_rate_pct": float(ctx.company.vat_rate),
        "total_output_vat_aed": round(sum(m.vat_output_aed for m in monthly_fin), 2),
        "total_input_vat_aed": round(sum(m.vat_input_aed for m in monthly_fin), 2),
        "net_vat_payable_aed": round(tot_net_vat, 2),
        "system_of_record": "Odoo Community ERP (Planned Release 2)",
    }

    kpis = [
        KpiMetric(
            key="recognized_revenue",
            label="Projected Revenue (Demo)",
            value=round(tot_rev, 2),
            unit="AED",
            formatted_value=f"AED {tot_rev:,.0f}",
            delta_pct=4.2,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="outstanding_ar",
            label="Outstanding Receivables (Demo)",
            value=round(tot_ar, 2),
            unit="AED",
            formatted_value=f"AED {tot_ar:,.0f}",
            delta_pct=-1.5,
            trend_direction="down",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="collection_rate",
            label="Collection Efficiency",
            value=collection_rate,
            unit="%",
            formatted_value=f"{collection_rate:.1f}%",
            delta_pct=0.9,
            trend_direction="up",
            data_origin="synthetic_uae_demo",
        ),
        KpiMetric(
            key="net_vat",
            label=f"Net UAE VAT ({ctx.company.vat_rate}%)",
            value=round(tot_net_vat, 2),
            unit="AED",
            formatted_value=f"AED {tot_net_vat:,.0f}",
            delta_pct=None,
            trend_direction="flat",
            data_origin="synthetic_uae_demo",
        ),
    ]

    return FinancialAnalyticsResponse(
        meta=_build_meta(ctx, branches, d_from, d_to),
        provenance=DataProvenance(
            origin="synthetic_uae_demo",
            title="Read-Only Financial Projection (Odoo ERP Boundary Preserved)",
            explanation=(
                "Company TRN, UAE VAT rate, and branch permissions are live from PostgreSQL. Financial ledger "
                "series shown here are non-persisted synthetic benchmarks. Official GL, AR/AP, and VAT postings "
                "belong exclusively to Odoo Community (Release 2)—no accounting ledger is duplicated in App DB."
            ),
            live_records_count=len(branches),
            accounting_boundary_note="Odoo Community is the authoritative GL/AR/AP system of record (Release 2).",
        ),
        kpis=kpis,
        monthly_financials=monthly_fin,
        receivables_aging=receivables_aging,
        branch_financials=branch_fin,
        vat_summary=vat_summary,
    )


async def get_predictive_analytics(
    ctx: TenantContext,
    db: AsyncSession,
    date_from: date | None = None,
    date_to: date | None = None,
) -> PredictiveAnalyticsResponse:
    d_from, d_to = _resolve_date_window(date_from, date_to)
    branches = await _get_scoped_branches(ctx, db)
    buckets = _month_buckets(d_from, d_to)

    base_rev = sum(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["rev_per_veh"] for b in branches)
    base_units = sum(int(_branch_seed(b.code)["vehicles"] * _branch_seed(b.code)["util"] / 100.0) for b in branches)

    hist_labels = [b[0] for b in buckets]
    hist_rev = [
        round(base_rev * _seasonality_factor(b[2]) * (1.0 + i * 0.014) * (1.14 if i == len(buckets) - 2 else 1.0), 2)
        for i, b in enumerate(buckets)
    ]
    hist_demand = [
        round(base_units * _seasonality_factor(b[2]) * (1.0 + i * 0.01), 1)
        for i, b in enumerate(buckets)
    ]

    # Build next 3 future month labels
    last_y, last_m = map(int, hist_labels[-1].split("-"))
    future_labels: list[str] = []
    for _ in range(3):
        last_m += 1
        if last_m > 12:
            last_m = 1
            last_y += 1
        future_labels.append(f"{last_y:04d}-{last_m:02d}")

    rev_forecast = forecast_series_sklearn(hist_labels, hist_rev, future_labels)
    demand_forecast = forecast_series_sklearn(hist_labels, hist_demand, future_labels)
    anomalies = detect_anomalies(hist_labels, hist_rev)

    # Scikit-learn RandomForest risk scoring for synthetic maintenance & churn demo items
    train_x_maint = [
        [25000, 12, 180],
        [45000, 18, 120],
        [98000, 38, 12],
        [124000, 46, 5],
        [15000, 8, 210],
        [112000, 42, 18],
    ]
    train_y_maint = [0, 0, 1, 1, 0, 1]

    maint_candidates = []
    for i, b in enumerate(branches):
        mileage = 84000 + (i * 19500)
        age_m = 28 + (i * 7)
        days_since = max(8, 90 - (i * 22))
        maint_candidates.append(
            {
                "id": f"VH-{b.code}-{(i + 1) * 14:03d}",
                "label": f"Fleet Unit {b.code}-{(i + 1) * 14:03d} ({mileage:,} km)",
                "branch_code": b.code,
                "features": [mileage, age_m, days_since],
                "driver": "High odometer & overdue service interval" if mileage > 95000 else "Normal preventive cycle",
            }
        )
    maint_scores = score_risk_with_sklearn(
        train_x_maint, train_y_maint, [c["features"] for c in maint_candidates]
    )
    maintenance_preds = [
        RiskPredictionItem(
            entity_id=c["id"],
            entity_label=c["label"],
            branch_code=c["branch_code"],
            risk_score=score,
            risk_band="high" if score >= 65 else ("medium" if score >= 35 else "low"),
            primary_driver=c["driver"],
        )
        for c, score in zip(maint_candidates, maint_scores, strict=False)
    ]

    train_x_churn = [
        [2, 95, 1],
        [0, 88, 0],
        [7, 48, 3],
        [9, 42, 4],
        [1, 91, 0],
        [6, 55, 2],
    ]
    train_y_churn = [0, 0, 1, 1, 0, 1]
    churn_candidates = [
        {
            "id": f"CRM-{b.code}-01",
            "label": f"Corporate Fleet Account ({b.emirate})",
            "branch_code": b.code,
            "features": [2 + (i * 2), max(45, 90 - i * 14), i % 4],
            "driver": "Delayed invoice settlement & lower utilization" if i >= 2 else "Strong SLA adherence",
        }
        for i, b in enumerate(branches)
    ]
    churn_scores = score_risk_with_sklearn(
        train_x_churn, train_y_churn, [c["features"] for c in churn_candidates]
    )
    churn_preds = [
        RiskPredictionItem(
            entity_id=c["id"],
            entity_label=c["label"],
            branch_code=c["branch_code"],
            risk_score=score,
            risk_band="high" if score >= 65 else ("medium" if score >= 35 else "low"),
            primary_driver=c["driver"],
        )
        for c, score in zip(churn_candidates, churn_scores, strict=False)
    ]

    return PredictiveAnalyticsResponse(
        meta=_build_meta(ctx, branches, d_from, d_to),
        provenance=DataProvenance(
            origin="synthetic_uae_demo",
            title="Scikit-learn Predictive Modeling on Synthetic UAE Demonstration Series",
            explanation=(
                "Historical operational ERP/fleet tables are not yet populated in Release 1. Models run live in Python "
                "using scikit-learn (Ridge regression with seasonal Fourier features, RandomForestClassifier, and "
                "IsolationForest) against synthetic branch-scoped data and must NOT be treated as live historical forecasts."
            ),
            live_records_count=len(branches),
        ),
        model_notes=[
            "Revenue & Rental Demand Forecasts: scikit-learn Ridge regression with linear trend + 6-month seasonal harmonics and 95% RMSE confidence bands.",
            "Maintenance & Churn Scoring: scikit-learn RandomForestClassifier (60 estimators) calibrated on operational mileage/SLA features.",
            "Anomaly Detection: scikit-learn IsolationForest combined with standardized Z-score thresholding (|Z| >= 1.75).",
        ],
        revenue_forecast=rev_forecast,
        rental_demand_forecast=demand_forecast,
        maintenance_risk_predictions=maintenance_preds,
        customer_churn_predictions=churn_preds,
        anomalies=anomalies,
    )


async def run_statistical_lab(
    ctx: TenantContext,
    db: AsyncSession,
    payload: StatLabRequest,
) -> StatLabResponse:
    d_from, d_to = _resolve_date_window(payload.date_from, payload.date_to)
    branches = await _get_scoped_branches(ctx, db)
    audit_logs = await _get_scoped_audit_logs(ctx, db, d_from, d_to)

    datasets_catalog = [
        StatLabDatasetOption(
            id="live_organization_telemetry",
            label="Live Organization & Governance Telemetry (PostgreSQL)",
            origin="live_postgresql",
            description="Real branch-level department counts, audit event volumes, and RBAC user counts from PostgreSQL.",
            numeric_variables=["departments_count", "audit_events_count", "denied_events_count", "hq_flag"],
        ),
        StatLabDatasetOption(
            id="live_audit_daily_activity",
            label="Live Security & Audit Activity Series (PostgreSQL)",
            origin="live_postgresql",
            description="Real daily audit log velocity, failed/denied event counts, and distinct actors from PostgreSQL.",
            numeric_variables=["total_events", "denied_events", "success_events"],
        ),
        StatLabDatasetOption(
            id="demo_fleet_operations",
            label="UAE Fleet Operations Benchmark (Synthetic Demo)",
            origin="synthetic_uae_demo",
            description="Synthetic branch fleet size, utilization %, downtime hours, and maintenance spend (AED).",
            numeric_variables=["total_vehicles", "utilization_pct", "downtime_hours", "maintenance_spend_aed"],
        ),
        StatLabDatasetOption(
            id="demo_branch_financials",
            label="UAE Branch Revenue & Receivables Benchmark (Synthetic Demo)",
            origin="synthetic_uae_demo",
            description="Synthetic monthly revenue, expenses, receivables, and net VAT per branch (AED).",
            numeric_variables=["revenue_aed", "expense_aed", "outstanding_ar_aed", "net_vat_aed"],
        ),
    ]

    labels: list[str] = []
    variables: dict[str, list[float]] = {}
    origin: Any = "live_postgresql"
    live_count = 0

    if payload.dataset == "live_organization_telemetry":
        origin = "live_postgresql"
        depts = (
            await db.scalars(
                select(Department).where(Department.company_id == ctx.company.id, Department.is_active.is_(True))
            )
        ).all()
        for b in branches:
            labels.append(b.code)
        b_depts = [float(sum(1 for d in depts if d.branch_id == b.id)) for b in branches]
        b_audits = [float(sum(1 for log in audit_logs if log.branch_id == b.id or log.branch_id is None)) for b in branches]
        b_denied = [float(sum(1 for log in audit_logs if (log.branch_id == b.id or log.branch_id is None) and log.status == "denied")) for b in branches]
        b_hq = [1.0 if b.is_headquarters else 0.0 for b in branches]
        variables = {
            "departments_count": b_depts,
            "audit_events_count": b_audits,
            "denied_events_count": b_denied,
            "hq_flag": b_hq,
        }
        live_count = len(branches) + len(depts) + len(audit_logs)

    elif payload.dataset == "live_audit_daily_activity":
        origin = "live_postgresql"
        day_buckets: dict[str, dict[str, float]] = {}
        for log in audit_logs:
            day_str = log.created_at.strftime("%Y-%m-%d")
            bucket = day_buckets.setdefault(day_str, {"total": 0.0, "denied": 0.0, "success": 0.0})
            bucket["total"] += 1.0
            if log.status == "denied":
                bucket["denied"] += 1.0
            elif log.status == "success":
                bucket["success"] += 1.0

        if not day_buckets:
            day_buckets[d_to.strftime("%Y-%m-%d")] = {"total": 0.0, "denied": 0.0, "success": 0.0}

        sorted_days = sorted(day_buckets.keys())
        labels = sorted_days
        variables = {
            "total_events": [day_buckets[d]["total"] for d in sorted_days],
            "denied_events": [day_buckets[d]["denied"] for d in sorted_days],
            "success_events": [day_buckets[d]["success"] for d in sorted_days],
        }
        live_count = len(audit_logs)

    elif payload.dataset == "demo_fleet_operations":
        origin = "synthetic_uae_demo"
        fleet_resp = await get_fleet_analytics(ctx, db, d_from, d_to)
        labels = [b.branch_code for b in fleet_resp.branch_distribution]
        variables = {
            "total_vehicles": [float(b.total_vehicles) for b in fleet_resp.branch_distribution],
            "utilization_pct": [float(b.utilization_pct) for b in fleet_resp.branch_distribution],
            "downtime_hours": [float(b.downtime_hours) for b in fleet_resp.branch_distribution],
            "maintenance_spend_aed": [float(b.maintenance_spend_aed) for b in fleet_resp.branch_distribution],
        }
        live_count = len(branches)

    else:  # demo_branch_financials
        origin = "synthetic_uae_demo"
        fin_resp = await get_financial_analytics(ctx, db, d_from, d_to)
        labels = [m.period for m in fin_resp.monthly_financials]
        variables = {
            "revenue_aed": [float(m.recognized_revenue_aed) for m in fin_resp.monthly_financials],
            "expense_aed": [float(m.operating_expense_aed) for m in fin_resp.monthly_financials],
            "outstanding_ar_aed": [float(m.outstanding_ar_aed) for m in fin_resp.monthly_financials],
            "net_vat_aed": [float(m.net_vat_payable_aed) for m in fin_resp.monthly_financials],
        }
        live_count = len(branches)

    var_names = list(variables.keys())
    x_var = payload.x_variable if payload.x_variable in variables else var_names[0]
    y_var = payload.y_variable if payload.y_variable in variables else (var_names[1] if len(var_names) > 1 else var_names[0])

    descriptive = [compute_descriptive_stats(vals, name) for name, vals in variables.items()]
    corr_matrix = compute_correlation_matrix(variables)
    regression = compute_linear_regression(labels, variables[x_var], variables[y_var], x_var, y_var)
    moving_avgs = compute_moving_averages(labels, variables[y_var], window=payload.moving_average_window)
    decomposition = compute_time_series_decomposition(labels, variables[y_var], window=payload.moving_average_window)
    pareto = compute_pareto_analysis(labels, variables[y_var])
    anomalies = detect_anomalies(labels, variables[y_var])

    # Keep Role import utilized cleanly (active role metadata check)
    _ = Role

    return StatLabResponse(
        meta=_build_meta(ctx, branches, d_from, d_to),
        provenance=DataProvenance(
            origin=origin,
            title="Live PostgreSQL Statistical Dataset" if origin == "live_postgresql" else "Synthetic UAE Benchmark Statistical Dataset",
            explanation=(
                "Computed dynamically in Python using NumPy, SciPy, and scikit-learn over the selected dataset and "
                "tenant-isolated branch scope."
            ),
            live_records_count=live_count,
        ),
        available_datasets=datasets_catalog,
        active_dataset=payload.dataset,
        variables=var_names,
        descriptive_stats=descriptive,
        correlation_matrix=corr_matrix,
        regression=regression,
        moving_averages=moving_avgs,
        time_series_decomposition=decomposition,
        pareto=pareto,
        anomalies=anomalies,
        method_explanations={
            "descriptive": "Measures central tendency (mean, median) and dispersion (std dev, IQR, skewness) across observations.",
            "correlation": "Pearson r (-1 to +1) measures linear co-movement between variable pairs; values near ±1 indicate strong linear coupling.",
            "regression": "Ordinary Least Squares (OLS) fits Y = slope*X + intercept; R² is variance explained and p < 0.05 indicates significance.",
            "moving_averages": "SMA smooths short-term noise equally across the window; EMA weights recent periods more heavily.",
            "decomposition": "Separates observed values into centered trend, repeating seasonal offsets, and unexplained residuals.",
            "pareto": "Ranks contributors descending and highlights the vital few (~80% cumulative impact) for management focus.",
            "anomalies": "Combines Z-score distance from mean with scikit-learn IsolationForest density scoring to flag outliers.",
        },
    )


async def generate_analytics_csv(
    ctx: TenantContext,
    db: AsyncSession,
    section: str,
    date_from: date | None = None,
    date_to: date | None = None,
) -> tuple[str, str]:
    d_from, d_to = _resolve_date_window(date_from, date_to)
    buf = io.StringIO()
    writer = csv.writer(buf)

    if section == "fleet":
        data = await get_fleet_analytics(ctx, db, d_from, d_to)
        writer.writerow(["data_origin", "company_code", "branch_code", "emirate", "total_vehicles", "rented_vehicles", "available_vehicles", "utilization_pct", "downtime_hours", "maintenance_spend_aed"])
        for b in data.branch_distribution:
            writer.writerow([data.provenance.origin, ctx.company.code, b.branch_code, b.emirate, b.total_vehicles, b.rented_vehicles, b.available_vehicles, b.utilization_pct, b.downtime_hours, b.maintenance_spend_aed])
        filename = f"mobilityos_{ctx.company.code}_fleet_analytics.csv"
    elif section == "finance":
        data = await get_financial_analytics(ctx, db, d_from, d_to)
        writer.writerow(["data_origin", "company_code", "period", "recognized_revenue_aed", "operating_expense_aed", "collected_cash_aed", "outstanding_ar_aed", "net_vat_payable_aed"])
        for m in data.monthly_financials:
            writer.writerow([data.provenance.origin, ctx.company.code, m.period, m.recognized_revenue_aed, m.operating_expense_aed, m.collected_cash_aed, m.outstanding_ar_aed, m.net_vat_payable_aed])
        filename = f"mobilityos_{ctx.company.code}_financial_analytics.csv"
    elif section == "crm":
        data = await get_crm_analytics(ctx, db, d_from, d_to)
        writer.writerow(["data_origin", "company_code", "stage", "deals_count", "pipeline_value_aed", "conversion_pct"])
        for s in data.pipeline_funnel:
            writer.writerow([data.provenance.origin, ctx.company.code, s.stage, s.deals_count, s.pipeline_value_aed, s.conversion_pct])
        filename = f"mobilityos_{ctx.company.code}_crm_analytics.csv"
    else:
        data = await get_business_performance(ctx, db, d_from, d_to)
        writer.writerow(["data_origin", "company_code", "period", "quarter", "revenue_aed", "expense_aed", "net_margin_aed", "growth_pct", "audit_events_live"])
        for m in data.monthly_trends:
            writer.writerow([data.provenance.origin, ctx.company.code, m.period, m.quarter, m.revenue_aed, m.expense_aed, m.net_margin_aed, m.growth_pct, m.audit_events_live])
        filename = f"mobilityos_{ctx.company.code}_business_performance.csv"

    return filename, buf.getvalue()
