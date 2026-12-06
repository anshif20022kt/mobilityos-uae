"""release_22_customer_portal

Revision ID: e6f1a2b3c4d5
Revises: d5e9f0a1b2c4
Create Date: 2026-12-07 01:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e6f1a2b3c4d5"
down_revision: str | Sequence[str] | None = "d5e9f0a1b2c4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "portal_customers",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_portal_customers_email", "portal_customers", ["email"], unique=True)

    op.create_table(
        "service_catalogue",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("code", sa.String(length=48), nullable=False),
        sa.Column("name_en", sa.String(length=140), nullable=False),
        sa.Column("name_ar", sa.String(length=140), nullable=False),
        sa.Column("category", sa.String(length=48), nullable=False),
        sa.Column("description_en", sa.Text(), nullable=False),
        sa.Column("description_ar", sa.Text(), nullable=False),
        sa.Column("indicative_price_aed", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_service_catalogue_code", "service_catalogue", ["code"], unique=True)

    op.create_table(
        "portal_enquiries",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("reference_code", sa.String(length=48), nullable=False),
        sa.Column(
            "customer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("portal_customers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("enquiry_type", sa.String(length=24), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column(
            "company_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("companies.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "branch_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("branches.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "vehicle_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("fleet_vehicles.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("start_date", sa.Date(), nullable=True),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("add_ons", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("quote_snapshot", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("service_type", sa.String(length=80), nullable=True),
        sa.Column("vehicle_make", sa.String(length=64), nullable=True),
        sa.Column("vehicle_model", sa.String(length=80), nullable=True),
        sa.Column("vehicle_year", sa.Integer(), nullable=True),
        sa.Column("vehicle_plate", sa.String(length=32), nullable=True),
        sa.Column("preferred_date", sa.Date(), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("admin_reply", sa.Text(), nullable=True),
        sa.Column("decline_reason", sa.Text(), nullable=True),
        sa.Column(
            "decided_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_contract_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("rental_contracts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_job_card_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("workshop_job_cards.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("submitted_ip", sa.String(length=64), nullable=True),
        sa.Column("is_unread_admin", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("is_unread_customer", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_portal_enquiries_reference_code", "portal_enquiries", ["reference_code"], unique=True)
    op.create_index("ix_portal_enquiries_customer_id", "portal_enquiries", ["customer_id"])
    op.create_index("ix_portal_enquiries_company_id", "portal_enquiries", ["company_id"])
    op.create_index("ix_portal_enquiries_branch_id", "portal_enquiries", ["branch_id"])
    op.create_index("ix_portal_enquiries_status", "portal_enquiries", ["status"])

    op.create_table(
        "portal_enquiry_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "enquiry_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("portal_enquiries.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("actor_type", sa.String(length=24), nullable=False),
        sa.Column("actor_label", sa.String(length=120), nullable=False),
        sa.Column("event_type", sa.String(length=48), nullable=False),
        sa.Column("status_from", sa.String(length=32), nullable=True),
        sa.Column("status_to", sa.String(length=32), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_portal_enquiry_events_enquiry_id", "portal_enquiry_events", ["enquiry_id"])

    op.create_table(
        "portal_chat_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "customer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("portal_customers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("session_id", sa.String(length=64), nullable=False),
        sa.Column("role", sa.String(length=24), nullable=False),
        sa.Column("language", sa.String(length=8), nullable=False),
        sa.Column("intent", sa.String(length=64), nullable=True),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("suggested_actions", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_portal_chat_messages_customer_id", "portal_chat_messages", ["customer_id"])
    op.create_index("ix_portal_chat_messages_session_id", "portal_chat_messages", ["session_id"])

    op.create_table(
        "portal_garage",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "customer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("portal_customers.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("make", sa.String(length=64), nullable=False),
        sa.Column("model", sa.String(length=80), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("plate_number", sa.String(length=32), nullable=False),
        sa.Column("mulkiya_expiry", sa.Date(), nullable=False),
        sa.Column("insurance_expiry", sa.Date(), nullable=False),
        sa.Column("odometer_km", sa.Integer(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_portal_garage_customer_id", "portal_garage", ["customer_id"])

    # Additive nullable updates on workshop_job_cards for customer-owned service approvals
    op.alter_column(
        "workshop_job_cards",
        "vehicle_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=True,
    )
    op.add_column(
        "workshop_job_cards",
        sa.Column("customer_vehicle_label", sa.String(length=160), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("workshop_job_cards", "customer_vehicle_label")
    op.alter_column(
        "workshop_job_cards",
        "vehicle_id",
        existing_type=postgresql.UUID(as_uuid=True),
        nullable=False,
    )
    op.drop_index("ix_portal_garage_customer_id", table_name="portal_garage")
    op.drop_table("portal_garage")
    op.drop_index("ix_portal_chat_messages_session_id", table_name="portal_chat_messages")
    op.drop_index("ix_portal_chat_messages_customer_id", table_name="portal_chat_messages")
    op.drop_table("portal_chat_messages")
    op.drop_index("ix_portal_enquiry_events_enquiry_id", table_name="portal_enquiry_events")
    op.drop_table("portal_enquiry_events")
    op.drop_index("ix_portal_enquiries_status", table_name="portal_enquiries")
    op.drop_index("ix_portal_enquiries_branch_id", table_name="portal_enquiries")
    op.drop_index("ix_portal_enquiries_company_id", table_name="portal_enquiries")
    op.drop_index("ix_portal_enquiries_customer_id", table_name="portal_enquiries")
    op.drop_index("ix_portal_enquiries_reference_code", table_name="portal_enquiries")
    op.drop_table("portal_enquiries")
    op.drop_index("ix_service_catalogue_code", table_name="service_catalogue")
    op.drop_table("service_catalogue")
    op.drop_index("ix_portal_customers_email", table_name="portal_customers")
    op.drop_table("portal_customers")
