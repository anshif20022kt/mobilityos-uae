"""Customer-scoped analytics, trackers, garage health, loyalty, and recommendations for Portal."""

from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.operations import (
    FleetVehicle,
    OverdueAlertEvent,
    RentalContract,
    WorkshopJobCard,
)
from app.models.organization import Branch
from app.models.portal import (
    PortalCustomer,
    PortalEnquiry,
    PortalEnquiryEvent,
    PortalGarageVehicle,
    ServiceCatalogueItem,
)
from app.modules.operations.availability import derive_vehicle_specs
from app.modules.operations.overdue_service import late_fee_policy_description
from app.modules.portal.schemas import (
    PortalActiveRentalItem,
    PortalActivityItem,
    PortalCustomerRead,
    PortalDashboardResponse,
    PortalEnquiryEventRead,
    PortalGarageHealthSummary,
    PortalLoyaltySummary,
    PortalMaintenanceMilestone,
    PortalRecommendedCar,
    PortalRentalSummaryItem,
    PortalSeasonalOffer,
    PortalServiceTrackerItem,
    PortalSpendMonth,
)
from app.modules.portal.security import slugify_model_name

SEASONAL_OFFERS: list[PortalSeasonalOffer] = [
    PortalSeasonalOffer(
        code="UAE-SUMMER-AC",
        title_en="UAE Summer AC & Cooling Refresh",
        title_ar="باقة صيانة وتبريد المكيف الصيفية",
        subtitle_en="Complimentary 24-point condenser wash & cabin filter check with R134a regas.",
        subtitle_ar="غسيل مجاني للمكثف وفحص 24 نقطة مع إعادة تعبئة غاز التبريد الخليجي.",
        badge_en="Summer Shield",
        badge_ar="حماية الصيف",
        discount_label="AED 360 Flat",
        cta_route="/portal/services",
    ),
    PortalSeasonalOffer(
        code="WEEKLY-6FOR7",
        title_en="Book 7 Days, Pay for 6 (All SUVs)",
        title_ar="احجز 7 أيام وادفع 6 أيام لسيارات الدفع الرباعي",
        subtitle_en="Automatic weekly multiplier applied on Patrol, Prado & Range Rover models.",
        subtitle_ar="خصم أسبوعي تلقائي يُطبق على باترول وبرادو ورينج روفر.",
        badge_en="Weekly Saver",
        badge_ar="توفير أسبوعي",
        discount_label="Save 14%",
        cta_route="/portal/cars?category=suv",
    ),
    PortalSeasonalOffer(
        code="RTA-MULKIYA-PASS",
        title_en="Mulkiya Renewal & 120-Point Check",
        title_ar="خدمة تجديد الملكية والفحص الشامل",
        subtitle_en="Zero-queue RTA / ADNOC inspection concierge across Dubai, Abu Dhabi & Sharjah.",
        subtitle_ar="فحص معتمد وتجديد سريع عبر هيئة الطرق وأدنوك بدون انتظار.",
        badge_en="Zero Queue",
        badge_ar="خدمة سريعة",
        discount_label="Express Bay",
        cta_route="/portal/maintenance",
    ),
]


def _derive_service_stage(enq: PortalEnquiry, job: WorkshopJobCard | None) -> str:
    if enq.status == "completed" or (job and job.status == "completed" and job.qa_passed):
        return "ready"
    if job is not None:
        if job.status in ("in_progress", "qa_pending"):
            return "in_progress"
        return "inspecting"
    if enq.status == "approved":
        return "in_progress"
    if enq.status == "under_review":
        return "inspecting"
    return "received"


def _compute_loyalty(total_spend_aed: Decimal) -> PortalLoyaltySummary:
    spend_float = float(total_spend_aed)
    points = int(spend_float // 10)
    if points >= 1000:
        return PortalLoyaltySummary(
            tier="Platinum",
            tier_ar="بلاتينيوم",
            points=points,
            lifetime_spend_aed=round(spend_float, 2),
            next_tier=None,
            next_tier_ar=None,
            next_tier_points=None,
            progress_pct=100,
            perks_en="Priority DXB/AUH VIP handover, 15% workshop labour waiver & late-return grace.",
            perks_ar="أولوية الاستلام في دبي وأبوظبي، خصم 15% على أجور الورشة وفترة سماح ممتدة.",
        )
    if points >= 500:
        pct = min(99, max(5, int(((points - 500) / 500) * 100)))
        return PortalLoyaltySummary(
            tier="Gold",
            tier_ar="ذهبي",
            points=points,
            lifetime_spend_aed=round(spend_float, 2),
            next_tier="Platinum",
            next_tier_ar="بلاتينيوم",
            next_tier_points=1000,
            progress_pct=pct,
            perks_en="Complimentary extra driver add-on & 10% UAE workshop service discount.",
            perks_ar="إضافة سائق إضافي مجاناً وخصم 10% على خدمات الصيانة.",
        )
    if points >= 150:
        pct = min(99, max(5, int(((points - 150) / 350) * 100)))
        return PortalLoyaltySummary(
            tier="Silver",
            tier_ar="فضي",
            points=points,
            lifetime_spend_aed=round(spend_float, 2),
            next_tier="Gold",
            next_tier_ar="ذهبي",
            next_tier_points=500,
            progress_pct=pct,
            perks_en="Fast-track Abu Dhabi & Dubai branch check-in + priority AC summer slots.",
            perks_ar="أولوية إنهاء الإجراءات في فروع دبي وأبوظبي ومواعيد تكييف سريعة.",
        )
    pct = min(99, max(4, int((points / 150) * 100))) if points > 0 else 0
    return PortalLoyaltySummary(
        tier="Bronze",
        tier_ar="برونزي",
        points=points,
        lifetime_spend_aed=round(spend_float, 2),
        next_tier="Silver",
        next_tier_ar="فضي",
        next_tier_points=150,
        progress_pct=pct,
        perks_en="Earn 1 MobilityOS point per AED 10 spent on rentals & UAE servicing.",
        perks_ar="اكسب نقطة مقابل كل 10 دراهم في الحجوزات وخدمات الصيانة.",
    )


async def build_portal_dashboard(
    db: AsyncSession, *, customer: PortalCustomer
) -> PortalDashboardResponse:
    today = date.today()
    now_dt = datetime.now(UTC)
    policy = late_fee_policy_description()

    enquiries = (
        await db.scalars(
            select(PortalEnquiry)
            .where(PortalEnquiry.customer_id == customer.id)
            .order_by(desc(PortalEnquiry.created_at))
        )
    ).all()

    enq_ids = [e.id for e in enquiries]
    events_by_enq: dict = {eid: [] for eid in enq_ids}
    if enq_ids:
        ev_rows = (
            await db.scalars(
                select(PortalEnquiryEvent)
                .where(PortalEnquiryEvent.enquiry_id.in_(enq_ids))
                .order_by(asc(PortalEnquiryEvent.created_at))
            )
        ).all()
        for ev in ev_rows:
            events_by_enq.setdefault(ev.enquiry_id, []).append(ev)

    branch_ids = {e.branch_id for e in enquiries}
    veh_ids = {e.vehicle_id for e in enquiries if e.vehicle_id}
    contract_ids = {e.created_contract_id for e in enquiries if e.created_contract_id}
    job_ids = {e.created_job_card_id for e in enquiries if e.created_job_card_id}

    branches = (
        {b.id: b for b in (await db.scalars(select(Branch).where(Branch.id.in_(branch_ids)))).all()}
        if branch_ids
        else {}
    )
    enq_vehicles = (
        {v.id: v for v in (await db.scalars(select(FleetVehicle).where(FleetVehicle.id.in_(veh_ids)))).all()}
        if veh_ids
        else {}
    )
    contracts = (
        {
            c.id: c
            for c in (await db.scalars(select(RentalContract).where(RentalContract.id.in_(contract_ids)))).all()
        }
        if contract_ids
        else {}
    )
    jobs = (
        {
            j.id: j
            for j in (await db.scalars(select(WorkshopJobCard).where(WorkshopJobCard.id.in_(job_ids)))).all()
        }
        if job_ids
        else {}
    )
    svc_items = {
        s.code: s
        for s in (await db.scalars(select(ServiceCatalogueItem))).all()
    }

    active_rentals: list[PortalActiveRentalItem] = []
    upcoming_rentals: list[PortalRentalSummaryItem] = []
    past_rentals: list[PortalRentalSummaryItem] = []
    service_tracker: list[PortalServiceTrackerItem] = []
    total_spend = Decimal("0.00")

    # 6-month spend buckets (YYYY-MM -> {rental, service})
    month_keys: list[str] = []
    cursor_y, cursor_m = today.year, today.month
    for _ in range(6):
        month_keys.append(f"{cursor_y:04d}-{cursor_m:02d}")
        cursor_m -= 1
        if cursor_m == 0:
            cursor_m = 12
            cursor_y -= 1
    month_keys.reverse()
    spend_buckets: dict[str, dict[str, Decimal]] = {
        m: {"rental": Decimal("0.00"), "service": Decimal("0.00")} for m in month_keys
    }

    preferred_categories: list[str] = []
    for enq in enquiries:
        br = branches.get(enq.branch_id)
        veh = enq_vehicles.get(enq.vehicle_id) if enq.vehicle_id else None
        if veh:
            specs = derive_vehicle_specs(veh)
            preferred_categories.append(specs["canonical_category"])
            slug = slugify_model_name(veh.make, veh.model)
            veh_label = f"{veh.year} {veh.make} {veh.model}"
            plate = veh.plate_number
            daily_rate = float(veh.daily_rate_aed)
        else:
            snap = enq.quote_snapshot or {}
            slug = None
            veh_label = str(snap.get("vehicle_label") or f"{enq.vehicle_year or ''} {enq.vehicle_make or ''} {enq.vehicle_model or ''}".strip() or "UAE Mobility Vehicle")
            plate = enq.vehicle_plate
            daily_rate = float(snap.get("daily_rate_aed") or 0)

        month_str = (enq.start_date or enq.preferred_date or enq.created_at.date()).strftime("%Y-%m")

        if enq.enquiry_type == "rental" and enq.start_date and enq.end_date:
            snap = enq.quote_snapshot or {}
            days = max(1, (enq.end_date - enq.start_date).days)
            tot_val = Decimal(str(snap.get("total_aed") or (daily_rate * days * 1.05)))
            if enq.status in ("approved", "completed"):
                total_spend += tot_val
                if month_str in spend_buckets:
                    spend_buckets[month_str]["rental"] += tot_val

            linked_contract = contracts.get(enq.created_contract_id) if enq.created_contract_id else None
            eff_end = linked_contract.end_date if linked_contract else enq.end_date
            eff_start = linked_contract.start_date if linked_contract else enq.start_date
            is_active_window = (
                enq.status == "approved"
                and (linked_contract is None or linked_contract.status in ("active", "overdue"))
                and eff_start <= today
            )
            is_upcoming_window = enq.status == "approved" and eff_start > today

            if is_active_window:
                days_rem = (eff_end - today).days
                end_dt = datetime(eff_end.year, eff_end.month, eff_end.day, 18, 0, tzinfo=UTC)
                hours_rem = int((end_dt - now_dt).total_seconds() // 3600)
                is_over = days_rem < 0 or (linked_contract is not None and linked_contract.status == "overdue")
                late_days = max(0, (today - eff_end).days) if is_over else 0
                est_fee = round(late_days * daily_rate * 1.5, 2)
                active_rentals.append(
                    PortalActiveRentalItem(
                        enquiry_id=enq.id,
                        reference_code=enq.reference_code,
                        contract_number=linked_contract.contract_number if linked_contract else None,
                        vehicle_id=veh.id if veh else None,
                        slug=slug,
                        vehicle_label=veh_label,
                        plate_number=plate,
                        branch_name=br.name if br else None,
                        branch_emirate=br.emirate if br else None,
                        start_date=eff_start,
                        end_date=eff_end,
                        days_total=days,
                        days_remaining=days_rem,
                        hours_remaining=hours_rem,
                        total_aed=round(float(tot_val), 2),
                        is_overdue=is_over,
                        estimated_late_fee_aed=est_fee,
                        late_fee_policy=policy,
                        status="overdue" if is_over else "active",
                    )
                )
            elif is_upcoming_window:
                upcoming_rentals.append(
                    PortalRentalSummaryItem(
                        enquiry_id=enq.id,
                        reference_code=enq.reference_code,
                        vehicle_id=veh.id if veh else None,
                        slug=slug,
                        vehicle_label=veh_label,
                        plate_number=plate,
                        branch_name=br.name if br else None,
                        branch_emirate=br.emirate if br else None,
                        start_date=eff_start,
                        end_date=eff_end,
                        days=days,
                        daily_rate_aed=round(daily_rate, 2),
                        total_aed=round(float(tot_val), 2),
                        status=enq.status,
                    )
                )
            elif enq.status == "completed":
                past_rentals.append(
                    PortalRentalSummaryItem(
                        enquiry_id=enq.id,
                        reference_code=enq.reference_code,
                        vehicle_id=veh.id if veh else None,
                        slug=slug,
                        vehicle_label=veh_label,
                        plate_number=plate,
                        branch_name=br.name if br else None,
                        branch_emirate=br.emirate if br else None,
                        start_date=eff_start,
                        end_date=eff_end,
                        days=days,
                        daily_rate_aed=round(daily_rate, 2),
                        total_aed=round(float(tot_val), 2),
                        status=enq.status,
                    )
                )

        elif enq.enquiry_type == "service":
            svc = svc_items.get(enq.service_type or "")
            svc_price = svc.indicative_price_aed if svc else Decimal("320.00")
            if enq.status in ("approved", "completed"):
                total_spend += svc_price
                if month_str in spend_buckets:
                    spend_buckets[month_str]["service"] += svc_price
            linked_job = jobs.get(enq.created_job_card_id) if enq.created_job_card_id else None
            stage = _derive_service_stage(enq, linked_job)
            service_tracker.append(
                PortalServiceTrackerItem(
                    enquiry_id=enq.id,
                    reference_code=enq.reference_code,
                    service_code=enq.service_type,
                    service_name_en=svc.name_en if svc else (enq.service_type or "UAE Workshop Service"),
                    service_name_ar=svc.name_ar if svc else (enq.service_type or "خدمة صيانة في الإمارات"),
                    vehicle_label=veh_label,
                    vehicle_plate=enq.vehicle_plate,
                    branch_name=br.name if br else None,
                    preferred_date=enq.preferred_date,
                    stage=stage,  # type: ignore[arg-type]
                    status=enq.status,
                    indicative_price_aed=float(svc_price),
                    job_card_number=linked_job.job_number if linked_job else None,
                    events=[PortalEnquiryEventRead.model_validate(ev) for ev in events_by_enq.get(enq.id, [])],
                )
            )

    # Garage Health & Milestones
    garage_rows = (
        await db.scalars(
            select(PortalGarageVehicle)
            .where(PortalGarageVehicle.customer_id == customer.id)
            .order_by(desc(PortalGarageVehicle.created_at))
        )
    ).all()
    expiring_soon = 0
    healthy = 0
    health_penalties = 0
    milestones: list[PortalMaintenanceMilestone] = []
    for g in garage_rows:
        m_days = (g.mulkiya_expiry - today).days
        i_days = (g.insurance_expiry - today).days
        min_days = min(m_days, i_days)
        label = f"{g.year} {g.make} {g.model}"
        if min_days <= 30:
            expiring_soon += 1
            health_penalties += 25 if min_days <= 7 else 15
        else:
            healthy += 1
        milestones.append(
            PortalMaintenanceMilestone(
                plate_number=g.plate_number,
                vehicle_label=label,
                milestone_type="mulkiya",
                due_date=g.mulkiya_expiry,
                days_remaining=m_days,
                odometer_km=g.odometer_km,
            )
        )
        milestones.append(
            PortalMaintenanceMilestone(
                plate_number=g.plate_number,
                vehicle_label=label,
                milestone_type="insurance",
                due_date=g.insurance_expiry,
                days_remaining=i_days,
                odometer_km=g.odometer_km,
            )
        )
        next_km = ((g.odometer_km // 10_000) + 1) * 10_000
        est_days_service = max(14, min(180, int(((next_km - g.odometer_km) / 1500) * 30)))
        milestones.append(
            PortalMaintenanceMilestone(
                plate_number=g.plate_number,
                vehicle_label=label,
                milestone_type="service_interval",
                due_date=today + timedelta(days=est_days_service),
                days_remaining=est_days_service,
                odometer_km=next_km,
            )
        )
    milestones.sort(key=lambda m: m.days_remaining)
    health_score = 100 if not garage_rows else max(35, min(100, 100 - health_penalties))

    # Smart Rule-Based Car Recommendations (strictly available cars matching history or best UAE value)
    avail_vehicles = (
        await db.scalars(
            select(FleetVehicle)
            .where(FleetVehicle.status == "available", FleetVehicle.mulkiya_expiry > today + timedelta(days=3))
            .order_by(asc(FleetVehicle.daily_rate_aed))
            .limit(20)
        )
    ).all()
    avail_branch_ids = {v.branch_id for v in avail_vehicles}
    avail_branches = (
        {b.id: b for b in (await db.scalars(select(Branch).where(Branch.id.in_(avail_branch_ids)))).all()}
        if avail_branch_ids
        else {}
    )
    fav_cat = preferred_categories[0] if preferred_categories else "suv"
    scored_recs: list[tuple[int, FleetVehicle]] = []
    for v in avail_vehicles:
        sp = derive_vehicle_specs(v)
        cat = sp["canonical_category"]
        score = 3 if cat == fav_cat else (2 if cat in ("suv", "sedan", "ev") else 1)
        scored_recs.append((score, v))
    scored_recs.sort(key=lambda pair: (-pair[0], float(pair[1].daily_rate_aed)))

    recommended_cars: list[PortalRecommendedCar] = []
    for score, v in scored_recs[:4]:
        sp = derive_vehicle_specs(v)
        br = avail_branches.get(v.branch_id)
        if score == 3 and preferred_categories:
            r_en = f"Matches your preferred {sp['canonical_category'].upper()} rental history."
            r_ar = f"يتطابق مع سجل اختياراتك المفضل لفئة {sp['canonical_category'].upper()}."
        elif sp["fuel_type"] == "electric":
            r_en = "Zero Salik fuel savings & quiet GCC executive cabin."
            r_ar = "توفير كامل للوقود ومقصورة كهربائية هادئة للرحلات."
        else:
            r_en = f"High-value AED {float(v.daily_rate_aed):.0f}/day GCC spec ready in {br.emirate if br else 'UAE'}."
            r_ar = f"أفضل قيمة يومية بسعر {float(v.daily_rate_aed):.0f} درهم بمواصفات خليجية."
        recommended_cars.append(
            PortalRecommendedCar(
                vehicle_id=v.id,
                slug=slugify_model_name(v.make, v.model),
                make=v.make,
                model=v.model,
                year=v.year,
                category=sp["canonical_category"],
                branch_name=br.name if br else "Al Noor UAE",
                branch_emirate=br.emirate if br else "Dubai",
                daily_rate_aed=float(v.daily_rate_aed),
                reason_en=r_en,
                reason_ar=r_ar,
            )
        )

    # Activity feed + unread notification count
    overdue_alerts = (
        await db.scalars(
            select(OverdueAlertEvent)
            .where(OverdueAlertEvent.portal_customer_id == customer.id)
            .order_by(desc(OverdueAlertEvent.created_at))
            .limit(8)
        )
    ).all()

    activity: list[PortalActivityItem] = []
    unread_count = 0
    for enq in enquiries[:10]:
        if enq.is_unread_customer:
            unread_count += 1
        br = branches.get(enq.branch_id)
        activity.append(
            PortalActivityItem(
                id=str(enq.id),
                kind=enq.enquiry_type if enq.enquiry_type in ("rental", "service") else "general",  # type: ignore[arg-type]
                reference_code=enq.reference_code,
                title_en=f"{enq.reference_code} • {enq.enquiry_type.title()} ({enq.status.replace('_', ' ').title()})",
                title_ar=f"{enq.reference_code} • طلب { 'تأجير' if enq.enquiry_type == 'rental' else 'صيانة' if enq.enquiry_type == 'service' else 'عام' }",
                detail=enq.admin_reply or enq.decline_reason or enq.notes or (br.name if br else "Al Noor Mobility UAE"),
                status=enq.status,
                timestamp=enq.updated_at,
                is_unread=enq.is_unread_customer,
                route="/portal/enquiries",
            )
        )
    for al in overdue_alerts:
        unread_count += 1
        activity.append(
            PortalActivityItem(
                id=f"alert-{al.id}",
                kind="alert",
                reference_code=al.stage,
                title_en="Rental Return Reminder",
                title_ar="تذكير بموعد إعادة المركبة",
                detail=al.message_en,
                status="overdue" if "overdue" in al.stage or "escalated" in al.stage else "due_today",
                timestamp=al.created_at,
                is_unread=True,
                route="/portal",
            )
        )
    activity.sort(key=lambda a: a.timestamp, reverse=True)

    return PortalDashboardResponse(
        customer=PortalCustomerRead.model_validate(customer),
        active_rentals=active_rentals,
        upcoming_rentals=upcoming_rentals,
        past_rentals=past_rentals,
        service_tracker=service_tracker,
        garage_health=PortalGarageHealthSummary(
            health_score=health_score,
            total_vehicles=len(garage_rows),
            expiring_soon_count=expiring_soon,
            healthy_count=healthy,
            upcoming_milestones=milestones[:6],
        ),
        loyalty=_compute_loyalty(total_spend),
        spend_chart=[
            PortalSpendMonth(
                month=m,
                rental_aed=round(float(spend_buckets[m]["rental"]), 2),
                service_aed=round(float(spend_buckets[m]["service"]), 2),
                total_aed=round(float(spend_buckets[m]["rental"] + spend_buckets[m]["service"]), 2),
            )
            for m in month_keys
        ],
        recommended_cars=recommended_cars,
        seasonal_offers=SEASONAL_OFFERS,
        activity_feed=activity[:12],
        notifications_unread_count=unread_count,
    )
