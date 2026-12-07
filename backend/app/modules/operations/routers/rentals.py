from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, deny_branch_access, require_permission
from app.db.session import get_db
from app.models.operations import (
    CrmCustomer,
    FinanceInvoice,
    FleetVehicle,
    RentalContract,
    WorkshopJobCard,
)
from app.models.organization import Branch
from app.modules.operations.availability import (
    build_availability_calendar,
    build_available_vehicle_item,
    compute_rental_quote,
    derive_vehicle_specs,
    group_by_vehicle_id,
    matches_category_filter,
)
from app.modules.operations.helpers import apply_branch_scope
from app.modules.operations.schemas import (
    AvailableVehiclesResponse,
    RentalContractCreate,
    RentalContractRead,
    RentalExtendRequest,
    RentalReturnRequest,
    VehicleAvailabilityCalendarResponse,
)
from app.services.audit_service import record_audit_event
from app.services.pdf_export import generate_enterprise_pdf

router = APIRouter(prefix="/rentals", tags=["Rentals & Contracts"])


@router.get("/summary", summary="Rental contracts KPIs & overdue alerts")
async def rentals_summary(
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    contracts = (await db.scalars(apply_branch_scope(select(RentalContract), RentalContract, ctx))).all()
    today = date.today()
    overdue = [c for c in contracts if c.status == "overdue" or (c.status == "active" and c.end_date < today)]
    return {
        "total_contracts": len(contracts),
        "active_contracts": sum(1 for c in contracts if c.status == "active"),
        "overdue_contracts": len(overdue),
        "completed_contracts": sum(1 for c in contracts if c.status == "completed"),
        "contracted_revenue_aed": round(sum(float(c.total_aed) for c in contracts), 2),
        "deposits_held_aed": round(sum(float(c.deposit_aed) for c in contracts if c.status in ("active", "overdue")), 2),
    }


@router.get("/contracts", response_model=list[RentalContractRead])
async def list_contracts(
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> list[RentalContractRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(RentalContract), RentalContract, ctx).order_by(desc(RentalContract.created_at))
        )
    ).all()
    return [RentalContractRead.model_validate(r) for r in rows]


@router.post("/contracts", response_model=RentalContractRead, status_code=status.HTTP_201_CREATED)
async def create_contract(
    payload: RentalContractCreate,
    ctx: TenantContext = Depends(require_permission("rentals:write")),
    db: AsyncSession = Depends(get_db),
) -> RentalContractRead:
    if payload.end_date <= payload.start_date:
        raise AppError(code="INVALID_DATE_RANGE", message="end_date must be after start_date.", status_code=400)

    cust = await db.scalar(
        apply_branch_scope(select(CrmCustomer).where(CrmCustomer.id == payload.customer_id), CrmCustomer, ctx)
    )
    if cust is None:
        raise AppError(code="CUSTOMER_NOT_FOUND", message="Customer not found in active scope.", status_code=404)

    veh = await db.scalar(
        apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == payload.vehicle_id), FleetVehicle, ctx)
    )
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found in active scope.", status_code=404)
    if payload.end_date <= payload.start_date:
        raise AppError(
            code="INVALID_DATE_RANGE",
            message="Rental end date must be after start date.",
            status_code=400,
        )
    if (payload.end_date - payload.start_date).days > 365:
        raise AppError(
            code="DATE_RANGE_TOO_LONG",
            message="Rental contract duration cannot exceed 365 days per booking.",
            status_code=400,
        )
    if veh.status != "available":
        raise AppError(code="VEHICLE_UNAVAILABLE", message=f"Vehicle {veh.plate_number} is currently '{veh.status}'.", status_code=409)

    overlapping_contract = await db.scalar(
        select(RentalContract).where(
            RentalContract.vehicle_id == veh.id,
            RentalContract.status.in_(("active", "overdue", "reserved")),
            RentalContract.start_date < payload.end_date,
            RentalContract.end_date > payload.start_date,
        )
    )
    if overlapping_contract is not None:
        raise AppError(
            code="VEHICLE_DATE_OVERLAP",
            message=f"Vehicle {veh.plate_number} overlaps existing contract {overlapping_contract.contract_number}.",
            status_code=409,
        )

    days = (payload.end_date - payload.start_date).days
    subtotal = (veh.daily_rate_aed * Decimal(days)).quantize(Decimal("0.01"))
    vat_rate = ctx.company.vat_rate / Decimal("100.00")
    vat_amt = (subtotal * vat_rate).quantize(Decimal("0.01"))
    total = subtotal + vat_amt

    c_num = f"CNT-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}"
    contract = RentalContract(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        contract_number=c_num,
        customer_id=cust.id,
        vehicle_id=veh.id,
        driver_name=payload.driver_name,
        driver_license_no=payload.driver_license_no,
        start_date=payload.start_date,
        end_date=payload.end_date,
        daily_rate_aed=veh.daily_rate_aed,
        deposit_aed=payload.deposit_aed,
        subtotal_aed=subtotal,
        vat_amount_aed=vat_amt,
        total_aed=total,
        paid_aed=payload.deposit_aed,
        status="active",
        handover_notes=payload.handover_notes,
    )
    veh.status = "rented"
    db.add(contract)
    await db.flush()

    await record_audit_event(
        db,
        action="rentals:contract_created",
        resource_type="rental_contract",
        resource_id=contract.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        after_state={"contract_number": c_num, "plate": veh.plate_number, "total_aed": str(total)},
    )
    await db.commit()
    await db.refresh(contract)
    return RentalContractRead.model_validate(contract)


@router.post("/contracts/{contract_id}/extend", response_model=RentalContractRead)
async def extend_contract(
    contract_id: UUID,
    payload: RentalExtendRequest,
    ctx: TenantContext = Depends(require_permission("rentals:write")),
    db: AsyncSession = Depends(get_db),
) -> RentalContractRead:
    contract = await db.scalar(
        apply_branch_scope(select(RentalContract).where(RentalContract.id == contract_id), RentalContract, ctx)
    )
    if contract is None:
        raise AppError(code="CONTRACT_NOT_FOUND", message="Rental contract not found.", status_code=404)
    if payload.new_end_date <= contract.end_date:
        raise AppError(code="INVALID_EXTENSION_DATE", message="new_end_date must be after current end_date.", status_code=400)

    contract.end_date = payload.new_end_date
    days = (contract.end_date - contract.start_date).days
    contract.subtotal_aed = (contract.daily_rate_aed * Decimal(days)).quantize(Decimal("0.01"))
    contract.vat_amount_aed = (contract.subtotal_aed * (ctx.company.vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
    contract.total_aed = contract.subtotal_aed + contract.vat_amount_aed
    if contract.status == "overdue" and contract.end_date >= date.today():
        contract.status = "active"

    await record_audit_event(
        db,
        action="rentals:contract_extended",
        resource_type="rental_contract",
        resource_id=contract.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=contract.branch_id,
        after_state={"new_end_date": payload.new_end_date.isoformat(), "total_aed": str(contract.total_aed)},
    )
    await db.commit()
    await db.refresh(contract)
    return RentalContractRead.model_validate(contract)


@router.post("/contracts/{contract_id}/return", response_model=RentalContractRead)
async def return_contract_vehicle(
    contract_id: UUID,
    payload: RentalReturnRequest,
    ctx: TenantContext = Depends(require_permission("rentals:write")),
    db: AsyncSession = Depends(get_db),
) -> RentalContractRead:
    contract = await db.scalar(
        apply_branch_scope(select(RentalContract).where(RentalContract.id == contract_id), RentalContract, ctx)
    )
    if contract is None:
        raise AppError(code="CONTRACT_NOT_FOUND", message="Rental contract not found.", status_code=404)
    if contract.status == "completed":
        raise AppError(code="ALREADY_RETURNED", message="Contract is already completed.", status_code=409)

    veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == contract.vehicle_id))
    if veh:
        veh.status = "available"

    if payload.extra_charges_aed > 0:
        contract.subtotal_aed += payload.extra_charges_aed
        contract.vat_amount_aed = (contract.subtotal_aed * (ctx.company.vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
        contract.total_aed = contract.subtotal_aed + contract.vat_amount_aed

    contract.status = "completed"
    contract.return_notes = payload.return_notes

    # Generate customer tax invoice linked to contract (local_pending_odoo)
    inv = FinanceInvoice(
        company_id=ctx.company.id,
        branch_id=contract.branch_id,
        invoice_number=f"INV-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        invoice_type="customer_invoice",
        customer_id=contract.customer_id,
        contract_id=contract.id,
        issue_date=date.today(),
        due_date=date.today() + timedelta(days=15),
        subtotal_aed=contract.subtotal_aed,
        vat_rate=ctx.company.vat_rate,
        vat_amount_aed=contract.vat_amount_aed,
        total_aed=contract.total_aed,
        paid_aed=contract.paid_aed,
        status="paid" if contract.paid_aed >= contract.total_aed else "issued",
        sync_status="local_pending_odoo",
    )
    db.add(inv)
    await db.flush()

    await record_audit_event(
        db,
        action="rentals:vehicle_returned",
        resource_type="rental_contract",
        resource_id=contract.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=contract.branch_id,
        after_state={"invoice_number": inv.invoice_number, "total_aed": str(contract.total_aed)},
    )
    await db.commit()
    await db.refresh(contract)
    return RentalContractRead.model_validate(contract)


@router.get("/contracts/{contract_id}/pdf", summary="Export Rental Agreement Summary PDF")
async def export_contract_pdf(
    contract_id: UUID,
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    contract = await db.scalar(
        apply_branch_scope(select(RentalContract).where(RentalContract.id == contract_id), RentalContract, ctx)
    )
    if contract is None:
        raise AppError(code="CONTRACT_NOT_FOUND", message="Rental contract not found in active scope.", status_code=404)

    veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == contract.vehicle_id))
    cust = await db.scalar(select(CrmCustomer).where(CrmCustomer.id == contract.customer_id))
    pdf_bytes = generate_enterprise_pdf(
        title=f"UAE RENTAL AGREEMENT: {contract.contract_number}",
        subtitle=f"TRN: {ctx.company.trn} | Status: {contract.status.upper()}",
        company_name=ctx.company.name,
        metadata=[
            ("Contract #", contract.contract_number),
            ("Customer", cust.name if cust else str(contract.customer_id)),
            ("Driver Name", contract.driver_name),
            ("UAE Licence #", contract.driver_license_no),
            ("Vehicle Plate", veh.plate_number if veh else "Assigned Unit"),
            ("Rental Period", f"{contract.start_date} to {contract.end_date}"),
        ],
        lines=[
            "CONTRACT FINANCIAL SUMMARY (AED)",
            "--------------------------------------------------------------------------------",
            f"Daily Rental Rate    : AED {float(contract.daily_rate_aed):,.2f}",
            f"Security Deposit     : AED {float(contract.deposit_aed):,.2f}",
            f"Subtotal (Excl. VAT) : AED {float(contract.subtotal_aed):,.2f}",
            f"UAE VAT ({ctx.company.vat_rate}%)      : AED {float(contract.vat_amount_aed):,.2f}",
            f"Total Contract Value : AED {float(contract.total_aed):,.2f}",
            f"Amount Paid          : AED {float(contract.paid_aed):,.2f}",
            "",
            f"Handover Notes: {contract.handover_notes or 'Standard UAE inspection signed.'}",
            f"Return Notes  : {contract.return_notes or 'Pending return inspection.'}",
        ],
        footer_note=f"MOBILITYOS UAE Rentals Export | {contract.contract_number}",
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{contract.contract_number}.pdf"'},
    )


def _validate_rental_window(start: date | None, end: date | None) -> tuple[date, date, bool]:
    today = date.today()
    if (start is None) != (end is None):
        raise AppError(
            code="INVALID_DATE_RANGE",
            message="Provide both start and end dates when filtering by date range.",
            status_code=400,
        )
    if start is None or end is None:
        return today, today + timedelta(days=1), False
    if end <= start:
        raise AppError(
            code="INVALID_DATE_RANGE",
            message="End date must be strictly after start date.",
            status_code=400,
        )
    if (end - start).days > 365:
        raise AppError(
            code="DATE_RANGE_TOO_LONG",
            message="Availability date range cannot exceed 365 days.",
            status_code=400,
        )
    return start, end, True


@router.get("/available-vehicles", response_model=AvailableVehiclesResponse, summary="Search available rental cars with UAE VAT quote")
async def list_available_vehicles(
    start: date | None = Query(default=None),
    end: date | None = Query(default=None),
    branch_id: UUID | None = Query(default=None),
    category: str | None = Query(default=None),
    fuel_type: str | None = Query(default=None),
    seats_min: int | None = Query(default=None, ge=1, le=60),
    max_daily_rate: Decimal | None = Query(default=None, gt=0),
    q: str | None = Query(default=None),
    sort: Literal["available_first", "price_asc", "price_desc", "year_desc"] = Query(default="available_first"),
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> AvailableVehiclesResponse:
    check_start, check_end, include_quote = _validate_rental_window(start, end)

    if branch_id is not None:
        branch_row = await db.scalar(
            select(Branch).where(Branch.id == branch_id, Branch.company_id == ctx.company.id)
        )
        if branch_row is None:
            await deny_branch_access(
                ctx,
                db,
                branch_id,
                message="Requested branch is not in active company or access is denied.",
                persist_branch_fk=False,
            )
        if ctx.active_branch is not None and ctx.active_branch.id != branch_id:
            await deny_branch_access(
                ctx,
                db,
                branch_id,
                message="Requested branch conflicts with active X-Branch-Id scope.",
                persist_branch_fk=True,
            )
        if not ctx.scope_all_branches and branch_id not in ctx.allowed_branch_ids:
            await deny_branch_access(
                ctx,
                db,
                branch_id,
                message="You do not have access to the requested branch.",
                persist_branch_fk=True,
            )

    veh_stmt = apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx)
    if branch_id is not None:
        veh_stmt = veh_stmt.where(FleetVehicle.branch_id == branch_id)
    vehicles = (await db.scalars(veh_stmt)).all()

    company_branches = (
        await db.scalars(select(Branch).where(Branch.company_id == ctx.company.id))
    ).all()
    branch_map = {b.id: b for b in company_branches}

    contracts = (
        await db.scalars(apply_branch_scope(select(RentalContract), RentalContract, ctx))
    ).all()
    workshop_jobs = (
        await db.scalars(apply_branch_scope(select(WorkshopJobCard), WorkshopJobCard, ctx))
    ).all()
    contracts_by_veh = group_by_vehicle_id(contracts)
    jobs_by_veh = group_by_vehicle_id(workshop_jobs)

    items = []
    search_term = (q or "").strip().lower()
    fuel_filter = (fuel_type or "").strip().lower()

    for veh in vehicles:
        branch = branch_map.get(veh.branch_id)
        if branch is None:
            continue
        item = build_available_vehicle_item(
            veh,
            branch=branch,
            contracts=contracts_by_veh.get(veh.id, []),
            workshop_jobs=jobs_by_veh.get(veh.id, []),
            check_start=check_start,
            check_end=check_end,
            vat_rate_pct=ctx.company.vat_rate,
            include_quote=include_quote,
        )
        if category and not matches_category_filter(veh, item.canonical_category, category):
            continue
        if fuel_filter and item.fuel_type.lower() != fuel_filter:
            continue
        if seats_min is not None and item.seats < seats_min:
            continue
        if max_daily_rate is not None and item.daily_rate_aed > max_daily_rate:
            continue
        if search_term:
            haystack = " ".join(
                [
                    item.make,
                    item.model,
                    item.plate_number,
                    item.colour,
                    item.category,
                    item.branch_name,
                    item.branch_code,
                    item.branch_emirate,
                    " ".join(item.features),
                ]
            ).lower()
            if search_term not in haystack:
                continue
        items.append(item)

    if sort == "price_asc":
        items.sort(key=lambda x: (float(x.daily_rate_aed), x.make, x.model))
    elif sort == "price_desc":
        items.sort(key=lambda x: (-float(x.daily_rate_aed), x.make, x.model))
    elif sort == "year_desc":
        items.sort(key=lambda x: (-x.year, float(x.daily_rate_aed), x.make))
    else:
        items.sort(
            key=lambda x: (
                0 if x.availability_state == "available" else 1 if x.availability_state == "rented_until" else 2,
                float(x.daily_rate_aed),
                x.make,
                x.model,
            )
        )

    return AvailableVehiclesResponse(
        items=items,
        total=len(items),
        available_count=sum(1 for item in items if item.availability_state == "available"),
        start_date=check_start if include_quote else None,
        end_date=check_end if include_quote else None,
        currency=ctx.company.currency,
        vat_rate_pct=float(ctx.company.vat_rate),
    )


@router.get(
    "/vehicles/{vehicle_id}/availability-calendar",
    response_model=VehicleAvailabilityCalendarResponse,
    summary="Get 90-day vehicle rental availability calendar",
)
async def get_vehicle_availability_calendar(
    vehicle_id: UUID,
    start: date | None = Query(default=None),
    days: int = Query(default=90, ge=1, le=180),
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> VehicleAvailabilityCalendarResponse:
    veh = await db.scalar(
        apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == vehicle_id), FleetVehicle, ctx)
    )
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found in active scope.", status_code=404)

    branch = await db.scalar(select(Branch).where(Branch.id == veh.branch_id))
    if branch is None:
        raise AppError(code="BRANCH_NOT_FOUND", message="Vehicle branch not found.", status_code=404)

    contracts = (
        await db.scalars(
            apply_branch_scope(
                select(RentalContract).where(RentalContract.vehicle_id == veh.id),
                RentalContract,
                ctx,
            )
        )
    ).all()
    workshop_jobs = (
        await db.scalars(
            apply_branch_scope(
                select(WorkshopJobCard).where(WorkshopJobCard.vehicle_id == veh.id),
                WorkshopJobCard,
                ctx,
            )
        )
    ).all()

    customer_ids = list({c.customer_id for c in contracts if c.customer_id is not None})
    customer_names_by_id: dict[UUID, str] = {}
    if customer_ids:
        cust_rows = (
            await db.scalars(select(CrmCustomer).where(CrmCustomer.id.in_(customer_ids)))
        ).all()
        customer_names_by_id = {c.id: c.name for c in cust_rows}

    return build_availability_calendar(
        veh,
        branch=branch,
        contracts=contracts,
        workshop_jobs=workshop_jobs,
        start_date=start or date.today(),
        num_days=days,
        include_renter_details=True,
        customer_names_by_id=customer_names_by_id,
    )


@router.get(
    "/vehicles/{vehicle_id}/quote-pdf",
    summary="Download formal UAE VAT rental quotation PDF for a scoped vehicle",
)
async def export_vehicle_quote_pdf(
    vehicle_id: UUID,
    start: date | None = Query(default=None),
    end: date | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    today = date.today()
    q_start = start or today
    q_end = end or (q_start + timedelta(days=3))
    check_start, check_end, _ = _validate_rental_window(q_start, q_end)

    veh = await db.scalar(
        apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == vehicle_id), FleetVehicle, ctx)
    )
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found in active scope.", status_code=404)

    branch = await db.scalar(select(Branch).where(Branch.id == veh.branch_id))
    specs = derive_vehicle_specs(veh)
    quote = compute_rental_quote(
        veh,
        specs=specs,
        start_date=check_start,
        end_date=check_end,
        vat_rate_pct=ctx.company.vat_rate,
    )
    branch_label = f"{branch.name} ({branch.code}, {branch.emirate})" if branch else str(veh.branch_id)
    pdf_bytes = generate_enterprise_pdf(
        title=f"UAE RENTAL QUOTATION: {veh.make} {veh.model} ({veh.year})",
        subtitle=f"TRN: {ctx.company.trn} | Plate: {veh.plate_number}",
        company_name=ctx.company.name,
        metadata=[
            ("Vehicle", f"{veh.year} {veh.make} {veh.model} ({specs['colour']})"),
            ("Plate #", veh.plate_number),
            ("Pickup Branch", branch_label),
            ("Specs", f"{specs['seats']} seats | {specs['transmission'].title()} | {specs['fuel_type'].title()}"),
            ("Rental Period", f"{check_start.isoformat()} to {check_end.isoformat()} ({quote.days} days)"),
            ("Mileage Limit", f"{quote.mileage_limit_km_per_day} km / day"),
        ],
        lines=[
            "UAE RENTAL RATE & VAT QUOTATION (AED)",
            "--------------------------------------------------------------------------------",
            f"Daily Rate               : AED {float(quote.daily_rate_aed):,.2f}",
            f"Weekly Rate (x6)         : AED {float(quote.weekly_rate_aed):,.2f}",
            f"Monthly Rate (x22)       : AED {float(quote.monthly_rate_aed):,.2f}",
            f"Duration                 : {quote.days} day(s)",
            f"Rental Subtotal          : AED {float(quote.subtotal_aed):,.2f}",
            f"UAE VAT ({float(quote.vat_rate_pct):.2f}%)          : AED {float(quote.vat_amount_aed):,.2f}",
            f"Total Quote (Incl. VAT)  : AED {float(quote.total_aed):,.2f}",
            f"Refundable Deposit       : AED {float(quote.deposit_aed):,.2f}",
            "",
            f"Included Features: {', '.join(specs['features'])}",
            f"Mulkiya Valid Until: {veh.mulkiya_expiry.isoformat()} | Insurance Until: {veh.insurance_expiry.isoformat()}",
        ],
        footer_note=f"MOBILITYOS UAE Formal Quotation | {veh.plate_number} | Valid subject to final KYC & Emirates ID check",
    )
    safe_plate = veh.plate_number.replace(" ", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="Quote_{safe_plate}.pdf"'},
    )
