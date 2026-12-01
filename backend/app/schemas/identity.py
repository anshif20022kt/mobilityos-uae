from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class PermissionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    module: str
    description: str


class RoleRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    description: str
    hierarchy_level: int
    is_system: bool
    permissions: list[PermissionRead] = []


class UserMembershipRead(BaseModel):
    company_id: UUID
    role_code: str
    role_name: str
    scope_all_branches: bool
    branch_ids: list[UUID]
    is_default: bool


class UserRead(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    job_title: str
    employee_code: str | None
    phone: str | None
    is_superadmin: bool
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime
    company_role_code: str
    company_role_name: str
    scope_all_branches: bool
    assigned_branch_ids: list[UUID]


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    job_title: str = Field(min_length=2, max_length=120)
    employee_code: str | None = Field(default=None, max_length=32)
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=128)
    role_code: str
    department_id: UUID | None = None
    scope_all_branches: bool = False
    branch_ids: list[UUID] = []


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=160)
    job_title: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    is_active: bool | None = None
    role_code: str | None = None
    scope_all_branches: bool | None = None
    branch_ids: list[UUID] | None = None
