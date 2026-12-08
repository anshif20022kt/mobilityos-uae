"""release_25_assistant_aliases

Revision ID: g8b3c4d5e6f7
Revises: f7a2b3c4d5e6
Create Date: 2026-12-08 15:52:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "g8b3c4d5e6f7"
down_revision: str | Sequence[str] | None = "f7a2b3c4d5e6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "portal_chat_messages",
        sa.Column("car_cards", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.add_column(
        "portal_chat_messages",
        sa.Column("confidence_score", sa.Numeric(4, 3), nullable=True),
    )
    op.add_column(
        "portal_chat_messages",
        sa.Column("extracted_entities", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.create_table(
        "assistant_synonym_aliases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("alias_phrase", sa.String(length=120), nullable=False),
        sa.Column("target_type", sa.String(length=24), nullable=False),
        sa.Column("target_value", sa.String(length=80), nullable=False),
        sa.Column("language", sa.String(length=12), server_default=sa.text("'auto'"), nullable=False),
        sa.Column(
            "created_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        op.f("ix_assistant_synonym_aliases_alias_phrase"),
        "assistant_synonym_aliases",
        ["alias_phrase"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_assistant_synonym_aliases_alias_phrase"), table_name="assistant_synonym_aliases")
    op.drop_table("assistant_synonym_aliases")
    op.drop_column("portal_chat_messages", "extracted_entities")
    op.drop_column("portal_chat_messages", "confidence_score")
    op.drop_column("portal_chat_messages", "car_cards")
