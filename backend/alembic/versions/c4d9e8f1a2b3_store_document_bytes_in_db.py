"""store_document_bytes_in_db

Revision ID: c4d9e8f1a2b3
Revises: b828d44c43b3
Create Date: 2026-12-02 22:25:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c4d9e8f1a2b3"
down_revision: str | Sequence[str] | None = "b828d44c43b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("documents", sa.Column("file_content", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    op.drop_column("documents", "file_content")
