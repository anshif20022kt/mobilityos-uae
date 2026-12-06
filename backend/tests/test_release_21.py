import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from httpx import AsyncClient
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.demo_guard import SEEDED_DEMO_EMAILS
from app.core.rate_limit import rate_limiter
from app.models.audit import AuditLog
from tests.conftest import TEST_DATABASE_URL


@pytest.mark.asyncio
async def test_release_21_public_config_endpoint(client: AsyncClient):
    resp = await client.get("/api/v1/public/config")
    assert resp.status_code == 200, resp.text
    assert "max-age=60" in resp.headers.get("cache-control", "")
    data = resp.json()
    assert data["version"] == "2.1.0"
    assert isinstance(data["demo_mode"], bool)
    assert data["features"] == {"customer_portal": False}


@pytest.mark.asyncio
async def test_release_21_demo_login_strict_demo_mode_five_accounts_and_audit(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
):
    rate_limiter.reset()

    # 1. Disabled when DEMO_MODE=False (even in test/development)
    off_settings = SimpleNamespace(
        DEMO_MODE=False,
        ACCESS_TOKEN_EXPIRE_MINUTES=30,
        APP_ENV="test",
    )
    monkeypatch.setattr("app.api.v1.auth.get_settings", lambda: off_settings)
    disabled_resp = await client.post(
        "/api/v1/auth/demo-login",
        json={"email": "tariq.almaktoum@alnoor.ae"},
    )
    assert disabled_resp.status_code == 403
    assert disabled_resp.json()["error"]["code"] == "DEMO_MODE_DISABLED"

    denied_log = await db_session.scalar(
        select(AuditLog)
        .where(AuditLog.action == "auth:demo_login_denied")
        .order_by(desc(AuditLog.created_at))
        .limit(1)
    )
    assert denied_log is not None
    assert denied_log.status == "denied"

    # 2. Enabled when DEMO_MODE=True, rejects non-demo emails
    on_settings = SimpleNamespace(
        DEMO_MODE=True,
        ACCESS_TOKEN_EXPIRE_MINUTES=30,
        APP_ENV="production",
    )
    monkeypatch.setattr("app.api.v1.auth.get_settings", lambda: on_settings)
    monkeypatch.setattr("app.core.rate_limit.get_settings", lambda: on_settings)

    bad_email_resp = await client.post(
        "/api/v1/auth/demo-login",
        json={"email": "attacker@external.example"},
    )
    assert bad_email_resp.status_code == 403
    assert bad_email_resp.json()["error"]["code"] == "DEMO_ACCOUNT_NOT_ALLOWED"

    failed_log = await db_session.scalar(
        select(AuditLog)
        .where(AuditLog.action == "auth:demo_login_failed")
        .order_by(desc(AuditLog.created_at))
        .limit(1)
    )
    assert failed_log is not None
    assert failed_log.status == "failed"

    # 3. All 5 seeded accounts authenticate, get valid JWT tokens, and record audit events
    for email in sorted(SEEDED_DEMO_EMAILS):
        ok_resp = await client.post("/api/v1/auth/demo-login", json={"email": email})
        assert ok_resp.status_code == 200, ok_resp.text
        tokens = ok_resp.json()
        assert tokens["access_token"] and tokens["refresh_token"]
        assert tokens["token_type"] == "bearer"

        me_resp = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {tokens['access_token']}"},
        )
        assert me_resp.status_code == 200
        assert me_resp.json()["email"] == email

    success_log = await db_session.scalar(
        select(AuditLog)
        .where(AuditLog.action == "auth:demo_login_success")
        .order_by(desc(AuditLog.created_at))
        .limit(1)
    )
    assert success_log is not None
    assert (success_log.after_state or {}).get("method") == "demo_login"
    rate_limiter.reset()


@pytest.mark.asyncio
async def test_release_21_demo_login_rate_limited(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
):
    rate_limiter.reset()
    demo_prod_settings = SimpleNamespace(
        DEMO_MODE=True,
        ACCESS_TOKEN_EXPIRE_MINUTES=30,
        APP_ENV="production",
    )
    monkeypatch.setattr("app.api.v1.auth.get_settings", lambda: demo_prod_settings)
    monkeypatch.setattr("app.core.rate_limit.get_settings", lambda: demo_prod_settings)

    for _ in range(20):
        resp = await client.post(
            "/api/v1/auth/demo-login",
            json={"email": "omar.alketbi@alnoor.ae"},
        )
        assert resp.status_code == 200, resp.text

    throttled = await client.post(
        "/api/v1/auth/demo-login",
        json={"email": "omar.alketbi@alnoor.ae"},
    )
    assert throttled.status_code == 429
    assert throttled.json()["error"]["code"] == "RATE_LIMIT_EXCEEDED"
    rate_limiter.reset()


def test_release_21_entrypoint_seed_skip_and_force_seed(tmp_path: Path):
    backend_dir = Path(__file__).resolve().parents[1]
    marker_file = tmp_path / ".seed_marker"
    alembic_log = tmp_path / "alembic_calls.log"
    shim_bin = tmp_path / "shim_bin"
    shim_bin.mkdir(parents=True, exist_ok=True)
    alembic_shim = shim_bin / "alembic"
    alembic_shim.write_text(
        f"#!/bin/sh\necho \"$@\" >> \"{alembic_log}\"\nexit 0\n",
        encoding="utf-8",
    )
    alembic_shim.chmod(0o755)

    venv_bin = str(backend_dir / ".venv" / "bin")
    py_bin = str(Path(sys.executable).parent)

    base_env = {
        **os.environ,
        "PATH": f"{shim_bin}:{venv_bin}:{py_bin}:{os.environ.get('PATH', '')}",
        "DATABASE_URL": TEST_DATABASE_URL,
        "SEED_MARKER_FILE": str(marker_file),
        "SEED_DEMO": "false",
        "FORCE_SEED": "false",
        "SKIP_SERVER": "true",
    }

    # First run without local file marker verifies DB seed via seed_check and skips seeding
    run1 = subprocess.run(
        ["sh", "./entrypoint.sh"],
        cwd=backend_dir,
        env=base_env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "seed_status=skipped_db_marker" in run1.stdout
    assert "seed_ms=0" in run1.stdout
    assert marker_file.is_file()

    # Second run skips immediately via local marker file
    run2 = subprocess.run(
        ["sh", "./entrypoint.sh"],
        cwd=backend_dir,
        env=base_env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "seed_status=skipped_marker" in run2.stdout
    assert "seed_ms=0" in run2.stdout

    # FORCE_SEED=true overrides marker skip logic
    run3 = subprocess.run(
        ["sh", "./entrypoint.sh"],
        cwd=backend_dir,
        env={**base_env, "FORCE_SEED": "true"},
        capture_output=True,
        text=True,
        check=True,
    )
    assert "seed_status=forced" in run3.stdout

    # alembic upgrade head always ran on every startup
    assert alembic_log.read_text(encoding="utf-8").splitlines() == [
        "upgrade head",
        "upgrade head",
        "upgrade head",
    ]
