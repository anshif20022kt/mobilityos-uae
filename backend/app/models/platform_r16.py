from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, utcnow


class IdempotencyRecord(Base, UUIDPrimaryKeyMixin):
    """Prevents duplicate transaction execution across orchestration & ERP sync endpoints."""

    __tablename__ = "idempotency_records"
    __table_args__ = (
        UniqueConstraint("company_id", "idempotency_key", name="uq_idempotency_company_key"),
    )

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False
    )
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    endpoint: Mapped[str] = mapped_column(String(160), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    response_status: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    response_body: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class UserSecuritySetting(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """MFA-ready TOTP configuration per user."""

    __tablename__ = "user_security_settings"

    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    mfa_method: Mapped[str] = mapped_column(String(24), default="totp", nullable=False)
    totp_secret: Mapped[str | None] = mapped_column(String(64), nullable=True)
    recovery_codes_hashes: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class TenantConfiguration(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Configurable per-company feature flags, approval thresholds, rate limits & PDPL settings."""

    __tablename__ = "tenant_configurations"

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    environment_mode: Mapped[str] = mapped_column(String(24), default="sandbox", nullable=False)
    release_version: Mapped[str] = mapped_column(String(24), default="1.6.0", nullable=False)
    rate_limit_rpm: Mapped[int] = mapped_column(Integer, default=240, nullable=False)
    pdpl_retention_days: Mapped[int] = mapped_column(Integer, default=2555, nullable=False)
    feature_flags: Mapped[dict[str, bool]] = mapped_column(JSONB, default=dict, nullable=False)
    approval_thresholds: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)


class ApprovalPolicy(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Configurable multi-tier approval hierarchy rules per company and business domain."""

    __tablename__ = "approval_policies"

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False
    )
    policy_code: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    domain: Mapped[str] = mapped_column(String(48), nullable=False)
    min_amount_aed: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    required_role_hierarchy: Mapped[int] = mapped_column(Integer, default=50, nullable=False)
    auto_escalate_hours: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class WorkflowSagaExecution(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Traceable cross-module business process saga record."""

    __tablename__ = "workflow_saga_executions"

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False
    )
    branch_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="SET NULL"), index=True, nullable=True
    )
    saga_type: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    correlation_id: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="completed", index=True, nullable=False)
    steps_trace: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class ErpSyncQueueItem(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Reliable ERP sync queue with retry, conflict detection, and dead-letter handling."""

    __tablename__ = "erp_sync_queue"

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False
    )
    provider: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    entity_type: Mapped[str] = mapped_column(String(48), index=True, nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    mapping_payload: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    external_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="queued", index=True, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    conflict_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    next_retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class BackgroundJobRun(Base, UUIDPrimaryKeyMixin):
    """Observability log for scheduled and on-demand enterprise background jobs."""

    __tablename__ = "background_job_runs"

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False
    )
    job_name: Mapped[str] = mapped_column(String(96), index=True, nullable=False)
    job_type: Mapped[str] = mapped_column(String(48), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="completed", nullable=False)
    records_processed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
