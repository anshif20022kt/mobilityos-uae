from datetime import date, timedelta
from decimal import Decimal
from typing import Literal
from uuid import UUID

from app.models.operations import FleetVehicle, RentalContract, WorkshopJobCard
from app.models.organization import Branch
from app.modules.operations.schemas import (
    AvailableVehicleItem,
    CalendarDayEntry,
    RentalQuoteRead,
    VehicleAvailabilityCalendarResponse,
)

CanonicalCategory = Literal["suv", "sedan", "pickup", "van", "hatchback", "luxury", "ev"]

_DEFAULT_FEATURES: dict[CanonicalCategory, list[str]] = {
    "suv": ["4WD", "Rear Camera", "Bluetooth", "GCC A/C"],
    "sedan": ["Apple CarPlay", "Cruise Control", "Rear Sensors", "GCC Spec"],
    "pickup": ["4WD", "Cargo Bed Liner", "Tow Hitch", "Heavy Duty A/C"],
    "van": ["High Roof A/C", "ABS", "Sliding Door", "Bluetooth"],
    "hatchback": ["Compact City", "Apple CarPlay", "Rear Camera", "Fuel Saver"],
    "luxury": ["Leather Interior", "360 Camera", "Adaptive Cruise", "Cooling Seats"],
    "ev": ["Zero Emissions", "Fast Charge", "Autopilot", "Digital Cockpit"],
}

_ACTIVE_RENTAL_STATUSES = {"active", "overdue", "reserved"}
_CLOSED_WORKSHOP_STATUSES = {"completed", "cancelled"}


def normalize_category(raw_category: str, model: str = "", fuel_type: str | None = None) -> CanonicalCategory:
    """Map legacy or descriptive vehicle categories into Release 2.0 canonical categories."""
    cat = (raw_category or "").strip().lower()
    mod = (model or "").strip().lower()
    fuel = (fuel_type or "").strip().lower()

    if cat == "ev" or fuel == "electric" or "electric" in cat or "tesla" in mod:
        return "ev"
    if cat == "luxury" or "luxury" in cat or "lexus" in mod or "mercedes" in mod or "s450" in mod or "lx 600" in mod:
        return "luxury"
    if cat == "pickup" or "pickup" in cat or "hilux" in mod or "f-150" in mod:
        return "pickup"
    if cat == "van" or "van" in cat or "hiace" in mod or "carnival" in mod or "transit" in mod:
        return "van"
    if cat == "hatchback" or "hatchback" in cat or "mg zs" in mod:
        return "hatchback"
    if cat == "suv" or "suv" in cat or "patrol" in mod or "land cruiser" in mod or "pajero" in mod or "tucson" in mod or "sportage" in mod or "corolla cross" in mod:
        return "suv"
    return "sedan"


def matches_category_filter(veh: FleetVehicle, canonical_cat: CanonicalCategory, filter_cat: str) -> bool:
    """Match a canonical or Release 2.4 grouped category filter consistently across UI & API."""
    target = filter_cat.strip().lower()
    raw_low = (veh.category or "").lower()
    mod_low = f"{veh.make or ''} {veh.model or ''}".lower()
    fuel_low = (veh.fuel_type or "").lower()
    daily = float(veh.daily_rate_aed or 0)

    if target in ("all", ""):
        return True
    if target == "vans_pickups":
        return canonical_cat in ("van", "pickup") or "van" in raw_low or "pickup" in raw_low or any(
            k in mod_low for k in ("hiace", "carnival", "hilux", "f-150")
        )
    if target == "luxury":
        return (
            canonical_cat in ("luxury", "ev")
            or "luxury" in raw_low
            or "executive" in raw_low
            or fuel_low == "electric"
            or any(k in mod_low for k in ("lx 600", "patrol platinum", "e300", "530i", "model 3", "s450"))
            or daily >= 440
        )
    if target == "economy":
        is_van_or_pickup = canonical_cat in ("van", "pickup") or "van" in raw_low or "pickup" in raw_low
        is_luxury = canonical_cat in ("luxury", "ev") or fuel_low == "electric" or daily > 380
        is_suv = canonical_cat == "suv" or "suv" in raw_low or any(
            k in mod_low for k in ("patrol", "land cruiser", "prado", "pajero", "outlander", "tucson", "sportage", "corolla cross")
        )
        return not is_van_or_pickup and not is_luxury and not is_suv and daily <= 260
    if canonical_cat == target:
        return True
    if target == "suv":
        if "suv" in raw_low or canonical_cat == "suv":
            return not any(k in mod_low for k in ("lx 600", "patrol platinum"))
        return False
    if target == "sedan" and "sedan" in raw_low:
        return True
    if target == "ev" and fuel_low == "electric":
        return True
    return False


def derive_vehicle_specs(veh: FleetVehicle) -> dict:
    """Fill optional Release 2.0 vehicle specifications deterministically when nullable DB columns are unset."""
    canon = normalize_category(veh.category, veh.model, veh.fuel_type)
    weekly = veh.weekly_rate_aed if veh.weekly_rate_aed is not None else (veh.daily_rate_aed * Decimal("6")).quantize(Decimal("0.01"))
    monthly = veh.monthly_rate_aed if veh.monthly_rate_aed is not None else (veh.daily_rate_aed * Decimal("22")).quantize(Decimal("0.01"))
    deposit = veh.deposit_aed if veh.deposit_aed is not None else Decimal("2000.00")
    mileage_limit = veh.mileage_limit_km_per_day if veh.mileage_limit_km_per_day is not None else 250
    seats = veh.seats if veh.seats is not None else (8 if canon == "van" else 7 if canon in ("suv", "luxury") else 5)
    transmission = (veh.transmission or "automatic").lower()
    fuel_type = (veh.fuel_type or ("electric" if canon == "ev" else "petrol")).lower()
    colour = veh.colour or "Pearl White"
    features = list(veh.features) if veh.features else list(_DEFAULT_FEATURES[canon])
    return {
        "canonical_category": canon,
        "weekly_rate_aed": weekly,
        "monthly_rate_aed": monthly,
        "deposit_aed": deposit,
        "mileage_limit_km_per_day": mileage_limit,
        "seats": seats,
        "transmission": transmission,
        "fuel_type": fuel_type,
        "colour": colour,
        "features": features,
    }


def compute_rental_quote(
    veh: FleetVehicle,
    *,
    specs: dict,
    start_date: date,
    end_date: date,
    vat_rate_pct: Decimal,
) -> RentalQuoteRead:
    """Compute a transparent UAE rental quote using company VAT rate (5%)."""
    days = (end_date - start_date).days
    subtotal = (veh.daily_rate_aed * Decimal(days)).quantize(Decimal("0.01"))
    vat_fraction = vat_rate_pct / Decimal("100.00")
    vat_amount = (subtotal * vat_fraction).quantize(Decimal("0.01"))
    total = subtotal + vat_amount
    return RentalQuoteRead(
        days=days,
        daily_rate_aed=veh.daily_rate_aed,
        weekly_rate_aed=specs["weekly_rate_aed"],
        monthly_rate_aed=specs["monthly_rate_aed"],
        subtotal_aed=subtotal,
        vat_rate_pct=vat_rate_pct,
        vat_amount_aed=vat_amount,
        total_aed=total,
        deposit_aed=specs["deposit_aed"],
        mileage_limit_km_per_day=specs["mileage_limit_km_per_day"],
    )


def evaluate_vehicle_availability(
    veh: FleetVehicle,
    *,
    contracts: list[RentalContract],
    workshop_jobs: list[WorkshopJobCard],
    check_start: date,
    check_end: date,
) -> tuple[Literal["available", "rented_until", "in_workshop", "not_rentable"], str | None, date | None, date | None]:
    """Evaluate vehicle availability across status, open workshop cards, Mulkiya/insurance expiry, and rental overlaps."""
    today = date.today()
    open_jobs = [j for j in workshop_jobs if j.status not in _CLOSED_WORKSHOP_STATUSES]
    active_contracts = [c for c in contracts if c.status in _ACTIVE_RENTAL_STATUSES]
    latest_active_end = max((c.end_date for c in active_contracts), default=None)

    if veh.status == "maintenance" or open_jobs:
        job_ref = open_jobs[0].job_number if open_jobs else "scheduled maintenance"
        return ("in_workshop", f"In workshop ({job_ref})", None, latest_active_end)

    if veh.mulkiya_expiry < check_end:
        return (
            "not_rentable",
            f"Mulkiya expires {veh.mulkiya_expiry.isoformat()} (before {check_end.isoformat()})",
            None,
            latest_active_end,
        )
    if veh.insurance_expiry < check_end:
        return (
            "not_rentable",
            f"Insurance expires {veh.insurance_expiry.isoformat()} (before {check_end.isoformat()})",
            None,
            latest_active_end,
        )

    overlapping = [
        c
        for c in active_contracts
        if (c.start_date < check_end and c.end_date > check_start)
        or (c.status == "overdue" and check_start <= today)
    ]
    if overlapping:
        next_avail = max(
            max(c.end_date, today + timedelta(days=1)) if c.status == "overdue" else c.end_date
            for c in overlapping
        )
        return (
            "rented_until",
            f"Rented until {next_avail.isoformat()}",
            next_avail,
            latest_active_end or next_avail,
        )

    if veh.status == "rented":
        if active_contracts and latest_active_end is not None and latest_active_end <= check_start and not any(
            c.status == "overdue" for c in active_contracts
        ):
            # Current contract ends on or before requested future pickup date.
            pass
        else:
            fallback_until = latest_active_end
            reason = (
                f"Rented until {fallback_until.isoformat()}"
                if fallback_until
                else "Currently on an active rental"
            )
            return ("rented_until", reason, fallback_until, fallback_until)

    if veh.status not in ("available", "rented"):
        return ("not_rentable", f"Vehicle status is '{veh.status}'", None, latest_active_end)

    return ("available", None, check_start, latest_active_end)


def build_available_vehicle_item(
    veh: FleetVehicle,
    *,
    branch: Branch,
    contracts: list[RentalContract],
    workshop_jobs: list[WorkshopJobCard],
    check_start: date,
    check_end: date,
    vat_rate_pct: Decimal,
    include_quote: bool,
) -> AvailableVehicleItem:
    """Assemble an AvailableVehicleItem DTO with availability status, specs, and optional VAT quote."""
    specs = derive_vehicle_specs(veh)
    state, reason, next_avail, active_end = evaluate_vehicle_availability(
        veh,
        contracts=contracts,
        workshop_jobs=workshop_jobs,
        check_start=check_start,
        check_end=check_end,
    )
    quote = (
        compute_rental_quote(
            veh,
            specs=specs,
            start_date=check_start,
            end_date=check_end,
            vat_rate_pct=vat_rate_pct,
        )
        if include_quote
        else None
    )
    return AvailableVehicleItem(
        id=veh.id,
        company_id=veh.company_id,
        branch_id=veh.branch_id,
        branch_code=branch.code,
        branch_name=branch.name,
        branch_emirate=branch.emirate,
        vin=veh.vin,
        plate_number=veh.plate_number,
        make=veh.make,
        model=veh.model,
        year=veh.year,
        category=veh.category,
        canonical_category=specs["canonical_category"],
        status=veh.status,
        daily_rate_aed=veh.daily_rate_aed,
        weekly_rate_aed=specs["weekly_rate_aed"],
        monthly_rate_aed=specs["monthly_rate_aed"],
        deposit_aed=specs["deposit_aed"],
        odometer_km=veh.odometer_km,
        insurance_expiry=veh.insurance_expiry,
        mulkiya_expiry=veh.mulkiya_expiry,
        salik_tag=veh.salik_tag,
        seats=specs["seats"],
        transmission=specs["transmission"],
        fuel_type=specs["fuel_type"],
        colour=specs["colour"],
        features=specs["features"],
        mileage_limit_km_per_day=specs["mileage_limit_km_per_day"],
        image_url=veh.image_url,
        availability_state=state,
        unavailable_reason=reason,
        next_available_date=next_avail,
        active_contract_end=active_end,
        quote=quote,
    )


def build_availability_calendar(
    veh: FleetVehicle,
    *,
    branch: Branch,
    contracts: list[RentalContract],
    workshop_jobs: list[WorkshopJobCard],
    start_date: date,
    num_days: int = 90,
    include_renter_details: bool = False,
    customer_names_by_id: dict[UUID, str] | None = None,
) -> VehicleAvailabilityCalendarResponse:
    """Generate a daily availability calendar for a scoped vehicle, masking renter PII when not staff."""
    open_jobs = [j for j in workshop_jobs if j.status not in _CLOSED_WORKSHOP_STATUSES]
    active_contracts = [c for c in contracts if c.status in _ACTIVE_RENTAL_STATUSES]
    end_date = start_date + timedelta(days=num_days - 1)
    entries: list[CalendarDayEntry] = []

    for offset in range(num_days):
        day = start_date + timedelta(days=offset)
        day_end = day + timedelta(days=1)

        if veh.status == "maintenance" or open_jobs:
            entries.append(
                CalendarDayEntry(
                    date=day,
                    status="in_workshop",
                    reason=(
                        f"Workshop job {open_jobs[0].job_number}"
                        if open_jobs and include_renter_details
                        else "In workshop maintenance"
                    ),
                )
            )
            continue

        matching_contract = next(
            (c for c in active_contracts if c.start_date <= day < c.end_date),
            None,
        )
        if matching_contract is not None:
            renter_name = None
            if include_renter_details:
                renter_name = (
                    (customer_names_by_id or {}).get(matching_contract.customer_id)
                    or matching_contract.driver_name
                )
            entries.append(
                CalendarDayEntry(
                    date=day,
                    status="rented",
                    reason=f"Contract {matching_contract.contract_number}" if include_renter_details else "Booked",
                    contract_number=matching_contract.contract_number if include_renter_details else None,
                    renter_name=renter_name,
                )
            )
            continue

        if veh.mulkiya_expiry < day_end:
            entries.append(
                CalendarDayEntry(
                    date=day,
                    status="not_rentable",
                    reason=f"Mulkiya expired {veh.mulkiya_expiry.isoformat()}",
                    block_type="mulkiya",
                )
            )
            continue
        if veh.insurance_expiry < day_end:
            entries.append(
                CalendarDayEntry(
                    date=day,
                    status="not_rentable",
                    reason=f"Insurance expired {veh.insurance_expiry.isoformat()}",
                    block_type="insurance",
                )
            )
            continue
        if veh.status not in ("available", "rented"):
            entries.append(
                CalendarDayEntry(
                    date=day,
                    status="not_rentable",
                    reason=f"Vehicle status: {veh.status}",
                    block_type="status",
                )
            )
            continue
        if veh.status == "rented" and not active_contracts and offset == 0:
            entries.append(CalendarDayEntry(date=day, status="rented", reason="Currently rented"))
            continue

        entries.append(CalendarDayEntry(date=day, status="available"))

    return VehicleAvailabilityCalendarResponse(
        vehicle_id=veh.id,
        plate_number=veh.plate_number,
        make=veh.make,
        model=veh.model,
        year=veh.year,
        branch_code=branch.code,
        start_date=start_date,
        end_date=end_date,
        days=entries,
    )


def group_by_vehicle_id(rows: list) -> dict[UUID, list]:
    grouped: dict[UUID, list] = {}
    for row in rows:
        if row.vehicle_id is not None:
            grouped.setdefault(row.vehicle_id, []).append(row)
    return grouped
