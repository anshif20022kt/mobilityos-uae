from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import asc, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.security import create_portal_access_token
from app.db.session import get_db
from app.models.operations import (
    FleetVehicle,
    OverdueAlertEvent,
    RentalContract,
    WorkshopJobCard,
)
from app.models.organization import Branch, Company
from app.models.portal import (
    PortalChatMessage,
    PortalCustomer,
    PortalEnquiry,
    PortalEnquiryEvent,
    PortalGarageVehicle,
    ServiceCatalogueItem,
)
from app.modules.operations.availability import (
    build_availability_calendar,
    compute_rental_quote,
    derive_vehicle_specs,
    evaluate_vehicle_availability,
    group_by_vehicle_id,
    matches_category_filter,
)
from app.modules.operations.overdue_service import late_fee_policy_description
from app.modules.portal.assistant import generate_assistant_reply
from app.modules.portal.dashboard_service import build_portal_dashboard
from app.modules.portal.schemas import (
    ADD_ON_RATES_AED,
    PortalAddOnItem,
    PortalCarItem,
    PortalCarsResponse,
    PortalChatMessageRead,
    PortalChatRequest,
    PortalCustomerRead,
    PortalDashboardResponse,
    PortalEnquiryCreateGeneral,
    PortalEnquiryCreateRental,
    PortalEnquiryCreateService,
    PortalEnquiryEventRead,
    PortalEnquiryRead,
    PortalExtendRequest,
    PortalGarageCreate,
    PortalGarageRead,
    PortalGarageUpdate,
    PortalLoginRequest,
    PortalQuoteRead,
    PortalTokenResponse,
)
from app.modules.portal.security import (
    MAX_CHAT_MESSAGES_PER_SESSION,
    MAX_ENQUIRIES_PER_IP_PER_DAY,
    MAX_OPEN_ENQUIRIES_PER_CUSTOMER,
    MAX_PORTAL_CUSTOMERS,
    get_current_portal_customer,
    reject_honeypot,
    sanitize_plain_text,
    slugify_model_name,
    validate_syntax_email,
    validate_uae_plate,
)

portal_router = APIRouter(prefix="/portal", tags=["Customer Portal"])


def _compute_portal_quote(
    veh: FleetVehicle,
    *,
    specs: dict,
    start_date: date,
    end_date: date,
    vat_rate_pct: Decimal,
    add_ons: list[str],
) -> PortalQuoteRead:
    base_q = compute_rental_quote(
        veh,
        specs=specs,
        start_date=start_date,
        end_date=end_date,
        vat_rate_pct=vat_rate_pct,
    )
    addon_items: list[PortalAddOnItem] = []
    addons_sub = Decimal("0.00")
    for code in dict.fromkeys(add_ons):
        if code not in ADD_ON_RATES_AED:
            continue
        lbl_en, lbl_ar, daily = ADD_ON_RATES_AED[code]
        tot = (daily * Decimal(base_q.days)).quantize(Decimal("0.01"))
        addons_sub += tot
        addon_items.append(
            PortalAddOnItem(
                code=code,
                label_en=lbl_en,
                label_ar=lbl_ar,
                daily_rate_aed=daily,
                total_aed=tot,
            )
        )
    subtotal = (base_q.subtotal_aed + addons_sub).quantize(Decimal("0.01"))
    vat_amt = (subtotal * (vat_rate_pct / Decimal("100.00"))).quantize(Decimal("0.01"))
    return PortalQuoteRead(
        days=base_q.days,
        daily_rate_aed=base_q.daily_rate_aed,
        weekly_rate_aed=base_q.weekly_rate_aed,
        monthly_rate_aed=base_q.monthly_rate_aed,
        base_subtotal_aed=base_q.subtotal_aed,
        add_ons_subtotal_aed=addons_sub,
        add_ons_breakdown=addon_items,
        subtotal_aed=subtotal,
        vat_rate_pct=vat_rate_pct,
        vat_amount_aed=vat_amt,
        total_aed=subtotal + vat_amt,
        deposit_aed=base_q.deposit_aed,
        mileage_limit_km_per_day=base_q.mileage_limit_km_per_day,
    )


def _validate_portal_dates(start: date | None, end: date | None) -> tuple[date, date, bool]:
    today = date.today()
    if (start is None) != (end is None):
        raise AppError(
            code="INVALID_DATE_RANGE",
            message="Provide both pickup and return dates.",
            status_code=400,
        )
    if start is None or end is None:
        return today, today + timedelta(days=1), False
    if end <= start:
        raise AppError(
            code="INVALID_DATE_RANGE",
            message="Return date must be after pickup date.",
            status_code=400,
        )
    if (end - start).days > 365:
        raise AppError(
            code="DATE_RANGE_TOO_LONG",
            message="Booking window cannot exceed 365 days.",
            status_code=400,
        )
    return start, end, True


async def _enforce_enquiry_caps(
    db: AsyncSession, *, customer: PortalCustomer, client_ip: str | None
) -> None:
    open_count = (
        await db.scalar(
            select(func.count())
            .select_from(PortalEnquiry)
            .where(
                PortalEnquiry.customer_id == customer.id,
                PortalEnquiry.status.in_(("submitted", "under_review")),
            )
        )
        or 0
    )
    if open_count >= MAX_OPEN_ENQUIRIES_PER_CUSTOMER:
        raise AppError(
            code="CUSTOMER_ENQUIRY_CAP",
            message="Maximum of 20 open enquiries reached for this demo account.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    if client_ip:
        day_ago = datetime.now(UTC) - timedelta(days=1)
        ip_count = (
            await db.scalar(
                select(func.count())
                .select_from(PortalEnquiry)
                .where(
                    PortalEnquiry.submitted_ip == client_ip,
                    PortalEnquiry.created_at >= day_ago,
                )
            )
            or 0
        )
        if ip_count >= MAX_ENQUIRIES_PER_IP_PER_DAY:
            raise AppError(
                code="IP_DAILY_ENQUIRY_CAP",
                message="Daily enquiry limit (30/day) reached from this network.",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )


async def _serialize_enquiry(db: AsyncSession, enq: PortalEnquiry) -> PortalEnquiryRead:
    br = await db.scalar(select(Branch).where(Branch.id == enq.branch_id))
    veh = (
        await db.scalar(select(FleetVehicle).where(FleetVehicle.id == enq.vehicle_id))
        if enq.vehicle_id
        else None
    )
    events = (
        await db.scalars(
            select(PortalEnquiryEvent)
            .where(PortalEnquiryEvent.enquiry_id == enq.id)
            .order_by(asc(PortalEnquiryEvent.created_at))
        )
    ).all()
    veh_label = (
        f"{veh.year} {veh.make} {veh.model} ({veh.plate_number})"
        if veh
        else (
            f"{enq.vehicle_year or ''} {enq.vehicle_make or ''} {enq.vehicle_model or ''}".strip()
            or None
        )
    )
    return PortalEnquiryRead(
        id=enq.id,
        reference_code=enq.reference_code,
        customer_id=enq.customer_id,
        enquiry_type=enq.enquiry_type,
        status=enq.status,
        company_id=enq.company_id,
        branch_id=enq.branch_id,
        branch_code=br.code if br else None,
        branch_name=br.name if br else None,
        vehicle_id=enq.vehicle_id,
        vehicle_label=veh_label,
        start_date=enq.start_date,
        end_date=enq.end_date,
        add_ons=enq.add_ons,
        quote_snapshot=enq.quote_snapshot,
        service_type=enq.service_type,
        vehicle_make=enq.vehicle_make,
        vehicle_model=enq.vehicle_model,
        vehicle_year=enq.vehicle_year,
        vehicle_plate=enq.vehicle_plate,
        preferred_date=enq.preferred_date,
        notes=enq.notes,
        admin_reply=enq.admin_reply,
        decline_reason=enq.decline_reason,
        decided_at=enq.decided_at,
        created_contract_id=enq.created_contract_id,
        created_job_card_id=enq.created_job_card_id,
        is_unread_admin=enq.is_unread_admin,
        is_unread_customer=enq.is_unread_customer,
        created_at=enq.created_at,
        updated_at=enq.updated_at,
        events=[PortalEnquiryEventRead.model_validate(e) for e in events],
    )


@portal_router.post("/login", response_model=PortalTokenResponse, summary="Customer Portal demo sign-in")
async def portal_login(
    payload: PortalLoginRequest,
    db: AsyncSession = Depends(get_db),
) -> PortalTokenResponse:
    reject_honeypot(payload.website)
    email = validate_syntax_email(payload.email)
    clean_name = sanitize_plain_text(payload.name, max_len=120) or None

    customer = await db.scalar(select(PortalCustomer).where(PortalCustomer.email == email))
    now = datetime.now(UTC)
    if customer is None:
        total_customers = (
            await db.scalar(select(func.count()).select_from(PortalCustomer)) or 0
        )
        if total_customers >= MAX_PORTAL_CUSTOMERS:
            raise AppError(
                code="PORTAL_CUSTOMER_CAP",
                message="Demo portal customer limit reached. Reset demo environment to continue.",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        customer = PortalCustomer(email=email, name=clean_name, created_at=now, last_login_at=now)
        db.add(customer)
        await db.flush()
    else:
        customer.last_login_at = now
        if clean_name:
            customer.name = clean_name

    await db.commit()
    await db.refresh(customer)
    token, _ = create_portal_access_token(customer_id=customer.id, email=customer.email)
    return PortalTokenResponse(
        access_token=token,
        expires_in=12 * 3600,
        customer=PortalCustomerRead.model_validate(customer),
    )


@portal_router.get("/me", response_model=PortalCustomerRead, summary="Get active portal customer profile")
async def portal_me(
    customer: PortalCustomer = Depends(get_current_portal_customer),
) -> PortalCustomerRead:
    return PortalCustomerRead.model_validate(customer)


@portal_router.get("/branches", summary="List UAE branches for portal pickup/workshop selection")
async def portal_branches(
    _: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(select(Branch).where(Branch.is_active.is_(True)).order_by(Branch.code))
    ).all()
    return [
        {
            "id": str(b.id),
            "company_id": str(b.company_id),
            "code": b.code,
            "name": b.name,
            "emirate": b.emirate,
            "address": b.address,
            "phone": b.phone,
        }
        for b in rows
    ]


@portal_router.get("/cars", response_model=PortalCarsResponse, summary="Portal available rental cars & VAT add-on quote")
async def portal_list_cars(
    start: date | None = Query(default=None),
    end: date | None = Query(default=None),
    branch_id: UUID | None = Query(default=None),
    category: str | None = Query(default=None),
    fuel_type: str | None = Query(default=None),
    seats_min: int | None = Query(default=None, ge=1, le=60),
    max_daily_rate: Decimal | None = Query(default=None, gt=0),
    q: str | None = Query(default=None),
    add_ons: str | None = Query(default=None, description="Comma-separated add-on codes"),
    sort: Literal["available_first", "price_asc", "price_desc", "year_desc"] = Query(default="available_first"),
    _: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalCarsResponse:
    check_start, check_end, include_quote = _validate_portal_dates(start, end)
    selected_addons = [a.strip() for a in (add_ons or "").split(",") if a.strip()]

    stmt = select(FleetVehicle)
    if branch_id is not None:
        stmt = stmt.where(FleetVehicle.branch_id == branch_id)
    vehicles = (await db.scalars(stmt)).all()

    branches = {b.id: b for b in (await db.scalars(select(Branch))).all()}
    companies = {c.id: c for c in (await db.scalars(select(Company))).all()}
    contracts_by_veh = group_by_vehicle_id((await db.scalars(select(RentalContract))).all())
    jobs_by_veh = group_by_vehicle_id((await db.scalars(select(WorkshopJobCard))).all())

    search_term = (q or "").strip().lower()
    fuel_filter = (fuel_type or "").strip().lower()
    items: list[PortalCarItem] = []

    for veh in vehicles:
        br = branches.get(veh.branch_id)
        comp = companies.get(veh.company_id)
        if br is None or comp is None:
            continue
        specs = derive_vehicle_specs(veh)
        state, reason, next_avail, _ = evaluate_vehicle_availability(
            veh,
            contracts=contracts_by_veh.get(veh.id, []),
            workshop_jobs=jobs_by_veh.get(veh.id, []),
            check_start=check_start,
            check_end=check_end,
        )
        if category and not matches_category_filter(veh, specs["canonical_category"], category):
            continue
        if fuel_filter and specs["fuel_type"].lower() != fuel_filter:
            continue
        if seats_min is not None and specs["seats"] < seats_min:
            continue
        if max_daily_rate is not None and veh.daily_rate_aed > max_daily_rate:
            continue
        if search_term:
            haystack = f"{veh.make} {veh.model} {veh.plate_number} {specs['colour']} {br.name} {br.emirate}".lower()
            if search_term not in haystack:
                continue

        quote = (
            _compute_portal_quote(
                veh,
                specs=specs,
                start_date=check_start,
                end_date=check_end,
                vat_rate_pct=comp.vat_rate,
                add_ons=selected_addons,
            )
            if include_quote
            else None
        )
        items.append(
            PortalCarItem(
                id=veh.id,
                slug=slugify_model_name(veh.model),
                company_id=comp.id,
                company_code=comp.code,
                branch_id=br.id,
                branch_code=br.code,
                branch_name=br.name,
                branch_emirate=br.emirate,
                plate_number=veh.plate_number,
                make=veh.make,
                model=veh.model,
                year=veh.year,
                category=veh.category,
                canonical_category=specs["canonical_category"],
                daily_rate_aed=veh.daily_rate_aed,
                weekly_rate_aed=specs["weekly_rate_aed"],
                monthly_rate_aed=specs["monthly_rate_aed"],
                deposit_aed=specs["deposit_aed"],
                seats=specs["seats"],
                transmission=specs["transmission"],
                fuel_type=specs["fuel_type"],
                colour=specs["colour"],
                features=specs["features"],
                mileage_limit_km_per_day=specs["mileage_limit_km_per_day"],
                availability_state=state,
                unavailable_reason=reason,
                next_available_date=next_avail,
                quote=quote,
            )
        )

    if sort == "price_asc":
        items.sort(key=lambda x: (float(x.daily_rate_aed), x.make))
    elif sort == "price_desc":
        items.sort(key=lambda x: (-float(x.daily_rate_aed), x.make))
    elif sort == "year_desc":
        items.sort(key=lambda x: (-x.year, float(x.daily_rate_aed)))
    else:
        items.sort(
            key=lambda x: (
                0 if x.availability_state == "available" else 1 if x.availability_state == "rented_until" else 2,
                float(x.daily_rate_aed),
            )
        )

    best_car = None
    avail_only = [i for i in items if i.availability_state == "available"]
    if avail_only:
        best_car = min(
            avail_only,
            key=lambda x: (
                float(x.quote.total_aed) if x.quote else float(x.daily_rate_aed),
                -x.seats,
            ),
        )

    return PortalCarsResponse(
        items=items,
        total=len(items),
        available_count=sum(1 for i in items if i.availability_state == "available"),
        start_date=check_start if include_quote else None,
        end_date=check_end if include_quote else None,
        best_value_car_id=best_car.id if best_car else None,
        best_value_reason_en=(
            f"Best Value for Your Dates: AED {float(best_car.daily_rate_aed):.0f}/day • {best_car.seats} seats • {best_car.fuel_type.title()} (Rule-Based)"
            if best_car
            else None
        ),
        best_value_reason_ar=(
            f"أفضل قيمة لتواريخك: {float(best_car.daily_rate_aed):.0f} درهم/يوم • {best_car.seats} مقاعد (اختيار ذكي)"
            if best_car
            else None
        ),
    )


@portal_router.get("/cars/{vehicle_id}/calendar", summary="90-day vehicle availability for portal customers")
async def portal_car_calendar(
    vehicle_id: UUID,
    days: int = Query(default=90, ge=1, le=180),
    _: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
):
    veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == vehicle_id))
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found.", status_code=404)
    br = await db.scalar(select(Branch).where(Branch.id == veh.branch_id))
    if br is None:
        raise AppError(code="BRANCH_NOT_FOUND", message="Branch not found.", status_code=404)
    contracts = (await db.scalars(select(RentalContract).where(RentalContract.vehicle_id == veh.id))).all()
    jobs = (await db.scalars(select(WorkshopJobCard).where(WorkshopJobCard.vehicle_id == veh.id))).all()
    return build_availability_calendar(
        veh,
        branch=br,
        contracts=contracts,
        workshop_jobs=jobs,
        start_date=date.today(),
        num_days=days,
        include_renter_details=False,
    )


@portal_router.get("/services", summary="List active UAE service catalogue items for portal customers")
async def portal_services(
    _: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            select(ServiceCatalogueItem)
            .where(ServiceCatalogueItem.is_active.is_(True))
            .order_by(asc(ServiceCatalogueItem.sort_order))
        )
    ).all()
    return [
        {
            "id": str(s.id),
            "code": s.code,
            "name_en": s.name_en,
            "name_ar": s.name_ar,
            "category": s.category,
            "description_en": s.description_en,
            "description_ar": s.description_ar,
            "indicative_price_aed": float(s.indicative_price_aed),
            "duration_minutes": s.duration_minutes,
        }
        for s in rows
    ]


@portal_router.get("/enquiries", response_model=list[PortalEnquiryRead], summary="List my customer portal enquiries")
async def list_my_enquiries(
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> list[PortalEnquiryRead]:
    rows = (
        await db.scalars(
            select(PortalEnquiry)
            .where(PortalEnquiry.customer_id == customer.id)
            .order_by(desc(PortalEnquiry.created_at))
        )
    ).all()
    return [await _serialize_enquiry(db, r) for r in rows]


@portal_router.post(
    "/enquiries/rental",
    response_model=PortalEnquiryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Submit a vehicle rental booking enquiry (re-checks live availability)",
)
async def create_rental_enquiry(
    payload: PortalEnquiryCreateRental,
    request: Request,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalEnquiryRead:
    reject_honeypot(payload.website)
    check_start, check_end, _ = _validate_portal_dates(payload.start_date, payload.end_date)
    client_ip = request.client.host if request.client else None
    await _enforce_enquiry_caps(db, customer=customer, client_ip=client_ip)

    veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == payload.vehicle_id))
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Selected vehicle not found.", status_code=404)

    contracts = (await db.scalars(select(RentalContract).where(RentalContract.vehicle_id == veh.id))).all()
    jobs = (await db.scalars(select(WorkshopJobCard).where(WorkshopJobCard.vehicle_id == veh.id))).all()
    avail_state, reason, _, _ = evaluate_vehicle_availability(
        veh, contracts=contracts, workshop_jobs=jobs, check_start=check_start, check_end=check_end
    )
    if avail_state != "available":
        raise AppError(
            code="VEHICLE_UNAVAILABLE",
            message=reason or "Selected vehicle is not available for the requested dates.",
            status_code=status.HTTP_409_CONFLICT,
        )

    target_branch_id = payload.branch_id or veh.branch_id
    branch = await db.scalar(select(Branch).where(Branch.id == target_branch_id))
    if branch is None:
        raise AppError(code="BRANCH_NOT_FOUND", message="Selected branch not found.", status_code=404)
    company = await db.scalar(select(Company).where(Company.id == branch.company_id))

    specs = derive_vehicle_specs(veh)
    quote = _compute_portal_quote(
        veh,
        specs=specs,
        start_date=check_start,
        end_date=check_end,
        vat_rate_pct=company.vat_rate if company else Decimal("5.00"),
        add_ons=list(payload.add_ons),
    )

    clean_notes = sanitize_plain_text(payload.notes, max_len=1000)
    ref_code = f"ENQ-R-{datetime.now(UTC).strftime('%Y%m%d%H%M%S%f')[:18]}"
    enq = PortalEnquiry(
        reference_code=ref_code,
        customer_id=customer.id,
        enquiry_type="rental",
        status="submitted",
        company_id=branch.company_id,
        branch_id=branch.id,
        vehicle_id=veh.id,
        start_date=check_start,
        end_date=check_end,
        add_ons=list(dict.fromkeys(payload.add_ons)),
        quote_snapshot={
            **quote.model_dump(mode="json"),
            "vehicle_label": f"{veh.year} {veh.make} {veh.model}",
            "plate_number": veh.plate_number,
        },
        notes=clean_notes,
        submitted_ip=client_ip,
        is_unread_admin=True,
        is_unread_customer=False,
    )
    db.add(enq)
    await db.flush()
    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="customer",
            actor_label=customer.name or customer.email,
            event_type="submitted",
            status_to="submitted",
            note=clean_notes or f"Rental enquiry for {veh.make} {veh.model} ({check_start} to {check_end})",
        )
    )
    await db.commit()
    await db.refresh(enq)
    return await _serialize_enquiry(db, enq)


@portal_router.post(
    "/enquiries/service",
    response_model=PortalEnquiryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Submit a workshop service booking enquiry with UAE plate validation",
)
async def create_service_enquiry(
    payload: PortalEnquiryCreateService,
    request: Request,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalEnquiryRead:
    reject_honeypot(payload.website)
    client_ip = request.client.host if request.client else None
    await _enforce_enquiry_caps(db, customer=customer, client_ip=client_ip)

    plate = validate_uae_plate(payload.vehicle_plate)
    make = sanitize_plain_text(payload.vehicle_make, max_len=64) or ""
    model = sanitize_plain_text(payload.vehicle_model, max_len=80) or ""
    service_type = sanitize_plain_text(payload.service_type, max_len=80) or "SRV-OIL-FILTER"
    clean_notes = sanitize_plain_text(payload.notes, max_len=1000)

    if payload.preferred_date < date.today():
        raise AppError(
            code="INVALID_PREFERRED_DATE",
            message="Preferred workshop date cannot be in the past.",
            status_code=400,
        )

    branch = None
    if payload.branch_id:
        branch = await db.scalar(select(Branch).where(Branch.id == payload.branch_id))
    if branch is None:
        branch = await db.scalar(select(Branch).where(Branch.code == "SHJ-IND")) or await db.scalar(select(Branch).limit(1))
    if branch is None:
        raise AppError(code="BRANCH_NOT_FOUND", message="No workshop branch available.", status_code=404)

    ref_code = f"ENQ-S-{datetime.now(UTC).strftime('%Y%m%d%H%M%S%f')[:18]}"
    enq = PortalEnquiry(
        reference_code=ref_code,
        customer_id=customer.id,
        enquiry_type="service",
        status="submitted",
        company_id=branch.company_id,
        branch_id=branch.id,
        service_type=service_type,
        vehicle_make=make,
        vehicle_model=model,
        vehicle_year=payload.vehicle_year,
        vehicle_plate=plate,
        preferred_date=payload.preferred_date,
        notes=clean_notes,
        submitted_ip=client_ip,
        is_unread_admin=True,
        is_unread_customer=False,
    )
    db.add(enq)
    await db.flush()
    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="customer",
            actor_label=customer.name or customer.email,
            event_type="submitted",
            status_to="submitted",
            note=clean_notes or f"Service enquiry {service_type} for {make} {model} ({plate})",
        )
    )
    await db.commit()
    await db.refresh(enq)
    return await _serialize_enquiry(db, enq)


@portal_router.post(
    "/enquiries/general",
    response_model=PortalEnquiryRead,
    status_code=status.HTTP_201_CREATED,
    summary="Submit a general customer enquiry",
)
async def create_general_enquiry(
    payload: PortalEnquiryCreateGeneral,
    request: Request,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalEnquiryRead:
    reject_honeypot(payload.website)
    client_ip = request.client.host if request.client else None
    await _enforce_enquiry_caps(db, customer=customer, client_ip=client_ip)

    clean_notes = sanitize_plain_text(payload.notes, max_len=1000) or "General customer enquiry"
    branch = (
        await db.scalar(select(Branch).where(Branch.id == payload.branch_id))
        if payload.branch_id
        else await db.scalar(select(Branch).where(Branch.code == "DXB-HQ")) or await db.scalar(select(Branch).limit(1))
    )
    if branch is None:
        raise AppError(code="BRANCH_NOT_FOUND", message="Branch not found.", status_code=404)

    ref_code = f"ENQ-G-{datetime.now(UTC).strftime('%Y%m%d%H%M%S%f')[:18]}"
    enq = PortalEnquiry(
        reference_code=ref_code,
        customer_id=customer.id,
        enquiry_type="general",
        status="submitted",
        company_id=branch.company_id,
        branch_id=branch.id,
        notes=clean_notes,
        submitted_ip=client_ip,
        is_unread_admin=True,
        is_unread_customer=False,
    )
    db.add(enq)
    await db.flush()
    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="customer",
            actor_label=customer.name or customer.email,
            event_type="submitted",
            status_to="submitted",
            note=clean_notes,
        )
    )
    await db.commit()
    await db.refresh(enq)
    return await _serialize_enquiry(db, enq)


@portal_router.get("/enquiries/{enquiry_id}", response_model=PortalEnquiryRead, summary="Read my specific enquiry")
async def get_my_enquiry(
    enquiry_id: UUID,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalEnquiryRead:
    enq = await db.scalar(
        select(PortalEnquiry).where(
            PortalEnquiry.id == enquiry_id,
            PortalEnquiry.customer_id == customer.id,
        )
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Enquiry not found.", status_code=404)
    return await _serialize_enquiry(db, enq)


@portal_router.post("/enquiries/{enquiry_id}/mark-read", response_model=PortalEnquiryRead)
async def mark_my_enquiry_read(
    enquiry_id: UUID,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalEnquiryRead:
    enq = await db.scalar(
        select(PortalEnquiry).where(
            PortalEnquiry.id == enquiry_id,
            PortalEnquiry.customer_id == customer.id,
        )
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Enquiry not found.", status_code=404)
    enq.is_unread_customer = False
    await db.commit()
    await db.refresh(enq)
    return await _serialize_enquiry(db, enq)


@portal_router.get(
    "/dashboard",
    response_model=PortalDashboardResponse,
    summary="Rich customer-scoped portal dashboard (active countdowns, service tracker, garage health, loyalty, spend)",
)
async def get_portal_dashboard(
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalDashboardResponse:
    return await build_portal_dashboard(db, customer=customer)


@portal_router.post(
    "/rentals/{enquiry_id}/extend-request",
    response_model=PortalEnquiryRead,
    summary="Customer requests extension of an active or approved rental (routed to Customer Desk for approval)",
)
async def request_rental_extension(
    enquiry_id: UUID,
    payload: PortalExtendRequest,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalEnquiryRead:
    enq = await db.scalar(
        select(PortalEnquiry).where(
            PortalEnquiry.id == enquiry_id,
            PortalEnquiry.customer_id == customer.id,
        )
    )
    if enq is None or enq.enquiry_type != "rental":
        raise AppError(code="RENTAL_NOT_FOUND", message="Rental booking not found.", status_code=404)
    if enq.status not in ("approved", "under_review"):
        raise AppError(
            code="EXTENSION_NOT_ELIGIBLE",
            message="Only active or approved rentals can request an extension.",
            status_code=400,
        )
    current_end = enq.end_date or date.today()
    if payload.new_end_date <= current_end:
        raise AppError(
            code="INVALID_EXTENSION_DATE",
            message="New return date must be after your current scheduled return date.",
            status_code=400,
        )
    if (payload.new_end_date - current_end).days > 90:
        raise AppError(
            code="EXTENSION_WINDOW_TOO_LONG",
            message="Single extension requests are capped at 90 days.",
            status_code=400,
        )

    if enq.vehicle_id:
        veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == enq.vehicle_id))
        if veh is not None:
            contracts = (
                await db.scalars(select(RentalContract).where(RentalContract.vehicle_id == veh.id))
            ).all()
            jobs = (
                await db.scalars(select(WorkshopJobCard).where(WorkshopJobCard.vehicle_id == veh.id))
            ).all()
            # Exclude customer's own linked contract from conflict check
            other_contracts = [c for c in contracts if c.id != enq.created_contract_id]
            avail_state, reason, _, _ = evaluate_vehicle_availability(
                veh,
                contracts=other_contracts,
                workshop_jobs=jobs,
                check_start=current_end,
                check_end=payload.new_end_date,
            )
            if avail_state != "available":
                raise AppError(
                    code="EXTENSION_UNAVAILABLE",
                    message=reason or "Vehicle has a conflicting reservation during the requested extension window.",
                    status_code=status.HTTP_409_CONFLICT,
                )

    clean_note = sanitize_plain_text(payload.notes, max_len=380)
    event_note = f"Customer requested extension through {payload.new_end_date.isoformat()}"
    if clean_note:
        event_note = f"{event_note} — {clean_note}"

    enq.is_unread_admin = True
    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="customer",
            actor_label=customer.name or customer.email,
            event_type="extension_requested",
            status_from=enq.status,
            status_to=enq.status,
            note=event_note,
        )
    )
    await db.commit()
    await db.refresh(enq)
    return await _serialize_enquiry(db, enq)


@portal_router.post(
    "/notifications/mark-all-read",
    summary="Mark all unread customer enquiry notifications as read",
)
async def mark_all_portal_notifications_read(
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> dict:
    unread = (
        await db.scalars(
            select(PortalEnquiry).where(
                PortalEnquiry.customer_id == customer.id,
                PortalEnquiry.is_unread_customer.is_(True),
            )
        )
    ).all()
    for row in unread:
        row.is_unread_customer = False
    await db.commit()
    return {"updated_count": len(unread)}


@portal_router.get("/notifications", summary="In-portal notifications for status changes and overdue alerts")
async def portal_notifications(
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            select(PortalEnquiry)
            .where(
                PortalEnquiry.customer_id == customer.id,
                PortalEnquiry.is_unread_customer.is_(True),
            )
            .order_by(desc(PortalEnquiry.updated_at))
        )
    ).all()
    items = [
        {
            "id": str(r.id),
            "type": "enquiry",
            "reference_code": r.reference_code,
            "status": r.status,
            "message": r.admin_reply or r.decline_reason or f"Status updated to {r.status}",
            "updated_at": r.updated_at.isoformat(),
        }
        for r in rows
    ]

    overdue_alerts = (
        await db.scalars(
            select(OverdueAlertEvent)
            .where(OverdueAlertEvent.portal_customer_id == customer.id)
            .order_by(desc(OverdueAlertEvent.created_at))
            .limit(10)
        )
    ).all()
    policy = late_fee_policy_description()
    for al in overdue_alerts:
        items.append(
            {
                "id": f"rental-alert-{al.id}",
                "type": "rental_alert",
                "reference_code": al.stage,
                "status": "overdue" if "overdue" in al.stage or "escalated" in al.stage else "due_today",
                "message": f"{al.message_en} ({policy})",
                "message_ar": al.message_ar,
                "estimated_late_fee_aed": float(al.estimated_late_fee_aed),
                "updated_at": al.created_at.isoformat(),
            }
        )
    return items


# --- Garage CRUD ---
def _serialize_garage(row: PortalGarageVehicle) -> PortalGarageRead:
    today = date.today()
    return PortalGarageRead(
        id=row.id,
        customer_id=row.customer_id,
        make=row.make,
        model=row.model,
        year=row.year,
        plate_number=row.plate_number,
        mulkiya_expiry=row.mulkiya_expiry,
        insurance_expiry=row.insurance_expiry,
        odometer_km=row.odometer_km,
        notes=row.notes,
        mulkiya_days_remaining=(row.mulkiya_expiry - today).days,
        insurance_days_remaining=(row.insurance_expiry - today).days,
        created_at=row.created_at,
    )


@portal_router.get("/garage", response_model=list[PortalGarageRead])
async def list_garage_vehicles(
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> list[PortalGarageRead]:
    rows = (
        await db.scalars(
            select(PortalGarageVehicle)
            .where(PortalGarageVehicle.customer_id == customer.id)
            .order_by(desc(PortalGarageVehicle.created_at))
        )
    ).all()
    return [_serialize_garage(r) for r in rows]


@portal_router.post("/garage", response_model=PortalGarageRead, status_code=status.HTTP_201_CREATED)
async def add_garage_vehicle(
    payload: PortalGarageCreate,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalGarageRead:
    existing_count = (
        await db.scalar(
            select(func.count())
            .select_from(PortalGarageVehicle)
            .where(PortalGarageVehicle.customer_id == customer.id)
        )
        or 0
    )
    if existing_count >= 15:
        raise AppError(code="GARAGE_CAP", message="Maximum 15 vehicles per customer garage.", status_code=400)

    row = PortalGarageVehicle(
        customer_id=customer.id,
        make=sanitize_plain_text(payload.make, max_len=64) or "Vehicle",
        model=sanitize_plain_text(payload.model, max_len=80) or "Model",
        year=payload.year,
        plate_number=validate_uae_plate(payload.plate_number),
        mulkiya_expiry=payload.mulkiya_expiry,
        insurance_expiry=payload.insurance_expiry,
        odometer_km=payload.odometer_km,
        notes=sanitize_plain_text(payload.notes, max_len=500),
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize_garage(row)


@portal_router.patch("/garage/{vehicle_id}", response_model=PortalGarageRead)
async def update_garage_vehicle(
    vehicle_id: UUID,
    payload: PortalGarageUpdate,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> PortalGarageRead:
    row = await db.scalar(
        select(PortalGarageVehicle).where(
            PortalGarageVehicle.id == vehicle_id,
            PortalGarageVehicle.customer_id == customer.id,
        )
    )
    if row is None:
        raise AppError(code="GARAGE_VEHICLE_NOT_FOUND", message="Garage vehicle not found.", status_code=404)
    if payload.mulkiya_expiry is not None:
        row.mulkiya_expiry = payload.mulkiya_expiry
    if payload.insurance_expiry is not None:
        row.insurance_expiry = payload.insurance_expiry
    if payload.odometer_km is not None:
        row.odometer_km = payload.odometer_km
    if payload.notes is not None:
        row.notes = sanitize_plain_text(payload.notes, max_len=500)
    await db.commit()
    await db.refresh(row)
    return _serialize_garage(row)


@portal_router.delete("/garage/{vehicle_id}")
async def delete_garage_vehicle(
    vehicle_id: UUID,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> dict:
    row = await db.scalar(
        select(PortalGarageVehicle).where(
            PortalGarageVehicle.id == vehicle_id,
            PortalGarageVehicle.customer_id == customer.id,
        )
    )
    if row is None:
        raise AppError(code="GARAGE_VEHICLE_NOT_FOUND", message="Garage vehicle not found.", status_code=404)
    await db.delete(row)
    await db.commit()
    return {"deleted": True, "id": str(vehicle_id)}


@portal_router.get("/policy")
async def get_portal_policy() -> dict:
    from app.core.demo_policy import get_demo_policy

    return get_demo_policy()


# --- Assistant Chat ---
@portal_router.get("/chat", response_model=list[PortalChatMessageRead])
async def get_portal_chat_history(
    session_id: str = Query(default="default", max_length=64),
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> list[PortalChatMessageRead]:
    rows = (
        await db.scalars(
            select(PortalChatMessage)
            .where(
                PortalChatMessage.customer_id == customer.id,
                PortalChatMessage.session_id == session_id,
            )
            .order_by(asc(PortalChatMessage.created_at))
        )
    ).all()
    return [PortalChatMessageRead.model_validate(r) for r in rows]


@portal_router.post("/chat", response_model=list[PortalChatMessageRead])
async def post_portal_chat_message(
    payload: PortalChatRequest,
    customer: PortalCustomer = Depends(get_current_portal_customer),
    db: AsyncSession = Depends(get_db),
) -> list[PortalChatMessageRead]:
    reject_honeypot(payload.website)
    clean_msg = sanitize_plain_text(payload.message, max_len=600)
    if not clean_msg:
        raise AppError(code="EMPTY_MESSAGE", message="Please enter a message.", status_code=400)

    msg_count = (
        await db.scalar(
            select(func.count())
            .select_from(PortalChatMessage)
            .where(
                PortalChatMessage.customer_id == customer.id,
                PortalChatMessage.session_id == payload.session_id,
            )
        )
        or 0
    )
    if msg_count >= MAX_CHAT_MESSAGES_PER_SESSION:
        raise AppError(
            code="CHAT_SESSION_CAP",
            message="Chat session message cap reached. Start a new session or open an enquiry.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    reply_text, lang, intent, chips, car_cards, confidence, entities = await generate_assistant_reply(
        db,
        customer=customer,
        message=clean_msg,
        session_id=payload.session_id,
        language_pref=payload.language,
    )

    user_row = PortalChatMessage(
        customer_id=customer.id,
        session_id=payload.session_id,
        role="user",
        language=lang,
        intent=intent,
        content=clean_msg,
        confidence_score=confidence,
        extracted_entities=entities,
    )
    bot_row = PortalChatMessage(
        customer_id=customer.id,
        session_id=payload.session_id,
        role="assistant",
        language=lang,
        intent=intent,
        content=reply_text,
        suggested_actions=chips,
        car_cards=car_cards,
        confidence_score=confidence,
        extracted_entities=entities,
    )
    db.add(user_row)
    db.add(bot_row)
    await db.commit()
    await db.refresh(user_row)
    await db.refresh(bot_row)
    return [PortalChatMessageRead.model_validate(user_row), PortalChatMessageRead.model_validate(bot_row)]
