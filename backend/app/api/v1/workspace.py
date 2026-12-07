"""RBAC- and branch-scoped global search and compliance notifications endpoints."""

from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import TenantContext, get_tenant_context
from app.db.session import get_db
from app.models.automation import ApprovalRequest, DocumentRecord
from app.models.hr import HrEmployee
from app.models.operations import (
    CrmCustomer,
    FinanceInvoice,
    FleetVehicle,
    OverdueAlertEvent,
    RentalContract,
    UserNotificationRead,
)
from app.models.portal import PortalCustomer, PortalEnquiry
from app.modules.operations.helpers import apply_branch_scope, apply_optional_branch_scope
from app.modules.operations.overdue_service import run_overdue_scan

router = APIRouter(tags=["Workspace Search & Alerts"])


@router.get("/search", summary="Global tenant-, branch-, and RBAC-scoped search")
async def global_search(
    q: str = Query(min_length=1, max_length=80),
    limit: int = Query(default=5, ge=1, le=20),
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    term = f"%{q.strip()}%"
    results: list[dict[str, Any]] = []

    if ctx.has_permission("crm:read"):
        custs = (
            await db.scalars(
                apply_branch_scope(
                    select(CrmCustomer).where(
                        CrmCustomer.name.ilike(term)
                        | CrmCustomer.emirate.ilike(term)
                        | CrmCustomer.trn.ilike(term)
                    ),
                    CrmCustomer,
                    ctx,
                ).limit(limit)
            )
        ).all()
        for c in custs:
            results.append(
                {
                    "category": "customer",
                    "id": str(c.id),
                    "title": c.name,
                    "subtitle": f"{c.emirate} • {c.segment}",
                    "route": "/crm",
                    "status": c.status,
                }
            )

    if ctx.has_permission("fleet:read"):
        vehs = (
            await db.scalars(
                apply_branch_scope(
                    select(FleetVehicle).where(
                        FleetVehicle.plate_number.ilike(term)
                        | FleetVehicle.make.ilike(term)
                        | FleetVehicle.model.ilike(term)
                        | FleetVehicle.vin.ilike(term)
                    ),
                    FleetVehicle,
                    ctx,
                ).limit(limit)
            )
        ).all()
        for v in vehs:
            results.append(
                {
                    "category": "vehicle",
                    "id": str(v.id),
                    "title": f"{v.plate_number} — {v.year} {v.make} {v.model}",
                    "subtitle": f"VIN {v.vin} • {v.odometer_km:,} km",
                    "route": "/fleet",
                    "status": v.status,
                }
            )

    if ctx.has_permission("rentals:read"):
        cnts = (
            await db.scalars(
                apply_branch_scope(
                    select(RentalContract).where(
                        RentalContract.contract_number.ilike(term)
                        | RentalContract.driver_name.ilike(term)
                    ),
                    RentalContract,
                    ctx,
                ).limit(limit)
            )
        ).all()
        for cnt in cnts:
            results.append(
                {
                    "category": "contract",
                    "id": str(cnt.id),
                    "title": cnt.contract_number,
                    "subtitle": f"Driver: {cnt.driver_name} • AED {float(cnt.total_aed):,.2f}",
                    "route": "/rentals",
                    "status": cnt.status,
                }
            )

    if ctx.has_permission("finance:read"):
        invs = (
            await db.scalars(
                apply_branch_scope(
                    select(FinanceInvoice).where(FinanceInvoice.invoice_number.ilike(term)),
                    FinanceInvoice,
                    ctx,
                ).limit(limit)
            )
        ).all()
        for inv in invs:
            results.append(
                {
                    "category": "invoice",
                    "id": str(inv.id),
                    "title": inv.invoice_number,
                    "subtitle": f"{inv.invoice_type} • AED {float(inv.total_aed):,.2f}",
                    "route": "/finance",
                    "status": inv.status,
                }
            )

    if ctx.has_permission("documents:read"):
        docs = (
            await db.scalars(
                apply_optional_branch_scope(
                    select(DocumentRecord).where(
                        DocumentRecord.title.ilike(term)
                        | DocumentRecord.doc_number.ilike(term)
                        | DocumentRecord.file_name.ilike(term)
                    ),
                    DocumentRecord,
                    ctx,
                    allow_company_wide_null=True,
                )
                .order_by(desc(DocumentRecord.created_at))
                .limit(limit)
            )
        ).all()
        for d in docs:
            results.append(
                {
                    "category": "document",
                    "id": str(d.id),
                    "title": f"{d.doc_number} — {d.title}",
                    "subtitle": f"{d.doc_type} • {d.file_name}",
                    "route": "/documents",
                    "status": d.status,
                }
            )

    return {"query": q, "company_code": ctx.company.code, "total": len(results), "results": results}


@router.get("/notifications", summary="Scoped compliance expiry, overdue AR, rental & approval alerts")
async def get_notifications(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    today = date.today()
    horizon_45 = today + timedelta(days=45)
    alerts: list[dict[str, Any]] = []

    if ctx.has_permission("rentals:read"):
        await run_overdue_scan(
            db,
            company_id=ctx.company.id,
            branch_id=ctx.active_branch.id if ctx.active_branch else None,
            actor_email=ctx.user.email,
        )
        await db.commit()
        ov_events = (
            await db.scalars(
                apply_branch_scope(select(OverdueAlertEvent), OverdueAlertEvent, ctx)
                .order_by(desc(OverdueAlertEvent.created_at))
                .limit(10)
            )
        ).all()
        for ov in ov_events:
            alerts.append(
                {
                    "id": f"overdue-{ov.id}",
                    "type": "overdue_rental",
                    "severity": "critical" if ov.stage in ("overdue_1h", "escalated_24h") else "warning",
                    "title": f"Rental Alert ({ov.stage.replace('_', ' ').title()})",
                    "detail": ov.message_en,
                    "route": "/rentals?tab=tracker&status=overdue" if "overdue" in ov.stage or "escalated" in ov.stage else "/rentals?tab=tracker",
                }
            )

    if ctx.has_permission("portal:read"):
        open_enqs = (
            await db.scalars(
                apply_branch_scope(
                    select(PortalEnquiry).where(
                        PortalEnquiry.status.in_(("submitted", "under_review"))
                    ),
                    PortalEnquiry,
                    ctx,
                )
                .order_by(desc(PortalEnquiry.created_at))
                .limit(10)
            )
        ).all()
        cust_ids = {e.customer_id for e in open_enqs}
        cust_map = (
            {
                c.id: (c.name or c.email)
                for c in (
                    await db.scalars(select(PortalCustomer).where(PortalCustomer.id.in_(cust_ids)))
                ).all()
            }
            if cust_ids
            else {}
        )
        for e in open_enqs:
            cust_label = cust_map.get(e.customer_id, "Portal Guest")
            alerts.append(
                {
                    "id": f"enquiry-{e.id}",
                    "type": "portal_enquiry",
                    "severity": "warning" if e.is_unread_admin else "info",
                    "title": f"New enquiry from {cust_label}",
                    "detail": f"{e.reference_code} • {e.enquiry_type} ({e.status})",
                    "route": f"/customer-desk?enquiry={e.id}",
                }
            )

    if ctx.has_permission("fleet:read"):
        vehicles = (
            await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))
        ).all()
        for v in vehicles:
            if v.mulkiya_expiry <= horizon_45 or v.insurance_expiry <= horizon_45:
                soonest = min(v.mulkiya_expiry, v.insurance_expiry)
                alerts.append(
                    {
                        "id": f"fleet-{v.id}",
                        "type": "fleet_expiry",
                        "severity": "critical" if soonest <= today + timedelta(days=15) else "warning",
                        "title": f"Vehicle {v.plate_number} Mulkiya/Insurance",
                        "detail": f"Mulkiya {v.mulkiya_expiry} • Ins {v.insurance_expiry}",
                        "route": "/fleet",
                    }
                )

    if ctx.has_permission("hr:read"):
        emps = (await db.scalars(apply_branch_scope(select(HrEmployee), HrEmployee, ctx))).all()
        for e in emps:
            if e.emirates_id_expiry <= horizon_45 or (e.visa_expiry and e.visa_expiry <= horizon_45):
                alerts.append(
                    {
                        "id": f"hr-{e.id}",
                        "type": "hr_compliance",
                        "severity": "warning",
                        "title": f"{e.full_name} ({e.employee_code})",
                        "detail": f"Emirates ID exp {e.emirates_id_expiry}",
                        "route": "/hr",
                    }
                )

    if ctx.has_permission("documents:read"):
        docs = (
            await db.scalars(
                apply_optional_branch_scope(
                    select(DocumentRecord),
                    DocumentRecord,
                    ctx,
                    allow_company_wide_null=True,
                )
            )
        ).all()
        for d in docs:
            if d.status == "mismatch_flagged" or (d.expiry_date and d.expiry_date <= horizon_45):
                alerts.append(
                    {
                        "id": f"doc-{d.id}",
                        "type": "document_alert",
                        "severity": "critical" if d.status == "mismatch_flagged" or (d.expiry_date and d.expiry_date < today) else "warning",
                        "title": f"{d.doc_number}: {d.title}",
                        "detail": d.mismatches[0] if d.mismatches else f"Expires {d.expiry_date}",
                        "route": "/documents",
                    }
                )

    if ctx.has_permission("finance:read"):
        invs = (
            await db.scalars(
                apply_branch_scope(
                    select(FinanceInvoice).where(FinanceInvoice.status == "overdue"),
                    FinanceInvoice,
                    ctx,
                )
            )
        ).all()
        for inv in invs:
            alerts.append(
                {
                    "id": f"inv-{inv.id}",
                    "type": "overdue_invoice",
                    "severity": "critical",
                    "title": f"Overdue {inv.invoice_number}",
                    "detail": f"AED {float(inv.total_aed - inv.paid_aed):,.2f} due {inv.due_date}",
                    "route": "/finance",
                }
            )

    if ctx.has_permission("automation:read"):
        apps = (
            await db.scalars(
                apply_optional_branch_scope(
                    select(ApprovalRequest).where(ApprovalRequest.status == "pending"),
                    ApprovalRequest,
                    ctx,
                    allow_company_wide_null=False,
                )
            )
        ).all()
        for a in apps:
            alerts.append(
                {
                    "id": f"app-{a.id}",
                    "type": "pending_approval",
                    "severity": "info",
                    "title": f"Pending Approval: {a.request_type}",
                    "detail": a.summary,
                    "route": "/automation",
                }
            )

    read_keys = set(
        (
            await db.scalars(
                select(UserNotificationRead.notification_key).where(UserNotificationRead.user_id == ctx.user.id)
            )
        ).all()
    )
    final_items = alerts[:25]
    for item in final_items:
        item["is_read"] = item["id"] in read_keys

    return {
        "company_code": ctx.company.code,
        "total": len(alerts),
        "unread_count": sum(1 for item in final_items if not item["is_read"]),
        "items": final_items,
    }


@router.post("/notifications/{notification_key}/read", summary="Mark a notification read for current user")
async def mark_notification_read(
    notification_key: str,
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    existing = await db.scalar(
        select(UserNotificationRead).where(
            UserNotificationRead.user_id == ctx.user.id,
            UserNotificationRead.notification_key == notification_key[:128],
        )
    )
    if existing is None:
        db.add(UserNotificationRead(user_id=ctx.user.id, notification_key=notification_key[:128]))
        await db.commit()
    return {"status": "ok", "notification_key": notification_key}


@router.post("/notifications/read-all", summary="Mark all currently scoped notifications read for current user")
async def mark_all_notifications_read(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    current = await get_notifications(ctx=ctx, db=db)
    existing_keys = set(
        (
            await db.scalars(
                select(UserNotificationRead.notification_key).where(UserNotificationRead.user_id == ctx.user.id)
            )
        ).all()
    )
    marked = 0
    for item in current["items"]:
        key = item["id"][:128]
        if key not in existing_keys:
            db.add(UserNotificationRead(user_id=ctx.user.id, notification_key=key))
            existing_keys.add(key)
            marked += 1
    await db.commit()
    return {"status": "ok", "marked_count": marked}
