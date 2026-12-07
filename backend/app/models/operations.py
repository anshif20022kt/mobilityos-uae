from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    Boolean,
    Date,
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


class CrmCustomer(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "crm_customers"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    customer_type: Mapped[str] = mapped_column(String(24), default="corporate", nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    trade_license_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    trn: Mapped[str | None] = mapped_column(String(32), nullable=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    phone: Mapped[str] = mapped_column(String(32), nullable=False)
    emirate: Mapped[str] = mapped_column(String(40), nullable=False)
    segment: Mapped[str] = mapped_column(String(64), default="Corporate Fleet", nullable=False)
    credit_limit_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("50000.00"), nullable=False)
    lifetime_value_aed: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    churn_risk_score: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("15.00"), nullable=False)
    odoo_partner_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)


class CrmOpportunity(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "crm_opportunities"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    customer_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("crm_customers.id", ondelete="CASCADE"), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    stage: Mapped[str] = mapped_column(String(32), default="lead", index=True, nullable=False)
    estimated_value_aed: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    probability_pct: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    assigned_user_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    next_follow_up_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    quotation_ref: Mapped[str | None] = mapped_column(String(64), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class CrmInteraction(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "crm_interactions"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    customer_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("crm_customers.id", ondelete="CASCADE"), index=True, nullable=False)
    opportunity_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("crm_opportunities.id", ondelete="SET NULL"), nullable=True)
    channel: Mapped[str] = mapped_column(String(32), default="call", nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    created_by_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class FleetVehicle(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "fleet_vehicles"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    vin: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    plate_number: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    make: Mapped[str] = mapped_column(String(64), nullable=False)
    model: Mapped[str] = mapped_column(String(64), nullable=False)
    year: Mapped[int] = mapped_column(Integer, nullable=False)
    category: Mapped[str] = mapped_column(String(48), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="available", index=True, nullable=False)
    daily_rate_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    monthly_rate_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    purchase_cost_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("120000.00"), nullable=False)
    odometer_km: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    insurance_expiry: Mapped[date] = mapped_column(Date, nullable=False)
    mulkiya_expiry: Mapped[date] = mapped_column(Date, nullable=False)
    salik_tag: Mapped[str | None] = mapped_column(String(32), nullable=True)
    fuel_expense_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    maintenance_expense_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    telemetry_lat: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    telemetry_lng: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    telemetry_speed_kmh: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    telemetry_is_simulated: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    seats: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transmission: Mapped[str | None] = mapped_column(String(24), nullable=True)
    fuel_type: Mapped[str | None] = mapped_column(String(24), nullable=True)
    colour: Mapped[str | None] = mapped_column(String(32), nullable=True)
    features: Mapped[list[str] | None] = mapped_column(JSONB, nullable=True)
    mileage_limit_km_per_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    weekly_rate_aed: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    deposit_aed: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(255), nullable=True)


class FleetIncident(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "fleet_incidents"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    vehicle_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("fleet_vehicles.id", ondelete="CASCADE"), index=True, nullable=False)
    incident_type: Mapped[str] = mapped_column(String(32), nullable=False)
    amount_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    incident_date: Mapped[date] = mapped_column(Date, nullable=False)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="open", nullable=False)


class RentalContract(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "rental_contracts"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    contract_number: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    customer_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("crm_customers.id", ondelete="RESTRICT"), index=True, nullable=False)
    vehicle_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("fleet_vehicles.id", ondelete="RESTRICT"), index=True, nullable=False)
    driver_name: Mapped[str] = mapped_column(String(160), nullable=False)
    driver_license_no: Mapped[str] = mapped_column(String(64), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    daily_rate_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    deposit_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), default=Decimal("2000.00"), nullable=False)
    subtotal_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    vat_amount_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    total_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    paid_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", index=True, nullable=False)
    handover_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    return_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    renter_phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    pickup_datetime: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    due_return_datetime: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    actual_returned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    extension_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tracker_notes: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    portal_customer_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("portal_customers.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    estimated_late_fee_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), default=Decimal("0.00"), nullable=False)


class OverdueAlertEvent(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "overdue_alert_events"
    __table_args__ = (UniqueConstraint("contract_id", "stage", name="uq_overdue_alert_contract_stage"),)

    company_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False
    )
    branch_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    contract_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("rental_contracts.id", ondelete="CASCADE"), index=True, nullable=False
    )
    stage: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    estimated_late_fee_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), default=Decimal("0.00"), nullable=False)
    message_en: Mapped[str] = mapped_column(Text, nullable=False)
    message_ar: Mapped[str] = mapped_column(Text, nullable=False)
    notified_admin_user_ids: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    portal_customer_id: Mapped[UUID | None] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("portal_customers.id", ondelete="SET NULL"), index=True, nullable=True
    )
    approval_request_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), nullable=True)


class UserNotificationRead(Base, UUIDPrimaryKeyMixin):
    __tablename__ = "user_notification_reads"
    __table_args__ = (UniqueConstraint("user_id", "notification_key", name="uq_user_notif_read_key"),)

    user_id: Mapped[UUID] = mapped_column(
        PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    notification_key: Mapped[str] = mapped_column(String(128), nullable=False)
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ProcurementSupplier(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "procurement_suppliers"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    trade_license_no: Mapped[str] = mapped_column(String(64), nullable=False)
    trn: Mapped[str | None] = mapped_column(String(32), nullable=True)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    phone: Mapped[str] = mapped_column(String(32), nullable=False)
    emirate: Mapped[str] = mapped_column(String(40), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    sla_score: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("90.00"), nullable=False)
    risk_score: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("18.00"), nullable=False)
    onboarding_status: Mapped[str] = mapped_column(String(24), default="verified", nullable=False)
    odoo_vendor_id: Mapped[str | None] = mapped_column(String(64), nullable=True)


class ProcurementPart(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "procurement_parts"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    sku: Mapped[str] = mapped_column(String(48), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    unit_cost_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)
    stock_qty: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reorder_level: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    supplier_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("procurement_suppliers.id", ondelete="SET NULL"), nullable=True)


class ProcurementPurchaseOrder(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "procurement_purchase_orders"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    po_number: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    supplier_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("procurement_suppliers.id", ondelete="RESTRICT"), index=True, nullable=False)
    rfq_ref: Mapped[str | None] = mapped_column(String(48), nullable=True)
    requisition_notes: Mapped[str] = mapped_column(Text, nullable=False)
    subtotal_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    vat_amount_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    total_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending_approval", index=True, nullable=False)
    approved_by_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    grn_received: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    three_way_matched: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class WorkshopJobCard(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "workshop_job_cards"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    job_number: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    vehicle_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("fleet_vehicles.id", ondelete="RESTRICT"), index=True, nullable=True)
    customer_vehicle_label: Mapped[str | None] = mapped_column(String(160), nullable=True)
    technician_name: Mapped[str] = mapped_column(String(120), nullable=False)
    appointment_date: Mapped[date] = mapped_column(Date, nullable=False)
    issue_description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="scheduled", index=True, nullable=False)
    labor_hours: Mapped[Decimal] = mapped_column(Numeric(6, 2), default=Decimal("2.00"), nullable=False)
    labor_cost_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), default=Decimal("350.00"), nullable=False)
    parts_cost_aed: Mapped[Decimal] = mapped_column(Numeric(10, 2), default=Decimal("0.00"), nullable=False)
    total_cost_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("350.00"), nullable=False)
    warranty_claim: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    qa_passed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class FinanceInvoice(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "finance_invoices"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    invoice_number: Mapped[str] = mapped_column(String(48), unique=True, index=True, nullable=False)
    invoice_type: Mapped[str] = mapped_column(String(32), default="customer_invoice", index=True, nullable=False)
    customer_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("crm_customers.id", ondelete="SET NULL"), nullable=True)
    supplier_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("procurement_suppliers.id", ondelete="SET NULL"), nullable=True)
    contract_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("rental_contracts.id", ondelete="SET NULL"), nullable=True)
    purchase_order_id: Mapped[UUID | None] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("procurement_purchase_orders.id", ondelete="SET NULL"), nullable=True)
    issue_date: Mapped[date] = mapped_column(Date, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False)
    subtotal_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    vat_rate: Mapped[Decimal] = mapped_column(Numeric(5, 2), default=Decimal("5.00"), nullable=False)
    vat_amount_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    total_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    paid_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0.00"), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="issued", index=True, nullable=False)
    odoo_move_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    sync_status: Mapped[str] = mapped_column(String(32), default="local_pending_odoo", nullable=False)
    bank_reconciled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class FinancePayment(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "finance_payments"

    company_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("companies.id", ondelete="CASCADE"), index=True, nullable=False)
    branch_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), index=True, nullable=False)
    invoice_id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), ForeignKey("finance_invoices.id", ondelete="CASCADE"), index=True, nullable=False)
    payment_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount_aed: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    method: Mapped[str] = mapped_column(String(32), default="bank_transfer", nullable=False)
    reference_no: Mapped[str] = mapped_column(String(64), nullable=False)
    reconciled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
