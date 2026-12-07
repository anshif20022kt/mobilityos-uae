"""Deterministic & Scikit-learn (synthetic-data) AI automation services for Release 2.3.

Every recommendation or alert is transparently labeled either 'Rule-Based' or
'ML Model (Scikit-learn on Synthetic Data)' and no DB state mutation executes
without an explicit human ApprovalRequest or user action.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import TenantContext
from app.models.automation import ApprovalRequest
from app.models.operations import FleetVehicle, RentalContract, WorkshopJobCard
from app.models.portal import PortalEnquiry
from app.modules.operations.availability import evaluate_vehicle_availability
from app.modules.operations.helpers import apply_branch_scope, apply_optional_branch_scope
from app.modules.operations.overdue_service import (
    compute_estimated_late_fee,
    effective_due_datetime,
)


def _ml_maintenance_risk_scores(vehicles: list[FleetVehicle], jobs: list[WorkshopJobCard]) -> list[dict[str, Any]]:
    """Train a tiny RandomForestRegressor on synthetic UAE heat/mileage priors, score live vehicles."""
    import numpy as np
    from sklearn.ensemble import RandomForestRegressor

    today = date.today()
    job_counts: dict = {}
    for j in jobs:
        job_counts[j.vehicle_id] = job_counts.get(j.vehicle_id, 0) + 1

    # Synthetic UAE training pairs: [odometer_km, age_years, prior_jobs, days_to_mulkiya] -> risk_pct
    rng = np.random.default_rng(42)
    X_train = []
    y_train = []
    for _ in range(80):
        odo = float(rng.integers(5_000, 140_000))
        age = float(rng.integers(0, 6))
        prev_j = float(rng.integers(0, 5))
        days_m = float(rng.integers(5, 365))
        score = min(
            98.0,
            max(
                8.0,
                (odo / 1500.0) + (age * 6.5) + (prev_j * 7.5) + (20.0 if days_m <= 30 else 0.0),
            ),
        )
        X_train.append([odo, age, prev_j, days_m])
        y_train.append(score)

    model = RandomForestRegressor(n_estimators=24, max_depth=5, random_state=42)
    model.fit(np.asarray(X_train), np.asarray(y_train))

    results: list[dict[str, Any]] = []
    for v in vehicles:
        age = max(0, today.year - v.year)
        prev_j = job_counts.get(v.id, 0)
        days_m = (v.mulkiya_expiry - today).days
        pred = float(model.predict(np.asarray([[float(v.odometer_km), float(age), float(prev_j), float(max(0, days_m))]]))[0])
        risk = round(min(99.0, max(5.0, pred)), 1)
        band = "high" if risk >= 60.0 else "medium" if risk >= 38.0 else "low"
        reasons = []
        if v.odometer_km >= 60_000:
            reasons.append(f"Odometer {v.odometer_km:,} km (>= 60k service cycle)")
        if days_m <= 30:
            reasons.append(f"Mulkiya due in {days_m}d")
        if prev_j >= 2:
            reasons.append(f"{prev_j} prior workshop interventions")
        if not reasons:
            reasons.append("Routine GCC 50C climate inspection interval")
        results.append(
            {
                "vehicle_id": str(v.id),
                "plate_number": v.plate_number,
                "make_model": f"{v.year} {v.make} {v.model}",
                "odometer_km": v.odometer_km,
                "mulkiya_days_remaining": days_m,
                "prior_jobs": prev_j,
                "risk_score_pct": risk,
                "band": band,
                "model_label": "ML Model (Scikit-learn RandomForest on Synthetic Data)",
                "recommended_action": (
                    "Create Draft Preventative Workshop Job Card (Pending Human Approval)"
                    if band == "high"
                    else "Monitor at next branch turnaround inspection"
                ),
                "reasons": reasons,
            }
        )
    results.sort(key=lambda r: r["risk_score_pct"], reverse=True)
    return results


async def build_pricing_suggestions(ctx: TenantContext, db: AsyncSession) -> list[dict[str, Any]]:
    """Display-only Rule-Based UAE dynamic pricing suggestions."""
    vehicles = (await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))).all()
    open_enquiries = (
        await db.scalars(
            apply_branch_scope(
                select(PortalEnquiry).where(
                    PortalEnquiry.enquiry_type == "rental",
                    PortalEnquiry.status.in_(["submitted", "under_review"]),
                ),
                PortalEnquiry,
                ctx,
            )
        )
    ).all()

    demand_by_veh: dict = {}
    for e in open_enquiries:
        if e.vehicle_id:
            demand_by_veh[e.vehicle_id] = demand_by_veh.get(e.vehicle_id, 0) + 1

    total = len(vehicles)
    rented = sum(1 for v in vehicles if v.status == "rented")
    util_pct = (rented / total * 100.0) if total else 0.0
    # UAE weekend runs Friday/Saturday/Sunday (weekday indices 4, 5, 6)
    is_uae_weekend = datetime.now(UTC).weekday() in (4, 5, 6)

    suggestions: list[dict[str, Any]] = []
    for v in vehicles[:18]:
        curr = float(v.daily_rate_aed)
        mult = 1.0
        reasons: list[str] = []
        if util_pct >= 65.0:
            mult += 0.08
            reasons.append(f"High branch utilization ({util_pct:.0f}%)")
        elif util_pct <= 30.0 and v.status == "available":
            mult -= 0.05
            reasons.append(f"Stimulate mid-week occupancy (util {util_pct:.0f}%)")

        enq_hits = demand_by_veh.get(v.id, 0)
        if enq_hits >= 1:
            mult += 0.06
            reasons.append(f"{enq_hits} active portal enquiry demand")
        if is_uae_weekend:
            mult += 0.05
            reasons.append("UAE weekend demand uplift (Fri–Sun)")
        if not reasons:
            reasons.append("Balanced market baseline rate")

        suggested = round(curr * mult, 0)
        delta_pct = round(((suggested - curr) / curr) * 100.0, 1) if curr else 0.0
        suggestions.append(
            {
                "vehicle_id": str(v.id),
                "plate_number": v.plate_number,
                "make_model": f"{v.year} {v.make} {v.model}",
                "status": v.status,
                "current_daily_rate_aed": round(curr, 2),
                "suggested_daily_rate_aed": suggested,
                "delta_pct": delta_pct,
                "label": "Rule-Based Pricing Suggestion (Display Only)",
                "reasons": reasons,
            }
        )
    return suggestions


async def build_triage_map(ctx: TenantContext, db: AsyncSession) -> list[dict[str, Any]]:
    """Rule-based urgency scoring & approval recommendation for Customer Desk enquiries."""
    today = date.today()
    now_dt = datetime.now(UTC)
    enquiries = (
        await db.scalars(
            apply_branch_scope(
                select(PortalEnquiry)
                .where(PortalEnquiry.status.in_(["submitted", "under_review"]))
                .order_by(desc(PortalEnquiry.created_at)),
                PortalEnquiry,
                ctx,
            )
        )
    ).all()

    veh_ids = {e.vehicle_id for e in enquiries if e.vehicle_id}
    vehicles = (
        {v.id: v for v in (await db.scalars(select(FleetVehicle).where(FleetVehicle.id.in_(veh_ids)))).all()}
        if veh_ids
        else {}
    )
    contracts = (
        (await db.scalars(select(RentalContract).where(RentalContract.vehicle_id.in_(veh_ids)))).all()
        if veh_ids
        else []
    )
    jobs = (
        (await db.scalars(select(WorkshopJobCard).where(WorkshopJobCard.vehicle_id.in_(veh_ids)))).all()
        if veh_ids
        else []
    )
    contracts_by_v: dict = {}
    for c in contracts:
        contracts_by_v.setdefault(c.vehicle_id, []).append(c)
    jobs_by_v: dict = {}
    for j in jobs:
        jobs_by_v.setdefault(j.vehicle_id, []).append(j)

    triage_items: list[dict[str, Any]] = []
    for e in enquiries:
        score = 35
        reasons_en: list[str] = []
        reasons_ar: list[str] = []
        suggested_decision: str = "approve"

        target_d = e.start_date or e.preferred_date
        if target_d is not None:
            days_until = (target_d - today).days
            if days_until <= 2:
                score += 30
                reasons_en.append(f"Urgent schedule in {max(0, days_until)} day(s)")
                reasons_ar.append(f"موعد عاجل خلال {max(0, days_until)} يوم")
            elif days_until <= 7:
                score += 15
                reasons_en.append(f"Upcoming booking in {days_until} days")
                reasons_ar.append(f"حجز قريب خلال {days_until} أيام")

        age_hours = int((now_dt - e.created_at).total_seconds() // 3600)
        if age_hours >= 24:
            score += 15
            reasons_en.append(f"Waiting {age_hours}h in queue")
            reasons_ar.append(f"بانتظار المراجعة منذ {age_hours} ساعة")

        quote_tot = float((e.quote_snapshot or {}).get("total_aed") or 0)
        if quote_tot >= 2500:
            score += 12
            reasons_en.append(f"High booking value AED {quote_tot:,.0f}")
            reasons_ar.append(f"قيمة حجز مرتفعة {quote_tot:,.0f} درهم")

        if e.enquiry_type == "rental" and e.vehicle_id and e.start_date and e.end_date:
            veh = vehicles.get(e.vehicle_id)
            if veh:
                st, reason, _, _ = evaluate_vehicle_availability(
                    veh,
                    contracts=contracts_by_v.get(veh.id, []),
                    workshop_jobs=jobs_by_v.get(veh.id, []),
                    check_start=e.start_date,
                    check_end=e.end_date,
                )
                if st != "available":
                    suggested_decision = "decline"
                    score = min(98, score + 10)
                    reasons_en.append(reason or "Selected dates conflict with existing fleet schedule")
                    reasons_ar.append("تعارض التواريخ مع جدول الأسطول الحالي")
                else:
                    reasons_en.append("Vehicle & Mulkiya verified available for requested dates")
                    reasons_ar.append("تم التحقق من توفر المركبة وصلاحية الملكية")
        elif e.enquiry_type == "general":
            suggested_decision = "reply"
            reasons_en.append("Customer requested human concierge follow-up")
            reasons_ar.append("طلب تواصل مباشر مع مستشار الخدمة")
        else:
            reasons_en.append("Workshop slot & service package ready for confirmation")
            reasons_ar.append("باقة الصيانة والورشة جاهزة للتأكيد")

        score = min(99, max(10, score))
        triage_items.append(
            {
                "enquiry_id": str(e.id),
                "reference_code": e.reference_code,
                "urgency_score": score,
                "priority_band": "urgent" if score >= 75 else "normal" if score >= 50 else "low",
                "suggested_decision": suggested_decision,
                "triage_label": "Rule-Based Triage",
                "reasons_en": reasons_en,
                "reasons_ar": reasons_ar,
            }
        )
    triage_items.sort(key=lambda x: x["urgency_score"], reverse=True)
    return triage_items


async def build_daily_briefing(ctx: TenantContext, db: AsyncSession) -> dict[str, Any]:
    """Role- & branch-scoped daily executive briefing in EN & AR (zero leaked unauthorized counts)."""
    today = date.today()
    highlights_en: list[str] = []
    highlights_ar: list[str] = []

    if ctx.has_permission("fleet:read"):
        vehicles = (await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))).all()
        tot = len(vehicles)
        rented = sum(1 for v in vehicles if v.status == "rented")
        util = round((rented / tot) * 100.0, 1) if tot else 0.0
        exp = sum(1 for v in vehicles if v.mulkiya_expiry <= today + timedelta(days=30))
        highlights_en.append(f"Fleet utilization at {util}% ({rented}/{tot} rented); {exp} vehicles with Mulkiya expiring in 30d.")
        highlights_ar.append(f"نسبة إشغال الأسطول {util}% ({rented}/{tot} مؤجرة)؛ {exp} مركبة تنتهي ملكيتها خلال 30 يوماً.")

    if ctx.has_permission("rentals:read"):
        contracts = (await db.scalars(apply_branch_scope(select(RentalContract), RentalContract, ctx))).all()
        overdue = [c for c in contracts if c.status == "overdue" or (c.status == "active" and c.end_date < today)]
        due_today = [c for c in contracts if c.status == "active" and c.end_date == today]
        highlights_en.append(f"Rentals watch: {len(overdue)} overdue and {len(due_today)} scheduled for return today.")
        highlights_ar.append(f"متابعة الإيجارات: {len(overdue)} عقود متأخرة و{len(due_today)} مجدولة للإرجاع اليوم.")

    if ctx.has_permission("portal:read"):
        open_enq = (
            await db.scalars(
                apply_branch_scope(
                    select(PortalEnquiry).where(PortalEnquiry.status.in_(["submitted", "under_review"])),
                    PortalEnquiry,
                    ctx,
                )
            )
        ).all()
        highlights_en.append(f"Customer Desk queue: {len(open_enq)} open customer portal enquiries awaiting review.")
        highlights_ar.append(f"مكتب خدمة العملاء: {len(open_enq)} طلبات مفتوحة من البوابة بانتظار المراجعة.")

    if ctx.has_permission("automation:read"):
        pending_app = (
            await db.scalars(
                apply_optional_branch_scope(
                    select(ApprovalRequest).where(ApprovalRequest.status == "pending"),
                    ApprovalRequest,
                    ctx,
                    allow_company_wide_null=True,
                )
            )
        ).all()
        highlights_en.append(f"Human-in-the-loop governance: {len(pending_app)} pending approval request(s).")
        highlights_ar.append(f"الحوكمة والاعتمادات: {len(pending_app)} طلبات موافقة معلقة.")

    scope_lbl = ctx.active_branch.name if ctx.active_branch else "All Authorized Branches"
    return {
        "generated_at": datetime.now(UTC).isoformat(),
        "company_code": ctx.company.code,
        "branch_scope": scope_lbl,
        "source_label": "Rule-Based Daily Briefing",
        "headline_en": f"Operations Brief — {ctx.company.code} ({scope_lbl})",
        "headline_ar": f"الملخص التشغيلي اليومي — {ctx.company.code} ({scope_lbl})",
        "highlights_en": highlights_en or ["All scoped operations are running normally."],
        "highlights_ar": highlights_ar or ["تعمل جميع العمليات المصرح بها ضمن النطاق بشكل طبيعي."],
    }


async def answer_fleet_copilot(ctx: TenantContext, db: AsyncSession, question: str) -> dict[str, Any]:
    """Deterministic DB-backed admin Fleet Copilot Q&A enforcing RBAC & branch isolation."""
    q = question.strip().lower()
    today = date.today()
    citations: list[str] = []
    sections: list[str] = []

    if any(k in q for k in ("overdue", "late", "return", "rental", "contract", "متأخر", "إيجار", "عقد")):
        if ctx.has_permission("rentals:read"):
            contracts = (await db.scalars(apply_branch_scope(select(RentalContract), RentalContract, ctx))).all()
            overdue = [c for c in contracts if c.status == "overdue" or (c.status == "active" and c.end_date < today)]
            due_soon = [c for c in contracts if c.status == "active" and today <= c.end_date <= today + timedelta(days=2)]
            now_dt = datetime.now(UTC)
            total_fees = sum(float(compute_estimated_late_fee(c.daily_rate_aed, effective_due_datetime(c), now_dt)) for c in overdue)
            citations.append("rental_contracts")
            sections.append(
                f"Rentals & Returns ({ctx.active_branch.code if ctx.active_branch else 'All Branches'}): "
                f"{len(overdue)} overdue contracts (est. late fees AED {total_fees:,.2f}: "
                f"{', '.join(c.contract_number for c in overdue[:5]) or 'None'}); "
                f"{len(due_soon)} active contracts due within 48h."
            )
        else:
            sections.append("Rentals details withheld: missing 'rentals:read' permission.")

    if any(k in q for k in ("mulkiya", "expir", "insurance", "fleet", "car", "util", "available", "vehicle", "ملكية", "أسطول", "متاح")):
        if ctx.has_permission("fleet:read"):
            vehicles = (await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))).all()
            avail = sum(1 for v in vehicles if v.status == "available")
            rented = sum(1 for v in vehicles if v.status == "rented")
            exp_m = [v.plate_number for v in vehicles if v.mulkiya_expiry <= today + timedelta(days=30)]
            citations.append("fleet_vehicles")
            sections.append(
                f"Fleet Status: {len(vehicles)} total vehicles ({avail} available, {rented} rented). "
                f"Mulkiya expiring within 30 days ({len(exp_m)}): {', '.join(exp_m[:6]) or 'None'}."
            )
        else:
            sections.append("Fleet details withheld: missing 'fleet:read' permission.")

    if any(k in q for k in ("approval", "pending", "enquiry", "desk", "portal", "موافقة", "طلب")):
        if ctx.has_permission("automation:read"):
            pending_app = (
                await db.scalars(
                    apply_optional_branch_scope(
                        select(ApprovalRequest).where(ApprovalRequest.status == "pending"),
                        ApprovalRequest,
                        ctx,
                        allow_company_wide_null=True,
                    )
                )
            ).all()
            citations.append("approval_requests")
            sections.append(f"Approvals Queue: {len(pending_app)} pending human approval requests.")
        if ctx.has_permission("portal:read"):
            open_enq = (
                await db.scalars(
                    apply_branch_scope(
                        select(PortalEnquiry).where(PortalEnquiry.status.in_(["submitted", "under_review"])),
                        PortalEnquiry,
                        ctx,
                    )
                )
            ).all()
            citations.append("portal_enquiries")
            sections.append(f"Customer Desk: {len(open_enq)} open customer portal enquiries.")

    if not sections:
        brief = await build_daily_briefing(ctx, db)
        sections = brief["highlights_en"]
        citations.append("scoped_operations_summary")

    return {
        "question": question,
        "answer": "\n• ".join([f"Live Scoped Answer ({ctx.company.code}):", *sections]),
        "citations": citations,
        "source_label": "Rule-Based Live DB Copilot",
        "answered_at": datetime.now(UTC).isoformat(),
    }
