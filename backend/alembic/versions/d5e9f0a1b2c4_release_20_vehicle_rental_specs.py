"""release_20_vehicle_rental_specs

Revision ID: d5e9f0a1b2c4
Revises: c4d9e8f1a2b3
Create Date: 2026-12-06 23:35:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "d5e9f0a1b2c4"
down_revision: str | Sequence[str] | None = "c4d9e8f1a2b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("fleet_vehicles", sa.Column("seats", sa.Integer(), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("transmission", sa.String(length=24), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("fuel_type", sa.String(length=24), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("colour", sa.String(length=32), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("features", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("mileage_limit_km_per_day", sa.Integer(), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("weekly_rate_aed", sa.Numeric(precision=10, scale=2), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("deposit_aed", sa.Numeric(precision=10, scale=2), nullable=True))
    op.add_column("fleet_vehicles", sa.Column("image_url", sa.String(length=255), nullable=True))


def downgrade() -> None:
    op.drop_column("fleet_vehicles", "image_url")
    op.drop_column("fleet_vehicles", "deposit_aed")
    op.drop_column("fleet_vehicles", "weekly_rate_aed")
    op.drop_column("fleet_vehicles", "mileage_limit_km_per_day")
    op.drop_column("fleet_vehicles", "features")
    op.drop_column("fleet_vehicles", "colour")
    op.drop_column("fleet_vehicles", "fuel_type")
    op.drop_column("fleet_vehicles", "transmission")
    op.drop_column("fleet_vehicles", "seats")
