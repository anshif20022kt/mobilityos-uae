"""Idempotent Rental Overdue Automation Scan & Late Fee Calculation Engine."""

from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.automation import ApprovalRequest
from app.models.identity import Role, UserBranchAccess, UserCompanyRole
from app.models.operations import (
    CrmCustomer,
    FleetVehicle,
    OverdueAlertEvent,
    RentalContract,
)
from app.models.portal import PortalCustomer
from app.services.audit_service import record_audit_event

OVERDUE_STAGES = ("reminder_24h", "due_today", "overdue_1h", "escalated_24h")


def late_fee_policy_description() -> str:
    s = get_settings()
    return (
        f"Configurable UAE Late-Return Policy: {s.LATE_FEE_GRACE_HOURS}h grace period, "
        f"then {float(s.LATE_FEE_DAILY_MULTIPLIER):.2f}x daily rate prorated hourly."
    )


def effective_due_datetime(contract: RentalContract) -> datetime:
    if contract.due_return_datetime is not None:
        return contract.due_return_datetime
    return datetime.combine(contract.end_date, time(10, 0), tzinfo=UTC)


def compute_estimated_late_fee(
    daily_rate_aed: Decimal,
    due_return_dt: datetime,
    now_dt: datetime,
    *,
    multiplier: Decimal | None = None,
    grace_hours: int | None = None,
) -> Decimal:
    """Compute prorated late fee past grace period using the configured multiplier."""
    s = get_settings()
    mult = multiplier if multiplier is not None else s.LATE_FEE_DAILY_MULTIPLIER
    grace = grace_hours if grace_hours is not None else s.LATE_FEE_GRACE_HOURS

    if now_dt <= due_return_dt + timedelta(hours=grace):
        return Decimal("0.00")

    hours_late = Decimal(str(round((now_dt - due_return_dt).total_seconds() / 3600.0, 2)))
    hourly_rate = (daily_rate_aed * mult) / Decimal("24")
    return (hourly_rate * hours_late).quantize(Decimal("0.01"))


async def _find_branch_and_exec_admin_ids(
    db: AsyncSession,
    *,
    company_id: UUID,
    branch_id: UUID,
) -> list[str]:
    rows = (
        await db.execute(
            select(UserCompanyRole, Role)
            .join(Role, Role.id == UserCompanyRole.role_id)
            .where(
                UserCompanyRole.company_id == company_id,
                UserCompanyRole.is_active.is_(True),
                Role.code.in_(("group_executive", "branch_manager")),
            )
        )
    ).all()
    if not rows:
        return []
    user_ids = [ucr.user_id for ucr, _ in rows]
    access_rows = (
        await db.scalars(
            select(UserBranchAccess).where(
                UserBranchAccess.user_id.in_(user_ids),
                UserBranchAccess.company_id == company_id,
            )
        )
    ).all()
    branch_map: dict[UUID, set[UUID]] = {}
    for acc in access_rows:
        branch_map.setdefault(acc.user_id, set()).add(acc.branch_id)

    recipients: set[str] = set()
    for ucr, role in rows:
        if ucr.scope_all_branches or role.code == "group_executive":
            recipients.add(str(ucr.user_id))
        elif branch_id in branch_map.get(ucr.user_id, set()):
            recipients.add(str(ucr.user_id))
    return sorted(recipients)


async def run_overdue_scan(
    db: AsyncSession,
    *,
    now: datetime | None = None,
    company_id: UUID | None = None,
    branch_id: UUID | None = None,
    actor_email: str = "system:overdue_scan",
) -> dict:
    """Scan open rentals and idempotently emit alert events per (contract, stage)."""
    now_dt = now or datetime.now(UTC)

    stmt = select(RentalContract).where(RentalContract.status.in_(("active", "overdue")))
    if company_id is not None:
        stmt = stmt.where(RentalContract.company_id == company_id)
    if branch_id is not None:
        stmt = stmt.where(RentalContract.branch_id == branch_id)
    contracts = (await db.scalars(stmt)).all()

    if not contracts:
        return {
            "scanned_contracts": 0,
            "created_events": 0,
            "by_stage": {s: 0 for s in OVERDUE_STAGES},
            "policy": late_fee_policy_description(),
        }

    contract_ids = [c.id for c in contracts]
    existing_events = (
        await db.scalars(select(OverdueAlertEvent).where(OverdueAlertEvent.contract_id.in_(contract_ids)))
    ).all()
    existing_pairs = {(ev.contract_id, ev.stage) for ev in existing_events}

    veh_ids = list({c.vehicle_id for c in contracts})
    cust_ids = list({c.customer_id for c in contracts})
    vehicles = {v.id: v for v in (await db.scalars(select(FleetVehicle).where(FleetVehicle.id.in_(veh_ids)))).all()}
    customers = {c.id: c for c in (await db.scalars(select(CrmCustomer).where(CrmCustomer.id.in_(cust_ids)))).all()}

    portal_emails = [c.email.lower() for c in customers.values() if c.email]
    portal_by_email: dict[str, PortalCustomer] = {}
    if portal_emails:
        p_rows = (await db.scalars(select(PortalCustomer).where(PortalCustomer.email.in_(portal_emails)))).all()
        portal_by_email = {p.email.lower(): p for p in p_rows}

    counts_by_stage = {s: 0 for s in OVERDUE_STAGES}
    created_total = 0

    for contract in contracts:
        due_dt = effective_due_datetime(contract)
        diff_hours = (due_dt - now_dt).total_seconds() / 3600.0
        late_fee = compute_estimated_late_fee(contract.daily_rate_aed, due_dt, now_dt)
        contract.estimated_late_fee_aed = late_fee

        if diff_hours <= -float(get_settings().LATE_FEE_GRACE_HOURS) and contract.status == "active":
            contract.status = "overdue"

        triggered: list[str] = []
        if 0.0 < diff_hours <= 24.0 and due_dt.date() != now_dt.date():
            triggered.append("reminder_24h")
        if due_dt.date() == now_dt.date() and diff_hours > -float(get_settings().LATE_FEE_GRACE_HOURS):
            triggered.append("due_today")
        if diff_hours <= -float(get_settings().LATE_FEE_GRACE_HOURS):
            triggered.append("overdue_1h")
        if diff_hours <= -24.0:
            triggered.append("escalated_24h")

        veh = vehicles.get(contract.vehicle_id)
        crm_cust = customers.get(contract.customer_id)
        veh_label = f"{veh.year} {veh.make} {veh.model} ({veh.plate_number})" if veh else str(contract.vehicle_id)

        portal_cust_id = contract.portal_customer_id
        if portal_cust_id is None and crm_cust and crm_cust.email:
            matched_portal = portal_by_email.get(crm_cust.email.lower())
            if matched_portal:
                portal_cust_id = matched_portal.id
                contract.portal_customer_id = matched_portal.id

        for stage in triggered:
            if (contract.id, stage) in existing_pairs:
                continue
            existing_pairs.add((contract.id, stage))

            admin_recipients = await _find_branch_and_exec_admin_ids(
                db, company_id=contract.company_id, branch_id=contract.branch_id
            )

            if stage == "reminder_24h":
                msg_en = f"Return reminder (24h): {contract.contract_number} — {veh_label} due {due_dt.strftime('%Y-%m-%d %H:%M UTC')}."
                msg_ar = f"تذكير بالإرجاع (خلال 24 ساعة): العقد {contract.contract_number} — {veh_label} مستحق في {due_dt.strftime('%Y-%m-%d %H:%M')}."
            elif stage == "due_today":
                msg_en = f"Due today: {contract.contract_number} — {veh_label} scheduled for return today."
                msg_ar = f"مستحق اليوم: العقد {contract.contract_number} — {veh_label} موعد إرجاعه اليوم."
            elif stage == "overdue_1h":
                msg_en = f"Overdue (>1h): {contract.contract_number} — {veh_label}. Estimated late fee: AED {late_fee:.2f}."
                msg_ar = f"متأخر (أكثر من ساعة): العقد {contract.contract_number} — {veh_label}. رسوم التأخير المقدرة: {late_fee:.2f} درهم."
            else:
                msg_en = f"Escalated (>24h overdue): {contract.contract_number} — {veh_label}. Immediate coordinator call required (Est. fee AED {late_fee:.2f})."
                msg_ar = f"تصعيد (تأخير >24 ساعة): العقد {contract.contract_number} — {veh_label}. يتطلب متابعة فورية (رسوم مقدرة {late_fee:.2f} درهم)."

            approval_id = None
            if stage in ("overdue_1h", "escalated_24h"):
                app_req = ApprovalRequest(
                    company_id=contract.company_id,
                    branch_id=contract.branch_id,
                    request_type="rental_overdue_escalation",
                    resource_type="rental_contract",
                    resource_id=str(contract.id),
                    requested_by_actor=actor_email[:120],
                    amount_aed=late_fee,
                    summary=msg_en[:240],
                    status="pending",
                    payload={"contract_number": contract.contract_number, "stage": stage, "estimated_late_fee_aed": str(late_fee)},
                )
                db.add(app_req)
                await db.flush()
                approval_id = app_req.id

            ev = OverdueAlertEvent(
                company_id=contract.company_id,
                branch_id=contract.branch_id,
                contract_id=contract.id,
                stage=stage,
                estimated_late_fee_aed=late_fee,
                message_en=msg_en,
                message_ar=msg_ar,
                notified_admin_user_ids=admin_recipients,
                portal_customer_id=portal_cust_id,
                approval_request_id=approval_id,
            )
            db.add(ev)

            await record_audit_event(
                db,
                action=f"rentals:overdue_{stage}",
                resource_type="rental_contract",
                resource_id=contract.id,
                actor_email=actor_email,
                company_id=contract.company_id,
                branch_id=contract.branch_id,
                after_state={
                    "contract_number": contract.contract_number,
                    "stage": stage,
                    "estimated_late_fee_aed": str(late_fee),
                    "notified_admin_count": len(admin_recipients),
                },
            )
            counts_by_stage[stage] += 1
            created_total += 1

    await db.flush()
    return {
        "scanned_contracts": len(contracts),
        "created_events": created_total,
        "by_stage": counts_by_stage,
        "policy": late_fee_policy_description(),
    }
