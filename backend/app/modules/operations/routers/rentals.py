import csv
import io
import urllib.parse
from datetime import UTC, date, datetime, time, timedelta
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
    OverdueAlertEvent,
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
from app.modules.operations.overdue_service import (
    compute_estimated_late_fee,
    effective_due_datetime,
    late_fee_policy_description,
    run_overdue_scan,
)
from app.modules.operations.schemas import (
    AvailableVehiclesResponse,
    RentalContractCreate,
    RentalContractRead,
    RentalExtendRequest,
    RentalNoteCreate,
    RentalReminderRequest,
    RentalReturnRequest,
    RentalTrackerItem,
    RentalTrackerKpis,
    RentalTrackerResponse,
    RentalTrackerTimelineEvent,
    VehicleAvailabilityCalendarResponse,
)
from app.modules.portal.security import slugify_model_name
from app.services.audit_service import record_audit_event
from app.services.pdf_export import generate_enterprise_pdf

router = APIRouter(prefix="/rentals", tags=["Rentals & Contracts"])


@router.get("/summary", summary="Rental contracts KPIs & overdue alerts")
async def rentals_summary(
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await run_overdue_scan(
        db,
        company_id=ctx.company.id,
        branch_id=ctx.active_branch.id if ctx.active_branch else None,
        actor_email=ctx.user.email,
    )
    await db.commit()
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


def _mask_phone(phone: str | None) -> str | None:
    if not phone:
        return None
    cleaned = phone.strip()
    if len(cleaned) <= 4:
        return "****"
    return f"{cleaned[:4]} ** *** {cleaned[-4:]}"


def _classify_tracker_bucket(
    contract: RentalContract, now_dt: datetime
) -> tuple[Literal["on_time", "due_today", "overdue", "returned"], datetime, int, float]:
    due_dt = effective_due_datetime(contract)
    if contract.status == "completed":
        ret_dt = contract.actual_returned_at or datetime.combine(contract.end_date, time(10, 0), tzinfo=UTC)
        days_diff = (due_dt.date() - ret_dt.date()).days
        hours_diff = round((due_dt - ret_dt).total_seconds() / 3600.0, 1)
        return "returned", due_dt, days_diff, hours_diff

    diff_hours = round((due_dt - now_dt).total_seconds() / 3600.0, 1)
    days_diff = (due_dt.date() - now_dt.date()).days
    if contract.status == "overdue" or diff_hours <= -1.0:
        return "overdue", due_dt, days_diff, diff_hours
    if due_dt.date() == now_dt.date() or 0.0 <= diff_hours <= 24.0:
        if due_dt.date() == now_dt.date():
            return "due_today", due_dt, days_diff, diff_hours
    return "on_time", due_dt, days_diff, diff_hours


@router.get("/tracker", response_model=RentalTrackerResponse, summary="Live Rental Tracker with overdue & timeline")
async def rental_tracker(
    status_filter: Literal["", "on_time", "due_today", "overdue", "returned"] = Query(default="", alias="status"),
    branch_id: UUID | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    q: str | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> RentalTrackerResponse:
    now_dt = datetime.now(UTC)
    await run_overdue_scan(
        db,
        now=now_dt,
        company_id=ctx.company.id,
        branch_id=ctx.active_branch.id if ctx.active_branch else None,
        actor_email=ctx.user.email,
    )
    await db.commit()

    stmt = apply_branch_scope(select(RentalContract), RentalContract, ctx)
    if branch_id:
        stmt = stmt.where(RentalContract.branch_id == branch_id)
    if date_from:
        stmt = stmt.where(RentalContract.end_date >= date_from)
    if date_to:
        stmt = stmt.where(RentalContract.start_date <= date_to)
    contracts = (await db.scalars(stmt.order_by(desc(RentalContract.created_at)))).all()

    veh_ids = list({c.vehicle_id for c in contracts})
    cust_ids = list({c.customer_id for c in contracts})
    br_ids = list({c.branch_id for c in contracts})
    cnt_ids = [c.id for c in contracts]

    vehicles = {v.id: v for v in (await db.scalars(select(FleetVehicle).where(FleetVehicle.id.in_(veh_ids)))).all()} if veh_ids else {}
    customers = {c.id: c for c in (await db.scalars(select(CrmCustomer).where(CrmCustomer.id.in_(cust_ids)))).all()} if cust_ids else {}
    branches = {b.id: b for b in (await db.scalars(select(Branch).where(Branch.id.in_(br_ids)))).all()} if br_ids else {}
    alerts = (
        await db.scalars(select(OverdueAlertEvent).where(OverdueAlertEvent.contract_id.in_(cnt_ids)))
    ).all() if cnt_ids else []
    alerts_by_cnt: dict[UUID, list[OverdueAlertEvent]] = {}
    for al in alerts:
        alerts_by_cnt.setdefault(al.contract_id, []).append(al)

    can_view_phone = ctx.has_permission("crm:read")
    needle = q.strip().lower() if q and q.strip() else ""
    week_ago = now_dt - timedelta(days=7)

    all_items: list[RentalTrackerItem] = []
    out_now = due_today_cnt = overdue_cnt = returned_week = 0

    for c in contracts:
        veh = vehicles.get(c.vehicle_id)
        cust = customers.get(c.customer_id)
        br = branches.get(c.branch_id)
        bucket, due_dt, days_delta, hours_delta = _classify_tracker_bucket(c, now_dt)

        if bucket in ("on_time", "due_today", "overdue"):
            out_now += 1
        if bucket == "due_today":
            due_today_cnt += 1
        elif bucket == "overdue":
            overdue_cnt += 1
        elif bucket == "returned":
            ret_ts = c.actual_returned_at or datetime.combine(c.end_date, time(10, 0), tzinfo=UTC)
            if ret_ts >= week_ago:
                returned_week += 1

        raw_phone = c.renter_phone or (cust.phone if cust else None)
        shown_phone = raw_phone if can_view_phone else _mask_phone(raw_phone)
        pickup_dt = c.pickup_datetime or datetime.combine(c.start_date, time(9, 0), tzinfo=UTC)
        late_fee = (
            c.estimated_late_fee_aed
            if c.status == "completed"
            else compute_estimated_late_fee(c.daily_rate_aed, due_dt, now_dt)
        )

        timeline: list[RentalTrackerTimelineEvent] = [
            RentalTrackerTimelineEvent(
                event_type="pickup",
                label="Handover & Pickup",
                timestamp=pickup_dt,
                detail=f"Driver: {c.driver_name} ({c.driver_license_no})",
            )
        ]
        for al in sorted(alerts_by_cnt.get(c.id, []), key=lambda x: x.created_at):
            timeline.append(
                RentalTrackerTimelineEvent(
                    event_type=f"alert:{al.stage}",
                    label=al.stage.replace("_", " ").title(),
                    timestamp=al.created_at,
                    detail=al.message_en,
                )
            )
        for note_item in c.tracker_notes or []:
            ts_raw = note_item.get("created_at")
            try:
                ts_val = datetime.fromisoformat(ts_raw) if ts_raw else now_dt
            except ValueError:
                ts_val = now_dt
            timeline.append(
                RentalTrackerTimelineEvent(
                    event_type=note_item.get("type", "note"),
                    label=note_item.get("actor_name") or note_item.get("actor_email") or "Coordinator",
                    timestamp=ts_val,
                    detail=note_item.get("note"),
                )
            )
        if c.status == "completed" and c.actual_returned_at:
            timeline.append(
                RentalTrackerTimelineEvent(
                    event_type="returned",
                    label="Vehicle Returned & Invoiced",
                    timestamp=c.actual_returned_at,
                    detail=c.return_notes,
                )
            )
        timeline.sort(key=lambda x: x.timestamp)

        veh_label = f"{veh.year} {veh.make} {veh.model}" if veh else "Fleet Unit"
        renter_name = cust.name if cust else c.driver_name

        if status_filter and bucket != status_filter:
            continue
        if needle:
            hay = " ".join(
                filter(
                    None,
                    [
                        c.contract_number,
                        renter_name,
                        c.driver_name,
                        veh.plate_number if veh else "",
                        veh_label,
                        br.code if br else "",
                    ],
                )
            ).lower()
            if needle not in hay:
                continue

        all_items.append(
            RentalTrackerItem(
                id=c.id,
                contract_number=c.contract_number,
                company_id=c.company_id,
                branch_id=c.branch_id,
                branch_code=br.code if br else "",
                branch_name=br.name if br else "",
                customer_id=c.customer_id,
                renter_name=renter_name,
                renter_phone=shown_phone,
                phone_masked=not can_view_phone,
                driver_name=c.driver_name,
                vehicle_id=c.vehicle_id,
                vehicle_label=veh_label,
                plate_number=veh.plate_number if veh else "",
                vehicle_category=veh.category if veh else "sedan",
                vehicle_colour=veh.colour if veh else None,
                vehicle_slug=slugify_model_name(veh.model) if veh else "",
                pickup_datetime=pickup_dt,
                due_return_datetime=due_dt,
                actual_returned_at=c.actual_returned_at,
                days_delta=days_delta,
                hours_delta=hours_delta,
                status_bucket=bucket,
                contract_status=c.status,
                daily_rate_aed=c.daily_rate_aed,
                deposit_aed=c.deposit_aed,
                total_aed=c.total_aed,
                estimated_late_fee_aed=late_fee,
                extension_count=c.extension_count,
                tracker_notes=list(c.tracker_notes or []),
                timeline=timeline,
            )
        )

    return RentalTrackerResponse(
        items=all_items,
        total=len(all_items),
        kpis=RentalTrackerKpis(
            out_now=out_now,
            due_today=due_today_cnt,
            overdue=overdue_cnt,
            returned_this_week=returned_week,
        ),
        late_fee_policy=late_fee_policy_description(),
    )


@router.get("/tracker/export/csv", summary="Export scoped rental tracker rows as CSV")
async def export_tracker_csv(
    status_filter: Literal["", "on_time", "due_today", "overdue", "returned"] = Query(default="", alias="status"),
    branch_id: UUID | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("rentals:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    data = await rental_tracker(
        status_filter=status_filter,
        branch_id=branch_id,
        date_from=None,
        date_to=None,
        q=None,
        ctx=ctx,
        db=db,
    )
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Contract #", "Renter", "Phone", "Vehicle", "Plate", "Branch", "Pickup", "Due Return", "Status", "Late Fee AED", "Total AED"])
    for it in data.items:
        w.writerow(
            [
                it.contract_number,
                it.renter_name,
                it.renter_phone or "",
                it.vehicle_label,
                it.plate_number,
                it.branch_code,
                it.pickup_datetime.isoformat(),
                it.due_return_datetime.isoformat(),
                it.status_bucket,
                str(it.estimated_late_fee_aed),
                str(it.total_aed),
            ]
        )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="mobilityos-rental-tracker.csv"'},
    )


@router.post("/contracts/{contract_id}/reminder", summary="Dispatch bilingual reminder & generate WhatsApp/SMS links")
async def send_contract_reminder(
    contract_id: UUID,
    payload: RentalReminderRequest | None = None,
    ctx: TenantContext = Depends(require_permission("rentals:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    req_payload = payload or RentalReminderRequest()
    contract = await db.scalar(
        apply_branch_scope(select(RentalContract).where(RentalContract.id == contract_id), RentalContract, ctx)
    )
    if contract is None:
        raise AppError(code="CONTRACT_NOT_FOUND", message="Rental contract not found in active scope.", status_code=404)

    veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == contract.vehicle_id))
    cust = await db.scalar(select(CrmCustomer).where(CrmCustomer.id == contract.customer_id))
    due_dt = effective_due_datetime(contract)
    now_dt = datetime.now(UTC)
    late_fee = compute_estimated_late_fee(contract.daily_rate_aed, due_dt, now_dt)
    veh_name = f"{veh.year} {veh.make} {veh.model} ({veh.plate_number})" if veh else contract.contract_number

    msg_en = (
        f"Al Noor Mobility UAE Reminder: Contract {contract.contract_number} ({veh_name}) "
        f"is due on {due_dt.strftime('%Y-%m-%d %H:%M UTC')}."
    )
    msg_ar = (
        f"تذكير النور للتنقل الإمارات: العقد {contract.contract_number} ({veh_name}) "
        f"مستحق الإرجاع في {due_dt.strftime('%Y-%m-%d %H:%M')}."
    )
    if late_fee > 0:
        msg_en += f" Current estimated late fee: AED {late_fee:.2f}."
        msg_ar += f" رسوم التأخير المقدرة حالياً: {late_fee:.2f} درهم."

    phone_digits = "".join(ch for ch in (contract.renter_phone or (cust.phone if cust else "") or "") if ch.isdigit())
    wa_url = f"https://wa.me/{phone_digits}?text={urllib.parse.quote(msg_en)}" if phone_digits else f"https://wa.me/?text={urllib.parse.quote(msg_en)}"

    notes = list(contract.tracker_notes or [])
    notes.append(
        {
            "type": "reminder",
            "actor_email": ctx.user.email,
            "actor_name": ctx.user.full_name,
            "note": req_payload.note or f"Reminder dispatched via {req_payload.channel}",
            "created_at": now_dt.isoformat(),
        }
    )
    contract.tracker_notes = notes

    await record_audit_event(
        db,
        action="rentals:reminder_sent",
        resource_type="rental_contract",
        resource_id=contract.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=contract.branch_id,
        after_state={"contract_number": contract.contract_number, "channel": req_payload.channel},
    )
    await db.commit()
    return {
        "contract_id": str(contract.id),
        "contract_number": contract.contract_number,
        "message_en": msg_en,
        "message_ar": msg_ar,
        "whatsapp_url": wa_url,
        "sms_text": f"{msg_en}\n{msg_ar}",
    }


@router.post("/contracts/{contract_id}/note", response_model=RentalContractRead, summary="Log coordinator note on rental timeline")
async def add_contract_note(
    contract_id: UUID,
    payload: RentalNoteCreate,
    ctx: TenantContext = Depends(require_permission("rentals:write")),
    db: AsyncSession = Depends(get_db),
) -> RentalContractRead:
    contract = await db.scalar(
        apply_branch_scope(select(RentalContract).where(RentalContract.id == contract_id), RentalContract, ctx)
    )
    if contract is None:
        raise AppError(code="CONTRACT_NOT_FOUND", message="Rental contract not found in active scope.", status_code=404)

    now_dt = datetime.now(UTC)
    notes = list(contract.tracker_notes or [])
    notes.append(
        {
            "type": "note",
            "actor_email": ctx.user.email,
            "actor_name": ctx.user.full_name,
            "note": payload.note.strip(),
            "created_at": now_dt.isoformat(),
        }
    )
    contract.tracker_notes = notes

    await record_audit_event(
        db,
        action="rentals:tracker_note_logged",
        resource_type="rental_contract",
        resource_id=contract.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=contract.branch_id,
        after_state={"contract_number": contract.contract_number, "note": payload.note.strip()[:120]},
    )
    await db.commit()
    await db.refresh(contract)
    return RentalContractRead.model_validate(contract)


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
        renter_phone=payload.renter_phone or cust.phone,
        pickup_datetime=payload.pickup_datetime or datetime.combine(payload.start_date, time(9, 0), tzinfo=UTC),
        due_return_datetime=payload.due_return_datetime or datetime.combine(payload.end_date, time(10, 0), tzinfo=UTC),
        portal_customer_id=payload.portal_customer_id,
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
    contract.due_return_datetime = payload.new_due_datetime or datetime.combine(payload.new_end_date, time(10, 0), tzinfo=UTC)
    contract.extension_count = (contract.extension_count or 0) + 1
    days = (contract.end_date - contract.start_date).days
    contract.subtotal_aed = (contract.daily_rate_aed * Decimal(days)).quantize(Decimal("0.01"))
    contract.vat_amount_aed = (contract.subtotal_aed * (ctx.company.vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
    contract.total_aed = contract.subtotal_aed + contract.vat_amount_aed
    if contract.status == "overdue" and contract.due_return_datetime >= datetime.now(UTC):
        contract.status = "active"
        contract.estimated_late_fee_aed = Decimal("0.00")
    notes = list(contract.tracker_notes or [])
    notes.append(
        {
            "type": "extended",
            "actor_email": ctx.user.email,
            "actor_name": ctx.user.full_name,
            "note": f"Extended to {payload.new_end_date.isoformat()}",
            "created_at": datetime.now(UTC).isoformat(),
        }
    )
    contract.tracker_notes = notes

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
    contract.actual_returned_at = datetime.now(UTC)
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
