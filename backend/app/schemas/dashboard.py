from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class EmiratePresenceItem(BaseModel):
    emirate: str
    branch_count: int
    department_count: int
    branch_codes: list[str]


class PlatformModuleStatus(BaseModel):
    code: str
    name: str
    release: str
    status: str
    description: str


class RecentAuditSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    action: str
    resource_type: str
    actor_email: str | None
    status: str
    created_at: datetime


class DashboardSummaryResponse(BaseModel):
    company_id: UUID
    company_code: str
    company_name: str
    trade_license_no: str
    trn: str
    currency: str
    vat_rate: float
    active_branch_scope_name: str
    total_companies_in_group: int
    total_branches: int
    accessible_branches: int
    total_departments: int
    active_users: int
    security_denied_events_24h: int
    total_audit_events: int
    available_vehicles_now: int = 0
    total_vehicles_in_scope: int = 0
    open_enquiries_count: int = 0
    overdue_returns_count: int = 0
    avg_enquiry_response_hours: float | None = None
    emirate_distribution: list[EmiratePresenceItem]
    modules: list[PlatformModuleStatus]
    recent_audit_events: list[RecentAuditSummary]
