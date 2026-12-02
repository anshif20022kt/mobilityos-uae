from uuid import UUID

from fastapi import status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, deny_branch_access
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
        existing_in_company = await db.scalar(
            select(Branch.id).where(Branch.id == candidate, Branch.company_id == ctx.company.id)
        )
        await deny_branch_access(
            ctx,
            db,
            candidate,
            message="You are not permitted to access or mutate records in this branch.",
            persist_branch_fk=existing_in_company is not None,
        )
    return candidate


def apply_branch_scope(stmt, model, ctx: TenantContext):
    """Apply mandatory company_id and strict branch_id isolation filters to a SQLAlchemy select."""
    stmt = stmt.where(model.company_id == ctx.company.id)
    if ctx.active_branch is not None:
        stmt = stmt.where(model.branch_id == ctx.active_branch.id)
    elif not ctx.scope_all_branches:
        stmt = stmt.where(model.branch_id.in_(ctx.allowed_branch_ids))
    return stmt


def apply_optional_branch_scope(
    stmt,
    model,
    ctx: TenantContext,
    *,
    allow_company_wide_null: bool = True,
):
    """Apply company_id and branch_id isolation for models with nullable branch_id."""
    stmt = stmt.where(model.company_id == ctx.company.id)
    if ctx.active_branch is not None:
        cond = model.branch_id == ctx.active_branch.id
        stmt = stmt.where(cond | model.branch_id.is_(None) if allow_company_wide_null else cond)
    elif not ctx.scope_all_branches:
        cond = model.branch_id.in_(ctx.allowed_branch_ids)
        stmt = stmt.where(cond | model.branch_id.is_(None) if allow_company_wide_null else cond)
    return stmt


async def validate_scoped_fk(
    db: AsyncSession,
    model,
    record_id: UUID | None,
    ctx: TenantContext,
    *,
    error_code: str,
    error_message: str,
    branch_scoped: bool = True,
):
    """Verify a client-supplied foreign-key UUID exists within the caller's company/branch scope."""
    if record_id is None:
        return None
    stmt = select(model).where(model.id == record_id)
    if branch_scoped:
        stmt = apply_branch_scope(stmt, model, ctx)
    else:
        stmt = stmt.where(model.company_id == ctx.company.id)
    obj = await db.scalar(stmt)
    if obj is None:
        raise AppError(
            code=error_code,
            message=error_message,
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return obj
