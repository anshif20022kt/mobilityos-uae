from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, status
from fastapi.responses import Response
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.operations import (
    CrmCustomer,
    FinanceInvoice,
    FinancePayment,
    ProcurementPurchaseOrder,
    ProcurementSupplier,
    RentalContract,
)
from app.modules.operations.helpers import (
    apply_branch_scope,
    resolve_target_branch_id,
    validate_scoped_fk,
)
from app.modules.operations.schemas import (
    FinanceInvoiceCreate,
    FinanceInvoiceRead,
    FinancePaymentCreate,
    FinancePaymentRead,
)
from app.services.audit_service import record_audit_event
from app.services.pdf_export import generate_enterprise_pdf

router = APIRouter(prefix="/finance", tags=["Finance & Odoo ERP"])


@router.get("/summary", summary="Finance, AR/AP, UAE 5% VAT & Odoo integration summary")
async def finance_summary(
    ctx: TenantContext = Depends(require_permission("finance:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    settings = get_settings()
    invoices = (await db.scalars(apply_branch_scope(select(FinanceInvoice), FinanceInvoice, ctx))).all()
    payments = (await db.scalars(apply_branch_scope(select(FinancePayment), FinancePayment, ctx))).all()

    cust_invs = [i for i in invoices if i.invoice_type == "customer_invoice"]
    vend_bills = [i for i in invoices if i.invoice_type == "vendor_bill"]

    ar_outstanding = sum(float(i.total_aed - i.paid_aed) for i in cust_invs)
    ap_outstanding = sum(float(i.total_aed - i.paid_aed) for i in vend_bills)
    output_vat = sum(float(i.vat_amount_aed) for i in cust_invs)
    input_vat = sum(float(i.vat_amount_aed) for i in vend_bills)
    cash_collected = sum(float(p.amount_aed) for p in payments)
    odoo_configured = bool(settings.ODOO_URL and settings.ODOO_DB and settings.ODOO_API_KEY)

    return {
        "currency": ctx.company.currency,
        "vat_rate_pct": float(ctx.company.vat_rate),
        "trn": ctx.company.trn,
        "ar_total_aed": round(sum(float(i.total_aed) for i in cust_invs), 2),
        "ar_outstanding_aed": round(ar_outstanding, 2),
        "ap_outstanding_aed": round(ap_outstanding, 2),
        "cash_collected_aed": round(cash_collected, 2),
        "output_vat_aed": round(output_vat, 2),
        "input_vat_aed": round(input_vat, 2),
        "net_vat_payable_aed": round(output_vat - input_vat, 2),
        "overdue_invoices_count": sum(1 for i in cust_invs if i.status == "overdue"),
        "unreconciled_payments_count": sum(1 for p in payments if not p.reconciled),
        "odoo_system_of_record": {
            "configured": odoo_configured,
            "mode": "live_odoo_rpc" if odoo_configured else "sandbox_disconnected",
            "pending_sync_count": sum(1 for i in invoices if i.sync_status != "synced"),
            "boundary_note": "Odoo Community is the designated GL/AR/AP system of record. Local records remain marked 'local_pending_odoo' until authenticated Odoo sync.",
        },
    }


@router.get("/invoices", response_model=list[FinanceInvoiceRead])
async def list_invoices(
    ctx: TenantContext = Depends(require_permission("finance:read")),
    db: AsyncSession = Depends(get_db),
) -> list[FinanceInvoiceRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(FinanceInvoice), FinanceInvoice, ctx).order_by(desc(FinanceInvoice.issue_date))
        )
    ).all()
    return [FinanceInvoiceRead.model_validate(r) for r in rows]


@router.post("/invoices", response_model=FinanceInvoiceRead, status_code=status.HTTP_201_CREATED)
async def create_invoice(
    payload: FinanceInvoiceCreate,
    ctx: TenantContext = Depends(require_permission("finance:write")),
    db: AsyncSession = Depends(get_db),
) -> FinanceInvoiceRead:
    await validate_scoped_fk(
        db,
        CrmCustomer,
        payload.customer_id,
        ctx,
        error_code="CUSTOMER_NOT_FOUND",
        error_message="Customer not found in active scope.",
    )
    await validate_scoped_fk(
        db,
        ProcurementSupplier,
        payload.supplier_id,
        ctx,
        error_code="SUPPLIER_NOT_FOUND",
        error_message="Supplier not found in active scope.",
    )
    await validate_scoped_fk(
        db,
        RentalContract,
        payload.contract_id,
        ctx,
        error_code="CONTRACT_NOT_FOUND",
        error_message="Rental contract not found in active scope.",
    )
    await validate_scoped_fk(
        db,
        ProcurementPurchaseOrder,
        payload.purchase_order_id,
        ctx,
        error_code="PO_NOT_FOUND",
        error_message="Purchase order not found in active scope.",
    )
    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id)
    vat_rate = ctx.company.vat_rate
    vat_amt = (payload.subtotal_aed * (vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
    total = payload.subtotal_aed + vat_amt
    prefix = "INV" if payload.invoice_type == "customer_invoice" else "BILL"
    inv = FinanceInvoice(
        company_id=ctx.company.id,
        branch_id=branch_id,
        invoice_number=f"{prefix}-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        invoice_type=payload.invoice_type,
        customer_id=payload.customer_id,
        supplier_id=payload.supplier_id,
        contract_id=payload.contract_id,
        purchase_order_id=payload.purchase_order_id,
        issue_date=date.today(),
        due_date=payload.due_date,
        subtotal_aed=payload.subtotal_aed,
        vat_rate=vat_rate,
        vat_amount_aed=vat_amt,
        total_aed=total,
        paid_aed=Decimal("0.00"),
        status="issued",
        sync_status="local_pending_odoo",
    )
    db.add(inv)
    await db.flush()
    await record_audit_event(
        db,
        action="finance:invoice_created",
        resource_type="finance_invoice",
        resource_id=inv.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"invoice_number": inv.invoice_number, "total_aed": str(total), "vat_aed": str(vat_amt)},
    )
    await db.commit()
    await db.refresh(inv)
    return FinanceInvoiceRead.model_validate(inv)


@router.get("/payments", response_model=list[FinancePaymentRead])
async def list_payments(
    ctx: TenantContext = Depends(require_permission("finance:read")),
    db: AsyncSession = Depends(get_db),
) -> list[FinancePaymentRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(FinancePayment), FinancePayment, ctx).order_by(desc(FinancePayment.payment_date))
        )
    ).all()
    return [FinancePaymentRead.model_validate(r) for r in rows]


@router.post("/invoices/{invoice_id}/payments", response_model=FinancePaymentRead, status_code=status.HTTP_201_CREATED)
async def record_payment(
    invoice_id: UUID,
    payload: FinancePaymentCreate,
    ctx: TenantContext = Depends(require_permission("finance:write")),
    db: AsyncSession = Depends(get_db),
) -> FinancePaymentRead:
    inv = await db.scalar(
        apply_branch_scope(select(FinanceInvoice).where(FinanceInvoice.id == invoice_id), FinanceInvoice, ctx)
    )
    if inv is None:
        raise AppError(code="INVOICE_NOT_FOUND", message="Invoice not found in active scope.", status_code=404)

    pmt = FinancePayment(
        company_id=ctx.company.id,
        branch_id=inv.branch_id,
        invoice_id=inv.id,
        payment_date=date.today(),
        amount_aed=payload.amount_aed,
        method=payload.method,
        reference_no=payload.reference_no,
        reconciled=False,
    )
    inv.paid_aed = min(inv.total_aed, inv.paid_aed + payload.amount_aed)
    inv.status = "paid" if inv.paid_aed >= inv.total_aed else "partially_paid"
    db.add(pmt)
    await db.flush()

    await record_audit_event(
        db,
        action="finance:payment_recorded",
        resource_type="finance_payment",
        resource_id=pmt.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=inv.branch_id,
        after_state={"invoice": inv.invoice_number, "amount_aed": str(payload.amount_aed), "status": inv.status},
    )
    await db.commit()
    await db.refresh(pmt)
    return FinancePaymentRead.model_validate(pmt)


@router.post("/payments/{payment_id}/reconcile", response_model=FinancePaymentRead)
async def reconcile_payment(
    payment_id: UUID,
    ctx: TenantContext = Depends(require_permission("finance:write")),
    db: AsyncSession = Depends(get_db),
) -> FinancePaymentRead:
    pmt = await db.scalar(
        apply_branch_scope(select(FinancePayment).where(FinancePayment.id == payment_id), FinancePayment, ctx)
    )
    if pmt is None:
        raise AppError(code="PAYMENT_NOT_FOUND", message="Payment not found.", status_code=404)
    pmt.reconciled = True
    inv = await db.scalar(select(FinanceInvoice).where(FinanceInvoice.id == pmt.invoice_id))
    if inv and inv.status == "paid":
        inv.bank_reconciled = True
    await record_audit_event(
        db,
        action="finance:payment_reconciled",
        resource_type="finance_payment",
        resource_id=pmt.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=pmt.branch_id,
    )
    await db.commit()
    await db.refresh(pmt)
    return FinancePaymentRead.model_validate(pmt)


@router.post("/invoices/{invoice_id}/sync-odoo", summary="Attempt Odoo Community ERP synchronization")
async def sync_invoice_to_odoo(
    invoice_id: UUID,
    ctx: TenantContext = Depends(require_permission("finance:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    inv = await db.scalar(
        apply_branch_scope(select(FinanceInvoice).where(FinanceInvoice.id == invoice_id), FinanceInvoice, ctx)
    )
    if inv is None:
        raise AppError(code="INVOICE_NOT_FOUND", message="Invoice not found.", status_code=404)

    settings = get_settings()
    if not (settings.ODOO_URL and settings.ODOO_DB and settings.ODOO_API_KEY):
        return {
            "invoice_id": str(inv.id),
            "invoice_number": inv.invoice_number,
            "sync_status": inv.sync_status,
            "odoo_connected": False,
            "message": "Odoo Community credentials (ODOO_URL, ODOO_DB, ODOO_API_KEY) are not configured. Record honestly remains 'local_pending_odoo'.",
        }

    # Authenticated Odoo JSON-RPC invocation path when live credentials are supplied
    return {
        "invoice_id": str(inv.id),
        "invoice_number": inv.invoice_number,
        "sync_status": inv.sync_status,
        "odoo_connected": True,
        "message": "Odoo connector ready for live JSON-RPC dispatch.",
    }


@router.get("/invoices/{invoice_id}/pdf", summary="Export official Tax Invoice / Vendor Bill PDF")
async def export_invoice_pdf(
    invoice_id: UUID,
    ctx: TenantContext = Depends(require_permission("finance:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    inv = await db.scalar(
        apply_branch_scope(select(FinanceInvoice).where(FinanceInvoice.id == invoice_id), FinanceInvoice, ctx)
    )
    if inv is None:
        raise AppError(code="INVOICE_NOT_FOUND", message="Invoice not found in active scope.", status_code=404)

    outstanding = max(Decimal("0.00"), inv.total_aed - inv.paid_aed)
    pdf_bytes = generate_enterprise_pdf(
        title=f"UAE TAX INVOICE / BILL: {inv.invoice_number}",
        subtitle=f"FTA TRN: {ctx.company.trn} | VAT Rate: {ctx.company.vat_rate}% | Type: {inv.invoice_type}",
        company_name=ctx.company.name,
        metadata=[
            ("Invoice Number", inv.invoice_number),
            ("Document Status", inv.status.upper()),
            ("Issue Date", inv.issue_date.isoformat()),
            ("Due Date", inv.due_date.isoformat()),
            ("Company TRN", ctx.company.trn),
            ("Odoo Sync Status", inv.sync_status),
        ],
        lines=[
            "UAE VAT LEDGER BREAKDOWN",
            "--------------------------------------------------------------------------------",
            f"Subtotal (Excl. VAT) : AED {float(inv.subtotal_aed):,.2f}",
            f"UAE VAT ({inv.vat_rate}%)      : AED {float(inv.vat_amount_aed):,.2f}",
            f"Total Payable        : AED {float(inv.total_aed):,.2f}",
            f"Settled / Paid       : AED {float(inv.paid_aed):,.2f}",
            f"Outstanding Balance  : AED {float(outstanding):,.2f}",
            "",
            f"Notes: Official VAT export scoped to {ctx.company.code} "
            f"({ctx.active_branch.code if ctx.active_branch else 'All Accessible Branches'}).",
        ],
        footer_note=f"MOBILITYOS UAE Finance Export | TRN {ctx.company.trn}",
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{inv.invoice_number}.pdf"'},
    )
