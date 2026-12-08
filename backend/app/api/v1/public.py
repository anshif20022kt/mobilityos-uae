from datetime import date, timedelta
from decimal import Decimal

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import asc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.demo_policy import get_demo_policy
from app.db.session import get_db
from app.models.operations import FleetVehicle, RentalContract, WorkshopJobCard
from app.models.organization import Branch, Company
from app.models.portal import ServiceCatalogueItem
from app.modules.operations.availability import (
    derive_vehicle_specs,
    evaluate_vehicle_availability,
    group_by_vehicle_id,
)
from app.modules.portal.security import slugify_model_name

router = APIRouter(prefix="/public", tags=["Public"])


@router.get("/config", summary="Public deployment feature flags & metadata (unauthenticated, cacheable)")
async def get_public_config() -> JSONResponse:
    settings = get_settings()
    return JSONResponse(
        content={
            "version": settings.APP_VERSION,
            "demo_mode": bool(settings.DEMO_MODE),
            "environment": settings.APP_ENV,
            "whatsapp_number": settings.PORTAL_WHATSAPP_NUMBER,
            "features": {
                "customer_portal": bool(settings.CUSTOMER_PORTAL_ENABLED),
            },
        },
        headers={"Cache-Control": "public, max-age=60"},
    )


@router.get("/policy", summary="Illustrative UAE DEMO rental & service policies (non-legal)")
async def get_public_policy() -> JSONResponse:
    return JSONResponse(
        content=get_demo_policy(),
        headers={"Cache-Control": "public, max-age=300"},
    )


@router.get("/cars", summary="Public portal-safe car catalog (no VIN, odometer, or cost fields)")
async def get_public_cars(db: AsyncSession = Depends(get_db)) -> JSONResponse:
    vehicles = (await db.scalars(select(FleetVehicle))).all()
    branches = {b.id: b for b in (await db.scalars(select(Branch))).all()}
    companies = {c.id: c for c in (await db.scalars(select(Company))).all()}
    contracts_by_veh = group_by_vehicle_id((await db.scalars(select(RentalContract))).all())
    jobs_by_veh = group_by_vehicle_id((await db.scalars(select(WorkshopJobCard))).all())

    today = date.today()
    tomorrow = today + timedelta(days=1)
    items = []
    for veh in vehicles:
        br = branches.get(veh.branch_id)
        comp = companies.get(veh.company_id)
        if br is None or comp is None:
            continue
        specs = derive_vehicle_specs(veh)
        avail_state, reason, next_avail, _ = evaluate_vehicle_availability(
            veh,
            contracts=contracts_by_veh.get(veh.id, []),
            workshop_jobs=jobs_by_veh.get(veh.id, []),
            check_start=today,
            check_end=tomorrow,
        )
        items.append(
            {
                "id": str(veh.id),
                "slug": slugify_model_name(veh.model),
                "plate_number": veh.plate_number,
                "make": veh.make,
                "model": veh.model,
                "year": veh.year,
                "category": veh.category,
                "canonical_category": specs["canonical_category"],
                "daily_rate_aed": float(veh.daily_rate_aed),
                "weekly_rate_aed": float(specs["weekly_rate_aed"]),
                "monthly_rate_aed": float(specs["monthly_rate_aed"]),
                "deposit_aed": float(specs["deposit_aed"]),
                "seats": specs["seats"],
                "transmission": specs["transmission"],
                "fuel_type": specs["fuel_type"],
                "colour": specs["colour"],
                "features": specs["features"],
                "mileage_limit_km_per_day": specs["mileage_limit_km_per_day"],
                "branch_id": str(br.id),
                "branch_code": br.code,
                "branch_name": br.name,
                "branch_emirate": br.emirate,
                "company_id": str(comp.id),
                "company_code": comp.code,
                "availability_state": avail_state,
                "unavailable_reason": reason,
                "next_available_date": next_avail.isoformat() if next_avail else None,
            }
        )

    items.sort(key=lambda x: (0 if x["availability_state"] == "available" else 1, x["daily_rate_aed"], x["make"]))
    return JSONResponse(
        content={"items": items, "total": len(items), "currency": "AED", "vat_rate_pct": float(Decimal("5.00"))},
        headers={"Cache-Control": "public, max-age=60"},
    )


@router.get("/services", summary="Public service & maintenance catalogue")
async def get_public_services(db: AsyncSession = Depends(get_db)) -> JSONResponse:
    rows = (
        await db.scalars(
            select(ServiceCatalogueItem)
            .where(ServiceCatalogueItem.is_active.is_(True))
            .order_by(asc(ServiceCatalogueItem.sort_order))
        )
    ).all()
    items = [
        {
            "id": str(s.id),
            "code": s.code,
            "name_en": s.name_en,
            "name_ar": s.name_ar,
            "category": s.category,
            "description_en": s.description_en,
            "description_ar": s.description_ar,
            "indicative_price_aed": float(s.indicative_price_aed),
            "duration_minutes": s.duration_minutes,
        }
        for s in rows
    ]
    return JSONResponse(
        content={"items": items, "total": len(items), "currency": "AED"},
        headers={"Cache-Control": "public, max-age=60"},
    )
