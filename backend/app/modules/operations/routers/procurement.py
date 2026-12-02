from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.operations import (
    FinanceInvoice,
    ProcurementPart,
    ProcurementPurchaseOrder,
    ProcurementSupplier,
)
from app.modules.operations.helpers import (
    apply_branch_scope,
    resolve_target_branch_id,
    validate_scoped_fk,
)
from app.modules.operations.schemas import (
    PartCreate,
    PartRead,
    PurchaseOrderCreate,
    PurchaseOrderRead,
    SupplierCreate,
    SupplierRead,
)
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/procurement", tags=["Procurement & Vendors"])


@router.get("/summary", summary="Procurement, supplier SLA & three-way match summary")
async def procurement_summary(
    ctx: TenantContext = Depends(require_permission("procurement:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    suppliers = (await db.scalars(apply_branch_scope(select(ProcurementSupplier), ProcurementSupplier, ctx))).all()
    parts = (await db.scalars(apply_branch_scope(select(ProcurementPart), ProcurementPart, ctx))).all()
    pos = (await db.scalars(apply_branch_scope(select(ProcurementPurchaseOrder), ProcurementPurchaseOrder, ctx))).all()
    return {
        "total_suppliers": len(suppliers),
        "verified_suppliers": sum(1 for s in suppliers if s.onboarding_status == "verified"),
        "avg_supplier_sla": round(sum(float(s.sla_score) for s in suppliers) / len(suppliers), 1) if suppliers else 0.0,
        "low_stock_parts": sum(1 for p in parts if p.stock_qty <= p.reorder_level),
        "pending_approval_pos": sum(1 for p in pos if p.status == "pending_approval"),
        "three_way_matched_pos": sum(1 for p in pos if p.three_way_matched),
        "total_po_spend_aed": round(sum(float(p.total_aed) for p in pos), 2),
    }


@router.get("/suppliers", response_model=list[SupplierRead])
async def list_suppliers(
    ctx: TenantContext = Depends(require_permission("procurement:read")),
    db: AsyncSession = Depends(get_db),
) -> list[SupplierRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(ProcurementSupplier), ProcurementSupplier, ctx).order_by(ProcurementSupplier.name)
        )
    ).all()
    return [SupplierRead.model_validate(r) for r in rows]


@router.post("/suppliers", response_model=SupplierRead, status_code=status.HTTP_201_CREATED)
async def create_supplier(
    payload: SupplierCreate,
    ctx: TenantContext = Depends(require_permission("procurement:write")),
    db: AsyncSession = Depends(get_db),
) -> SupplierRead:
    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id)
    sup = ProcurementSupplier(
        company_id=ctx.company.id,
        branch_id=branch_id,
        onboarding_status="pending",
        **payload.model_dump(exclude={"branch_id"}),
    )
    db.add(sup)
    await db.flush()
    await record_audit_event(
        db,
        action="procurement:supplier_onboarded",
        resource_type="procurement_supplier",
        resource_id=sup.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"name": sup.name, "trade_license_no": sup.trade_license_no},
    )
    await db.commit()
    await db.refresh(sup)
    return SupplierRead.model_validate(sup)


@router.post("/suppliers/{supplier_id}/verify", response_model=SupplierRead)
async def verify_supplier(
    supplier_id: UUID,
    ctx: TenantContext = Depends(require_permission("procurement:approve")),
    db: AsyncSession = Depends(get_db),
) -> SupplierRead:
    sup = await db.scalar(
        apply_branch_scope(select(ProcurementSupplier).where(ProcurementSupplier.id == supplier_id), ProcurementSupplier, ctx)
    )
    if sup is None:
        raise AppError(code="SUPPLIER_NOT_FOUND", message="Supplier not found.", status_code=404)
    sup.onboarding_status = "verified"
    await db.commit()
    await db.refresh(sup)
    return SupplierRead.model_validate(sup)


@router.get("/parts", response_model=list[PartRead])
async def list_parts(
    ctx: TenantContext = Depends(require_permission("procurement:read")),
    db: AsyncSession = Depends(get_db),
) -> list[PartRead]:
    rows = (await db.scalars(apply_branch_scope(select(ProcurementPart), ProcurementPart, ctx))).all()
    return [PartRead.model_validate(r) for r in rows]


@router.post("/parts", response_model=PartRead, status_code=status.HTTP_201_CREATED)
async def create_part(
    payload: PartCreate,
    ctx: TenantContext = Depends(require_permission("procurement:write")),
    db: AsyncSession = Depends(get_db),
) -> PartRead:
    await validate_scoped_fk(
        db,
        ProcurementSupplier,
        payload.supplier_id,
        ctx,
        error_code="SUPPLIER_NOT_FOUND",
        error_message="Supplier not found in active scope.",
    )
    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id)
    part = ProcurementPart(
        company_id=ctx.company.id,
        branch_id=branch_id,
        **payload.model_dump(exclude={"branch_id"}),
    )
    db.add(part)
    await db.commit()
    await db.refresh(part)
    return PartRead.model_validate(part)


@router.get("/purchase-orders", response_model=list[PurchaseOrderRead])
async def list_purchase_orders(
    ctx: TenantContext = Depends(require_permission("procurement:read")),
    db: AsyncSession = Depends(get_db),
) -> list[PurchaseOrderRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(ProcurementPurchaseOrder), ProcurementPurchaseOrder, ctx).order_by(
                desc(ProcurementPurchaseOrder.created_at)
            )
        )
    ).all()
    return [PurchaseOrderRead.model_validate(r) for r in rows]


@router.post("/purchase-orders", response_model=PurchaseOrderRead, status_code=status.HTTP_201_CREATED)
async def create_purchase_order(
    payload: PurchaseOrderCreate,
    ctx: TenantContext = Depends(require_permission("procurement:write")),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderRead:
    sup = await db.scalar(
        apply_branch_scope(select(ProcurementSupplier).where(ProcurementSupplier.id == payload.supplier_id), ProcurementSupplier, ctx)
    )
    if sup is None:
        raise AppError(code="SUPPLIER_NOT_FOUND", message="Supplier not found in active scope.", status_code=404)

    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id or sup.branch_id)
    vat_amt = (payload.subtotal_aed * (ctx.company.vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
    total = payload.subtotal_aed + vat_amt
    po = ProcurementPurchaseOrder(
        company_id=ctx.company.id,
        branch_id=branch_id,
        po_number=f"PO-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        supplier_id=sup.id,
        rfq_ref=payload.rfq_ref,
        requisition_notes=payload.requisition_notes,
        subtotal_aed=payload.subtotal_aed,
        vat_amount_aed=vat_amt,
        total_aed=total,
        status="pending_approval",
    )
    db.add(po)
    await db.flush()
    await record_audit_event(
        db,
        action="procurement:po_created",
        resource_type="purchase_order",
        resource_id=po.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"po_number": po.po_number, "total_aed": str(total)},
    )
    await db.commit()
    await db.refresh(po)
    return PurchaseOrderRead.model_validate(po)


@router.post("/purchase-orders/{po_id}/approve", response_model=PurchaseOrderRead)
async def approve_purchase_order(
    po_id: UUID,
    ctx: TenantContext = Depends(require_permission("procurement:approve")),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderRead:
    po = await db.scalar(
        apply_branch_scope(select(ProcurementPurchaseOrder).where(ProcurementPurchaseOrder.id == po_id), ProcurementPurchaseOrder, ctx)
    )
    if po is None:
        raise AppError(code="PO_NOT_FOUND", message="Purchase order not found.", status_code=404)
    po.status = "approved"
    po.approved_by_id = ctx.user.id
    await record_audit_event(
        db,
        action="procurement:po_approved",
        resource_type="purchase_order",
        resource_id=po.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=po.branch_id,
        after_state={"po_number": po.po_number},
    )
    await db.commit()
    await db.refresh(po)
    return PurchaseOrderRead.model_validate(po)


@router.post("/purchase-orders/{po_id}/receive-grn", response_model=PurchaseOrderRead)
async def receive_grn(
    po_id: UUID,
    ctx: TenantContext = Depends(require_permission("procurement:write")),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderRead:
    po = await db.scalar(
        apply_branch_scope(select(ProcurementPurchaseOrder).where(ProcurementPurchaseOrder.id == po_id), ProcurementPurchaseOrder, ctx)
    )
    if po is None:
        raise AppError(code="PO_NOT_FOUND", message="Purchase order not found.", status_code=404)
    if po.status not in ("approved", "ordered", "received"):
        raise AppError(code="PO_NOT_APPROVED", message="PO must be approved before receiving GRN.", status_code=400)
    po.grn_received = True
    po.status = "received"
    await db.commit()
    await db.refresh(po)
    return PurchaseOrderRead.model_validate(po)


@router.post("/purchase-orders/{po_id}/three-way-match", response_model=PurchaseOrderRead)
async def three_way_match_po(
    po_id: UUID,
    ctx: TenantContext = Depends(require_permission("procurement:approve")),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderRead:
    po = await db.scalar(
        apply_branch_scope(select(ProcurementPurchaseOrder).where(ProcurementPurchaseOrder.id == po_id), ProcurementPurchaseOrder, ctx)
    )
    if po is None:
        raise AppError(code="PO_NOT_FOUND", message="Purchase order not found.", status_code=404)
    if not po.grn_received:
        raise AppError(code="GRN_REQUIRED", message="Goods Receipt Note (GRN) must be confirmed before three-way matching.", status_code=400)

    po.three_way_matched = True
    po.status = "matched"

    existing_bill = await db.scalar(select(FinanceInvoice).where(FinanceInvoice.purchase_order_id == po.id))
    if existing_bill is None:
        bill = FinanceInvoice(
            company_id=ctx.company.id,
            branch_id=po.branch_id,
            invoice_number=f"BILL-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
            invoice_type="vendor_bill",
            supplier_id=po.supplier_id,
            purchase_order_id=po.id,
            issue_date=date.today(),
            due_date=date.today() + timedelta(days=30),
            subtotal_aed=po.subtotal_aed,
            vat_rate=ctx.company.vat_rate,
            vat_amount_aed=po.vat_amount_aed,
            total_aed=po.total_aed,
            paid_aed=Decimal("0.00"),
            status="issued",
            sync_status="local_pending_odoo",
        )
        db.add(bill)

    await record_audit_event(
        db,
        action="procurement:three_way_matched",
        resource_type="purchase_order",
        resource_id=po.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=po.branch_id,
        after_state={"po_number": po.po_number},
    )
    await db.commit()
    await db.refresh(po)
    return PurchaseOrderRead.model_validate(po)
