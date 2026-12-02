from io import BytesIO
from types import SimpleNamespace

import pytest
from httpx import AsyncClient
from pydantic import ValidationError

from app.core.config import Settings, normalize_asyncpg_database_url
from app.core.rate_limit import rate_limiter
from tests.conftest import login_and_get_headers


def test_neon_database_url_conversion_and_cors_parsing():
    neon_url = (
        "postgresql://neondb_owner:secret123@ep-cool-rain-12345.aws.neon.tech/"
        "neondb?sslmode=require&channel_binding=require"
    )
    converted = normalize_asyncpg_database_url(neon_url)
    assert converted == (
        "postgresql+asyncpg://neondb_owner:secret123@ep-cool-rain-12345.aws.neon.tech/"
        "neondb?ssl=require"
    )

    legacy_url = "postgres://user:pass@db.example.com:5432/app?sslmode=verify-full"
    assert (
        normalize_asyncpg_database_url(legacy_url)
        == "postgresql+asyncpg://user:pass@db.example.com:5432/app?ssl=require"
    )

    cfg = Settings(
        _env_file=None,
        APP_ENV="development",
        DATABASE_URL=neon_url,
        CORS_ORIGINS="https://anshif20022kt.github.io/",
    )
    assert cfg.DATABASE_URL.startswith("postgresql+asyncpg://")
    assert "ssl=require" in cfg.DATABASE_URL
    assert "sslmode=" not in cfg.DATABASE_URL
    assert cfg.CORS_ORIGINS == ["https://anshif20022kt.github.io"]


def test_production_refuses_default_or_placeholder_secret_and_forces_debug_false():
    for bad_secret in (
        "dev-only-replace-with-secure-256-bit-secret-key-before-deploy",
        "placeholder-secret-value-at-least-32-chars",
        "change-me-super-secret-value-32-chars-min",
        "short",
    ):
        with pytest.raises(ValidationError):
            Settings(_env_file=None, APP_ENV="production", JWT_SECRET_KEY=bad_secret)

    prod_cfg = Settings(
        _env_file=None,
        APP_ENV="production",
        DEBUG=True,
        JWT_SECRET_KEY="xK9#vQ2!mN7@pL4$zR8^wT3&yB6*cD5+fH1=",
    )
    assert prod_cfg.DEBUG is False


@pytest.mark.asyncio
async def test_x_test_ratelimit_ignored_in_production_and_honored_in_dev(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")

    rate_limiter.reset()
    dev_headers = {**tariq, "X-RateLimit-Scope": "deploy-dev", "X-Test-RateLimit": "2"}
    assert (await client.get("/api/v1/companies", headers=dev_headers)).status_code == 200
    assert (await client.get("/api/v1/companies", headers=dev_headers)).status_code == 200
    assert (await client.get("/api/v1/companies", headers=dev_headers)).status_code == 429

    rate_limiter.reset()
    monkeypatch.setattr(
        "app.core.rate_limit.get_settings",
        lambda: SimpleNamespace(APP_ENV="production", DEMO_MODE=False),
    )
    prod_headers = {**tariq, "X-RateLimit-Scope": "deploy-prod", "X-Test-RateLimit": "1"}
    assert (await client.get("/api/v1/companies", headers=prod_headers)).status_code == 200
    r2 = await client.get("/api/v1/companies", headers=prod_headers)
    assert r2.status_code == 200
    assert r2.headers.get("X-RateLimit-Limit") == "240"
    rate_limiter.reset()


@pytest.mark.asyncio
async def test_demo_mode_limits_db_uploads_seeded_protection_and_login_rate_limit(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    tariq = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    khalid = await login_and_get_headers(client, "khalid.alnuaimi@alnoor.ae", "Dubai123!")

    demo_settings = SimpleNamespace(APP_ENV="production", DEMO_MODE=True, UPLOAD_DIR="/tmp/mobilityos_uploads")
    monkeypatch.setattr("app.modules.automation.router.get_settings", lambda: demo_settings)
    monkeypatch.setattr("app.core.demo_guard.get_settings", lambda: demo_settings)
    monkeypatch.setattr("app.core.rate_limit.get_settings", lambda: demo_settings)
    rate_limiter.reset()

    # 1. > 2 MB upload blocked in DEMO_MODE
    oversized = b"A" * (2 * 1024 * 1024 + 128)
    big_res = await client.post(
        "/api/v1/documents/upload",
        headers=khalid,
        data={"doc_type": "vendor_invoice", "title": "Oversized Demo PDF"},
        files={"file": ("oversized.txt", BytesIO(oversized), "text/plain")},
    )
    assert big_res.status_code == 400
    assert "2 MB" in big_res.json()["error"]["message"]

    # 2. Valid small upload persists binary bytes inside Postgres & downloads cleanly
    payload_bytes = b"Tax Invoice TRN 100234567890003 Total AED 4200.00"
    small_res = await client.post(
        "/api/v1/documents/upload",
        headers=khalid,
        data={"doc_type": "vendor_invoice", "title": "DB Persisted Invoice"},
        files={"file": ("db_inv.txt", BytesIO(payload_bytes), "text/plain")},
    )
    assert small_res.status_code == 201, small_res.text
    doc_id = small_res.json()["id"]
    dl_res = await client.get(f"/api/v1/documents/{doc_id}/download", headers=khalid)
    assert dl_res.status_code == 200
    assert dl_res.content == payload_bytes

    # 3. Blocking modification/deactivation of seeded users and companies in DEMO_MODE
    users = (await client.get("/api/v1/users", headers=tariq)).json()
    khalid_user = next(u for u in users if u["email"] == "khalid.alnuaimi@alnoor.ae")
    disable_res = await client.patch(
        f"/api/v1/users/{khalid_user['id']}",
        headers=tariq,
        json={"is_active": False},
    )
    assert disable_res.status_code == 403
    assert disable_res.json()["error"]["code"] == "DEMO_MODE_PROTECTED"

    companies = (await client.get("/api/v1/companies", headers=tariq)).json()
    anpm = next(c for c in companies if c["code"] == "ANPM")
    comp_disable = await client.patch(
        f"/api/v1/companies/{anpm['id']}",
        headers=tariq,
        json={"is_active": False},
    )
    assert comp_disable.status_code == 403

    # 4. Demo login rate limiter kicks in after 20 requests/min
    rate_limiter.reset()
    statuses = []
    for _ in range(21):
        resp = await client.post(
            "/api/v1/auth/login",
            json={"email": "khalid.alnuaimi@alnoor.ae", "password": "wrong-password"},
        )
        statuses.append(resp.status_code)
    assert statuses[-1] == 429
    rate_limiter.reset()
