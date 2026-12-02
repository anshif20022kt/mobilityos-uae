from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.demo_guard import guard_demo_seeded_record
from app.core.exceptions import AppError
from app.core.security import hash_password
from app.core.tenancy import (
    TenantContext,
    audit_denied_and_raise,
    deny_branch_access,
    get_scoped_company_user_ids,
    require_permission,
)
from app.db.session import get_db
from app.models.identity import Role, User, UserBranchAccess, UserCompanyRole
from app.models.organization import Branch, Department
from app.schemas.identity import RoleRead, UserCreate, UserRead, UserUpdate
from app.services.audit_service import record_audit_event

router = APIRouter(tags=["Identity & RBAC"])


async def _build_user_read(
    db: AsyncSession, user: User, membership: UserCompanyRole
) -> UserRead:
    branch_ids = (
        await db.scalars(
            select(UserBranchAccess.branch_id).where(
                UserBranchAccess.user_id == user.id,
                UserBranchAccess.company_id == membership.company_id,
            )
        )
    ).all()
    return UserRead(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        job_title=user.job_title,
        employee_code=user.employee_code,
        phone=user.phone,
        is_superadmin=user.is_superadmin,
        is_active=user.is_active,
        last_login_at=user.last_login_at,
        created_at=user.created_at,
        company_role_code=membership.role.code,
        company_role_name=membership.role.name,
        scope_all_branches=membership.scope_all_branches,
        assigned_branch_ids=list(branch_ids),
    )


@router.get("/roles", response_model=list[RoleRead], summary="List RBAC roles and permission matrix")
async def list_roles(
    _: TenantContext = Depends(require_permission("roles:read")),
    db: AsyncSession = Depends(get_db),
) -> list[RoleRead]:
    roles = (
        await db.scalars(
            select(Role)
            .options(selectinload(Role.permissions))
            .order_by(Role.hierarchy_level.desc())
        )
    ).all()
    return [RoleRead.model_validate(r) for r in roles]


@router.get("/users", response_model=list[UserRead], summary="List users assigned to active company")
async def list_users(
    ctx: TenantContext = Depends(require_permission("users:read")),
    db: AsyncSession = Depends(get_db),
) -> list[UserRead]:
    visible_user_ids = await get_scoped_company_user_ids(db, ctx)
    if not visible_user_ids:
        return []
    memberships = (
        await db.scalars(
            select(UserCompanyRole)
            .where(
                UserCompanyRole.company_id == ctx.company.id,
                UserCompanyRole.is_active.is_(True),
                UserCompanyRole.user_id.in_(visible_user_ids),
            )
            .options(selectinload(UserCompanyRole.user), selectinload(UserCompanyRole.role))
        )
    ).all()

    return [await _build_user_read(db, m.user, m) for m in memberships]


@router.post(
    "/users",
    response_model=UserRead,
    status_code=status.HTTP_201_CREATED,
    summary="Provision a user inside the active company",
)
async def create_user(
    payload: UserCreate,
    ctx: TenantContext = Depends(require_permission("users:write")),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    target_role = await db.scalar(select(Role).where(Role.code == payload.role_code))
    if target_role is None:
        raise AppError(
            code="ROLE_NOT_FOUND",
            message=f"Role '{payload.role_code}' does not exist.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if not ctx.user.is_superadmin and target_role.hierarchy_level > ctx.role.hierarchy_level:
        await audit_denied_and_raise(
            ctx,
            db,
            action="security:privilege_escalation_blocked",
            resource_type="role",
            resource_id=target_role.code,
            code="PRIVILEGE_ESCALATION_BLOCKED",
            message="Cannot assign a role with higher hierarchy than your own.",
        )

    if payload.department_id is not None:
        dept = await db.scalar(
            select(Department).where(
                Department.id == payload.department_id,
                Department.company_id == ctx.company.id,
            )
        )
        if dept is None:
            raise AppError(
                code="INVALID_DEPARTMENT",
                message="Department does not belong to the active company.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if (
            not ctx.scope_all_branches
            and dept.branch_id is not None
            and dept.branch_id not in ctx.allowed_branch_ids
        ):
            await deny_branch_access(
                ctx,
                db,
                dept.branch_id,
                message="Cannot assign a department belonging to an unauthorized branch.",
                persist_branch_fk=True,
            )

    existing_user = await db.scalar(select(User).where(User.email == payload.email.lower()))
    if existing_user is not None:
        raise AppError(
            code="EMAIL_ALREADY_REGISTERED",
            message=f"User with email '{payload.email}' already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )

    if not payload.scope_all_branches and payload.branch_ids:
        valid_branches = (
            await db.scalars(
                select(Branch.id).where(
                    Branch.company_id == ctx.company.id,
                    Branch.id.in_(payload.branch_ids),
                )
            )
        ).all()
        if len(valid_branches) != len(set(payload.branch_ids)):
            raise AppError(
                code="INVALID_BRANCH_ASSIGNMENT",
                message="All assigned branches must belong to the active company.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

    user = User(
        email=payload.email.lower(),
        full_name=payload.full_name,
        job_title=payload.job_title,
        employee_code=payload.employee_code,
        phone=payload.phone,
        hashed_password=hash_password(payload.password),
        is_superadmin=False,
        is_active=True,
    )
    db.add(user)
    await db.flush()

    membership = UserCompanyRole(
        user_id=user.id,
        company_id=ctx.company.id,
        role_id=target_role.id,
        department_id=payload.department_id,
        scope_all_branches=payload.scope_all_branches,
        is_default=True,
        is_active=True,
    )
    db.add(membership)
    await db.flush()

    if not payload.scope_all_branches:
        for branch_id in set(payload.branch_ids):
            db.add(
                UserBranchAccess(
                    user_id=user.id,
                    company_id=ctx.company.id,
                    branch_id=branch_id,
                )
            )

    await record_audit_event(
        db,
        action="identity:user_created",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        after_state={
            "email": user.email,
            "role": target_role.code,
            "scope_all_branches": payload.scope_all_branches,
        },
    )
    await db.commit()

    reloaded = await db.scalar(
        select(UserCompanyRole)
        .where(UserCompanyRole.id == membership.id)
        .options(selectinload(UserCompanyRole.role))
    )
    return await _build_user_read(db, user, reloaded)


@router.patch("/users/{user_id}", response_model=UserRead, summary="Update user and RBAC scope in active company")
async def update_user(
    user_id: UUID,
    payload: UserUpdate,
    ctx: TenantContext = Depends(require_permission("users:write")),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    membership = await db.scalar(
        select(UserCompanyRole)
        .where(
            UserCompanyRole.user_id == user_id,
            UserCompanyRole.company_id == ctx.company.id,
        )
        .options(selectinload(UserCompanyRole.user), selectinload(UserCompanyRole.role))
    )
    if membership is None:
        raise AppError(
            code="USER_NOT_IN_COMPANY",
            message="User is not assigned to the active company.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    user = membership.user
    if payload.is_active is False or payload.role_code is not None or payload.branch_ids is not None:
        guard_demo_seeded_record(user.email, entity_label="demo user")
    before_state = {
        "is_active": user.is_active,
        "role": membership.role.code,
        "scope_all_branches": membership.scope_all_branches,
    }

    if payload.full_name is not None:
        user.full_name = payload.full_name
    if payload.job_title is not None:
        user.job_title = payload.job_title
    if payload.phone is not None:
        user.phone = payload.phone
    if payload.is_active is not None:
        user.is_active = payload.is_active

    if payload.role_code is not None:
        new_role = await db.scalar(select(Role).where(Role.code == payload.role_code))
        if new_role is None:
            raise AppError(code="ROLE_NOT_FOUND", message="Role not found.", status_code=404)
        if not ctx.user.is_superadmin and new_role.hierarchy_level > ctx.role.hierarchy_level:
            await audit_denied_and_raise(
                ctx,
                db,
                action="security:privilege_escalation_blocked",
                resource_type="role",
                resource_id=new_role.code,
                code="PRIVILEGE_ESCALATION_BLOCKED",
                message="Cannot assign a role higher than your own.",
            )
        membership.role_id = new_role.id

    if payload.scope_all_branches is not None:
        membership.scope_all_branches = payload.scope_all_branches

    if payload.branch_ids is not None:
        valid_branches = (
            await db.scalars(
                select(Branch.id).where(
                    Branch.company_id == ctx.company.id,
                    Branch.id.in_(payload.branch_ids),
                )
            )
        ).all()
        if len(valid_branches) != len(set(payload.branch_ids)):
            raise AppError(
                code="INVALID_BRANCH_ASSIGNMENT",
                message="All assigned branches must belong to the active company.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        await db.execute(
            delete(UserBranchAccess).where(
                UserBranchAccess.user_id == user.id,
                UserBranchAccess.company_id == ctx.company.id,
            )
        )
        for bid in set(payload.branch_ids):
            db.add(UserBranchAccess(user_id=user.id, company_id=ctx.company.id, branch_id=bid))

    await db.flush()
    reloaded = await db.scalar(
        select(UserCompanyRole)
        .where(UserCompanyRole.id == membership.id)
        .options(selectinload(UserCompanyRole.role))
    )

    await record_audit_event(
        db,
        action="identity:user_updated",
        resource_type="user",
        resource_id=user.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        before_state=before_state,
        after_state={
            "is_active": user.is_active,
            "role": reloaded.role.code,
            "scope_all_branches": reloaded.scope_all_branches,
        },
    )
    await db.commit()
    return await _build_user_read(db, user, reloaded)
