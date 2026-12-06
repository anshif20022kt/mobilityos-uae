"""Fast startup check verifying whether base and/or demo seeds already exist in PostgreSQL.

Uses asyncpg directly (avoiding SQLAlchemy ORM + seed module imports) so cold-start
checks complete in milliseconds when database records are already populated.
"""

import asyncio
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import asyncpg


def _raw_pg_dsn() -> str:
    raw = os.getenv(
        "DATABASE_URL",
        "postgresql://mobilityos:change_me_local_dev_only@localhost:5432/mobilityos_uae",
    ).strip()
    if raw.startswith("postgresql+asyncpg://"):
        raw = "postgresql://" + raw[len("postgresql+asyncpg://") :]
    elif raw.startswith("postgres://"):
        raw = "postgresql://" + raw[len("postgres://") :]

    # Normalize ssl=require -> sslmode=require for raw asyncpg.connect DSN compatibility
    parts = urlsplit(raw)
    if parts.query:
        query = parts.query.replace("ssl=require", "sslmode=require")
        raw = urlunsplit((parts.scheme, parts.netloc, parts.path, query, parts.fragment))
    return raw


async def inspect_seed_state(require_demo: bool = False) -> tuple[bool, bool]:
    """Return (base_seeded, demo_seeded) by probing anchor records."""
    conn = await asyncpg.connect(_raw_pg_dsn())
    try:
        has_base = await conn.fetchval(
            "SELECT EXISTS(SELECT 1 FROM users WHERE email = 'tariq.almaktoum@alnoor.ae')"
        )
        has_demo = True
        if require_demo:
            has_demo = await conn.fetchval(
                "SELECT EXISTS(SELECT 1 FROM fleet_vehicles WHERE plate_number = 'DXB-E-90011')"
            )
        return bool(has_base), bool(has_demo)
    finally:
        await conn.close()


def write_markers(marker_path: Path, *, demo_done: bool) -> None:
    marker_path.parent.mkdir(parents=True, exist_ok=True)
    marker_path.write_text("seeded=true\n", encoding="utf-8")
    if demo_done:
        Path(f"{marker_path}.demo").write_text("demo_seeded=true\n", encoding="utf-8")


def main() -> int:
    if os.getenv("FORCE_SEED", "false").lower() == "true":
        return 10

    require_demo = os.getenv("SEED_DEMO", "false").lower() == "true"
    marker_path = Path(os.getenv("SEED_MARKER_FILE", "/tmp/.mobilityos_seed_marker"))

    if marker_path.is_file() and (not require_demo or Path(f"{marker_path}.demo").is_file()):
        return 0

    try:
        has_base, has_demo = asyncio.run(inspect_seed_state(require_demo=require_demo))
    except Exception:
        return 10

    if has_base and has_demo:
        write_markers(marker_path, demo_done=require_demo)
        return 0
    if has_base and not has_demo:
        return 11
    return 10


if __name__ == "__main__":
    sys.exit(main())
