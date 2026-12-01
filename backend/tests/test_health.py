from httpx import AsyncClient
import pytest


@pytest.mark.asyncio
async def test_health_live_and_ready(client: AsyncClient):
    live = await client.get("/api/v1/health/live")
    assert live.status_code == 200
    assert live.json()["status"] == "ok"
    assert "X-Request-ID" in live.headers

    ready = await client.get("/api/v1/health/ready")
    assert ready.status_code == 200
    assert ready.json()["database"] == "connected"
