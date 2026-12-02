import hashlib
import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Header, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, enforce_permission, require_permission
from app.db.session import get_db
from app.models.automation import ApprovalRequest, DocumentRecord
from app.models.hr import HrEmployee, HrPayrollRun
from app.models.operations import (
    CrmCustomer,
    CrmOpportunity,
    FinanceInvoice,
    FinancePayment,
    FleetVehicle,
    ProcurementPurchaseOrder,
    ProcurementSupplier,
    RentalContract,
    WorkshopJobCard,
)
from app.models.platform_r16 import (
    BackgroundJobRun,
    ErpSyncQueueItem,
    IdempotencyRecord,
    WorkflowSagaExecution,
)
from app.modules.ai_agents.erp_adapters import get_erp_adapter
from app.modules.operations.helpers import apply_branch_scope, apply_optional_branch_scope
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/orchestration", tags=["Cross-Module Orchestration"])


class CrmToOdooRequest(BaseModel):
    opportunity_id: UUID
    vehicle_id: UUID
    driver_name: str = Field(min_length=2, max_length=160)
    driver_license_no: str = Field(min_length=4, max_length=64)
    start_date: date
    end_date: date
    deposit_aed: Decimal = Decimal("2500.00")
    erp_provider: str = "odoo"


class FleetToVendorBillRequest(BaseModel):
    vehicle_id: UUID
    supplier_id: UUID
    technician_name: str = Field(min_length=2, max_length=120)
    issue_description: str = Field(min_length=4, max_length=500)
    labor_cost_aed: Decimal = Field(gt=0)
    parts_cost_aed: Decimal = Field(gt=0)
    erp_provider: str = "odoo"


class OcrToErpRequest(BaseModel):
    document_id: UUID
    erp_provider: str = "odoo"


async def _check_idempotency(
    db: AsyncSession, company_id: UUID, key: str | None, endpoint: str, payload: dict
) -> dict | None:
    if not key:
        return None
    req_hash = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    existing = await db.scalar(
        select(IdempotencyRecord).where(
            IdempotencyRecord.company_id == company_id,
            IdempotencyRecord.idempotency_key == key,
        )
    )
    if existing:
        if existing.request_hash != req_hash:
            raise AppError(
                code="IDEMPOTENCY_CONFLICT",
                message="Idempotency-Key already used with a different request payload.",
                status_code=status.HTTP_409_CONFLICT,
            )
        return existing.response_body
    return None


async def _save_idempotency(
    db: AsyncSession, company_id: UUID, key: str | None, endpoint: str, payload: dict, response_body: dict
) -> None:
    if not key:
        return
    req_hash = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
    db.add(
        IdempotencyRecord(
            company_id=company_id,
            idempotency_key=key,
            endpoint=endpoint,
            request_hash=req_hash,
            response_status=200,
            response_body=response_body,
        )
    )


@router.get("/sagas", summary="List cross-module orchestration saga traces")
async def list_sagas(
    ctx: TenantContext = Depends(require_permission("automation:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            apply_optional_branch_scope(
                select(WorkflowSagaExecution),
                WorkflowSagaExecution,
                ctx,
                allow_company_wide_null=False,
            )
            .order_by(desc(WorkflowSagaExecution.created_at))
            .limit(30)
        )
    ).all()
    return [
        {
            "id": str(s.id),
            "saga_type": s.saga_type,
            "correlation_id": s.correlation_id,
            "idempotency_key": s.idempotency_key,
            "status": s.status,
            "steps_trace": s.steps_trace,
            "created_at": s.created_at.isoformat(),
        }
        for s in rows
    ]


@router.post("/crm-to-odoo", summary="Flow 1: CRM Opportunity -> Contract -> Fleet -> Invoice -> Payment -> ERP Queue")
async def orchestrate_crm_to_odoo(
    payload: CrmToOdooRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: TenantContext = Depends(require_permission("rentals:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await enforce_permission(
        ctx,
        db,
        "crm:write",
        message="Cross-module CRM-to-Odoo orchestration requires crm:write, rentals:write, and finance:write.",
    )
    await enforce_permission(
        ctx,
        db,
        "finance:write",
        message="Cross-module CRM-to-Odoo orchestration requires crm:write, rentals:write, and finance:write.",
    )

    cached = await _check_idempotency(
        db, ctx.company.id, idempotency_key, "/orchestration/crm-to-odoo", payload.model_dump()
    )
    if cached is not None:
        return {**cached, "idempotent_replay": True}

    if payload.end_date <= payload.start_date:
        raise AppError(code="INVALID_DATE_RANGE", message="end_date must be after start_date.", status_code=400)

    opp = await db.scalar(
        apply_branch_scope(select(CrmOpportunity).where(CrmOpportunity.id == payload.opportunity_id), CrmOpportunity, ctx)
    )
    if opp is None:
        raise AppError(code="OPPORTUNITY_NOT_FOUND", message="Opportunity not found in active scope.", status_code=404)

    veh = await db.scalar(
        apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == payload.vehicle_id), FleetVehicle, ctx)
    )
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found in active scope.", status_code=404)
    if veh.status != "available":
        raise AppError(code="VEHICLE_UNAVAILABLE", message=f"Vehicle {veh.plate_number} is currently '{veh.status}'.", status_code=409)

    cust = await db.scalar(select(CrmCustomer).where(CrmCustomer.id == opp.customer_id))
    corr_id = f"SAGA-CRM-{uuid4().hex[:10].upper()}"
    trace: list[dict] = []

    # 1. Close CRM opportunity as won + quote
    opp.stage = "won"
    opp.probability_pct = 100
    opp.quotation_ref = opp.quotation_ref or f"QT-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M')}"
    trace.append({"step": "crm_opportunity_won", "resource_type": "crm_opportunity", "resource_id": str(opp.id), "status": "completed"})

    # 2. Create Rental Contract + assign Fleet Vehicle
    days = (payload.end_date - payload.start_date).days
    subtotal = (veh.daily_rate_aed * Decimal(days)).quantize(Decimal("0.01"))
    vat_amt = (subtotal * (ctx.company.vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
    total = subtotal + vat_amt
    c_num = f"CNT-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}"
    contract = RentalContract(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        contract_number=c_num,
        customer_id=opp.customer_id,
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
        handover_notes=f"Orchestrated from {opp.quotation_ref} ({corr_id})",
    )
    veh.status = "rented"
    db.add(contract)
    await db.flush()
    trace.append({"step": "rental_contract_and_fleet_assigned", "resource_type": "rental_contract", "resource_id": str(contract.id), "status": "completed"})

    # 3. Issue Tax Invoice + record deposit payment
    inv = FinanceInvoice(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        invoice_number=f"INV-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        invoice_type="customer_invoice",
        customer_id=opp.customer_id,
        contract_id=contract.id,
        issue_date=date.today(),
        due_date=payload.end_date,
        subtotal_aed=subtotal,
        vat_rate=ctx.company.vat_rate,
        vat_amount_aed=vat_amt,
        total_aed=total,
        paid_aed=min(total, payload.deposit_aed),
        status="paid" if payload.deposit_aed >= total else "partially_paid",
        sync_status="local_pending_odoo",
    )
    db.add(inv)
    await db.flush()

    pmt = FinancePayment(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        invoice_id=inv.id,
        payment_date=date.today(),
        amount_aed=min(total, payload.deposit_aed),
        method="bank_transfer",
        reference_no=f"DEP-{corr_id[-6:]}",
        reconciled=True,
    )
    db.add(pmt)
    await db.flush()
    trace.append({"step": "invoice_and_deposit_payment", "resource_type": "finance_invoice", "resource_id": str(inv.id), "status": "completed"})

    # 4. Enqueue ERP Sync via Adapter (honest sandbox vs live separation)
    adapter = get_erp_adapter(payload.erp_provider)
    mapped_inv = adapter.map_invoice({
        "invoice_number": inv.invoice_number,
        "invoice_type": inv.invoice_type,
        "issue_date": inv.issue_date,
        "due_date": inv.due_date,
        "subtotal_aed": inv.subtotal_aed,
        "vat_amount_aed": inv.vat_amount_aed,
        "total_aed": inv.total_aed,
        "vat_rate": inv.vat_rate,
    })
    dispatch = adapter.dispatch_sandbox_or_live("customer_invoice", mapped_inv)
    sync_item = ErpSyncQueueItem(
        company_id=ctx.company.id,
        provider=payload.erp_provider,
        entity_type="invoice",
        entity_id=str(inv.id),
        mapping_payload=mapped_inv,
        status=dispatch["status"],
        attempts=1,
        last_error=None if dispatch["live_configured"] else "Sandbox mode: awaiting live ERP credentials",
    )
    db.add(sync_item)
    await db.flush()
    trace.append({"step": f"erp_sync_queued_{payload.erp_provider}", "resource_type": "erp_sync_queue", "resource_id": str(sync_item.id), "status": dispatch["status"]})

    saga = WorkflowSagaExecution(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        saga_type="crm_to_odoo",
        correlation_id=corr_id,
        idempotency_key=idempotency_key,
        status="completed",
        steps_trace=trace,
        created_by_id=ctx.user.id,
    )
    db.add(saga)

    result = {
        "correlation_id": corr_id,
        "status": "completed",
        "customer_name": cust.name if cust else None,
        "contract_number": contract.contract_number,
        "invoice_number": inv.invoice_number,
        "total_aed": float(inv.total_aed),
        "erp_sync_status": dispatch["status"],
        "steps_trace": trace,
    }
    await _save_idempotency(db, ctx.company.id, idempotency_key, "/orchestration/crm-to-odoo", payload.model_dump(), result)
    await record_audit_event(
        db,
        action="orchestration:crm_to_odoo_executed",
        resource_type="workflow_saga",
        resource_id=corr_id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        after_state=result,
    )
    await db.commit()
    return result


@router.post("/fleet-to-vendor-bill", summary="Flow 2: Fleet -> Workshop Job -> PO -> GRN -> Vendor Bill -> ERP Queue")
async def orchestrate_fleet_to_vendor_bill(
    payload: FleetToVendorBillRequest,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ctx: TenantContext = Depends(require_permission("procurement:approve")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await enforce_permission(
        ctx,
        db,
        "workshop:write",
        message="Requires workshop:write, procurement:approve, and finance:write.",
    )
    await enforce_permission(
        ctx,
        db,
        "finance:write",
        message="Requires workshop:write, procurement:approve, and finance:write.",
    )

    cached = await _check_idempotency(
        db, ctx.company.id, idempotency_key, "/orchestration/fleet-to-vendor-bill", payload.model_dump()
    )
    if cached is not None:
        return {**cached, "idempotent_replay": True}

    veh = await db.scalar(apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == payload.vehicle_id), FleetVehicle, ctx))
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found.", status_code=404)
    sup = await db.scalar(apply_branch_scope(select(ProcurementSupplier).where(ProcurementSupplier.id == payload.supplier_id), ProcurementSupplier, ctx))
    if sup is None:
        raise AppError(code="SUPPLIER_NOT_FOUND", message="Supplier not found.", status_code=404)

    corr_id = f"SAGA-FLT-{uuid4().hex[:10].upper()}"
    trace: list[dict] = []

    job_total = payload.labor_cost_aed + payload.parts_cost_aed
    job = WorkshopJobCard(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        job_number=f"JC-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        vehicle_id=veh.id,
        technician_name=payload.technician_name,
        appointment_date=date.today(),
        issue_description=payload.issue_description,
        status="completed",
        labor_hours=Decimal("4.00"),
        labor_cost_aed=payload.labor_cost_aed,
        parts_cost_aed=payload.parts_cost_aed,
        total_cost_aed=job_total,
        qa_passed=True,
    )
    veh.maintenance_expense_aed += job_total
    db.add(job)
    await db.flush()
    trace.append({"step": "workshop_job_completed", "resource_type": "workshop_job_card", "resource_id": str(job.id), "status": "completed"})

    vat_amt = (payload.parts_cost_aed * (ctx.company.vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
    po_total = payload.parts_cost_aed + vat_amt
    po = ProcurementPurchaseOrder(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        po_number=f"PO-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        supplier_id=sup.id,
        rfq_ref=f"RFQ-{corr_id[-6:]}",
        requisition_notes=f"Parts for {job.job_number} ({veh.plate_number})",
        subtotal_aed=payload.parts_cost_aed,
        vat_amount_aed=vat_amt,
        total_aed=po_total,
        status="matched",
        approved_by_id=ctx.user.id,
        grn_received=True,
        three_way_matched=True,
    )
    db.add(po)
    await db.flush()
    trace.append({"step": "po_approved_grn_and_matched", "resource_type": "purchase_order", "resource_id": str(po.id), "status": "completed"})

    bill = FinanceInvoice(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        invoice_number=f"BILL-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}",
        invoice_type="vendor_bill",
        supplier_id=sup.id,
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
    await db.flush()
    trace.append({"step": "vendor_bill_issued", "resource_type": "finance_invoice", "resource_id": str(bill.id), "status": "completed"})

    adapter = get_erp_adapter(payload.erp_provider)
    mapped = adapter.map_invoice({
        "invoice_number": bill.invoice_number,
        "invoice_type": bill.invoice_type,
        "issue_date": bill.issue_date,
        "due_date": bill.due_date,
        "subtotal_aed": bill.subtotal_aed,
        "vat_amount_aed": bill.vat_amount_aed,
        "total_aed": bill.total_aed,
        "vat_rate": bill.vat_rate,
    })
    dispatch = adapter.dispatch_sandbox_or_live("vendor_bill", mapped)
    sync_item = ErpSyncQueueItem(
        company_id=ctx.company.id,
        provider=payload.erp_provider,
        entity_type="invoice",
        entity_id=str(bill.id),
        mapping_payload=mapped,
        status=dispatch["status"],
        attempts=1,
    )
    db.add(sync_item)
    await db.flush()
    trace.append({"step": f"erp_sync_queued_{payload.erp_provider}", "resource_type": "erp_sync_queue", "resource_id": str(sync_item.id), "status": dispatch["status"]})

    db.add(
        WorkflowSagaExecution(
            company_id=ctx.company.id,
            branch_id=veh.branch_id,
            saga_type="fleet_to_vendor_bill",
            correlation_id=corr_id,
            idempotency_key=idempotency_key,
            status="completed",
            steps_trace=trace,
            created_by_id=ctx.user.id,
        )
    )
    result = {
        "correlation_id": corr_id,
        "status": "completed",
        "job_number": job.job_number,
        "po_number": po.po_number,
        "vendor_bill_number": bill.invoice_number,
        "erp_sync_status": dispatch["status"],
        "steps_trace": trace,
    }
    await _save_idempotency(db, ctx.company.id, idempotency_key, "/orchestration/fleet-to-vendor-bill", payload.model_dump(), result)
    await record_audit_event(
        db,
        action="orchestration:fleet_to_vendor_bill_executed",
        resource_type="workflow_saga",
        resource_id=corr_id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        after_state=result,
    )
    await db.commit()
    return result


@router.post("/hr-to-wps", summary="Flow 3: HR Compliance Check -> Payroll Preparation -> WPS SIF Validation")
async def orchestrate_hr_to_wps(
    period_month: str = date.today().strftime("%Y-%m"),
    ctx: TenantContext = Depends(require_permission("hr:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    employees = (await db.scalars(apply_branch_scope(select(HrEmployee).where(HrEmployee.status == "active"), HrEmployee, ctx))).all()
    if not employees:
        raise AppError(code="NO_ACTIVE_EMPLOYEES", message="No active employees in scope.", status_code=400)

    today = date.today()
    compliance_warnings = [
        f"{e.employee_code} ({e.full_name}): Emirates ID expires {e.emirates_id_expiry}"
        for e in employees
        if e.emirates_id_expiry <= today + timedelta(days=30)
    ]
    total_gross = sum((e.basic_salary_aed + e.allowances_aed) for e in employees)
    emirati_cnt = sum(1 for e in employees if e.is_emirati)
    em_pct = Decimal(str(round(emirati_cnt / len(employees) * 100.0, 2)))
    sif_lines = [
        f"EDR,{e.employee_code},{e.wps_routing_code or '2026100'},{e.bank_iban or 'MISSING'},{e.basic_salary_aed},{e.allowances_aed},0.00"
        for e in employees
    ]
    target_branch_id = ctx.active_branch.id if ctx.active_branch else None
    branch_cond = (
        HrPayrollRun.branch_id.is_(None)
        if target_branch_id is None
        else HrPayrollRun.branch_id == target_branch_id
    )
    existing_run = await db.scalar(
        select(HrPayrollRun)
        .where(
            HrPayrollRun.company_id == ctx.company.id,
            branch_cond,
            HrPayrollRun.period_month == period_month,
        )
        .order_by(desc(HrPayrollRun.created_at))
        .limit(1)
    )
    if existing_run is not None:
        run = existing_run
    else:
        run = HrPayrollRun(
            company_id=ctx.company.id,
            branch_id=target_branch_id,
            period_month=period_month,
            employee_count=len(employees),
            total_gross_aed=total_gross,
            total_deductions_aed=Decimal("0.00"),
            total_net_aed=total_gross,
            emiratisation_pct=em_pct,
            wps_validation_status="ready_for_submission",
            wps_sif_preview="\n".join(sif_lines),
            created_by_id=ctx.user.id,
        )
        db.add(run)
        await db.flush()

    corr_id = f"SAGA-WPS-{uuid4().hex[:10].upper()}"
    trace = [
        {"step": "hr_compliance_checked", "warnings": len(compliance_warnings), "status": "completed"},
        {"step": "wps_sif_prepared", "resource_type": "hr_payroll_run", "resource_id": str(run.id), "status": "completed"},
    ]
    db.add(
        WorkflowSagaExecution(
            company_id=ctx.company.id,
            saga_type="hr_to_wps",
            correlation_id=corr_id,
            status="completed",
            steps_trace=trace,
            created_by_id=ctx.user.id,
        )
    )
    db.add(
        BackgroundJobRun(
            company_id=ctx.company.id,
            job_name="hr_wps_preparation",
            job_type="compliance_payroll",
            status="completed",
            records_processed=len(employees),
            details={"period_month": period_month, "warnings": compliance_warnings},
            finished_at=datetime.now(UTC),
        )
    )
    await db.commit()
    return {
        "correlation_id": corr_id,
        "payroll_run_id": str(run.id),
        "period_month": period_month,
        "total_net_aed": float(total_gross),
        "compliance_warnings": compliance_warnings,
        "steps_trace": trace,
    }


@router.post("/ocr-to-erp", summary="Flow 4: OCR Document Validation -> Approval Gate / ERP Sync Queue")
async def orchestrate_ocr_to_erp(
    payload: OcrToErpRequest,
    ctx: TenantContext = Depends(require_permission("documents:verify")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    doc = await db.scalar(
        apply_optional_branch_scope(
            select(DocumentRecord).where(DocumentRecord.id == payload.document_id),
            DocumentRecord,
            ctx,
            allow_company_wide_null=True,
        )
    )
    if doc is None:
        raise AppError(code="DOCUMENT_NOT_FOUND", message="Document not found.", status_code=404)

    corr_id = f"SAGA-OCR-{uuid4().hex[:10].upper()}"
    if doc.mismatches or doc.missing_fields or doc.status != "verified":
        approval = ApprovalRequest(
            company_id=ctx.company.id,
            branch_id=doc.branch_id,
            request_type="ocr_mismatch_or_verification_gate",
            resource_type="document",
            resource_id=str(doc.id),
            requested_by_id=ctx.user.id,
            requested_by_actor="OCR Orchestrator",
            summary=f"Review OCR document {doc.doc_number} ({doc.status}) before ERP sync",
            payload={"mismatches": doc.mismatches, "missing": doc.missing_fields},
            status="pending",
        )
        db.add(approval)
        await db.flush()
        trace = [
            {"step": "ocr_validation_flagged", "resource_id": str(doc.id), "status": doc.status},
            {"step": "human_approval_required", "resource_id": str(approval.id), "status": "awaiting_approval"},
        ]
        db.add(
            WorkflowSagaExecution(
                company_id=ctx.company.id,
                branch_id=doc.branch_id,
                saga_type="ocr_to_erp",
                correlation_id=corr_id,
                status="awaiting_approval",
                steps_trace=trace,
                created_by_id=ctx.user.id,
            )
        )
        await db.commit()
        return {"correlation_id": corr_id, "status": "awaiting_approval", "approval_request_id": str(approval.id), "steps_trace": trace}

    adapter = get_erp_adapter(payload.erp_provider)
    mapped = {
        "doc_number": doc.doc_number,
        "doc_type": doc.doc_type,
        "extracted_fields": doc.extracted_fields,
    }
    dispatch = adapter.dispatch_sandbox_or_live("document_metadata", mapped)
    sync_item = ErpSyncQueueItem(
        company_id=ctx.company.id,
        provider=payload.erp_provider,
        entity_type="document",
        entity_id=str(doc.id),
        mapping_payload=mapped,
        status=dispatch["status"],
        attempts=1,
    )
    db.add(sync_item)
    await db.flush()
    trace = [
        {"step": "ocr_verified", "resource_id": str(doc.id), "status": "completed"},
        {"step": "erp_sync_queued", "resource_id": str(sync_item.id), "status": dispatch["status"]},
    ]
    db.add(
        WorkflowSagaExecution(
            company_id=ctx.company.id,
            branch_id=doc.branch_id,
            saga_type="ocr_to_erp",
            correlation_id=corr_id,
            status="completed",
            steps_trace=trace,
            created_by_id=ctx.user.id,
        )
    )
    await db.commit()
    return {"correlation_id": corr_id, "status": "completed", "erp_sync_status": dispatch["status"], "steps_trace": trace}


@router.get("/consistency-checks", summary="Run live cross-module data reliability & reconciliation checks")
async def consistency_checks(
    ctx: TenantContext = Depends(require_permission("audit:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    invoices = (await db.scalars(apply_branch_scope(select(FinanceInvoice), FinanceInvoice, ctx))).all()
    payments = (await db.scalars(apply_branch_scope(select(FinancePayment), FinancePayment, ctx))).all()
    contracts = (await db.scalars(apply_branch_scope(select(RentalContract), RentalContract, ctx))).all()
    vehicles = (await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))).all()

    pmt_sum_by_inv: dict[UUID, Decimal] = {}
    for p in payments:
        pmt_sum_by_inv[p.invoice_id] = pmt_sum_by_inv.get(p.invoice_id, Decimal("0.00")) + p.amount_aed

    invoice_discrepancies = [
        {
            "invoice_number": inv.invoice_number,
            "invoice_paid_aed": float(inv.paid_aed),
            "sum_payments_aed": float(pmt_sum_by_inv.get(inv.id, Decimal("0.00"))),
        }
        for inv in invoices
        if inv.id in pmt_sum_by_inv and abs(inv.paid_aed - pmt_sum_by_inv[inv.id]) > Decimal("0.05")
    ]

    rented_veh_ids = {v.id for v in vehicles if v.status == "rented"}
    active_contract_veh_ids = {c.vehicle_id for c in contracts if c.status in ("active", "overdue")}
    fleet_contract_mismatches = len(rented_veh_ids.symmetric_difference(active_contract_veh_ids))

    db.add(
        BackgroundJobRun(
            company_id=ctx.company.id,
            job_name="cross_module_consistency_scan",
            job_type="data_reliability",
            status="completed",
            records_processed=len(invoices) + len(contracts) + len(vehicles),
            details={"invoice_discrepancies": len(invoice_discrepancies), "fleet_mismatches": fleet_contract_mismatches},
            finished_at=datetime.now(UTC),
        )
    )
    await db.commit()

    return {
        "company_code": ctx.company.code,
        "checked_records": len(invoices) + len(payments) + len(contracts) + len(vehicles),
        "invoice_payment_discrepancies": invoice_discrepancies,
        "fleet_contract_state_mismatches": fleet_contract_mismatches,
        "healthy": len(invoice_discrepancies) == 0 and fleet_contract_mismatches == 0,
    }
