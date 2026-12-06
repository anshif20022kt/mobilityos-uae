from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class DemoLoginRequest(BaseModel):
    email: EmailStr


class RefreshRequest(BaseModel):
    refresh_token: str = Field(min_length=16)


class LogoutRequest(BaseModel):
    refresh_token: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class AccessibleBranchSummary(BaseModel):
    id: UUID
    company_id: UUID
    code: str
    name: str
    emirate: str
    is_headquarters: bool


class AccessibleCompanySummary(BaseModel):
    id: UUID
    code: str
    name: str
    emirate: str
    currency: str
    vat_rate: float
    role_code: str
    role_name: str
    scope_all_branches: bool
    is_default: bool
    branches: list[AccessibleBranchSummary]


class CurrentUserResponse(BaseModel):
    id: UUID
    email: EmailStr
    full_name: str
    job_title: str
    employee_code: str | None
    is_superadmin: bool
    last_login_at: datetime | None
    active_company_id: UUID
    active_company_code: str
    active_company_name: str
    active_branch_id: UUID | None
    active_role_code: str
    active_role_name: str
    permissions: list[str]
    companies: list[AccessibleCompanySummary]
