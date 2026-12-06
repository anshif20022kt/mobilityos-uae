from datetime import date, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import AppError
from app.core.tenancy import TenantContext, deny_branch_access, require_permission
from app.db.session import get_db
from app.models.operations import FleetIncident, FleetVehicle
from app.models.organization import Branch
from app.modules.operations.helpers import apply_branch_scope, resolve_target_branch_id
from app.modules.operations.schemas import (
    FleetIncidentCreate,
    FleetIncidentRead,
    FleetTransferRequest,
    FleetVehicleCreate,
    FleetVehicleRead,
)
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/fleet", tags=["Fleet & Asset Management"])


@router.get("/summary", summary="Fleet utilization, expiry alerts & profitability summary")
async def fleet_summary(
    ctx: TenantContext = Depends(require_permission("fleet:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    vehicles = (await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))).all()
    incidents = (await db.scalars(apply_branch_scope(select(FleetIncident), FleetIncident, ctx))).all()
    total = len(vehicles)
    rented = sum(1 for v in vehicles if v.status == "rented")
    available = sum(1 for v in vehicles if v.status == "available")
    maintenance = sum(1 for v in vehicles if v.status == "maintenance")
    util = round((rented / total * 100.0), 1) if total else 0.0

    horizon_30d = date.today() + timedelta(days=30)
    expiring_docs = [
        {
            "vehicle_id": str(v.id),
            "plate_number": v.plate_number,
            "insurance_expiry": v.insurance_expiry.isoformat(),
            "mulkiya_expiry": v.mulkiya_expiry.isoformat(),
        }
        for v in vehicles
        if v.insurance_expiry <= horizon_30d or v.mulkiya_expiry <= horizon_30d
    ]

    total_fuel = sum(float(v.fuel_expense_aed) for v in vehicles)
    total_maint = sum(float(v.maintenance_expense_aed) for v in vehicles)
    total_incidents = sum(float(i.amount_aed) for i in incidents)

    return {
        "total_vehicles": total,
        "rented_vehicles": rented,
        "available_vehicles": available,
        "maintenance_vehicles": maintenance,
        "utilization_pct": util,
        "expiring_within_30d": expiring_docs,
        "fuel_expense_aed": round(total_fuel, 2),
        "maintenance_expense_aed": round(total_maint, 2),
        "salik_and_fines_aed": round(total_incidents, 2),
        "telematics_provider_mode": "simulated_uae_gps",
    }


@router.get("/vehicles", response_model=list[FleetVehicleRead])
async def list_vehicles(
    ctx: TenantContext = Depends(require_permission("fleet:read")),
    db: AsyncSession = Depends(get_db),
) -> list[FleetVehicleRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx).order_by(desc(FleetVehicle.created_at))
        )
    ).all()
    return [FleetVehicleRead.model_validate(r) for r in rows]


@router.post("/vehicles", response_model=FleetVehicleRead, status_code=status.HTTP_201_CREATED)
async def create_vehicle(
    payload: FleetVehicleCreate,
    ctx: TenantContext = Depends(require_permission("fleet:write")),
    db: AsyncSession = Depends(get_db),
) -> FleetVehicleRead:
    branch_id = await resolve_target_branch_id(ctx, db, payload.branch_id)
    existing_vin = await db.scalar(select(FleetVehicle).where(FleetVehicle.vin == payload.vin))
    if existing_vin:
        raise AppError(code="DUPLICATE_VIN", message=f"VIN {payload.vin} already exists.", status_code=409)

    from decimal import Decimal

    payload_data = payload.model_dump(exclude={"branch_id"})
    if payload_data.get("weekly_rate_aed") is None:
        payload_data["weekly_rate_aed"] = (payload.daily_rate_aed * Decimal("6")).quantize(Decimal("0.01"))
    if payload_data.get("monthly_rate_aed") is None:
        payload_data["monthly_rate_aed"] = (payload.daily_rate_aed * Decimal("22")).quantize(Decimal("0.01"))

    veh = FleetVehicle(
        company_id=ctx.company.id,
        branch_id=branch_id,
        telemetry_is_simulated=True,
        **payload_data,
    )
    db.add(veh)
    await db.flush()
    await record_audit_event(
        db,
        action="fleet:vehicle_registered",
        resource_type="fleet_vehicle",
        resource_id=veh.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=branch_id,
        after_state={"plate": veh.plate_number, "vin": veh.vin},
    )
    await db.commit()
    await db.refresh(veh)
    return FleetVehicleRead.model_validate(veh)


@router.post("/vehicles/{vehicle_id}/transfer", response_model=FleetVehicleRead)
async def transfer_vehicle(
    vehicle_id: UUID,
    payload: FleetTransferRequest,
    ctx: TenantContext = Depends(require_permission("fleet:write")),
    db: AsyncSession = Depends(get_db),
) -> FleetVehicleRead:
    veh = await db.scalar(
        apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == vehicle_id), FleetVehicle, ctx)
    )
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found in active scope.", status_code=404)

    target_branch = await db.scalar(
        select(Branch).where(
            Branch.id == payload.target_branch_id,
            Branch.company_id == ctx.company.id,
            Branch.is_active.is_(True),
        )
    )
    if target_branch is None:
        raise AppError(code="INVALID_TARGET_BRANCH", message="Target branch not found in active company.", status_code=400)
    if not ctx.scope_all_branches and target_branch.id not in ctx.allowed_branch_ids:
        await deny_branch_access(
            ctx,
            db,
            target_branch.id,
            message="Cannot transfer vehicle to unauthorized branch.",
            persist_branch_fk=True,
        )

    prev_branch = str(veh.branch_id)
    veh.branch_id = target_branch.id
    await record_audit_event(
        db,
        action="fleet:vehicle_transferred",
        resource_type="fleet_vehicle",
        resource_id=veh.id,
        actor_user_id=ctx.user.id,
        actor_email=ctx.user.email,
        company_id=ctx.company.id,
        branch_id=target_branch.id,
        before_state={"branch_id": prev_branch},
        after_state={"branch_id": str(target_branch.id), "notes": payload.notes},
    )
    await db.commit()
    await db.refresh(veh)
    return FleetVehicleRead.model_validate(veh)


@router.get("/incidents", response_model=list[FleetIncidentRead])
async def list_incidents(
    ctx: TenantContext = Depends(require_permission("fleet:read")),
    db: AsyncSession = Depends(get_db),
) -> list[FleetIncidentRead]:
    rows = (
        await db.scalars(
            apply_branch_scope(select(FleetIncident), FleetIncident, ctx).order_by(desc(FleetIncident.incident_date))
        )
    ).all()
    return [FleetIncidentRead.model_validate(r) for r in rows]


@router.post("/incidents", response_model=FleetIncidentRead, status_code=status.HTTP_201_CREATED)
async def create_incident(
    payload: FleetIncidentCreate,
    ctx: TenantContext = Depends(require_permission("fleet:write")),
    db: AsyncSession = Depends(get_db),
) -> FleetIncidentRead:
    veh = await db.scalar(
        apply_branch_scope(select(FleetVehicle).where(FleetVehicle.id == payload.vehicle_id), FleetVehicle, ctx)
    )
    if veh is None:
        raise AppError(code="VEHICLE_NOT_FOUND", message="Vehicle not found in active scope.", status_code=404)

    inc = FleetIncident(
        company_id=ctx.company.id,
        branch_id=veh.branch_id,
        **payload.model_dump(),
    )
    if payload.incident_type == "fuel":
        veh.fuel_expense_aed += payload.amount_aed
    db.add(inc)
    await db.commit()
    await db.refresh(inc)
    return FleetIncidentRead.model_validate(inc)


@router.get("/telematics", summary="Simulated UAE GPS telematics stream")
async def fleet_telematics(
    ctx: TenantContext = Depends(require_permission("fleet:read")),
    db: AsyncSession = Depends(get_db),
) -> dict:
    vehicles = (await db.scalars(apply_branch_scope(select(FleetVehicle), FleetVehicle, ctx))).all()
    return {
        "provider_status": "simulated_uae_gps",
        "disclaimer": "GPS telemetry coordinates and speeds are simulated until a live UAE telematics provider API key is configured.",
        "units": [
            {
                "vehicle_id": str(v.id),
                "plate_number": v.plate_number,
                "make_model": f"{v.make} {v.model}",
                "status": v.status,
                "lat": float(v.telemetry_lat) if v.telemetry_lat else 25.2048,
                "lng": float(v.telemetry_lng) if v.telemetry_lng else 55.2708,
                "speed_kmh": v.telemetry_speed_kmh,
                "is_simulated": v.telemetry_is_simulated,
            }
            for v in vehicles
        ],
    }
