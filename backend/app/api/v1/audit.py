from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tenancy import TenantContext, require_permission
from app.db.session import get_db
from app.models.audit import AuditLog
from app.schemas.audit import AuditLogPage, AuditLogRead

router = APIRouter(prefix="/audit-logs", tags=["Audit & Compliance"])


@router.get("", response_model=AuditLogPage, summary="Query tenant-scoped audit trail")
async def list_audit_logs(
    action: str | None = Query(default=None, max_length=96),
    status_filter: str | None = Query(default=None, alias="status", max_length=24),
    resource_type: str | None = Query(default=None, max_length=64),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    ctx: TenantContext = Depends(require_permission("audit:read")),
    db: AsyncSession = Depends(get_db),
) -> AuditLogPage:
    conditions = [AuditLog.company_id == ctx.company.id]

    if ctx.active_branch is not None:
        conditions.append(
            (AuditLog.branch_id == ctx.active_branch.id) | (AuditLog.branch_id.is_(None))
        )
    elif not ctx.scope_all_branches:
        conditions.append(
            (AuditLog.branch_id.in_(ctx.allowed_branch_ids)) | (AuditLog.branch_id.is_(None))
        )

    if action:
        conditions.append(AuditLog.action.ilike(f"%{action}%"))
    if status_filter:
        conditions.append(AuditLog.status == status_filter)
    if resource_type:
        conditions.append(AuditLog.resource_type == resource_type)

    total = await db.scalar(select(func.count()).select_from(AuditLog).where(*conditions)) or 0
    rows = (
        await db.scalars(
            select(AuditLog)
            .where(*conditions)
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
