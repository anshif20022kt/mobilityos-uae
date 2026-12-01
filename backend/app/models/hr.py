from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow


class HrEmployee(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "hr_employees"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    user_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    department_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("departments.id", ondelete="SET NULL"), nullable=True)
    employee_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    nationality: Mapped[str] = mapped_column(String(64), nullable=False)
    is_emirati: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    job_title: Mapped[str] = mapped_column(String(120), nullable=False)
    contract_type: Mapped[str] = mapped_column(String(24), default="limited", nullable=False)
    contract_start: Mapped[date] = mapped_column(Date, nullable=False)
    contract_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    basic_salary_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    allowances_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    emirates_id_no: Mapped[str] = mapped_column(String(32), nullable=False)
    emirates_id_expiry: Mapped[date] = mapped_column(Date, nullable=False)
    visa_no: Mapped[str | None] = mapped_column(String(48), nullable=True)
    visa_expiry: Mapped[date | None] = mapped_column(Date, nullable=True)
    labour_card_no: Mapped[str | None] = mapped_column(String(48), nullable=True)
    labour_card_expiry: Mapped[date | None] = mapped_column(Date, nullable=True)
    bank_iban: Mapped[str | None] = mapped_column(String(48), nullable=True)
    wps_routing_code: Mapped[str | None] = mapped_column(String(24), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="active", index=True, nullable=False)


class HrAttendanceLog(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "hr_attendance_logs"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    employee_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("hr_employees.id", ondelete="CASCADE"), index=True, nullable=False)
    work_date: Mapped[date] = mapped_column(Date, index=True, nullable=False)
    shift_name: Mapped[str] = mapped_column(String(48), default="Standard UAE (08:30-17:30)", nullable=False)
    hours_worked: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("8.00"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="present", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class HrLeaveRequest(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "hr_leave_requests"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    employee_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("hr_employees.id", ondelete="CASCADE"), index=True, nullable=False)
    leave_type: Mapped[str] = mapped_column(String(32), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    days_count: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="pending", index=True, nullable=False)
    approved_by_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)


class HrPayrollRun(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "hr_payroll_runs"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), index=True, nullable=True)
    period_month: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    employee_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_gross_aed: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    total_deductions_aed: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_net_aed: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    emiratisation_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("0.00"), nullable=False)
    wps_validation_status: Mapped[str] = mapped_column(String(32), default="validated", nullable=False)
    wps_sif_preview: Mapped[str] = mapped_column(Text, nullable=False)
    created_by_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
