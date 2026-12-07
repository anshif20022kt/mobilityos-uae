from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _validate_uae_trn(value: str | None) -> str | None:
    if value is None or value == "":
        return None
    cleaned = value.strip()
    if not (len(cleaned) == 15 and cleaned.isdigit()):
        raise ValueError("UAE TRN must be a 15-digit numeric Tax Registration Number.")
    return cleaned


def _validate_uae_phone(value: str) -> str:
    cleaned = value.strip()
    if not cleaned.startswith("+971"):
        raise ValueError("UAE phone number must start with +971.")
    digits = "".join(ch for ch in cleaned[4:] if ch.isdigit())
    if not (7 <= len(digits) <= 9):
        raise ValueError("UAE phone number must include 7-9 digits after +971.")
    return cleaned


# --- CRM ---
class CrmCustomerCreate(BaseModel):
    branch_id: UUID | None = None
    customer_type: Literal["corporate", "individual"] = "corporate"
    name: str = Field(min_length=2, max_length=180)
    trade_license_no: str | None = None
    trn: str | None = None
    email: str | None = None
    phone: str = Field(min_length=6, max_length=32)
    emirate: str = "Dubai"
    segment: str = "Corporate Fleet"
    credit_limit_aed: Decimal = Decimal("50000.00")

    @field_validator("trn")
    @classmethod
    def check_trn(cls, v: str | None) -> str | None:
        return _validate_uae_trn(v)

    @field_validator("phone")
    @classmethod
    def check_phone(cls, v: str) -> str:
        return _validate_uae_phone(v)


class CrmCustomerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    customer_type: str
    name: str
    trade_license_no: str | None
    trn: str | None
    email: str | None
    phone: str
    emirate: str
    segment: str
    credit_limit_aed: Decimal
    lifetime_value_aed: Decimal
    churn_risk_score: Decimal
    status: str
    created_at: datetime


class CrmOpportunityCreate(BaseModel):
    branch_id: UUID | None = None
    customer_id: UUID
    title: str = Field(min_length=3, max_length=200)
    stage: Literal["lead", "qualified", "proposal", "negotiation", "won", "lost"] = "lead"
    estimated_value_aed: Decimal = Field(ge=0)
    probability_pct: int = Field(default=25, ge=0, le=100)
    next_follow_up_at: date | None = None
    quotation_ref: str | None = None
    notes: str | None = None


class CrmOpportunityUpdate(BaseModel):
    stage: Literal["lead", "qualified", "proposal", "negotiation", "won", "lost"] | None = None
    estimated_value_aed: Decimal | None = None
    probability_pct: int | None = Field(default=None, ge=0, le=100)
    quotation_ref: str | None = None
    notes: str | None = None


class CrmOpportunityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    customer_id: UUID
    title: str
    stage: str
    estimated_value_aed: Decimal
    probability_pct: int
    next_follow_up_at: date | None
    quotation_ref: str | None
    notes: str | None
    created_at: datetime


class CrmInteractionCreate(BaseModel):
    customer_id: UUID
    opportunity_id: UUID | None = None
    channel: Literal["call", "email", "whatsapp", "meeting"] = "call"
    summary: str = Field(min_length=3, max_length=1000)


class CrmInteractionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    customer_id: UUID
    opportunity_id: UUID | None
    channel: str
    summary: str
    created_at: datetime


# --- Fleet ---
class FleetVehicleCreate(BaseModel):
    branch_id: UUID | None = None
    vin: str = Field(min_length=6, max_length=32)
    plate_number: str = Field(min_length=3, max_length=32)

    @field_validator("plate_number")
    @classmethod
    def check_plate(cls, v: str) -> str:
        cleaned = v.strip().upper()
        parts = cleaned.split("-")
        if len(parts) < 2 or parts[0] not in {"DXB", "AUH", "SHJ", "AJM", "UAQ", "RAK", "FUJ"}:
            raise ValueError("UAE plate must start with an Emirate prefix (DXB, AUH, SHJ, AJM, UAQ, RAK, FUJ), e.g. DXB-P-44102.")
        return cleaned
    make: str = Field(min_length=2, max_length=64)
    model: str = Field(min_length=1, max_length=64)
    year: int = Field(ge=2010, le=2028)
    category: str = "sedan"
    daily_rate_aed: Decimal = Field(gt=0)
    weekly_rate_aed: Decimal | None = Field(default=None, gt=0)
    monthly_rate_aed: Decimal | None = Field(default=None, gt=0)
    purchase_cost_aed: Decimal = Decimal("150000.00")
    odometer_km: int = Field(default=0, ge=0)
    insurance_expiry: date
    mulkiya_expiry: date
    salik_tag: str | None = None
    seats: int | None = Field(default=5, ge=2, le=24)
    transmission: Literal["automatic", "manual"] | None = "automatic"
    fuel_type: Literal["petrol", "diesel", "hybrid", "electric"] | None = "petrol"
    colour: str | None = Field(default="Pearl White", max_length=32)
    features: list[str] | None = None
    mileage_limit_km_per_day: int | None = Field(default=250, ge=50, le=5000)
    deposit_aed: Decimal | None = Field(default=Decimal("2000.00"), ge=0)
    image_url: str | None = Field(default=None, max_length=255)


class FleetVehicleRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    vin: str
    plate_number: str
    make: str
    model: str
    year: int
    category: str
    status: str
    daily_rate_aed: Decimal
    weekly_rate_aed: Decimal | None = None
    monthly_rate_aed: Decimal
    purchase_cost_aed: Decimal
    odometer_km: int
    insurance_expiry: date
    mulkiya_expiry: date
    salik_tag: str | None
    fuel_expense_aed: Decimal
    maintenance_expense_aed: Decimal
    telemetry_lat: Decimal | None
    telemetry_lng: Decimal | None
    telemetry_speed_kmh: int
    telemetry_is_simulated: bool
    seats: int | None = None
    transmission: str | None = None
    fuel_type: str | None = None
    colour: str | None = None
    features: list[str] | None = None
    mileage_limit_km_per_day: int | None = None
    deposit_aed: Decimal | None = None
    image_url: str | None = None


class RentalQuoteRead(BaseModel):
    days: int
    daily_rate_aed: Decimal
    weekly_rate_aed: Decimal
    monthly_rate_aed: Decimal
    subtotal_aed: Decimal
    vat_rate_pct: Decimal
    vat_amount_aed: Decimal
    total_aed: Decimal
    deposit_aed: Decimal
    mileage_limit_km_per_day: int


class AvailableVehicleItem(BaseModel):
    id: UUID
    company_id: UUID
    branch_id: UUID
    branch_code: str
    branch_name: str
    branch_emirate: str
    vin: str
    plate_number: str
    make: str
    model: str
    year: int
    category: str
    canonical_category: Literal["suv", "sedan", "pickup", "van", "hatchback", "luxury", "ev"]
    status: str
    daily_rate_aed: Decimal
    weekly_rate_aed: Decimal
    monthly_rate_aed: Decimal
    deposit_aed: Decimal
    odometer_km: int
    insurance_expiry: date
    mulkiya_expiry: date
    salik_tag: str | None = None
    seats: int
    transmission: str
    fuel_type: str
    colour: str
    features: list[str]
    mileage_limit_km_per_day: int
    image_url: str | None = None
    availability_state: Literal["available", "rented_until", "in_workshop", "not_rentable"]
    unavailable_reason: str | None = None
    next_available_date: date | None = None
    active_contract_end: date | None = None
    quote: RentalQuoteRead | None = None


class AvailableVehiclesResponse(BaseModel):
    items: list[AvailableVehicleItem]
    total: int
    available_count: int
    start_date: date | None = None
    end_date: date | None = None
    currency: str
    vat_rate_pct: float


class CalendarDayEntry(BaseModel):
    date: date
    status: Literal["available", "rented", "in_workshop", "not_rentable"]
    reason: str | None = None
    contract_number: str | None = None
    renter_name: str | None = None
    block_type: Literal["mulkiya", "insurance", "status"] | None = None


class VehicleAvailabilityCalendarResponse(BaseModel):
    vehicle_id: UUID
    plate_number: str
    make: str
    model: str
    year: int
    branch_code: str
    start_date: date
    end_date: date
    days: list[CalendarDayEntry]


class FleetTransferRequest(BaseModel):
    target_branch_id: UUID
    notes: str | None = None


class FleetIncidentCreate(BaseModel):
    vehicle_id: UUID
    incident_type: Literal["salik", "traffic_fine", "fuel", "damage"]
    amount_aed: Decimal = Field(gt=0)
    incident_date: date
    description: str = Field(min_length=3, max_length=255)


class FleetIncidentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    vehicle_id: UUID
    incident_type: str
    amount_aed: Decimal
    incident_date: date
    description: str
    status: str


# --- Rentals ---
class RentalContractCreate(BaseModel):
    branch_id: UUID | None = None
    customer_id: UUID
    vehicle_id: UUID
    driver_name: str = Field(min_length=2, max_length=160)
    driver_license_no: str = Field(min_length=4, max_length=64)
    start_date: date
    end_date: date
    deposit_aed: Decimal = Decimal("2000.00")
    handover_notes: str | None = None
    renter_phone: str | None = None
    pickup_datetime: datetime | None = None
    due_return_datetime: datetime | None = None
    portal_customer_id: UUID | None = None


class RentalExtendRequest(BaseModel):
    new_end_date: date
    new_due_datetime: datetime | None = None


class RentalReturnRequest(BaseModel):
    return_notes: str = "Returned in clean condition"
    extra_charges_aed: Decimal = Decimal("0.00")


class RentalNoteCreate(BaseModel):
    note: str = Field(min_length=2, max_length=600)


class RentalReminderRequest(BaseModel):
    channel: Literal["all", "whatsapp", "sms", "portal"] = "all"
    note: str | None = Field(default=None, max_length=400)


class RentalContractRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    contract_number: str
    customer_id: UUID
    vehicle_id: UUID
    driver_name: str
    driver_license_no: str
    start_date: date
    end_date: date
    daily_rate_aed: Decimal
    deposit_aed: Decimal
    subtotal_aed: Decimal
    vat_amount_aed: Decimal
    total_aed: Decimal
    paid_aed: Decimal
    status: str
    handover_notes: str | None
    return_notes: str | None
    renter_phone: str | None = None
    pickup_datetime: datetime | None = None
    due_return_datetime: datetime | None = None
    actual_returned_at: datetime | None = None
    extension_count: int = 0
    tracker_notes: list[dict] = []
    portal_customer_id: UUID | None = None
    estimated_late_fee_aed: Decimal = Decimal("0.00")


class RentalTrackerTimelineEvent(BaseModel):
    event_type: str
    label: str
    timestamp: datetime
    detail: str | None = None


class RentalTrackerItem(BaseModel):
    id: UUID
    contract_number: str
    company_id: UUID
    branch_id: UUID
    branch_code: str
    branch_name: str
    customer_id: UUID
    renter_name: str
    renter_phone: str | None = None
    phone_masked: bool = False
    driver_name: str
    vehicle_id: UUID
    vehicle_label: str
    plate_number: str
    vehicle_category: str
    vehicle_colour: str | None = None
    vehicle_slug: str
    pickup_datetime: datetime
    due_return_datetime: datetime
    actual_returned_at: datetime | None = None
    days_delta: int
    hours_delta: float
    status_bucket: Literal["on_time", "due_today", "overdue", "returned"]
    contract_status: str
    daily_rate_aed: Decimal
    deposit_aed: Decimal
    total_aed: Decimal
    estimated_late_fee_aed: Decimal
    extension_count: int = 0
    tracker_notes: list[dict] = []
    timeline: list[RentalTrackerTimelineEvent] = []


class RentalTrackerKpis(BaseModel):
    out_now: int
    due_today: int
    overdue: int
    returned_this_week: int


class RentalTrackerResponse(BaseModel):
    items: list[RentalTrackerItem]
    total: int
    kpis: RentalTrackerKpis
    late_fee_policy: str


# --- Finance ---
class FinanceInvoiceCreate(BaseModel):
    branch_id: UUID | None = None
    invoice_type: Literal["customer_invoice", "vendor_bill"] = "customer_invoice"
    customer_id: UUID | None = None
    supplier_id: UUID | None = None
    contract_id: UUID | None = None
    purchase_order_id: UUID | None = None
    due_date: date
    subtotal_aed: Decimal = Field(gt=0)


class FinanceInvoiceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    invoice_number: str
    invoice_type: str
    customer_id: UUID | None
    supplier_id: UUID | None
    contract_id: UUID | None
    purchase_order_id: UUID | None
    issue_date: date
    due_date: date
    subtotal_aed: Decimal
    vat_rate: Decimal
    vat_amount_aed: Decimal
    total_aed: Decimal
    paid_aed: Decimal
    status: str
    odoo_move_id: str | None
    sync_status: str
    bank_reconciled: bool


class FinancePaymentCreate(BaseModel):
    amount_aed: Decimal = Field(gt=0)
    method: Literal["bank_transfer", "card", "cheque", "cash"] = "bank_transfer"
    reference_no: str = Field(min_length=3, max_length=64)


class FinancePaymentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    invoice_id: UUID
    payment_date: date
    amount_aed: Decimal
    method: str
    reference_no: str
    reconciled: bool


# --- Workshop ---
class WorkshopJobCreate(BaseModel):
    branch_id: UUID | None = None
    vehicle_id: UUID
    technician_name: str = Field(min_length=2, max_length=120)
    appointment_date: date
    issue_description: str = Field(min_length=4, max_length=1000)
    labor_hours: Decimal = Decimal("2.00")
    labor_cost_aed: Decimal = Decimal("350.00")
    parts_cost_aed: Decimal = Decimal("0.00")
    warranty_claim: bool = False


class WorkshopJobUpdate(BaseModel):
    status: Literal["scheduled", "in_progress", "qa_inspection", "completed", "invoiced"] | None = None
    labor_hours: Decimal | None = None
    labor_cost_aed: Decimal | None = None
    parts_cost_aed: Decimal | None = None
    qa_passed: bool | None = None


class WorkshopJobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    job_number: str
    vehicle_id: UUID | None = None
    customer_vehicle_label: str | None = None
    technician_name: str
    appointment_date: date
    issue_description: str
    status: str
    labor_hours: Decimal
    labor_cost_aed: Decimal
    parts_cost_aed: Decimal
    total_cost_aed: Decimal
    warranty_claim: bool
    qa_passed: bool


# --- Procurement ---
class SupplierCreate(BaseModel):
    branch_id: UUID | None = None
    name: str = Field(min_length=2, max_length=180)
    trade_license_no: str = Field(min_length=3, max_length=64)
    trn: str | None = None
    email: str | None = None
    phone: str = Field(min_length=6, max_length=32)
    emirate: str = "Dubai"
    category: str = "OEM Spare Parts"

    @field_validator("trn")
    @classmethod
    def check_trn(cls, v: str | None) -> str | None:
        return _validate_uae_trn(v)

    @field_validator("phone")
    @classmethod
    def check_phone(cls, v: str) -> str:
        return _validate_uae_phone(v)


class SupplierRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    name: str
    trade_license_no: str
    trn: str | None
    email: str | None
    phone: str
    emirate: str
    category: str
    sla_score: Decimal
    risk_score: Decimal
    onboarding_status: str


class PartCreate(BaseModel):
    branch_id: UUID | None = None
    sku: str = Field(min_length=2, max_length=48)
    name: str = Field(min_length=2, max_length=160)
    unit_cost_aed: Decimal = Field(gt=0)
    stock_qty: int = Field(ge=0)
    reorder_level: int = Field(ge=0, default=5)
    supplier_id: UUID | None = None


class PartRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    branch_id: UUID
    sku: str
    name: str
    unit_cost_aed: Decimal
    stock_qty: int
    reorder_level: int
    supplier_id: UUID | None


class PurchaseOrderCreate(BaseModel):
    branch_id: UUID | None = None
    supplier_id: UUID
    rfq_ref: str | None = None
    requisition_notes: str = Field(min_length=4, max_length=1000)
    subtotal_aed: Decimal = Field(gt=0)


class PurchaseOrderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    company_id: UUID
    branch_id: UUID
    po_number: str
    supplier_id: UUID
    rfq_ref: str | None
    requisition_notes: str
    subtotal_aed: Decimal
    vat_amount_aed: Decimal
    total_aed: Decimal
    status: str
    grn_received: bool
    three_way_matched: bool
