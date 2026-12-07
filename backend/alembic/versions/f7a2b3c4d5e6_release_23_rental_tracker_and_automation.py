"""release_23_rental_tracker_and_automation

Revision ID: f7a2b3c4d5e6
Revises: e6f1a2b3c4d5
Create Date: 2026-12-07 11:50:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f7a2b3c4d5e6"
down_revision: str | Sequence[str] | None = "e6f1a2b3c4d5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("rental_contracts", sa.Column("renter_phone", sa.String(length=32), nullable=True))
    op.add_column("rental_contracts", sa.Column("pickup_datetime", sa.DateTime(timezone=True), nullable=True))
    op.add_column("rental_contracts", sa.Column("due_return_datetime", sa.DateTime(timezone=True), nullable=True))
    op.add_column("rental_contracts", sa.Column("actual_returned_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "rental_contracts",
        sa.Column("extension_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
    )
    op.add_column(
        "rental_contracts",
        sa.Column("tracker_notes", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
    )
    op.add_column(
        "rental_contracts",
        sa.Column(
            "portal_customer_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("portal_customers.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "rental_contracts",
        sa.Column("estimated_late_fee_aed", sa.Numeric(10, 2), server_default=sa.text("0.00"), nullable=False),
    )
    op.create_index("ix_rental_contracts_portal_customer_id", "rental_contracts", ["portal_customer_id"])

    op.create_table(
        "overdue_alert_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("companies.id", ondelete="CASCADE"), nullable=False),
        sa.Column("branch_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("contract_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("rental_contracts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("stage", sa.String(length=32), nullable=False),
        sa.Column("estimated_late_fee_aed", sa.Numeric(10, 2), server_default=sa.text("0.00"), nullable=False),
        sa.Column("message_en", sa.Text(), nullable=False),
        sa.Column("message_ar", sa.Text(), nullable=False),
        sa.Column("notified_admin_user_ids", postgresql.JSONB(astext_type=sa.Text()), server_default=sa.text("'[]'::jsonb"), nullable=False),
        sa.Column("portal_customer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("portal_customers.id", ondelete="SET NULL"), nullable=True),
        sa.Column("approval_request_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("contract_id", "stage", name="uq_overdue_alert_contract_stage"),
    )
    op.create_index("ix_overdue_alert_events_company_id", "overdue_alert_events", ["company_id"])
    op.create_index("ix_overdue_alert_events_branch_id", "overdue_alert_events", ["branch_id"])
    op.create_index("ix_overdue_alert_events_contract_id", "overdue_alert_events", ["contract_id"])
    op.create_index("ix_overdue_alert_events_stage", "overdue_alert_events", ["stage"])
    op.create_index("ix_overdue_alert_events_portal_customer_id", "overdue_alert_events", ["portal_customer_id"])

    op.create_table(
        "user_notification_reads",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("notification_key", sa.String(length=128), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "notification_key", name="uq_user_notif_read_key"),
    )
    op.create_index("ix_user_notification_reads_user_id", "user_notification_reads", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_user_notification_reads_user_id", table_name="user_notification_reads")
    op.drop_table("user_notification_reads")
    op.drop_index("ix_overdue_alert_events_portal_customer_id", table_name="overdue_alert_events")
    op.drop_index("ix_overdue_alert_events_stage", table_name="overdue_alert_events")
    op.drop_index("ix_overdue_alert_events_contract_id", table_name="overdue_alert_events")
    op.drop_index("ix_overdue_alert_events_branch_id", table_name="overdue_alert_events")
    op.drop_index("ix_overdue_alert_events_company_id", table_name="overdue_alert_events")
    op.drop_table("overdue_alert_events")
    op.drop_index("ix_rental_contracts_portal_customer_id", table_name="rental_contracts")
    op.drop_column("rental_contracts", "estimated_late_fee_aed")
    op.drop_column("rental_contracts", "portal_customer_id")
    op.drop_column("rental_contracts", "tracker_notes")
    op.drop_column("rental_contracts", "extension_count")
    op.drop_column("rental_contracts", "actual_returned_at")
    op.drop_column("rental_contracts", "due_return_datetime")
    op.drop_column("rental_contracts", "pickup_datetime")
    op.drop_column("rental_contracts", "renter_phone")
