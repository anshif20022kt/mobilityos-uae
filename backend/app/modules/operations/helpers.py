from uuid import UUID

from fastapi import status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext
from app.models.organization import Branch


async def resolve_target_branch_id(
    ctx: TenantContext,
    db: AsyncSession,
    requested_branch_id: UUID | None,
) -> UUID:
    """Resolve and validate a branch_id within the caller's active company and branch permissions."""
    candidate = requested_branch_id or (ctx.active_branch.id if ctx.active_branch else None)
    if candidate is None:
        if ctx.allowed_branch_ids:
            branch = await db.scalar(
                select(Branch)
                .where(
                    Branch.company_id == ctx.company.id,
                    Branch.id.in_(ctx.allowed_branch_ids),
                    Branch.is_active.is_(True),
                )
                .order_by(Branch.is_headquarters.desc(), Branch.code)
                .limit(1)
            )
            if branch:
                return branch.id
        raise AppError(
            code="BRANCH_REQUIRED",
            message="No accessible branch found for this operation.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    if candidate not in ctx.allowed_branch_ids:
        raise AppError(
            code="BRANCH_ACCESS_DENIED",
            message="You are not permitted to access or mutate records in this branch.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return candidate


def apply_branch_scope(stmt, model, ctx: TenantContext):
    """Apply mandatory company_id and branch_id isolation filters to a SQLAlchemy select."""
    stmt = stmt.where(model.company_id == ctx.company.id)
    if ctx.active_branch is not None:
        stmt = stmt.where(model.branch_id == ctx.active_branch.id)
    elif not ctx.scope_all_branches:
        stmt = stmt.where(model.branch_id.in_(ctx.allowed_branch_ids))
    return stmt
