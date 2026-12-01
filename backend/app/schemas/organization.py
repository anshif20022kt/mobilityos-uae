from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

UaeEmirate = Literal["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Al Ain", "Ras Al Khaimah", "Fujairah", "Umm Al Quwain"]


class CompanyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    legal_name_ar: str | None
    trade_license_no: str
    trn: str
    emirate: str
    currency: str
    vat_rate: Decimal
    is_active: bool
    created_at: datetime


class CompanyCreate(BaseModel):
    code: str = Field(min_length=2, max_length=24, pattern=r"^[A-Z0-9_-]+$")
    name: str = Field(min_length=2, max_length=160)
    legal_name_ar: str | None = Field(default=None, max_length=200)
    trade_license_no: str = Field(min_length=4, max_length=64)
    trn: str = Field(min_length=15, max_length=15, pattern=r"^\d{15}$")
    emirate: UaeEmirate
    currency: str = Field(default="AED", min_length=3, max_length=3)
    vat_rate: Decimal = Field(default=Decimal("5.00"), ge=0, le=25)


class CompanyUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    legal_name_ar: str | None = Field(default=None, max_length=200)
    trade_license_no: str | None = Field(default=None, min_length=4, max_length=64)
    vat_rate: Decimal | None = Field(default=None, ge=0, le=25)
    is_active: bool | None = None


class BranchRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_id: UUID
    code: str
    name: str
    emirate: str
    address: str
    phone: str | None
    manager_name: str | None
    is_headquarters: bool
    is_active: bool
    created_at: datetime


class BranchCreate(BaseModel):
    code: str = Field(min_length=2, max_length=24, pattern=r"^[A-Z0-9_-]+$")
    name: str = Field(min_length=2, max_length=160)
    emirate: UaeEmirate
    address: str = Field(min_length=4, max_length=255)
    phone: str | None = Field(default=None, max_length=32)
    manager_name: str | None = Field(default=None, max_length=120)
    is_headquarters: bool = False


class BranchUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    address: str | None = Field(default=None, min_length=4, max_length=255)
    phone: str | None = Field(default=None, max_length=32)
    manager_name: str | None = Field(default=None, max_length=120)
    is_active: bool | None = None


class DepartmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    company_id: UUID
    branch_id: UUID | None
    code: str
    name: str
    cost_center_code: str | None
    is_active: bool


class DepartmentCreate(BaseModel):
    branch_id: UUID | None = None
    code: str = Field(min_length=2, max_length=24, pattern=r"^[A-Z0-9_-]+$")
    name: str = Field(min_length=2, max_length=120)
    cost_center_code: str | None = Field(default=None, max_length=32)
