from datetime import UTC, date, datetime, time

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import TenantContext, apply_audit_scope, require_permission
from app.db.session import get_db
from app.models.audit import AuditLog
from app.schemas.audit import AuditLogPage, AuditLogRead

router = APIRouter(prefix="/audit-logs", tags=["Audit & Compliance"])


@router.get("", response_model=AuditLogPage, summary="Query tenant-scoped audit trail")
async def list_audit_logs(
    action: str | None = Query(default=None, max_length=96),
    status_filter: str | None = Query(default=None, alias="status", max_length=24),
    resource_type: str | None = Query(default=None, max_length=64),
    actor_email: str | None = Query(default=None, max_length=160),
    user: str | None = Query(default=None, max_length=160),
    module: str | None = Query(default=None, max_length=64),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    ctx: TenantContext = Depends(require_permission("audit:read")),
    db: AsyncSession = Depends(get_db),
) -> AuditLogPage:
    conditions = []
    if action:
        conditions.append(AuditLog.action.ilike(f"%{action}%"))
    if status_filter:
        conditions.append(AuditLog.status == status_filter)
    if resource_type:
        conditions.append(AuditLog.resource_type == resource_type)
    user_term = (actor_email or user or "").strip()
    if user_term:
        conditions.append(AuditLog.actor_email.ilike(f"%{user_term}%"))
    if module and module.lower() != "all":
        mod = module.strip()
        conditions.append(
            or_(
                AuditLog.resource_type.ilike(f"%{mod}%"),
                AuditLog.action.ilike(f"{mod}:%"),
            )
        )
    if date_from:
        conditions.append(AuditLog.created_at >= datetime.combine(date_from, time.min, tzinfo=UTC))
    if date_to:
        conditions.append(AuditLog.created_at <= datetime.combine(date_to, time.max, tzinfo=UTC))

    total = (
        await db.scalar(
            apply_audit_scope(select(func.count()).select_from(AuditLog).where(*conditions), ctx)
        )
        or 0
    )
    rows = (
        await db.scalars(
            apply_audit_scope(select(AuditLog).where(*conditions), ctx)
            .order_by(desc(AuditLog.created_at))
            .limit(limit)
            .offset(offset)
        )
    ).all()

    return AuditLogPage(
        items=[AuditLogRead.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )
