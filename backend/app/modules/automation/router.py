import hashlib
import hmac
import io
import json
import re
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, Header, UploadFile, status
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel
from pypdf import PdfReader
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, require_permission
from app.db.seed_operations import compute_text_embedding
from app.db.session import get_db
from app.models.ai import AiKnowledgeChunk
from app.models.audit import AuditLog
from app.models.automation import (
    ApprovalRequest,
    AutomationExecution,
    AutomationWorkflow,
    DocumentRecord,
)
from app.models.operations import ProcurementPurchaseOrder
from app.models.organization import Branch
from app.modules.automation.uae_samples import list_sample_documents, read_sample_document_bytes
from app.modules.operations.helpers import (
    apply_branch_scope,
    apply_optional_branch_scope,
    resolve_target_branch_id,
)
from app.services.audit_service import record_audit_event

documents_router = APIRouter(prefix="/documents", tags=["Document Intelligence (OCR)"])
automation_router = APIRouter(prefix="/automation", tags=["Workflow Automation Centre"])

REQUIRED_FIELDS_BY_TYPE: dict[str, list[str]] = {
    "emirates_id": ["emirates_id_no", "expiry_date"],
    "trade_licence": ["license_number", "trn"],
    "mulkiya": ["plate_number", "expiry_date"],
    "insurance": ["policy_number", "expiry_date"],
    "vendor_invoice": ["invoice_number", "total_aed", "vat_aed"],
    "purchase_order": ["po_number", "total_aed"],
    "rental_agreement": ["contract_number", "total_aed"],
    "employment_doc": ["employee_code"],
}


def _extract_ocr_text_and_fields(
    raw_bytes: bytes,
    filename: str,
    mime_type: str,
    doc_type: str,
    manual_text_hint: str | None = None,
) -> tuple[str, dict, list[str], float, str, date | None]:
    extracted_text = ""
    if "pdf" in mime_type.lower() or filename.lower().endswith(".pdf"):
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages).strip()
        except Exception:
            extracted_text = ""
    elif mime_type.startswith("image/") or filename.lower().endswith((".png", ".jpg", ".jpeg")):
        try:
            img = Image.open(io.BytesIO(raw_bytes))
            extracted_text = f"[IMAGE {img.format} {img.width}x{img.height}px]"
        except Exception:
            extracted_text = ""
    else:
        extracted_text = raw_bytes.decode("utf-8", errors="ignore").strip()

    if manual_text_hint:
        extracted_text = f"{extracted_text}\n{manual_text_hint}".strip()

    has_arabic = bool(re.search(r"[\u0600-\u06FF]", extracted_text))
    ocr_lang = "en+ar" if has_arabic else "en"

    fields: dict = {}
    if eid_match := re.search(r"784-\d{4}-\d{7}-\d", extracted_text):
        fields["emirates_id_no"] = eid_match.group(0)
    if trn_match := re.search(r"\b100\d{12}\b", extracted_text):
        fields["trn"] = trn_match.group(0)
    if lic_match := re.search(r"\b(?:CN|SHJ|AJM|DED)-\d{4,8}\b", extracted_text, re.I):
        fields["license_number"] = lic_match.group(0).upper()
    if inv_match := re.search(r"\b(?:VINV|INV|BILL)-[A-Z0-9-]+\b", extracted_text, re.I):
        fields["invoice_number"] = inv_match.group(0).upper()
    if po_match := re.search(r"\bPO-[A-Z0-9-]+\b", extracted_text, re.I):
        fields["po_number"] = po_match.group(0).upper()
    if cnt_match := re.search(r"\bCNT-[A-Z0-9-]+\b", extracted_text, re.I):
        fields["contract_number"] = cnt_match.group(0).upper()
    if emp_match := re.search(r"\b(?:UAE-)?EMP-\d{3,4}\b", extracted_text, re.I):
        fields["employee_code"] = emp_match.group(0).upper()
    if plate_match := re.search(r"\b(?:DXB|AUH|SHJ|AJM)-[A-Z0-9]+-\d+\b", extracted_text, re.I):
        fields["plate_number"] = plate_match.group(0).upper()
    if pol_match := re.search(r"\bPOL-[A-Z0-9-]+\b", extracted_text, re.I):
        fields["policy_number"] = pol_match.group(0).upper()
    if total_match := re.search(r"(?:TOTAL|AMOUNT)\s*(?:AED)?\s*[:=]?\s*([0-9,]+\.\d{2}|[0-9,]+)", extracted_text, re.I):
        fields["total_aed"] = float(total_match.group(1).replace(",", ""))
    if vat_match := re.search(r"VAT(?:\s*5%)?\s*(?:AED)?\s*[:=]?\s*([0-9,]+\.\d{2}|[0-9,]+)", extracted_text, re.I):
        fields["vat_aed"] = float(vat_match.group(1).replace(",", ""))

    parsed_expiry: date | None = None
    if exp_match := re.search(r"(?:EXPIRY|EXPIRES|VALID UNTIL)\s*[:=]?\s*(\d{4}-\d{2}-\d{2})", extracted_text, re.I):
        try:
            parsed_expiry = date.fromisoformat(exp_match.group(1))
            fields["expiry_date"] = parsed_expiry.isoformat()
        except ValueError:
            pass

    required = REQUIRED_FIELDS_BY_TYPE.get(doc_type, [])
    missing = [req for req in required if req not in fields]
    base_conf = 95.0 if extracted_text and not extracted_text.startswith("[IMAGE") else 78.0
    confidence = max(55.0, round(base_conf - len(missing) * 8.5, 2))
    return extracted_text, fields, missing, confidence, ocr_lang, parsed_expiry


@documents_router.get("/samples", summary="List curated synthetic UAE sample documents")
async def get_document_samples(
    _: TenantContext = Depends(require_permission("documents:read")),
) -> list[dict[str, str]]:
    return list_sample_documents()


@documents_router.get("/samples/{filename}", summary="Download synthetic UAE sample document fixture")
async def get_document_sample_file(
    filename: str,
    _: TenantContext = Depends(require_permission("documents:read")),
) -> Response:
    res = read_sample_document_bytes(filename)
    if res is None:
        raise AppError(code="SAMPLE_NOT_FOUND", message="Sample UAE document not found.", status_code=404)
    content, media_type = res
    return Response(content=content, media_type=media_type)


@documents_router.get("", summary="List tenant-scoped documents and OCR metadata")
async def list_documents(
    ctx: TenantContext = Depends(require_permission("documents:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    stmt = apply_optional_branch_scope(
        select(DocumentRecord),
        DocumentRecord,
        ctx,
        allow_company_wide_null=True,
    )

    rows = (
        await db.scalars(stmt.order_by(desc(DocumentRecord.created_at), desc(DocumentRecord.id)))
    ).all()
    branch_rows = (
        await db.scalars(select(Branch).where(Branch.company_id == ctx.company.id))
    ).all()
    branch_map = {b.id: b for b in branch_rows}

    doc_ids = [str(d.id) for d in rows]
    uploader_by_doc_id: dict[str, str] = {}
    if doc_ids:
        upload_logs = (
            await db.scalars(
                select(AuditLog).where(
                    AuditLog.company_id == ctx.company.id,
                    AuditLog.action == "documents:uploaded_and_extracted",
                    AuditLog.resource_id.in_(doc_ids),
                )
            )
        ).all()
        for lg in upload_logs:
            if lg.resource_id and lg.actor_email:
                uploader_by_doc_id[lg.resource_id] = lg.actor_email

    return [
        {
            "id": str(d.id),
            "doc_number": d.doc_number,
            "doc_type": d.doc_type,
            "title": d.title,
            "file_name": d.file_name,
            "mime_type": d.mime_type,
            "file_size_bytes": d.file_size_bytes,
            "branch_id": str(d.branch_id) if d.branch_id else None,
            "branch_code": branch_map[d.branch_id].code if d.branch_id in branch_map else None,
            "branch_name": branch_map[d.branch_id].name if d.branch_id in branch_map else None,
            "uploaded_by": uploader_by_doc_id.get(str(d.id), "System Seed"),
            "version": d.version,
            "status": d.status,
            "ocr_language": d.ocr_language,
            "confidence_score": float(d.confidence_score),
            "extracted_fields": d.extracted_fields,
            "missing_fields": d.missing_fields,
            "mismatches": d.mismatches,
            "raw_ocr_text": d.raw_ocr_text,
            "expiry_date": d.expiry_date.isoformat() if d.expiry_date else None,
            "created_at": d.created_at.isoformat(),
        }
        for d in rows
    ]


_ALLOWED_DOC_EXTS = {".pdf", ".png", ".jpg", ".jpeg", ".txt"}
_MAX_UPLOAD_BYTES = 10 * 1024 * 1024
_DEMO_MAX_UPLOAD_BYTES = 2 * 1024 * 1024


@documents_router.post("/upload", status_code=status.HTTP_201_CREATED, summary="Upload and OCR-extract UAE document")
async def upload_document(
    doc_type: str = Form(...),
    title: str = Form(...),
    ocr_text_hint: str | None = Form(default=None),
    branch_id: UUID | None = Form(default=None),
    file: UploadFile = File(...),
    ctx: TenantContext = Depends(require_permission("documents:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    settings = get_settings()
    resolved_branch_id = await resolve_target_branch_id(ctx, db, branch_id)
    safe_filename = Path(file.filename or "document.txt").name
    suffix = Path(safe_filename).suffix.lower()
    if suffix not in _ALLOWED_DOC_EXTS:
        raise AppError(
            code="UNSUPPORTED_FILE_TYPE",
            message=f"Unsupported file extension '{suffix or 'none'}'. Allowed: PDF, PNG, JPG, JPEG, TXT.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    max_allowed_bytes = _DEMO_MAX_UPLOAD_BYTES if settings.DEMO_MODE else _MAX_UPLOAD_BYTES
    raw_bytes = await file.read()
    if len(raw_bytes) == 0 and not (ocr_text_hint and ocr_text_hint.strip()):
        raise AppError(
            code="EMPTY_DOCUMENT",
            message="Uploaded file is empty and no OCR hint text was provided.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if len(raw_bytes) > max_allowed_bytes:
        limit_mb = 2 if settings.DEMO_MODE else 10
        raise AppError(
            code="FILE_TOO_LARGE",
            message=f"Maximum allowed document size is {limit_mb} MB.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    raw_text, fields, missing, conf, lang, exp_date = _extract_ocr_text_and_fields(
        raw_bytes, safe_filename, file.content_type or "application/octet-stream", doc_type, ocr_text_hint
    )

    mismatches: list[str] = []
    if doc_type == "vendor_invoice" and "total_aed" in fields and "po_number" in fields:
        po = await db.scalar(
            apply_branch_scope(
                select(ProcurementPurchaseOrder).where(ProcurementPurchaseOrder.po_number == fields["po_number"]),
                ProcurementPurchaseOrder,
                ctx,
            )
        )
        if po and abs(float(po.total_aed) - float(fields["total_aed"])) > 1.0:
            mismatches.append(
                f"Invoice total AED {fields['total_aed']:,.2f} mismatches {po.po_number} total AED {float(po.total_aed):,.2f}"
            )
    if exp_date is not None and exp_date < date.today():
        mismatches.append(f"Document expired on {exp_date.isoformat()}")

    prev_count = len(
        (
            await db.scalars(
                select(DocumentRecord).where(
                    DocumentRecord.company_id == ctx.company.id,
                    DocumentRecord.file_name == safe_filename,
                )
            )
        ).all()
    )

    doc_number = f"DOC-{ctx.company.code}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:4].upper()}"
    status_val = "mismatch_flagged" if mismatches else ("extracted" if not missing else "needs_review")
    doc = DocumentRecord(
        company_id=ctx.company.id,
        branch_id=resolved_branch_id,
        doc_number=doc_number,
        doc_type=doc_type,
        title=title,
        file_name=safe_filename,
        mime_type=file.content_type or "application/octet-stream",
        file_size_bytes=len(raw_bytes),
        storage_path=f"db://documents/{doc_number}",
        file_content=raw_bytes,
        version=prev_count + 1,
        status=status_val,
        ocr_language=lang,
        confidence_score=Decimal(str(conf)),
        extracted_fields=fields,
        missing_fields=missing,
        mismatches=mismatches,
        raw_ocr_text=raw_text[:4000],
        expiry_date=exp_date,
    )
    db.add(doc)
    await db.flush()

    if raw_text:
        db.add(
            AiKnowledgeChunk(
                company_id=ctx.company.id,
                branch_id=resolved_branch_id,
                source_type="document",
                source_id=doc.doc_number,
                title=title,
                content=raw_text[:1500],
                embedding=compute_text_embedding(f"{title} {raw_text[:1000]}"),
                metadata_json={"doc_type": doc_type, "file_name": safe_filename},
            )
        )

    await record_audit_event(
        db,
        action="documents:uploaded_and_extracted",
        resource_type="document",
        resource_id=doc.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=resolved_branch_id,
        after_state={"doc_number": doc.doc_number, "status": status_val, "confidence": conf},
    )
    await db.commit()
    await db.refresh(doc)
    branch_obj = await db.scalar(select(Branch).where(Branch.id == resolved_branch_id))
    return {
        "id": str(doc.id),
        "doc_number": doc.doc_number,
        "doc_type": doc.doc_type,
        "title": doc.title,
        "file_name": doc.file_name,
        "mime_type": doc.mime_type,
        "file_size_bytes": doc.file_size_bytes,
        "branch_id": str(doc.branch_id) if doc.branch_id else None,
        "branch_code": branch_obj.code if branch_obj else None,
        "branch_name": branch_obj.name if branch_obj else None,
        "uploaded_by": ctx.user.email,
        "ocr_language": doc.ocr_language,
        "version": doc.version,
        "status": doc.status,
        "confidence_score": float(doc.confidence_score),
        "extracted_fields": doc.extracted_fields,
        "missing_fields": doc.missing_fields,
        "mismatches": doc.mismatches,
        "raw_ocr_text": doc.raw_ocr_text,
        "expiry_date": doc.expiry_date.isoformat() if doc.expiry_date else None,
        "created_at": doc.created_at.isoformat(),
    }


@documents_router.get("/{doc_id}/download", summary="Download uploaded document bytes stored in PostgreSQL")
async def download_document_bytes(
    doc_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    doc = await db.scalar(
        apply_optional_branch_scope(
            select(DocumentRecord).where(DocumentRecord.id == doc_id),
            DocumentRecord,
            ctx,
            allow_company_wide_null=True,
        )
    )
    if doc is None:
        raise AppError(code="DOCUMENT_NOT_FOUND", message="Document not found in active scope.", status_code=404)
    if doc.file_content is None:
        raise AppError(
            code="DOCUMENT_BINARY_NOT_STORED",
            message="Binary content was not uploaded for this seeded metadata record.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return Response(
        content=doc.file_content,
        media_type=doc.mime_type or "application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{doc.file_name}"'},
    )


@documents_router.post("/{doc_id}/verify", summary="Human verification of OCR document")
async def verify_document(
    doc_id: UUID,
    ctx: TenantContext = Depends(require_permission("documents:verify")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    doc = await db.scalar(
        apply_optional_branch_scope(
            select(DocumentRecord).where(DocumentRecord.id == doc_id),
            DocumentRecord,
            ctx,
            allow_company_wide_null=True,
        )
    )
    if doc is None:
        raise AppError(code="DOCUMENT_NOT_FOUND", message="Document not found.", status_code=404)
    doc.status = "verified"
    doc.verified_by_id = ctx.user.id
    await record_audit_event(
        db,
        action="documents:verified",
        resource_type="document",
        resource_id=doc.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=doc.branch_id,
    )
    await db.commit()
    return {"id": str(doc.id), "status": doc.status}


# --- Workflow Automation & Approval Queue ---
class TriggerWorkflowRequest(BaseModel):
    payload: dict = {}
    branch_id: UUID | None = None


class ApprovalDecisionRequest(BaseModel):
    decision: str
    notes: str | None = None


@automation_router.get("/workflows")
async def list_workflows(
    ctx: TenantContext = Depends(require_permission("automation:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            select(AutomationWorkflow)
            .where(AutomationWorkflow.company_id == ctx.company.id)
            .order_by(AutomationWorkflow.code)
        )
    ).all()
    return [
        {
            "id": str(w.id),
            "code": w.code,
            "name": w.name,
            "trigger_event": w.trigger_event,
            "n8n_workflow_id": w.n8n_workflow_id,
            "is_active": w.is_active,
            "requires_human_approval": w.requires_human_approval,
            "retry_limit": w.retry_limit,
            "last_run_at": w.last_run_at.isoformat() if w.last_run_at else None,
        }
        for w in rows
    ]


@automation_router.post("/workflows/{workflow_id}/trigger")
async def trigger_workflow(
    workflow_id: UUID,
    body: TriggerWorkflowRequest,
    ctx: TenantContext = Depends(require_permission("automation:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    wf = await db.scalar(
        select(AutomationWorkflow).where(
            AutomationWorkflow.id == workflow_id,
            AutomationWorkflow.company_id == ctx.company.id,
        )
    )
    if wf is None:
        raise AppError(code="WORKFLOW_NOT_FOUND", message="Workflow not found.", status_code=404)

    branch_id = await resolve_target_branch_id(ctx, db, body.branch_id)
    settings = get_settings()
    sig = hmac.new(
        settings.N8N_WEBHOOK_SECRET.encode(),
        json.dumps(body.payload, sort_keys=True).encode(),
        hashlib.sha256,
    ).hexdigest()

    exec_status = "awaiting_approval" if wf.requires_human_approval else "completed"
    execution = AutomationExecution(
        company_id=ctx.company.id,
        branch_id=branch_id,
        workflow_id=wf.id,
        trigger_payload={**body.payload, "hmac_sha256_prefix": sig[:12]},
        status=exec_status,
        attempts=1,
        signature_verified=True,
    )
    wf.last_run_at = datetime.now(UTC)
    db.add(execution)
    await db.flush()

    if wf.requires_human_approval:
        db.add(
            ApprovalRequest(
                company_id=ctx.company.id,
                branch_id=branch_id,
                request_type="workflow_execution_approval",
                resource_type="automation_execution",
                resource_id=str(execution.id),
                requested_by_id=ctx.user.id,
                requested_by_actor=f"n8n Workflow ({wf.code})",
                summary=f"Approve execution of {wf.name}",
                payload=body.payload,
                status="pending",
            )
        )

    await record_audit_event(
        db,
        action="automation:workflow_triggered",
        resource_type="automation_workflow",
        resource_id=wf.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"workflow": wf.code, "status": exec_status},
    )
    await db.commit()
    return {"execution_id": str(execution.id), "status": exec_status, "hmac_signature": sig[:16]}


@automation_router.post("/webhooks/n8n/{workflow_code}", summary="Inbound HMAC-SHA256 signed n8n webhook")
async def inbound_n8n_webhook(
    workflow_code: str,
    payload: dict,
    x_n8n_signature: str | None = Header(default=None, alias="X-N8N-Signature"),
    db: AsyncSession = Depends(get_db),
) -> dict:
    settings = get_settings()
    expected = hmac.new(
        settings.N8N_WEBHOOK_SECRET.encode(),
        json.dumps(payload, sort_keys=True).encode(),
        hashlib.sha256,
    ).hexdigest()
    if not x_n8n_signature or not hmac.compare_digest(x_n8n_signature, expected):
        raise AppError(code="INVALID_WEBHOOK_SIGNATURE", message="Invalid X-N8N-Signature HMAC.", status_code=401)

    wf = await db.scalar(select(AutomationWorkflow).where(AutomationWorkflow.code == workflow_code).limit(1))
    if wf is None:
        raise AppError(code="WORKFLOW_NOT_FOUND", message="Workflow code not registered.", status_code=404)

    execution = AutomationExecution(
        company_id=wf.company_id,
        workflow_id=wf.id,
        trigger_payload=payload,
        status="completed",
        attempts=1,
        signature_verified=True,
    )
    db.add(execution)
    await db.commit()
    return {"status": "accepted", "execution_id": str(execution.id)}


@automation_router.get("/executions")
async def list_executions(
    ctx: TenantContext = Depends(require_permission("automation:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            apply_optional_branch_scope(
                select(AutomationExecution),
                AutomationExecution,
                ctx,
                allow_company_wide_null=False,
            ).order_by(desc(AutomationExecution.executed_at))
        )
    ).all()
    return [
        {
            "id": str(e.id),
            "workflow_id": str(e.workflow_id),
            "status": e.status,
            "attempts": e.attempts,
            "signature_verified": e.signature_verified,
            "error_message": e.error_message,
            "trigger_payload": e.trigger_payload,
            "executed_at": e.executed_at.isoformat(),
        }
        for e in rows
    ]


@automation_router.post("/executions/{exec_id}/retry")
async def retry_execution(
    exec_id: UUID,
    ctx: TenantContext = Depends(require_permission("automation:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    ex = await db.scalar(
        apply_optional_branch_scope(
            select(AutomationExecution).where(AutomationExecution.id == exec_id),
            AutomationExecution,
            ctx,
            allow_company_wide_null=False,
        )
    )
    if ex is None:
        raise AppError(code="EXECUTION_NOT_FOUND", message="Execution not found.", status_code=404)
    ex.attempts += 1
    ex.status = "dead_letter" if ex.attempts > 3 else "completed"
    await db.commit()
    return {"id": str(ex.id), "attempts": ex.attempts, "status": ex.status}


@automation_router.get("/approvals")
async def list_approvals(
    ctx: TenantContext = Depends(require_permission("automation:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await db.scalars(
            apply_optional_branch_scope(
                select(ApprovalRequest),
                ApprovalRequest,
                ctx,
                allow_company_wide_null=False,
            ).order_by(desc(ApprovalRequest.created_at))
        )
    ).all()
    return [
        {
            "id": str(a.id),
            "request_type": a.request_type,
            "resource_type": a.resource_type,
            "resource_id": a.resource_id,
            "requested_by_actor": a.requested_by_actor,
            "amount_aed": float(a.amount_aed) if a.amount_aed is not None else None,
            "summary": a.summary,
            "status": a.status,
            "decision_notes": a.decision_notes,
            "created_at": a.created_at.isoformat(),
        }
        for a in rows
    ]


@automation_router.post("/approvals/{approval_id}/decide")
async def decide_approval(
    approval_id: UUID,
    body: ApprovalDecisionRequest,
    ctx: TenantContext = Depends(require_permission("automation:approve")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    app_req = await db.scalar(
        apply_optional_branch_scope(
            select(ApprovalRequest).where(ApprovalRequest.id == approval_id),
            ApprovalRequest,
            ctx,
            allow_company_wide_null=False,
        )
    )
    if app_req is None:
        raise AppError(code="APPROVAL_NOT_FOUND", message="Approval request not found.", status_code=404)
    if body.decision not in ("approved", "rejected"):
        raise AppError(code="INVALID_DECISION", message="Decision must be 'approved' or 'rejected'.", status_code=400)

    app_req.status = body.decision
    app_req.decided_by_id = ctx.user.id
    app_req.decision_notes = body.notes
    app_req.decided_at = datetime.now(UTC)

    # Propagate approval decision to linked Purchase Order or Automation Execution
    if app_req.resource_type == "procurement_purchase_order":
        po = await db.scalar(
            select(ProcurementPurchaseOrder).where(
                ProcurementPurchaseOrder.id == UUID(app_req.resource_id),
                ProcurementPurchaseOrder.company_id == ctx.company.id,
            )
        )
        if po:
            po.status = "approved" if body.decision == "approved" else "rejected"
            po.approved_by_id = ctx.user.id
    elif app_req.resource_type == "automation_execution":
        ex = await db.scalar(
            select(AutomationExecution).where(
                AutomationExecution.id == UUID(app_req.resource_id),
                AutomationExecution.company_id == ctx.company.id,
            )
        )
        if ex:
            ex.status = "completed" if body.decision == "approved" else "failed"
            ex.approved_by_id = ctx.user.id

    await record_audit_event(
        db,
        action=f"automation:approval_{body.decision}",
        resource_type="approval_request",
        resource_id=app_req.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=app_req.branch_id,
        after_state={"request_type": app_req.request_type, "decision": body.decision},
    )
    await db.commit()
    return {"id": str(app_req.id), "status": app_req.status}


@automation_router.post("/approvals/{approval_id}/escalate", summary="Escalate pending approval to Group Executive tier")
async def escalate_approval(
    approval_id: UUID,
    ctx: TenantContext = Depends(require_permission("automation:write")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    app_req = await db.scalar(
        apply_optional_branch_scope(
            select(ApprovalRequest).where(ApprovalRequest.id == approval_id),
            ApprovalRequest,
            ctx,
            allow_company_wide_null=False,
        )
    )
    if app_req is None:
        raise AppError(code="APPROVAL_NOT_FOUND", message="Approval request not found.", status_code=404)
    app_req.payload = {**app_req.payload, "escalated": True, "escalated_by": ctx.user.email}
    await record_audit_event(
        db,
        action="automation:approval_escalated",
        resource_type="approval_request",
        resource_id=app_req.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=app_req.branch_id,
    )
    await db.commit()
    return {"id": str(app_req.id), "escalated": True}
