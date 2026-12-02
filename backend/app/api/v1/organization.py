from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo_guard import guard_demo_seeded_record
from app.core.exceptions import AppError
from app.core.tenancy import (
    TenantContext,
    audit_denied_and_raise,
    deny_branch_access,
    require_permission,
)
from app.db.session import get_db
from app.models.identity import UserCompanyRole
from app.models.organization import Branch, Company, Department
from app.schemas.organization import (
    BranchCreate,
    BranchRead,
    BranchUpdate,
    CompanyCreate,
    CompanyRead,
    CompanyUpdate,
    DepartmentCreate,
    DepartmentRead,
)
from app.services.audit_service import record_audit_event

router = APIRouter(tags=["Organization"])


@router.get("/companies", response_model=list[CompanyRead], summary="List companies accessible to current user")
async def list_companies(
    ctx: TenantContext = Depends(require_permission("companies:read")),
    db: AsyncSession = Depends(get_db),
) -> list[CompanyRead]:
    if ctx.user.is_superadmin:
        rows = (await db.scalars(select(Company).order_by(Company.code))).all()
    else:
        company_ids = (
            await db.scalars(
                select(UserCompanyRole.company_id).where(
                    UserCompanyRole.user_id == ctx.user.id,
                    UserCompanyRole.is_active.is_(True),
                )
            )
        ).all()
        rows = (
            await db.scalars(
                select(Company).where(Company.id.in_(company_ids)).order_by(Company.code)
            )
        ).all()
    return [CompanyRead.model_validate(c) for c in rows]


@router.post(
    "/companies",
    response_model=CompanyRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create new UAE operating company (Superadmin / Group Executive)",
)
async def create_company(
    payload: CompanyCreate,
    ctx: TenantContext = Depends(require_permission("companies:write")),
    db: AsyncSession = Depends(get_db),
) -> CompanyRead:
    if not ctx.user.is_superadmin and ctx.role.hierarchy_level < 100:
        await audit_denied_and_raise(
            ctx,
            db,
            action="security:permission_denied",
            resource_type="company",
            resource_id=payload.code,
            code="INSUFFICIENT_HIERARCHY",
            message="Only Group Executives or Superadmins can register new legal entities.",
        )

    existing = await db.scalar(select(Company).where(Company.code == payload.code))
    if existing:
        raise AppError(
            code="COMPANY_CODE_EXISTS",
            message=f"Company code '{payload.code}' already exists.",
            status_code=status.HTTP_409_CONFLICT,
        )

    company = Company(**payload.model_dump())
    db.add(company)
    await db.flush()

    await record_audit_event(
        db,
        action="organization:company_created",
        resource_type="company",
        resource_id=company.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=company.id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        after_state={"code": company.code, "name": company.name, "trn": company.trn},
    )
    await db.commit()
    await db.refresh(company)
    return CompanyRead.model_validate(company)


@router.patch("/companies/{company_id}", response_model=CompanyRead, summary="Update active company details")
async def update_company(
    company_id: UUID,
    payload: CompanyUpdate,
    ctx: TenantContext = Depends(require_permission("companies:write")),
    db: AsyncSession = Depends(get_db),
) -> CompanyRead:
    if company_id != ctx.company.id and not ctx.user.is_superadmin:
        await audit_denied_and_raise(
            ctx,
            db,
            action="security:tenant_violation",
            resource_type="company",
            resource_id=str(company_id),
            code="TENANT_ACCESS_DENIED",
            message="Cannot modify a company outside your active tenant context.",
        )

    company = await db.scalar(select(Company).where(Company.id == company_id))
    if company is None:
        raise AppError(code="COMPANY_NOT_FOUND", message="Company not found.", status_code=404)
    if payload.is_active is False:
        guard_demo_seeded_record(company.code, entity_label="company")

    before = {"name": company.name, "vat_rate": str(company.vat_rate), "is_active": company.is_active}
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(company, field, value)

    await record_audit_event(
        db,
        action="organization:company_updated",
        resource_type="company",
        resource_id=company.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=company.id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        before_state=before,
        after_state={"name": company.name, "vat_rate": str(company.vat_rate), "is_active": company.is_active},
    )
    await db.commit()
    await db.refresh(company)
    return CompanyRead.model_validate(company)


@router.get("/branches", response_model=list[BranchRead], summary="List accessible branches in active company")
async def list_branches(
    ctx: TenantContext = Depends(require_permission("branches:read")),
    db: AsyncSession = Depends(get_db),
) -> list[BranchRead]:
    stmt = select(Branch).where(Branch.company_id == ctx.company.id)
    if ctx.active_branch is not None:
        stmt = stmt.where(Branch.id == ctx.active_branch.id)
    elif not ctx.scope_all_branches:
        stmt = stmt.where(Branch.id.in_(ctx.allowed_branch_ids))

    rows = (await db.scalars(stmt.order_by(Branch.is_headquarters.desc(), Branch.code))).all()
    return [BranchRead.model_validate(b) for b in rows]


@router.post(
    "/branches",
    response_model=BranchRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new Emirate branch inside the active company",
)
async def create_branch(
    payload: BranchCreate,
    ctx: TenantContext = Depends(require_permission("branches:write")),
    db: AsyncSession = Depends(get_db),
) -> BranchRead:
    existing = await db.scalar(
        select(Branch).where(Branch.company_id == ctx.company.id, Branch.code == payload.code)
    )
    if existing:
        raise AppError(
            code="BRANCH_CODE_EXISTS",
            message=f"Branch code '{payload.code}' already exists in {ctx.company.code}.",
            status_code=status.HTTP_409_CONFLICT,
        )

    branch = Branch(company_id=ctx.company.id, **payload.model_dump())
    db.add(branch)
    await db.flush()

    await record_audit_event(
        db,
        action="organization:branch_created",
        resource_type="branch",
        resource_id=branch.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch.id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        after_state={"code": branch.code, "name": branch.name, "emirate": branch.emirate},
    )
    await db.commit()
    await db.refresh(branch)
    return BranchRead.model_validate(branch)


@router.patch("/branches/{branch_id}", response_model=BranchRead, summary="Update branch in active company")
async def update_branch(
    branch_id: UUID,
    payload: BranchUpdate,
    ctx: TenantContext = Depends(require_permission("branches:write")),
    db: AsyncSession = Depends(get_db),
) -> BranchRead:
    branch = await db.scalar(
        select(Branch).where(Branch.id == branch_id, Branch.company_id == ctx.company.id)
    )
    if branch is None:
        raise AppError(code="BRANCH_NOT_FOUND", message="Branch not found in active company.", status_code=404)
    if payload.is_active is False:
        guard_demo_seeded_record(branch.code, entity_label="branch")

    if not ctx.scope_all_branches and branch.id not in ctx.allowed_branch_ids:
        await deny_branch_access(
            ctx,
            db,
            branch.id,
            message="You cannot modify a branch outside your assigned scope.",
            persist_branch_fk=True,
        )

    before = {"name": branch.name, "manager_name": branch.manager_name, "is_active": branch.is_active}
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(branch, field, value)

    await record_audit_event(
        db,
        action="organization:branch_updated",
        resource_type="branch",
        resource_id=branch.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch.id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        before_state=before,
        after_state={"name": branch.name, "manager_name": branch.manager_name, "is_active": branch.is_active},
    )
    await db.commit()
    await db.refresh(branch)
    return BranchRead.model_validate(branch)


@router.get("/departments", response_model=list[DepartmentRead], summary="List departments in active company")
async def list_departments(
    ctx: TenantContext = Depends(require_permission("departments:read")),
    db: AsyncSession = Depends(get_db),
) -> list[DepartmentRead]:
    stmt = select(Department).where(Department.company_id == ctx.company.id)
    if ctx.active_branch is not None:
        stmt = stmt.where(
            (Department.branch_id == ctx.active_branch.id) | (Department.branch_id.is_(None))
        )
    elif not ctx.scope_all_branches:
        stmt = stmt.where(
            (Department.branch_id.in_(ctx.allowed_branch_ids)) | (Department.branch_id.is_(None))
        )

    rows = (await db.scalars(stmt.order_by(Department.code))).all()
    return [DepartmentRead.model_validate(d) for d in rows]


@router.post(
    "/departments",
    response_model=DepartmentRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create department in active company",
)
async def create_department(
    payload: DepartmentCreate,
    ctx: TenantContext = Depends(require_permission("departments:write")),
    db: AsyncSession = Depends(get_db),
) -> DepartmentRead:
    if payload.branch_id is not None:
        branch = await db.scalar(
            select(Branch).where(Branch.id == payload.branch_id, Branch.company_id == ctx.company.id)
        )
        if branch is None:
            raise AppError(
                code="INVALID_BRANCH",
                message="Department branch does not belong to the active company.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if not ctx.scope_all_branches and branch.id not in ctx.allowed_branch_ids:
            await deny_branch_access(
                ctx,
                db,
                branch.id,
                message="You cannot create departments under an unauthorized branch.",
                persist_branch_fk=True,
            )

    existing = await db.scalar(
        select(Department).where(
            Department.company_id == ctx.company.id, Department.code == payload.code
        )
    )
    if existing:
        raise AppError(
            code="DEPARTMENT_CODE_EXISTS",
            message=f"Department code '{payload.code}' already exists in {ctx.company.code}.",
            status_code=status.HTTP_409_CONFLICT,
        )

    dept = Department(company_id=ctx.company.id, **payload.model_dump())
    db.add(dept)
    await db.flush()

    await record_audit_event(
        db,
        action="organization:department_created",
        resource_type="department",
        resource_id=dept.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=dept.branch_id,
        ip_address=ctx.ip_address,
        user_agent=ctx.user_agent,
        after_state={"code": dept.code, "name": dept.name},
    )
    await db.commit()
    await db.refresh(dept)
    return DepartmentRead.model_validate(dept)
