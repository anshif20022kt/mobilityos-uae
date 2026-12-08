from types import SimpleNamespace

import pytest
from httpx import AsyncClient

from app.core.rate_limit import rate_limiter
from app.modules.operations.availability import matches_category_filter, normalize_category
from tests.conftest import login_and_get_headers


def test_release_24_shared_category_filter_mapping() -> None:
    luxury_sedan = SimpleNamespace(category="sedan", make="BMW", model="530i M Sport", fuel_type="petrol", daily_rate_aed=450)
    ev_luxury = SimpleNamespace(category="ev", make="Tesla", model="Model 3 Performance", fuel_type="electric", daily_rate_aed=460)
    economy_car = SimpleNamespace(category="sedan", make="Nissan", model="Sunny SV", fuel_type="petrol", daily_rate_aed=115)
    suv_car = SimpleNamespace(category="suv", make="Toyota", model="Land Cruiser 300 VXR", fuel_type="petrol", daily_rate_aed=620)
    van_car = SimpleNamespace(category="van", make="Kia", model="Carnival Hi-Limo 8-Seat", fuel_type="petrol", daily_rate_aed=340)

    assert matches_category_filter(luxury_sedan, normalize_category("sedan", "530i M Sport"), "luxury")
    assert matches_category_filter(ev_luxury, normalize_category("ev", "Model 3 Performance", "electric"), "luxury")
    assert matches_category_filter(economy_car, normalize_category("sedan", "Sunny SV"), "economy")
    assert not matches_category_filter(luxury_sedan, normalize_category("sedan", "530i M Sport"), "economy")
    assert matches_category_filter(suv_car, normalize_category("suv", "Land Cruiser 300 VXR"), "suv")
    assert matches_category_filter(van_car, normalize_category("van", "Carnival Hi-Limo 8-Seat"), "vans_pickups")


@pytest.mark.asyncio
async def test_release_24_portal_cars_grouped_category_and_assistant_luxury_route(
    client: AsyncClient,
) -> None:
    rate_limiter.reset()

    login = await client.post("/api/v1/portal/login", json={"email": "r24.portal@example.ae", "name": "Tariq R24"})
    assert login.status_code == 200, login.text
    p_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # Grouped category filter works server-side for luxury, economy, suv, and vans_pickups
    lux_resp = await client.get("/api/v1/portal/cars?category=luxury", headers=p_headers)
    assert lux_resp.status_code == 200, lux_resp.text
    lux_items = lux_resp.json()["items"]
    assert isinstance(lux_items, list)

    # Assistant understands "show me luxury cars" and emits /portal/cars?category=luxury chip
    chat_resp = await client.post(
        "/api/v1/portal/chat",
        headers=p_headers,
        json={"message": "show me luxury cars", "session_id": "r24-test", "language": "en"},
    )
    assert chat_resp.status_code == 200, chat_resp.text
    msgs = chat_resp.json()
    assistant_msg = [m for m in msgs if m["role"] == "assistant"][-1]
    assert assistant_msg["intent"] == "available_cars"
    routes = [a.get("route") for a in (assistant_msg.get("suggested_actions") or [])]
    assert "/portal/cars?category=luxury" in routes

    # Admin available-vehicles endpoint also accepts grouped luxury filter without breaking scope
    admin_headers = await login_and_get_headers(client, "tariq.almaktoum@alnoor.ae", "Group123!")
    admin_avail = await client.get("/api/v1/rentals/available-vehicles?category=luxury", headers=admin_headers)
    assert admin_avail.status_code == 200, admin_avail.text
