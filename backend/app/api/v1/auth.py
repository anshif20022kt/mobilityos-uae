from datetime import UTC, datetime
from uuid import UUID

import jwt
from fastapi import APIRouter, Depends, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import get_settings
from app.core.demo_guard import SEEDED_DEMO_EMAILS
from app.core.exceptions import AppError
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.core.tenancy import TenantContext, get_tenant_context
from app.db.session import get_db
from app.models.identity import RefreshToken, Role, User, UserBranchAccess, UserCompanyRole
from app.models.organization import Branch, Company
from app.schemas.auth import (
    AccessibleBranchSummary,
    AccessibleCompanySummary,
    CurrentUserResponse,
    DemoLoginRequest,
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    TokenResponse,
)
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/auth", tags=["Authentication"])


async def _issue_user_tokens(
    db: AsyncSession,
    user: User,
    *,
    ip_address: str | None,
    user_agent: str | None,
    audit_action: str,
    audit_meta: dict | None = None,
) -> TokenResponse:
    settings = get_settings()
    if not user.is_active:
        raise AppError(
            code="ACCOUNT_DISABLED",
            message="User account is disabled. Contact your company administrator.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    default_membership = await db.scalar(
        select(UserCompanyRole)
        .where(UserCompanyRole.user_id == user.id, UserCompanyRole.is_active.is_(True))
        .order_by(UserCompanyRole.is_default.desc())
        .limit(1)
    )
    active_company_id = default_membership.company_id if default_membership else None

    access_token, _ = create_access_token(
        user_id=user.id,
        email=user.email,
        active_company_id=active_company_id,
    )
    refresh_token, refresh_jti, refresh_exp = create_refresh_token(user_id=user.id)

    db.add(RefreshToken(user_id=user.id, token_jti=refresh_jti, expires_at=refresh_exp))
    user.last_login_at = datetime.now(UTC)

    await record_audit_event(
        db,
        action=audit_action,
        resource_type="user",
        resource_id=user.id,
        actor_user_id=user.id,
        actor_email=user.email,
        company_id=active_company_id,
        after_state=audit_meta,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    await db.commit()

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


@router.post("/login", response_model=TokenResponse, summary="Authenticate user and issue JWT tokens")
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    ip_address = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")

    user = await db.scalar(select(User).where(User.email == payload.email.lower()))
    if user is None or not verify_password(payload.password, user.hashed_password):
        await record_audit_event(
            db,
            action="auth:login_failed",
            resource_type="user",
            actor_email=payload.email.lower(),
            status="failed",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        await db.commit()
        raise AppError(
            code="INVALID_CREDENTIALS",
            message="Incorrect email or password.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    return await _issue_user_tokens(
        db,
        user,
        ip_address=ip_address,
        user_agent=user_agent,
        audit_action="auth:login_success",
    )


@router.post(
    "/demo-login",
    response_model=TokenResponse,
    summary="Passwordless one-click login restricted to DEMO_MODE=true and the 5 seeded demo accounts",
)
async def demo_login(
    payload: DemoLoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    settings = get_settings()
    ip_address = request.client.host if request.client else None
    user_agent = request.headers.get("user-agent")
    target_email = payload.email.lower().strip()

    if not settings.DEMO_MODE:
        await record_audit_event(
            db,
            action="auth:demo_login_denied",
            resource_type="user",
            actor_email=target_email,
            status="denied",
            after_state={"reason": "demo_mode_disabled"},
            ip_address=ip_address,
            user_agent=user_agent,
        )
        await db.commit()
        raise AppError(
            code="DEMO_MODE_DISABLED",
            message="One-click demo sign-in is disabled unless DEMO_MODE is enabled.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if target_email not in SEEDED_DEMO_EMAILS:
        await record_audit_event(
            db,
            action="auth:demo_login_failed",
            resource_type="user",
            actor_email=target_email,
            status="failed",
            after_state={"reason": "non_demo_account"},
            ip_address=ip_address,
            user_agent=user_agent,
        )
        await db.commit()
        raise AppError(
            code="DEMO_ACCOUNT_NOT_ALLOWED",
            message="One-click demo sign-in is restricted to the 5 seeded demo accounts.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    user = await db.scalar(select(User).where(User.email == target_email))
    if user is None:
        await record_audit_event(
            db,
            action="auth:demo_login_failed",
            resource_type="user",
            actor_email=target_email,
            status="failed",
            after_state={"reason": "demo_user_not_seeded"},
            ip_address=ip_address,
            user_agent=user_agent,
        )
        await db.commit()
        raise AppError(
            code="INVALID_CREDENTIALS",
            message="Seeded demo account was not found in database.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    return await _issue_user_tokens(
        db,
        user,
        ip_address=ip_address,
        user_agent=user_agent,
        audit_action="auth:demo_login_success",
        audit_meta={"method": "demo_login"},
    )


@router.post("/refresh", response_model=TokenResponse, summary="Rotate refresh token")
async def refresh(
    payload: RefreshRequest,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    settings = get_settings()
    try:
        decoded = decode_token(payload.refresh_token)
    except jwt.PyJWTError as exc:
        raise AppError(
            code="INVALID_REFRESH_TOKEN",
            message="Refresh token is invalid or expired.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    if decoded.get("type") != "refresh":
        raise AppError(
            code="INVALID_TOKEN_TYPE",
            message="Expected a refresh token.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    jti = decoded.get("jti")
    user_id = UUID(decoded["sub"])
    stored = await db.scalar(select(RefreshToken).where(RefreshToken.token_jti == jti))
    if stored is None or stored.revoked_at is not None or stored.expires_at < datetime.now(UTC):
        raise AppError(
            code="REFRESH_TOKEN_REVOKED",
            message="Refresh token has been revoked or expired.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    user = await db.scalar(select(User).where(User.id == user_id, User.is_active.is_(True)))
    if user is None:
        raise AppError(
            code="USER_NOT_FOUND",
            message="User account not active.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    stored.revoked_at = datetime.now(UTC)
    default_membership = await db.scalar(
        select(UserCompanyRole)
        .where(UserCompanyRole.user_id == user.id, UserCompanyRole.is_active.is_(True))
        .order_by(UserCompanyRole.is_default.desc())
        .limit(1)
    )
    active_company_id = default_membership.company_id if default_membership else None

    new_access, _ = create_access_token(
        user_id=user.id, email=user.email, active_company_id=active_company_id
    )
    new_refresh, new_jti, new_exp = create_refresh_token(user_id=user.id)
    db.add(RefreshToken(user_id=user.id, token_jti=new_jti, expires_at=new_exp))
    await db.commit()

    return TokenResponse(
        access_token=new_access,
        refresh_token=new_refresh,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )


@router.post("/logout", summary="Revoke refresh token and log sign-out")
async def logout(
    payload: LogoutRequest,
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if payload.refresh_token:
        try:
            decoded = decode_token(payload.refresh_token)
            jti = decoded.get("jti")
            if jti:
                stored = await db.scalar(select(RefreshToken).where(RefreshToken.token_jti == jti))
                if stored and stored.user_id == ctx.user.id and stored.revoked_at is None:
                    stored.revoked_at = datetime.now(UTC)
        except jwt.PyJWTError:
            pass

    await record_audit_event(
        db,
        action="auth:logout",
        resource_type="user",
        resource_id=ctx.user.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=ctx.active_branch.id if ctx.active_branch else None,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
    )
    await db.commit()
    return {"status": "logged_out"}


@router.get("/me", response_model=CurrentUserResponse, summary="Get active user, tenant & branch scopes")
async def me(
    ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> CurrentUserResponse:
    memberships = (
        await db.scalars(
            select(UserCompanyRole)
            .where(UserCompanyRole.user_id == ctx.user.id, UserCompanyRole.is_active.is_(True))
            .options(selectinload(UserCompanyRole.role))
        )
    ).all()
    membership_by_company = {m.company_id: m for m in memberships}

    if ctx.user.is_superadmin:
        companies = (
            await db.scalars(select(Company).where(Company.is_active.is_(True)).order_by(Company.code))
        ).all()
    else:
        companies = (
            await db.scalars(
                select(Company)
                .where(Company.id.in_(membership_by_company.keys()), Company.is_active.is_(True))
                .order_by(Company.code)
            )
        ).all()

    explicit_branch_rows = (
        await db.scalars(select(UserBranchAccess).where(UserBranchAccess.user_id == ctx.user.id))
    ).all()
    explicit_by_company: dict[UUID, set[UUID]] = {}
    for row in explicit_branch_rows:
        explicit_by_company.setdefault(row.company_id, set()).add(row.branch_id)

    accessible_companies: list[AccessibleCompanySummary] = []
    for comp in companies:
        membership = membership_by_company.get(comp.id)
        all_branches = (
            await db.scalars(
                select(Branch)
                .where(Branch.company_id == comp.id, Branch.is_active.is_(True))
                .order_by(Branch.is_headquarters.desc(), Branch.code)
            )
        ).all()

        scope_all = (membership.scope_all_branches if membership else False) or ctx.user.is_superadmin
        allowed_ids = explicit_by_company.get(comp.id, set())
        visible_branches = [
            AccessibleBranchSummary(
                id=b.id,
                company_id=b.company_id,
                code=b.code,
                name=b.name,
                emirate=b.emirate,
                is_headquarters=b.is_headquarters,
            )
            for b in all_branches
            if scope_all or b.id in allowed_ids
        ]

        role_code = membership.role.code if membership else ctx.role.code
        role_name = membership.role.name if membership else ctx.role.name
        accessible_companies.append(
            AccessibleCompanySummary(
                id=comp.id,
                code=comp.code,
                name=comp.name,
                emirate=comp.emirate,
                currency=comp.currency,
                vat_rate=float(comp.vat_rate),
                role_code=role_code,
                role_name=role_name,
                scope_all_branches=scope_all,
                is_default=membership.is_default if membership else False,
                branches=visible_branches,
            )
        )

    effective_permissions = sorted(ctx.permissions)
    if ctx.user.is_superadmin and not effective_permissions:
        # Superadmin inherits full catalog when accessing unmapped company
        all_perms = (await db.scalars(select(Role).order_by(Role.hierarchy_level.desc()).limit(1).options(selectinload(Role.permissions)))).first()
        if all_perms:
            effective_permissions = sorted({p.code for p in all_perms.permissions})

    return CurrentUserResponse(
        id=ctx.user.id,
        email=ctx.user.email,
        full_name=ctx.user.full_name,
        job_title=ctx.user.job_title,
        employee_code=ctx.user.employee_code,
        is_superadmin=ctx.user.is_superadmin,
        last_login_at=ctx.user.last_login_at,
        active_company_id=ctx.company.id,
        active_company_code=ctx.company.code,
        active_company_name=ctx.company.name,
        active_branch_id=ctx.active_branch.id if ctx.active_branch else None,
        active_role_code=ctx.role.code,
        active_role_name=ctx.role.name,
        permissions=effective_permissions,
        companies=accessible_companies,
    )
