from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class PortalCustomer(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "portal_customers"

    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), nullable=False
    )
    last_login_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), nullable=False
    )


class ServiceCatalogueItem(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "service_catalogue"

    code: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    name_en: Mapped[str] = mapped_column(String(140), nullable=False)
    name_ar: Mapped[str] = mapped_column(String(140), nullable=False)
    category: Mapped[str] = mapped_column(String(48), default="maintenance", nullable=False)
    description_en: Mapped[str] = mapped_column(Text, nullable=False)
    description_ar: Mapped[str] = mapped_column(Text, nullable=False)
    indicative_price_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class PortalEnquiry(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "portal_enquiries"

    reference_code: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    customer_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("portal_customers.id", ondelete="CASCADE"), index=True, nullable=False
    )
    enquiry_type: Mapped[str] = mapped_column(String(24), index=True, nullable=False)  # rental | service | general
    status: Mapped[str] = mapped_column(
        String(32), default="submitted", index=True, nullable=False
    )  # submitted | under_review | approved | declined | completed

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False
    )
    branch_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    vehicle_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("fleet_vehicles.id", ondelete="SET NULL"), index=True, nullable=True
    )

    # Rental fields
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    add_ons: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)
    quote_snapshot: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    # Service fields
    service_type: Mapped[str | None] = mapped_column(String(80), nullable=True)
    vehicle_make: Mapped[str | None] = mapped_column(String(64), nullable=True)
    vehicle_model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    vehicle_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    vehicle_plate: Mapped[str | None] = mapped_column(String(32), nullable=True)
    preferred_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    # Shared messaging & decision metadata
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    admin_reply: Mapped[str | None] = mapped_column(Text, nullable=True)
    decline_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    decided_by_user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_contract_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("rental_contracts.id", ondelete="SET NULL"), nullable=True
    )
    created_job_card_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("workshop_job_cards.id", ondelete="SET NULL"), nullable=True
    )
    submitted_ip: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    is_unread_admin: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_unread_customer: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class PortalEnquiryEvent(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "portal_enquiry_events"

    enquiry_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("portal_enquiries.id", ondelete="CASCADE"), index=True, nullable=False
    )
    actor_type: Mapped[str] = mapped_column(String(24), nullable=False)  # customer | admin | system
    actor_label: Mapped[str] = mapped_column(String(120), nullable=False)
    event_type: Mapped[str] = mapped_column(String(48), nullable=False)
    status_from: Mapped[str | None] = mapped_column(String(32), nullable=True)
    status_to: Mapped[str | None] = mapped_column(String(32), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), nullable=False
    )


class PortalChatMessage(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "portal_chat_messages"

    customer_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("portal_customers.id", ondelete="CASCADE"), index=True, nullable=False
    )
    session_id: Mapped[str] = mapped_column(String(64), default="default", index=True, nullable=False)
    role: Mapped[str] = mapped_column(String(24), nullable=False)  # user | assistant
    language: Mapped[str] = mapped_column(String(8), default="en", nullable=False)
    intent: Mapped[str | None] = mapped_column(String(64), nullable=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_actions: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    car_cards: Mapped[list | None] = mapped_column(JSONB, nullable=True)
    confidence_score: Mapped[float | None] = mapped_column(Numeric(4, 3), nullable=True)
    extracted_entities: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), nullable=False
    )


class AssistantSynonymAlias(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "assistant_synonym_aliases"

    alias_phrase: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    target_type: Mapped[str] = mapped_column(String(24), nullable=False)  # model | category | intent | emirate
    target_value: Mapped[str] = mapped_column(String(80), nullable=False)
    language: Mapped[str] = mapped_column(String(12), default="auto", nullable=False)
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class PortalGarageVehicle(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "portal_garage"

    customer_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("portal_customers.id", ondelete="CASCADE"), index=True, nullable=False
    )
    make: Mapped[str] = mapped_column(String(64), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    plate_number: Mapped[str] = mapped_column(String(32), nullable=False)
    mulkiya_expiry: Mapped[date] = mapped_column(Date, nullable=False)
    insurance_expiry: Mapped[date] = mapped_column(Date, nullable=False)
    odometer_km: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
