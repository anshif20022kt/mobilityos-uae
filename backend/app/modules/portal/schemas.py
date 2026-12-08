from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

ADD_ON_RATES_AED: dict[str, tuple[str, str, Decimal]] = {
    "gps": ("GPS Navigation", "نظام ملاحة GPS", Decimal("25.00")),
    "child_seat": ("Child Safety Seat", "مقعد أطفال آمن", Decimal("35.00")),
    "extra_driver": ("Additional Driver", "سائق إضافي معتمد", Decimal("45.00")),
    "full_insurance": ("Full Insurance (SCDW)", "تأمين شامل بدون تحمل", Decimal("75.00")),
}


class PortalLoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    name: str | None = Field(default=None, max_length=120)
    website: str | None = Field(default=None, max_length=120)  # hidden honeypot


class PortalCustomerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    email: str
    name: str | None = None
    created_at: datetime
    last_login_at: datetime


class PortalTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    customer: PortalCustomerRead


class PortalAddOnItem(BaseModel):
    code: str
    label_en: str
    label_ar: str
    daily_rate_aed: Decimal
    total_aed: Decimal


class PortalQuoteRead(BaseModel):
    days: int
    daily_rate_aed: Decimal
    weekly_rate_aed: Decimal
    monthly_rate_aed: Decimal
    base_subtotal_aed: Decimal
    add_ons_subtotal_aed: Decimal
    add_ons_breakdown: list[PortalAddOnItem] = []
    subtotal_aed: Decimal
    vat_rate_pct: Decimal
    vat_amount_aed: Decimal
    total_aed: Decimal
    deposit_aed: Decimal
    mileage_limit_km_per_day: int


class PortalCarItem(BaseModel):
    id: UUID
    slug: str
    company_id: UUID
    company_code: str
    branch_id: UUID
    branch_code: str
    branch_name: str
    branch_emirate: str
    plate_number: str
    make: str
    model: str
    year: int
    category: str
    canonical_category: Literal["suv", "sedan", "pickup", "van", "hatchback", "luxury", "ev"]
    daily_rate_aed: Decimal
    weekly_rate_aed: Decimal
    monthly_rate_aed: Decimal
    deposit_aed: Decimal
    seats: int
    transmission: str
    fuel_type: str
    colour: str
    features: list[str]
    mileage_limit_km_per_day: int
    availability_state: Literal["available", "rented_until", "in_workshop", "not_rentable"]
    unavailable_reason: str | None = None
    next_available_date: date | None = None
    quote: PortalQuoteRead | None = None


class PortalCarsResponse(BaseModel):
    items: list[PortalCarItem]
    total: int
    available_count: int
    start_date: date | None = None
    end_date: date | None = None
    currency: str = "AED"
    vat_rate_pct: float = 5.0
    best_value_car_id: UUID | None = None
    best_value_reason_en: str | None = None
    best_value_reason_ar: str | None = None


class PortalEnquiryCreateRental(BaseModel):
    vehicle_id: UUID
    branch_id: UUID | None = None
    start_date: date
    end_date: date
    add_ons: list[Literal["gps", "child_seat", "extra_driver", "full_insurance"]] = []
    notes: str | None = Field(default=None, max_length=1000)
    website: str | None = Field(default=None, max_length=120)


class PortalEnquiryCreateService(BaseModel):
    branch_id: UUID | None = None
    service_type: str = Field(min_length=2, max_length=80)
    vehicle_make: str = Field(min_length=2, max_length=64)
    vehicle_model: str = Field(min_length=1, max_length=80)
    vehicle_year: int = Field(ge=1995, le=2027)
    vehicle_plate: str = Field(min_length=4, max_length=32)
    preferred_date: date
    notes: str | None = Field(default=None, max_length=1000)
    website: str | None = Field(default=None, max_length=120)


class PortalEnquiryCreateGeneral(BaseModel):
    branch_id: UUID | None = None
    notes: str = Field(min_length=3, max_length=1000)
    website: str | None = Field(default=None, max_length=120)


class PortalEnquiryEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    actor_type: str
    actor_label: str
    event_type: str
    status_from: str | None = None
    status_to: str | None = None
    note: str | None = None
    created_at: datetime


class PortalEnquiryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    reference_code: str
    customer_id: UUID
    customer_email: str | None = None
    customer_name: str | None = None
    enquiry_type: str
    status: str
    company_id: UUID
    branch_id: UUID
    branch_code: str | None = None
    branch_name: str | None = None
    vehicle_id: UUID | None = None
    vehicle_label: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    add_ons: list[str] | None = None
    quote_snapshot: dict | None = None
    service_type: str | None = None
    vehicle_make: str | None = None
    vehicle_model: str | None = None
    vehicle_year: int | None = None
    vehicle_plate: str | None = None
    preferred_date: date | None = None
    notes: str | None = None
    admin_reply: str | None = None
    decline_reason: str | None = None
    decided_at: datetime | None = None
    created_contract_id: UUID | None = None
    created_job_card_id: UUID | None = None
    is_unread_admin: bool
    is_unread_customer: bool
    created_at: datetime
    updated_at: datetime
    events: list[PortalEnquiryEventRead] = []


class PortalGarageCreate(BaseModel):
    make: str = Field(min_length=2, max_length=64)
    model: str = Field(min_length=1, max_length=80)
    year: int = Field(ge=1995, le=2027)
    plate_number: str = Field(min_length=4, max_length=32)
    mulkiya_expiry: date
    insurance_expiry: date
    odometer_km: int = Field(default=0, ge=0, le=2_000_000)
    notes: str | None = Field(default=None, max_length=500)


class PortalGarageUpdate(BaseModel):
    mulkiya_expiry: date | None = None
    insurance_expiry: date | None = None
    odometer_km: int | None = Field(default=None, ge=0, le=2_000_000)
    notes: str | None = Field(default=None, max_length=500)


class PortalGarageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    customer_id: UUID
    make: str
    model: str
    year: int
    plate_number: str
    mulkiya_expiry: date
    insurance_expiry: date
    odometer_km: int
    notes: str | None = None
    mulkiya_days_remaining: int = 0
    insurance_days_remaining: int = 0
    created_at: datetime


class PortalChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=600)
    session_id: str = Field(default="default", min_length=1, max_length=64)
    language: Literal["en", "ar", "auto"] = "auto"
    website: str | None = Field(default=None, max_length=120)


class PortalChatMessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    session_id: str
    role: str
    language: str
    intent: str | None = None
    content: str
    suggested_actions: list[dict] | None = None
    car_cards: list[dict] | None = None
    confidence_score: float | None = None
    extracted_entities: dict | None = None
    created_at: datetime


class AssistantAliasCreateRequest(BaseModel):
    alias_phrase: str = Field(min_length=2, max_length=120)
    target_type: Literal["model", "category", "intent", "emirate"]
    target_value: str = Field(min_length=2, max_length=80)
    language: Literal["en", "ar", "auto"] = "auto"


class AssistantAliasRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    alias_phrase: str
    target_type: str
    target_value: str
    language: str
    created_at: datetime


class AssistantInsightsResponse(BaseModel):
    total_messages: int
    user_messages: int
    unique_sessions: int
    handoff_count: int
    handoff_rate_pct: float
    low_confidence_count: int
    avg_confidence: float
    model_version: str
    top_intents: list[dict] = []
    top_questions: list[dict] = []
    low_confidence_queue: list[dict] = []
    most_asked_cars: list[dict] = []
    aliases: list[AssistantAliasRead] = []


class DeskDeclineRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class DeskReplyRequest(BaseModel):
    reply: str = Field(min_length=2, max_length=1000)


class DeskAssignBranchRequest(BaseModel):
    branch_id: UUID
    note: str | None = Field(default=None, max_length=400)


class DeskApproveRequest(BaseModel):
    note: str | None = Field(default=None, max_length=400)


class PortalExtendRequest(BaseModel):
    new_end_date: date
    notes: str | None = Field(default=None, max_length=400)


class PortalActiveRentalItem(BaseModel):
    enquiry_id: UUID
    reference_code: str
    contract_number: str | None = None
    vehicle_id: UUID | None = None
    slug: str | None = None
    vehicle_label: str
    plate_number: str | None = None
    branch_name: str | None = None
    branch_emirate: str | None = None
    start_date: date
    end_date: date
    days_total: int
    days_remaining: int
    hours_remaining: int
    total_aed: float
    is_overdue: bool
    estimated_late_fee_aed: float
    late_fee_policy: str
    status: str


class PortalRentalSummaryItem(BaseModel):
    enquiry_id: UUID
    reference_code: str
    vehicle_id: UUID | None = None
    slug: str | None = None
    vehicle_label: str
    plate_number: str | None = None
    branch_name: str | None = None
    branch_emirate: str | None = None
    start_date: date
    end_date: date
    days: int
    daily_rate_aed: float
    total_aed: float
    status: str


class PortalServiceTrackerItem(BaseModel):
    enquiry_id: UUID
    reference_code: str
    service_code: str | None = None
    service_name_en: str
    service_name_ar: str
    vehicle_label: str
    vehicle_plate: str | None = None
    branch_name: str | None = None
    preferred_date: date | None = None
    stage: Literal["received", "inspecting", "in_progress", "ready"]
    status: str
    indicative_price_aed: float
    job_card_number: str | None = None
    events: list[PortalEnquiryEventRead] = []


class PortalMaintenanceMilestone(BaseModel):
    plate_number: str
    vehicle_label: str
    milestone_type: Literal["mulkiya", "insurance", "service_interval"]
    due_date: date
    days_remaining: int
    odometer_km: int


class PortalGarageHealthSummary(BaseModel):
    health_score: int
    total_vehicles: int
    expiring_soon_count: int
    healthy_count: int
    upcoming_milestones: list[PortalMaintenanceMilestone] = []


class PortalLoyaltySummary(BaseModel):
    tier: Literal["Bronze", "Silver", "Gold", "Platinum"]
    tier_ar: str
    points: int
    lifetime_spend_aed: float
    next_tier: str | None = None
    next_tier_ar: str | None = None
    next_tier_points: int | None = None
    progress_pct: int
    perks_en: str
    perks_ar: str


class PortalSpendMonth(BaseModel):
    month: str
    rental_aed: float
    service_aed: float
    total_aed: float


class PortalRecommendedCar(BaseModel):
    vehicle_id: UUID
    slug: str
    make: str
    model: str
    year: int
    category: str
    branch_name: str
    branch_emirate: str
    daily_rate_aed: float
    reason_en: str
    reason_ar: str


class PortalSeasonalOffer(BaseModel):
    code: str
    title_en: str
    title_ar: str
    subtitle_en: str
    subtitle_ar: str
    badge_en: str
    badge_ar: str
    discount_label: str
    cta_route: str


class PortalActivityItem(BaseModel):
    id: str
    kind: Literal["rental", "service", "general", "alert"]
    reference_code: str
    title_en: str
    title_ar: str
    detail: str
    status: str
    timestamp: datetime
    is_unread: bool
    route: str


class PortalDashboardResponse(BaseModel):
    customer: PortalCustomerRead
    active_rentals: list[PortalActiveRentalItem] = []
    upcoming_rentals: list[PortalRentalSummaryItem] = []
    past_rentals: list[PortalRentalSummaryItem] = []
    service_tracker: list[PortalServiceTrackerItem] = []
    garage_health: PortalGarageHealthSummary
    loyalty: PortalLoyaltySummary
    spend_chart: list[PortalSpendMonth] = []
    recommended_cars: list[PortalRecommendedCar] = []
    seasonal_offers: list[PortalSeasonalOffer] = []
    activity_feed: list[PortalActivityItem] = []
    notifications_unread_count: int = 0
