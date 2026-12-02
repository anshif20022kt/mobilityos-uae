from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, status
from fastapi.responses import Response
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.operations import CrmCustomer, FinanceInvoice, FleetVehicle, RentalContract
from app.modules.operations.helpers import apply_branch_scope
from app.modules.operations.schemas import (
    RentalContractCreate,
    RentalContractRead,
    RentalExtendRequest,
    RentalReturnRequest,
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
    if veh.status != "available":
        raise AppError(code="VEHICLE_UNAVAILABLE", message=f"Vehicle {veh.plate_number} is currently '{veh.status}'.", status_code=409)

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
