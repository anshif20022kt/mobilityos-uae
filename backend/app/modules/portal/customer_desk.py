import csv
import io
from collections import Counter
from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import Response
from sqlalchemy import asc, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, enforce_permission, require_permission
from app.db.session import get_db
from app.models.operations import CrmCustomer, FleetVehicle, RentalContract, WorkshopJobCard
from app.models.organization import Branch
from app.models.portal import (
    AssistantSynonymAlias,
    PortalChatMessage,
    PortalCustomer,
    PortalEnquiry,
    PortalEnquiryEvent,
)
from app.modules.ai_agents.r23_ai_service import build_triage_map
from app.modules.operations.availability import evaluate_vehicle_availability
from app.modules.operations.helpers import apply_branch_scope, resolve_target_branch_id
from app.modules.portal.schemas import (
    ADD_ON_RATES_AED,
    AssistantAliasCreateRequest,
    AssistantAliasRead,
    AssistantInsightsResponse,
    DeskApproveRequest,
    DeskAssignBranchRequest,
    DeskDeclineRequest,
    DeskReplyRequest,
    PortalChatMessageRead,
    PortalEnquiryEventRead,
    PortalEnquiryRead,
)
from app.modules.portal.security import sanitize_plain_text
from app.services.audit_service import record_audit_event

customer_desk_router = APIRouter(prefix="/customer-desk", tags=["Admin Customer Desk"])


def _enforce_supervisor_service_scope(ctx: TenantContext, enq: PortalEnquiry) -> None:
    """Operations Supervisors can manage service/general enquiries in their branches, not rental approvals."""
    if not ctx.user.is_superadmin and ctx.role.code == "operations_supervisor" and enq.enquiry_type == "rental":
        raise AppError(
            code="PERMISSION_DENIED",
            message="Operations Supervisor can manage service enquiries only; rental approvals require Branch Manager or Group Executive.",
            status_code=403,
        )


async def _serialize_admin_enquiry(
    db: AsyncSession, enq: PortalEnquiry, *, include_events: bool = True
) -> PortalEnquiryRead:
    cust = await db.scalar(select(PortalCustomer).where(PortalCustomer.id == enq.customer_id))
    br = await db.scalar(select(Branch).where(Branch.id == enq.branch_id))
    veh = (
        await db.scalar(select(FleetVehicle).where(FleetVehicle.id == enq.vehicle_id))
        if enq.vehicle_id
        else None
    )
    events = (
        (
            await db.scalars(
                select(PortalEnquiryEvent)
                .where(PortalEnquiryEvent.enquiry_id == enq.id)
                .order_by(asc(PortalEnquiryEvent.created_at))
            )
        ).all()
        if include_events
        else []
    )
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
        customer_email=cust.email if cust else None,
        customer_name=cust.name if cust else None,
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


@customer_desk_router.get("/enquiries", summary="List branch-scoped portal enquiries for Admin Customer Desk")
async def list_desk_enquiries(
    enquiry_type: str | None = Query(default=None, alias="type"),
    status_filter: str | None = Query(default=None, alias="status"),
    branch_id: UUID | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    q: str | None = Query(default=None),
    ctx: TenantContext = Depends(require_permission("portal:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    stmt = apply_branch_scope(select(PortalEnquiry), PortalEnquiry, ctx)
    if enquiry_type:
        stmt = stmt.where(PortalEnquiry.enquiry_type == enquiry_type)
    if status_filter:
        stmt = stmt.where(PortalEnquiry.status == status_filter)
    if branch_id:
        stmt = stmt.where(PortalEnquiry.branch_id == branch_id)
    if date_from:
        stmt = stmt.where(PortalEnquiry.created_at >= datetime.combine(date_from, datetime.min.time(), tzinfo=UTC))
    if date_to:
        stmt = stmt.where(PortalEnquiry.created_at <= datetime.combine(date_to, datetime.max.time(), tzinfo=UTC))

    rows = (await db.scalars(stmt.order_by(desc(PortalEnquiry.created_at)))).all()
    items = [await _serialize_admin_enquiry(db, r, include_events=False) for r in rows]

    if q and q.strip():
        needle = q.strip().lower()
        items = [
            it
            for it in items
            if needle
            in " ".join(
                filter(
                    None,
                    [
                        it.reference_code,
                        it.customer_email,
                        it.customer_name,
                        it.vehicle_label,
                        it.vehicle_plate,
                        it.service_type,
                        it.notes,
                    ],
                )
            ).lower()
        ]

    return {
        "items": [i.model_dump(mode="json") for i in items],
        "total": len(items),
        "unread_count": sum(1 for i in items if i.is_unread_admin),
        "open_count": sum(1 for i in items if i.status in ("submitted", "under_review")),
    }


@customer_desk_router.get("/enquiries/triage", summary="Rule-based urgency triage and decision suggestions for open enquiries")
async def get_desk_triage(
    ctx: TenantContext = Depends(require_permission("portal:read")),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    return await build_triage_map(ctx, db)


@customer_desk_router.get("/enquiries/export/csv", summary="Export scoped customer portal enquiries as CSV")
async def export_desk_enquiries_csv(
    ctx: TenantContext = Depends(require_permission("portal:read")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    rows = (
        await db.scalars(
            apply_branch_scope(select(PortalEnquiry), PortalEnquiry, ctx).order_by(desc(PortalEnquiry.created_at))
        )
    ).all()
    items = [await _serialize_admin_enquiry(db, r, include_events=False) for r in rows]

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["Reference", "Type", "Status", "Branch", "Customer Email", "Customer Name", "Vehicle / Service", "Notes", "Created At"]
    )
    for it in items:
        writer.writerow(
            [
                it.reference_code,
                it.enquiry_type,
                it.status,
                it.branch_code or str(it.branch_id),
                it.customer_email or "",
                it.customer_name or "",
                it.vehicle_label or it.service_type or "",
                it.notes or "",
                it.created_at.isoformat(),
            ]
        )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="mobilityos-customer-desk.csv"'},
    )


@customer_desk_router.get("/enquiries/{enquiry_id}", summary="Inspect scoped enquiry detail, timeline & chat transcript")
async def get_desk_enquiry_detail(
    enquiry_id: UUID,
    ctx: TenantContext = Depends(require_permission("portal:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    enq = await db.scalar(
        apply_branch_scope(select(PortalEnquiry).where(PortalEnquiry.id == enquiry_id), PortalEnquiry, ctx)
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Portal enquiry not found in active scope.", status_code=404)

    if enq.is_unread_admin:
        enq.is_unread_admin = False
        await db.commit()
        await db.refresh(enq)

    chat_rows = (
        await db.scalars(
            select(PortalChatMessage)
            .where(PortalChatMessage.customer_id == enq.customer_id)
            .order_by(asc(PortalChatMessage.created_at))
            .limit(30)
        )
    ).all()
    return {
        "enquiry": (await _serialize_admin_enquiry(db, enq, include_events=True)).model_dump(mode="json"),
        "chat_transcript": [PortalChatMessageRead.model_validate(c).model_dump(mode="json") for c in chat_rows],
    }


@customer_desk_router.post("/enquiries/{enquiry_id}/approve", summary="Approve enquiry (creates reserved rental contract or draft workshop job card)")
async def approve_desk_enquiry(
    enquiry_id: UUID,
    payload: DeskApproveRequest | None = None,
    ctx: TenantContext = Depends(require_permission("portal:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await enforce_permission(ctx, db, "portal:manage")
    enq = await db.scalar(
        apply_branch_scope(select(PortalEnquiry).where(PortalEnquiry.id == enquiry_id), PortalEnquiry, ctx)
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Portal enquiry not found in active scope.", status_code=404)

    try:
        _enforce_supervisor_service_scope(ctx, enq)
    except AppError:
        await record_audit_event(
            db,
            action="security:permission_denied",
            resource_type="portal_enquiry",
            resource_id=enq.id,
            actor_user_id=ctx.user.id,
            actor_email=ctx.user.email,
            company_id=ctx.company.id,
            branch_id=enq.branch_id,
            status="denied",
        )
        await db.commit()
        raise

    if enq.status == "approved":
        return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json"), "idempotent": True}

    if enq.status in ("declined", "completed"):
        raise AppError(
            code="INVALID_ENQUIRY_STATE",
            message=f"Cannot approve enquiry currently in '{enq.status}' status.",
            status_code=409,
        )

    portal_cust = await db.scalar(select(PortalCustomer).where(PortalCustomer.id == enq.customer_id))
    prev_status = enq.status
    note_clean = sanitize_plain_text(payload.note, max_len=400) if payload else None
    now = datetime.now(UTC)

    if enq.enquiry_type == "rental":
        if not enq.vehicle_id or not enq.start_date or not enq.end_date:
            raise AppError(code="MISSING_RENTAL_FIELDS", message="Rental enquiry is missing vehicle or dates.", status_code=400)
        veh = await db.scalar(select(FleetVehicle).where(FleetVehicle.id == enq.vehicle_id))
        if veh is None:
            raise AppError(code="VEHICLE_NOT_FOUND", message="Assigned vehicle no longer exists.", status_code=404)

        contracts = (await db.scalars(select(RentalContract).where(RentalContract.vehicle_id == veh.id))).all()
        jobs = (await db.scalars(select(WorkshopJobCard).where(WorkshopJobCard.vehicle_id == veh.id))).all()
        avail_state, reason, _, _ = evaluate_vehicle_availability(
            veh, contracts=contracts, workshop_jobs=jobs, check_start=enq.start_date, check_end=enq.end_date
        )
        if avail_state != "available":
            raise AppError(
                code="VEHICLE_DATE_OVERLAP",
                message=reason or "Vehicle dates now overlap another booking.",
                status_code=status.HTTP_409_CONFLICT,
            )

        crm_cust = await db.scalar(
            select(CrmCustomer).where(
                CrmCustomer.company_id == enq.company_id,
                CrmCustomer.email == (portal_cust.email if portal_cust else ""),
            )
        )
        if crm_cust is None:
            crm_cust = CrmCustomer(
                company_id=enq.company_id,
                branch_id=enq.branch_id,
                customer_type="individual",
                name=(portal_cust.name if portal_cust and portal_cust.name else (portal_cust.email if portal_cust else "Portal Guest")),
                email=portal_cust.email if portal_cust else None,
                phone="+971500000000",
                emirate=ctx.company.emirate,
                segment="Portal Reservation",
            )
            db.add(crm_cust)
            await db.flush()

        days = (enq.end_date - enq.start_date).days
        addons_daily = sum((ADD_ON_RATES_AED[a][2] for a in (enq.add_ons or []) if a in ADD_ON_RATES_AED), Decimal("0.00"))
        subtotal = ((veh.daily_rate_aed + addons_daily) * Decimal(days)).quantize(Decimal("0.01"))
        vat_amt = (subtotal * (ctx.company.vat_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
        total = subtotal + vat_amt
        contract = RentalContract(
            company_id=enq.company_id,
            branch_id=enq.branch_id,
            contract_number=f"CNT-PORTAL-{now.strftime('%Y%m%d%H%M%S%f')[:16]}",
            customer_id=crm_cust.id,
            vehicle_id=veh.id,
            driver_name=crm_cust.name,
            driver_license_no="PORTAL-PENDING-KYC",
            start_date=enq.start_date,
            end_date=enq.end_date,
            daily_rate_aed=veh.daily_rate_aed,
            deposit_aed=veh.deposit_aed or Decimal("2000.00"),
            subtotal_aed=subtotal,
            vat_amount_aed=vat_amt,
            total_aed=total,
            paid_aed=Decimal("0.00"),
            status="reserved",
            handover_notes=f"Reserved via Customer Desk approval for {enq.reference_code}",
        )
        db.add(contract)
        await db.flush()
        enq.created_contract_id = contract.id

    elif enq.enquiry_type == "service":
        veh_label = f"{enq.vehicle_year or ''} {enq.vehicle_make or ''} {enq.vehicle_model or ''} ({enq.vehicle_plate or 'Customer Car'})".strip()
        job = WorkshopJobCard(
            company_id=enq.company_id,
            branch_id=enq.branch_id,
            job_number=f"JC-PORTAL-{now.strftime('%Y%m%d%H%M%S%f')[:16]}",
            vehicle_id=enq.vehicle_id,
            customer_vehicle_label=veh_label[:160],
            technician_name="Workshop Bay Advisor",
            appointment_date=enq.preferred_date or date.today(),
            issue_description=f"{enq.service_type or 'Service Booking'}: {enq.notes or veh_label}",
            status="scheduled",
        )
        db.add(job)
        await db.flush()
        enq.created_job_card_id = job.id

    enq.status = "approved"
    enq.decided_by_user_id = ctx.user.id
    enq.decided_at = now
    enq.is_unread_admin = False
    enq.is_unread_customer = True
    if note_clean:
        enq.admin_reply = note_clean

    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="admin",
            actor_label=ctx.user.full_name,
            event_type="approved",
            status_from=prev_status,
            status_to="approved",
            note=note_clean or "Approved via Customer Desk",
        )
    )
    await record_audit_event(
        db,
        action="portal:enquiry_approved",
        resource_type="portal_enquiry",
        resource_id=enq.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=enq.company_id,
        branch_id=enq.branch_id,
        after_state={
            "reference_code": enq.reference_code,
            "created_contract_id": str(enq.created_contract_id) if enq.created_contract_id else None,
            "created_job_card_id": str(enq.created_job_card_id) if enq.created_job_card_id else None,
        },
    )
    await db.commit()
    await db.refresh(enq)
    return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json"), "idempotent": False}


@customer_desk_router.post("/enquiries/{enquiry_id}/decline", summary="Decline a portal enquiry with reason")
async def decline_desk_enquiry(
    enquiry_id: UUID,
    payload: DeskDeclineRequest,
    ctx: TenantContext = Depends(require_permission("portal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    enq = await db.scalar(
        apply_branch_scope(select(PortalEnquiry).where(PortalEnquiry.id == enquiry_id), PortalEnquiry, ctx)
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Enquiry not found in active scope.", status_code=404)
    _enforce_supervisor_service_scope(ctx, enq)

    if enq.status == "declined":
        return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json"), "idempotent": True}

    prev = enq.status
    clean_reason = sanitize_plain_text(payload.reason, max_len=500) or "Declined by desk"
    enq.status = "declined"
    enq.decline_reason = clean_reason
    enq.decided_by_user_id = ctx.user.id
    enq.decided_at = datetime.now(UTC)
    enq.is_unread_admin = False
    enq.is_unread_customer = True

    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="admin",
            actor_label=ctx.user.full_name,
            event_type="declined",
            status_from=prev,
            status_to="declined",
            note=clean_reason,
        )
    )
    await record_audit_event(
        db,
        action="portal:enquiry_declined",
        resource_type="portal_enquiry",
        resource_id=enq.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=enq.company_id,
        branch_id=enq.branch_id,
        after_state={"reference_code": enq.reference_code, "reason": clean_reason},
    )
    await db.commit()
    await db.refresh(enq)
    return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json"), "idempotent": False}


@customer_desk_router.post("/enquiries/{enquiry_id}/reply", summary="Post an admin response on a portal enquiry")
async def reply_desk_enquiry(
    enquiry_id: UUID,
    payload: DeskReplyRequest,
    ctx: TenantContext = Depends(require_permission("portal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    enq = await db.scalar(
        apply_branch_scope(select(PortalEnquiry).where(PortalEnquiry.id == enquiry_id), PortalEnquiry, ctx)
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Enquiry not found in active scope.", status_code=404)
    _enforce_supervisor_service_scope(ctx, enq)

    clean_reply = sanitize_plain_text(payload.reply, max_len=1000) or ""
    prev = enq.status
    if enq.status == "submitted":
        enq.status = "under_review"
    enq.admin_reply = clean_reply
    enq.is_unread_admin = False
    enq.is_unread_customer = True
    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="admin",
            actor_label=ctx.user.full_name,
            event_type="admin_reply",
            status_from=prev,
            status_to=enq.status,
            note=clean_reply,
        )
    )
    await record_audit_event(
        db,
        action="portal:enquiry_replied",
        resource_type="portal_enquiry",
        resource_id=enq.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=enq.company_id,
        branch_id=enq.branch_id,
        after_state={"reference_code": enq.reference_code},
    )
    await db.commit()
    await db.refresh(enq)
    return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json")}


@customer_desk_router.post("/enquiries/{enquiry_id}/assign-branch", summary="Assign enquiry to a scoped branch")
async def assign_desk_enquiry_branch(
    enquiry_id: UUID,
    payload: DeskAssignBranchRequest,
    ctx: TenantContext = Depends(require_permission("portal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    enq = await db.scalar(
        apply_branch_scope(select(PortalEnquiry).where(PortalEnquiry.id == enquiry_id), PortalEnquiry, ctx)
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Enquiry not found in active scope.", status_code=404)
    _enforce_supervisor_service_scope(ctx, enq)

    target_branch = await resolve_target_branch_id(ctx, db, payload.branch_id)
    enq.branch_id = target_branch
    note_clean = sanitize_plain_text(payload.note, max_len=400)
    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="admin",
            actor_label=ctx.user.full_name,
            event_type="branch_assigned",
            note=note_clean or f"Reassigned to branch {target_branch}",
        )
    )
    await record_audit_event(
        db,
        action="portal:enquiry_branch_assigned",
        resource_type="portal_enquiry",
        resource_id=enq.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=enq.company_id,
        branch_id=target_branch,
        after_state={"reference_code": enq.reference_code, "branch_id": str(target_branch)},
    )
    await db.commit()
    await db.refresh(enq)
    return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json")}


@customer_desk_router.post("/enquiries/{enquiry_id}/complete", summary="Mark portal enquiry completed")
async def complete_desk_enquiry(
    enquiry_id: UUID,
    ctx: TenantContext = Depends(require_permission("portal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    enq = await db.scalar(
        apply_branch_scope(select(PortalEnquiry).where(PortalEnquiry.id == enquiry_id), PortalEnquiry, ctx)
    )
    if enq is None:
        raise AppError(code="ENQUIRY_NOT_FOUND", message="Enquiry not found in active scope.", status_code=404)
    _enforce_supervisor_service_scope(ctx, enq)

    if enq.status == "completed":
        return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json"), "idempotent": True}

    prev = enq.status
    enq.status = "completed"
    enq.is_unread_admin = False
    enq.is_unread_customer = True
    if enq.decided_at is None:
        enq.decided_at = datetime.now(UTC)
    db.add(
        PortalEnquiryEvent(
            enquiry_id=enq.id,
            actor_type="admin",
            actor_label=ctx.user.full_name,
            event_type="completed",
            status_from=prev,
            status_to="completed",
            note="Marked completed by Customer Desk",
        )
    )
    await record_audit_event(
        db,
        action="portal:enquiry_completed",
        resource_type="portal_enquiry",
        resource_id=enq.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=enq.company_id,
        branch_id=enq.branch_id,
        after_state={"reference_code": enq.reference_code},
    )
    await db.commit()
    await db.refresh(enq)
    return {"enquiry": (await _serialize_admin_enquiry(db, enq)).model_dump(mode="json"), "idempotent": False}


# --- Assistant Insights & Synonym Alias Management ---
@customer_desk_router.get(
    "/assistant/insights",
    response_model=AssistantInsightsResponse,
    summary="Portal Assistant analytics, low-confidence queue, and synonym table",
)
async def get_assistant_insights(
    ctx: TenantContext = Depends(require_permission("portal:read")),
    db: AsyncSession = Depends(get_db),
) -> AssistantInsightsResponse:
    all_msgs = (
        await db.scalars(select(PortalChatMessage).order_by(desc(PortalChatMessage.created_at)).limit(1000))
    ).all()
    aliases = (
        await db.scalars(select(AssistantSynonymAlias).order_by(desc(AssistantSynonymAlias.created_at)))
    ).all()

    user_msgs = [m for m in all_msgs if m.role == "user"]
    sessions = {(str(m.customer_id), m.session_id) for m in all_msgs}
    handoff_count = sum(1 for m in user_msgs if m.intent == "human_handoff")
    low_conf_msgs = [
        m
        for m in user_msgs
        if m.intent == "fallback" or (m.confidence_score is not None and float(m.confidence_score) < 0.50)
    ]

    conf_vals = [float(m.confidence_score) for m in user_msgs if m.confidence_score is not None]
    avg_conf = round(sum(conf_vals) / len(conf_vals), 3) if conf_vals else 0.0

    intent_counts = Counter(m.intent or "fallback" for m in user_msgs)
    question_counts: Counter[tuple[str, str, str]] = Counter(
        (m.content[:140], m.intent or "fallback", m.language) for m in user_msgs
    )

    car_counts: Counter[str] = Counter()
    for m in all_msgs:
        if m.role == "assistant" and isinstance(m.car_cards, list):
            for c in m.car_cards:
                if isinstance(c, dict) and c.get("slug"):
                    car_counts[f"{c.get('slug')}||{c.get('title', c.get('slug'))}"] += 1
        elif m.role == "user" and isinstance(m.extracted_entities, dict) and m.extracted_entities.get("model_slug"):
            slug = str(m.extracted_entities["model_slug"])
            car_counts[f"{slug}||{slug}"] += 1

    merged_cars: dict[str, dict] = {}
    for key, cnt in car_counts.most_common(16):
        slug, title = key.split("||", 1)
        cur = merged_cars.setdefault(slug, {"slug": slug, "title": slug if title == slug else title, "count": 0})
        if title != slug:
            cur["title"] = title
        cur["count"] += cnt

    from app.modules.portal.assistant import _load_ml_bundle

    bundle = _load_ml_bundle() or {}
    model_version = str(bundle.get("version", "rule-only"))

    return AssistantInsightsResponse(
        total_messages=len(all_msgs),
        user_messages=len(user_msgs),
        unique_sessions=len(sessions),
        handoff_count=handoff_count,
        handoff_rate_pct=round((handoff_count / len(user_msgs)) * 100.0, 1) if user_msgs else 0.0,
        low_confidence_count=len(low_conf_msgs),
        avg_confidence=avg_conf,
        model_version=model_version,
        top_intents=[{"intent": k, "count": v} for k, v in intent_counts.most_common(10)],
        top_questions=[
            {"question": q, "intent": it, "language": lg, "count": cnt}
            for (q, it, lg), cnt in question_counts.most_common(10)
        ],
        low_confidence_queue=[
            {
                "id": str(m.id),
                "message": m.content,
                "predicted_intent": m.intent or "fallback",
                "confidence": float(m.confidence_score) if m.confidence_score is not None else 0.0,
                "language": m.language,
                "created_at": m.created_at.isoformat(),
            }
            for m in low_conf_msgs[:15]
        ],
        most_asked_cars=sorted(merged_cars.values(), key=lambda x: x["count"], reverse=True)[:8],
        aliases=[AssistantAliasRead.model_validate(a) for a in aliases],
    )


@customer_desk_router.post(
    "/assistant/aliases",
    response_model=AssistantAliasRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create assistant synonym/alias rule (Customer Desk Managers, audited)",
)
async def create_assistant_alias(
    payload: AssistantAliasCreateRequest,
    ctx: TenantContext = Depends(require_permission("portal:manage")),
    db: AsyncSession = Depends(get_db),
) -> AssistantAliasRead:
    phrase_clean = sanitize_plain_text(payload.alias_phrase, max_len=120).lower()
    target_clean = sanitize_plain_text(payload.target_value, max_len=80)
    if not phrase_clean or not target_clean:
        raise AppError(code="INVALID_ALIAS", message="Alias phrase and target value are required.", status_code=400)

    existing = await db.scalar(select(AssistantSynonymAlias).where(AssistantSynonymAlias.alias_phrase == phrase_clean))
    if existing is not None:
        existing.target_type = payload.target_type
        existing.target_value = target_clean
        existing.language = payload.language
        row = existing
    else:
        row = AssistantSynonymAlias(
            alias_phrase=phrase_clean,
            target_type=payload.target_type,
            target_value=target_clean,
            language=payload.language,
            created_by_user_id=ctx.user.id,
        )
        db.add(row)

    await db.flush()
    await record_audit_event(
        db,
        action="portal:assistant_alias_saved",
        resource_type="assistant_synonym_alias",
        resource_id=row.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=ctx.branch_id,
        after_state={
            "alias_phrase": row.alias_phrase,
            "target_type": row.target_type,
            "target_value": row.target_value,
        },
    )
    await db.commit()
    await db.refresh(row)
    return AssistantAliasRead.model_validate(row)


@customer_desk_router.delete(
    "/assistant/aliases/{alias_id}",
    summary="Delete assistant synonym/alias rule (Customer Desk Managers, audited)",
)
async def delete_assistant_alias(
    alias_id: UUID,
    ctx: TenantContext = Depends(require_permission("portal:manage")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    row = await db.scalar(select(AssistantSynonymAlias).where(AssistantSynonymAlias.id == alias_id))
    if row is None:
        raise AppError(code="ALIAS_NOT_FOUND", message="Synonym alias not found.", status_code=404)

    prev = {
        "alias_phrase": row.alias_phrase,
        "target_type": row.target_type,
        "target_value": row.target_value,
    }
    await db.delete(row)
    await record_audit_event(
        db,
        action="portal:assistant_alias_deleted",
        resource_type="assistant_synonym_alias",
        resource_id=alias_id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=ctx.branch_id,
        before_state=prev,
    )
    await db.commit()
    return {"deleted": True, "id": str(alias_id)}
