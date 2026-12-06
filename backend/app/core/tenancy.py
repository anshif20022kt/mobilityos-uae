from dataclasses import dataclass
from typing import Any, NoReturn
from uuid import UUID

import jwt
from fastapi import Depends, Header, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import AppError
from app.core.security import PORTAL_TOKEN_AUDIENCE, decode_token
from app.db.session import get_db
from app.models.audit import AuditLog
from app.models.identity import Role, User, UserBranchAccess, UserCompanyRole
from app.models.organization import Branch, Company
from app.services.audit_service import record_audit_event

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass
class TenantContext:
    """Resolved request-scoped tenant, branch, and RBAC context."""

    user: User
    company: Company
    role: Role
    permissions: set[str]
    scope_all_branches: bool
    allowed_branch_ids: set[UUID]
    active_branch: Branch | None
    ip_address: str | None
    user_agent: str | None

    def has_permission(self, permission_code: str) -> bool:
        return self.user.is_superadmin or permission_code in self.permissions


def _parse_uuid(raw: str | None, header_name: str) -> UUID | None:
    if not raw:
        return None
    try:
        return UUID(raw)
    except ValueError as exc:
        raise AppError(
            code="INVALID_HEADER_UUID",
            message=f"Header {header_name} must be a valid UUID.",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    if credentials is None or not credentials.credentials:
        raise AppError(
            code="AUTHENTICATION_REQUIRED",
            message="Valid Bearer authentication token is required.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    try:
        payload = decode_token(credentials.credentials)
    except jwt.PyJWTError as exc:
        raise AppError(
            code="INVALID_TOKEN",
            message="Access token is invalid or expired.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    if payload.get("type") != "access" or payload.get("aud") == PORTAL_TOKEN_AUDIENCE:
        raise AppError(
            code="INVALID_TOKEN_TYPE",
            message="Expected an internal access token.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        user_id = UUID(payload["sub"])
    except (KeyError, ValueError) as exc:
        raise AppError(
            code="INVALID_TOKEN_SUBJECT",
            message="Token subject is malformed.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    user = await db.scalar(select(User).where(User.id == user_id, User.is_active.is_(True)))
    if user is None:
        raise AppError(
            code="USER_INACTIVE_OR_NOT_FOUND",
            message="Authenticated user account is inactive or missing.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    return user


async def get_tenant_context(
    request: Request,
    user: User = Depends(get_current_user),
    x_company_id: str | None = Header(default=None, alias="X-Company-Id"),
    x_branch_id: str | None = Header(default=None, alias="X-Branch-Id"),
    db: AsyncSession = Depends(get_db),
) -> TenantContext:
    ip_address = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    requested_company_id = _parse_uuid(x_company_id, "X-Company-Id")
    requested_branch_id = _parse_uuid(x_branch_id, "X-Branch-Id")

    memberships = (
        await db.scalars(
            select(UserCompanyRole)
            .where(UserCompanyRole.user_id == user.id, UserCompanyRole.is_active.is_(True))
            .options(selectinload(UserCompanyRole.role).selectinload(Role.permissions))
        )
    ).all()

    if not memberships and not user.is_superadmin:
        raise AppError(
            code="NO_COMPANY_MEMBERSHIP",
            message="User is not assigned to any active operating company.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    default_memberships = [m for m in memberships if m.is_default]
    fallback_membership = (
        default_memberships[0] if default_memberships else (memberships[0] if memberships else None)
    )
    fallback_company_id = fallback_membership.company_id if fallback_membership else None

    selected_membership: UserCompanyRole | None = None
    if requested_company_id is not None:
        for membership in memberships:
            if membership.company_id == requested_company_id:
                selected_membership = membership
                break
        if selected_membership is None and not user.is_superadmin:
            await record_audit_event(
                db,
                action="security:tenant_violation",
                resource_type="company",
                resource_id=str(requested_company_id),
                status="denied",
                actor_user_id=user.id,
                actor_email=user.email,
                company_id=fallback_company_id,
                ip_address=ip_address,
                user_agent=user_agent,
                after_state={"requested_company_id": str(requested_company_id)},
            )
            await db.commit()
            raise AppError(
                code="TENANT_ACCESS_DENIED",
                message="You do not have access to the requested company.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
    else:
        selected_membership = fallback_membership

    target_company_id = (
        requested_company_id
        if requested_company_id is not None
        else (selected_membership.company_id if selected_membership else None)
    )
    if target_company_id is None:
        company = await db.scalar(select(Company).where(Company.is_active.is_(True)).limit(1))
    else:
        company = await db.scalar(
            select(Company).where(Company.id == target_company_id, Company.is_active.is_(True))
        )

    if company is None:
        raise AppError(
            code="COMPANY_NOT_FOUND",
            message="Target operating company was not found or is inactive.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if selected_membership is not None:
        role = selected_membership.role
        permissions = {p.code for p in role.permissions}
        scope_all_branches = selected_membership.scope_all_branches or user.is_superadmin
    else:
        # Superadmin accessing a company without an explicit UserCompanyRole row
        role = await db.scalar(select(Role).order_by(Role.hierarchy_level.desc()).limit(1))
        if role is None:
            raise AppError(
                code="RBAC_NOT_INITIALIZED",
                message="System roles have not been initialized.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        permissions = set()
        scope_all_branches = True

    company_branches = (
        await db.scalars(
            select(Branch).where(Branch.company_id == company.id, Branch.is_active.is_(True))
        )
    ).all()
    company_branch_map = {b.id: b for b in company_branches}

    if scope_all_branches:
        allowed_branch_ids = set(company_branch_map.keys())
    else:
        explicit_branch_ids = (
            await db.scalars(
                select(UserBranchAccess.branch_id).where(
                    UserBranchAccess.user_id == user.id,
                    UserBranchAccess.company_id == company.id,
                )
            )
        ).all()
        allowed_branch_ids = {bid for bid in explicit_branch_ids if bid in company_branch_map}

    active_branch: Branch | None = None
    if requested_branch_id is not None:
        if requested_branch_id not in allowed_branch_ids:
            # Only attach branch_id FK when the branch exists in this company; unknown UUIDs stay in resource_id.
            audit_branch_id = requested_branch_id if requested_branch_id in company_branch_map else None
            await record_audit_event(
                db,
                action="security:branch_violation",
                resource_type="branch",
                resource_id=str(requested_branch_id),
                status="denied",
                actor_user_id=user.id,
                actor_email=user.email,
                company_id=company.id,
                branch_id=audit_branch_id,
                ip_address=ip_address,
                user_agent=user_agent,
                after_state={"requested_branch_id": str(requested_branch_id)},
            )
            await db.commit()
            raise AppError(
                code="BRANCH_ACCESS_DENIED",
                message="You do not have access to the requested branch.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        active_branch = company_branch_map[requested_branch_id]

    return TenantContext(
        user=user,
        company=company,
        role=role,
        permissions=permissions,
        scope_all_branches=scope_all_branches,
        allowed_branch_ids=allowed_branch_ids,
        active_branch=active_branch,
        ip_address=ip_address,
        user_agent=user_agent,
    )


async def audit_denied_and_raise(
    ctx: TenantContext,
    db: AsyncSession,
    *,
    action: str,
    resource_type: str,
    resource_id: str | UUID | None,
    code: str,
    message: str,
    status_code: int = status.HTTP_403_FORBIDDEN,
    branch_id: UUID | None = None,
    after_state: dict[str, Any] | None = None,
) -> NoReturn:
    """Persist a denied security audit entry and raise an AppError."""
    await record_audit_event(
        db,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        status="denied",
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id if branch_id is not None else (ctx.active_branch.id if ctx.active_branch else None),
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        after_state=after_state,
    )
    await db.commit()
    raise AppError(code=code, message=message, status_code=status_code)


async def enforce_permission(
    ctx: TenantContext,
    db: AsyncSession,
    permission_code: str,
    *,
    message: str | None = None,
) -> None:
    """Enforce an RBAC permission inside handlers, auditing denied attempts consistently."""
    if not ctx.has_permission(permission_code):
        await audit_denied_and_raise(
            ctx,
            db,
            action="security:permission_denied",
            resource_type="permission",
            resource_id=permission_code,
            code="PERMISSION_DENIED",
            message=message or f"Missing required permission: {permission_code}",
        )


async def deny_branch_access(
    ctx: TenantContext,
    db: AsyncSession,
    branch_id: UUID | str,
    *,
    message: str = "You do not have access to the requested branch.",
    persist_branch_fk: bool = False,
) -> NoReturn:
    """Audit and deny an unauthorized branch mutation or body-level branch reference."""
    await audit_denied_and_raise(
        ctx,
        db,
        action="security:branch_violation",
        resource_type="branch",
        resource_id=str(branch_id),
        code="BRANCH_ACCESS_DENIED",
        message=message,
        branch_id=UUID(str(branch_id)) if persist_branch_fk else None,
        after_state={"requested_branch_id": str(branch_id)},
    )


def apply_audit_scope(stmt, ctx: TenantContext):
    """Scope AuditLog queries to the caller's authorized company and branch permissions."""
    stmt = stmt.where(AuditLog.company_id == ctx.company.id)
    if ctx.active_branch is not None:
        if ctx.scope_all_branches:
            stmt = stmt.where((AuditLog.branch_id == ctx.active_branch.id) | (AuditLog.branch_id.is_(None)))
        else:
            stmt = stmt.where(
                (AuditLog.branch_id == ctx.active_branch.id)
                | (AuditLog.branch_id.is_(None) & (AuditLog.actor_user_id == ctx.user.id))
            )
    elif not ctx.scope_all_branches:
        stmt = stmt.where(
            (AuditLog.branch_id.in_(ctx.allowed_branch_ids))
            | (AuditLog.branch_id.is_(None) & (AuditLog.actor_user_id == ctx.user.id))
        )
    return stmt


async def get_scoped_company_user_ids(db: AsyncSession, ctx: TenantContext) -> set[UUID]:
    """Return active user IDs in ctx.company visible under the caller's branch scope."""
    memberships = (
        await db.scalars(
            select(UserCompanyRole).where(
                UserCompanyRole.company_id == ctx.company.id,
                UserCompanyRole.is_active.is_(True),
            )
        )
    ).all()
    if ctx.active_branch is None and ctx.scope_all_branches:
        return {m.user_id for m in memberships}

    target_branch_ids = {ctx.active_branch.id} if ctx.active_branch else ctx.allowed_branch_ids
    branch_user_ids = set(
        (
            await db.scalars(
                select(UserBranchAccess.user_id).where(
                    UserBranchAccess.company_id == ctx.company.id,
                    UserBranchAccess.branch_id.in_(target_branch_ids),
                )
            )
        ).all()
    )
    return {
        m.user_id
        for m in memberships
        if (ctx.scope_all_branches and m.scope_all_branches) or (m.user_id in branch_user_ids)
    }


def require_permission(permission_code: str):
    """Dependency enforcing a specific RBAC permission within the resolved TenantContext."""

    async def _guard(
        ctx: TenantContext = Depends(get_tenant_context),
        db: AsyncSession = Depends(get_db),
    ) -> TenantContext:
        await enforce_permission(ctx, db, permission_code)
        return ctx

    return _guard
