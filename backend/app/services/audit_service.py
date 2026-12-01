from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import request_id_ctx
from app.models.audit import AuditLog


async def record_audit_event(
    db: AsyncSession,
    *,
    action: str,
    resource_type: str,
    resource_id: str | UUID | None = None,
    status: str = "success",
    actor_user_id: UUID | None = None,
    actor_email: str | None = None,
    company_id: UUID | None = None,
    branch_id: UUID | None = None,
    ip_address: str | None = None,
    user_agent: str | None = None,
    before_state: dict[str, Any] | None = None,
    after_state: dict[str, Any] | None = None,
) -> AuditLog:
    """Persist an immutable audit log entry inside the current session."""
    entry = AuditLog(
        company_id=company_id,
        branch_id=branch_id,
        actor_user_id=actor_user_id,
        actor_email=actor_email,
        action=action,
        resource_type=resource_type,
        resource_id=str(resource_id) if resource_id is not None else None,
        status=status,
        request_id=request_id_ctx.get(),
        ip_address=ip_address,
        user_agent=user_agent[:255] if user_agent else None,
        before_state=before_state,
        after_state=after_state,
    )
    db.add(entry)
    await db.flush()
    return entry
