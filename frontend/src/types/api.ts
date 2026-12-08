export interface AccessibleBranchSummary {
  id: string;
  company_id: string;
  code: string;
  name: string;
  emirate: string;
  is_headquarters: boolean;
}

export interface AccessibleCompanySummary {
  id: string;
  code: string;
  name: string;
  emirate: string;
  currency: string;
  vat_rate: number;
  role_code: string;
  role_name: string;
  scope_all_branches: boolean;
  is_default: boolean;
  branches: AccessibleBranchSummary[];
}

export interface CurrentUser {
  id: string;
  email: string;
  full_name: string;
  job_title: string;
  employee_code: string | null;
  is_superadmin: boolean;
  last_login_at: string | null;
  active_company_id: string;
  active_company_code: string;
  active_company_name: string;
  active_branch_id: string | null;
  active_role_code: string;
  active_role_name: string;
  permissions: string[];
  companies: AccessibleCompanySummary[];
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export interface EmiratePresenceItem {
  emirate: string;
  branch_count: number;
  department_count: number;
  branch_codes: string[];
}

export interface PlatformModuleStatus {
  code: string;
  name: string;
  release: string;
  status: "active" | "planned" | string;
  description: string;
}

export interface RecentAuditSummary {
  id: string;
  action: string;
  resource_type: string;
  actor_email: string | null;
  status: string;
  created_at: string;
}

export interface DashboardSummary {
  company_id: string;
  company_code: string;
  company_name: string;
  trade_license_no: string;
  trn: string;
  currency: string;
  vat_rate: number;
  active_branch_scope_name: string;
  total_companies_in_group: number;
  total_branches: number;
  accessible_branches: number;
  total_departments: number;
  active_users: number;
  security_denied_events_24h: number;
  total_audit_events: number;
  available_vehicles_now: number;
  total_vehicles_in_scope: number;
  open_enquiries_count: number;
  overdue_returns_count?: number;
  avg_enquiry_response_hours: number | null;
  emirate_distribution: EmiratePresenceItem[];
  modules: PlatformModuleStatus[];
  recent_audit_events: RecentAuditSummary[];
}

export interface Company {
  id: string;
  code: string;
  name: string;
  legal_name_ar: string | null;
  trade_license_no: string;
  trn: string;
  emirate: string;
  currency: string;
  vat_rate: string;
  is_active: boolean;
  created_at: string;
}

export interface Branch {
  id: string;
  company_id: string;
  code: string;
  name: string;
  emirate: string;
  address: string;
  phone: string | null;
  manager_name: string | null;
  is_headquarters: boolean;
  is_active: boolean;
  created_at: string;
}

export interface Department {
  id: string;
  company_id: string;
  branch_id: string | null;
  code: string;
  name: string;
  cost_center_code: string | null;
  is_active: boolean;
}

export interface Permission {
  id: string;
  code: string;
  module: string;
  description: string;
}

export interface Role {
  id: string;
  code: string;
  name: string;
  description: string;
  hierarchy_level: number;
  is_system: boolean;
  permissions: Permission[];
}

export interface UserRecord {
  id: string;
  email: string;
  full_name: string;
  job_title: string;
  employee_code: string | null;
  phone: string | null;
  is_superadmin: boolean;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  company_role_code: string;
  company_role_name: string;
  scope_all_branches: boolean;
  assigned_branch_ids: string[];
}

export interface AuditLogRecord {
  id: string;
  company_id: string | null;
  branch_id: string | null;
  actor_user_id: string | null;
  actor_email: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  status: string;
  request_id: string | null;
  ip_address: string | null;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLogPage {
  items: AuditLogRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface RentalQuote {
  days: number;
  daily_rate_aed: string;
  weekly_rate_aed: string;
  monthly_rate_aed: string;
  subtotal_aed: string;
  vat_rate_pct: string;
  vat_amount_aed: string;
  total_aed: string;
  deposit_aed: string;
  mileage_limit_km_per_day: number;
}

export interface AvailableVehicleItem {
  id: string;
  company_id: string;
  branch_id: string;
  branch_code: string;
  branch_name: string;
  branch_emirate: string;
  vin: string;
  plate_number: string;
  make: string;
  model: string;
  year: number;
  category: string;
  canonical_category: "suv" | "sedan" | "pickup" | "van" | "hatchback" | "luxury" | "ev";
  status: string;
  daily_rate_aed: string;
  weekly_rate_aed: string;
  monthly_rate_aed: string;
  deposit_aed: string;
  odometer_km: number;
  insurance_expiry: string;
  mulkiya_expiry: string;
  salik_tag: string | null;
  seats: number;
  transmission: string;
  fuel_type: string;
  colour: string;
  features: string[];
  mileage_limit_km_per_day: number;
  image_url: string | null;
  availability_state: "available" | "rented_until" | "in_workshop" | "not_rentable";
  unavailable_reason: string | null;
  next_available_date: string | null;
  active_contract_end: string | null;
  quote: RentalQuote | null;
}

export interface AvailableVehiclesResponse {
  items: AvailableVehicleItem[];
  total: number;
  available_count: number;
  start_date: string | null;
  end_date: string | null;
  currency: string;
  vat_rate_pct: number;
}

export interface CalendarDayEntry {
  date: string;
  status: "available" | "rented" | "in_workshop" | "not_rentable";
  reason: string | null;
  contract_number: string | null;
  renter_name?: string | null;
  block_type?: "mulkiya" | "insurance" | "status" | null;
}

export interface VehicleAvailabilityCalendarResponse {
  vehicle_id: string;
  plate_number: string;
  make: string;
  model: string;
  year: number;
  branch_code: string;
  start_date: string;
  end_date: string;
  days: CalendarDayEntry[];
}

export interface RentalTrackerTimelineEvent {
  event_type: string;
  label: string;
  timestamp: string;
  detail: string | null;
}

export interface RentalTrackerItem {
  id: string;
  contract_number: string;
  company_id: string;
  branch_id: string;
  branch_code: string;
  branch_name: string;
  customer_id: string;
  renter_name: string;
  renter_phone: string | null;
  phone_masked: boolean;
  driver_name: string;
  vehicle_id: string;
  vehicle_label: string;
  plate_number: string;
  vehicle_category: string;
  vehicle_colour: string | null;
  vehicle_slug: string;
  pickup_datetime: string;
  due_return_datetime: string;
  actual_returned_at: string | null;
  days_delta: number;
  hours_delta: number;
  status_bucket: "on_time" | "due_today" | "overdue" | "returned";
  contract_status: string;
  daily_rate_aed: string;
  deposit_aed: string;
  total_aed: string;
  estimated_late_fee_aed: string;
  extension_count: number;
  tracker_notes: Array<Record<string, unknown>>;
  timeline: RentalTrackerTimelineEvent[];
}

export interface RentalTrackerResponse {
  items: RentalTrackerItem[];
  total: number;
  kpis: {
    out_now: number;
    due_today: number;
    overdue: number;
    returned_this_week: number;
  };
  late_fee_policy: string;
}

export interface PortalCustomer {
  id: string;
  email: string;
  name: string | null;
  created_at: string;
  last_login_at: string;
}

export interface PortalQuoteBreakdownItem {
  code: string;
  label_en: string;
  label_ar: string;
  daily_rate_aed: string;
  total_aed: string;
}

export interface PortalQuote {
  days: number;
  daily_rate_aed: string;
  weekly_rate_aed: string;
  monthly_rate_aed: string;
  base_subtotal_aed: string;
  add_ons_subtotal_aed: string;
  add_ons_breakdown: PortalQuoteBreakdownItem[];
  subtotal_aed: string;
  vat_rate_pct: string;
  vat_amount_aed: string;
  total_aed: string;
  deposit_aed: string;
  mileage_limit_km_per_day: number;
}

export interface PortalCarItem {
  id: string;
  slug: string;
  company_id: string;
  company_code: string;
  branch_id: string;
  branch_code: string;
  branch_name: string;
  branch_emirate: string;
  plate_number: string;
  make: string;
  model: string;
  year: number;
  category: string;
  canonical_category: "suv" | "sedan" | "pickup" | "van" | "hatchback" | "luxury" | "ev";
  daily_rate_aed: string;
  weekly_rate_aed: string;
  monthly_rate_aed: string;
  deposit_aed: string;
  seats: number;
  transmission: string;
  fuel_type: string;
  colour: string;
  features: string[];
  mileage_limit_km_per_day: number;
  availability_state: "available" | "rented_until" | "in_workshop" | "not_rentable";
  unavailable_reason: string | null;
  next_available_date: string | null;
  quote: PortalQuote | null;
}

export interface PortalServiceItem {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  category: string;
  description_en: string;
  description_ar: string;
  indicative_price_aed: number;
  duration_minutes: number;
}

export interface PortalEnquiryEvent {
  id: string;
  actor_type: string;
  actor_label: string;
  event_type: string;
  status_from: string | null;
  status_to: string | null;
  note: string | null;
  created_at: string;
}

export interface PortalEnquiry {
  id: string;
  reference_code: string;
  customer_id: string;
  customer_email: string | null;
  customer_name: string | null;
  enquiry_type: "rental" | "service" | "general";
  status: "submitted" | "under_review" | "approved" | "declined" | "completed";
  company_id: string;
  branch_id: string;
  branch_code: string | null;
  branch_name: string | null;
  vehicle_id: string | null;
  vehicle_label: string | null;
  start_date: string | null;
  end_date: string | null;
  add_ons: string[] | null;
  quote_snapshot: Record<string, unknown> | null;
  service_type: string | null;
  vehicle_make: string | null;
  vehicle_model: string | null;
  vehicle_year: number | null;
  vehicle_plate: string | null;
  preferred_date: string | null;
  notes: string | null;
  admin_reply: string | null;
  decline_reason: string | null;
  decided_at: string | null;
  created_contract_id: string | null;
  created_job_card_id: string | null;
  is_unread_admin: boolean;
  is_unread_customer: boolean;
  created_at: string;
  updated_at: string;
  events: PortalEnquiryEvent[];
}

export interface PortalGarageVehicle {
  id: string;
  customer_id: string;
  make: string;
  model: string;
  year: number;
  plate_number: string;
  mulkiya_expiry: string;
  insurance_expiry: string;
  odometer_km: number;
  notes: string | null;
  mulkiya_days_remaining: number;
  insurance_days_remaining: number;
  created_at: string;
}

export interface PortalAssistantCarCard {
  vehicle_id: string;
  slug: string;
  title: string;
  photo_url: string;
  emirate: string;
  branch_name: string;
  category: string;
  seats: number;
  daily_rate_aed: number;
  days: number;
  quote_total_aed: number;
  available: boolean;
  view_route: string;
  request_route: string;
}

export interface PortalChatMessage {
  id: string;
  session_id: string;
  role: "user" | "assistant";
  language: string;
  intent: string | null;
  content: string;
  suggested_actions: Array<{ label: string; prompt?: string; route?: string }> | null;
  car_cards?: PortalAssistantCarCard[] | null;
  confidence_score?: number | null;
  extracted_entities?: Record<string, unknown> | null;
  created_at: string;
}

export interface PortalActiveRentalItem {
  enquiry_id: string;
  reference_code: string;
  contract_number: string | null;
  vehicle_id: string | null;
  slug: string | null;
  vehicle_label: string;
  plate_number: string | null;
  branch_name: string | null;
  branch_emirate: string | null;
  start_date: string;
  end_date: string;
  days_total: number;
  days_remaining: number;
  hours_remaining: number;
  total_aed: number;
  is_overdue: boolean;
  estimated_late_fee_aed: number;
  late_fee_policy: string;
  status: string;
}

export interface PortalRentalSummaryItem {
  enquiry_id: string;
  reference_code: string;
  vehicle_id: string | null;
  slug: string | null;
  vehicle_label: string;
  plate_number: string | null;
  branch_name: string | null;
  branch_emirate: string | null;
  start_date: string;
  end_date: string;
  days: number;
  daily_rate_aed: number;
  total_aed: number;
  status: string;
}

export interface PortalServiceTrackerItem {
  enquiry_id: string;
  reference_code: string;
  service_code: string | null;
  service_name_en: string;
  service_name_ar: string;
  vehicle_label: string;
  vehicle_plate: string | null;
  branch_name: string | null;
  preferred_date: string | null;
  stage: "received" | "inspecting" | "in_progress" | "ready";
  status: string;
  indicative_price_aed: number;
  job_card_number: string | null;
  events: Array<{
    id: string;
    actor_type: string;
    actor_label: string;
    event_type: string;
    status_from: string | null;
    status_to: string | null;
    note: string | null;
    created_at: string;
  }>;
}

export interface PortalDashboardResponse {
  customer: PortalCustomer;
  active_rentals: PortalActiveRentalItem[];
  upcoming_rentals: PortalRentalSummaryItem[];
  past_rentals: PortalRentalSummaryItem[];
  service_tracker: PortalServiceTrackerItem[];
  garage_health: {
    health_score: number;
    total_vehicles: number;
    expiring_soon_count: number;
    healthy_count: number;
    upcoming_milestones: Array<{
      plate_number: string;
      vehicle_label: string;
      milestone_type: "mulkiya" | "insurance" | "service_interval";
      due_date: string;
      days_remaining: number;
      odometer_km: number;
    }>;
  };
  loyalty: {
    tier: "Bronze" | "Silver" | "Gold" | "Platinum";
    tier_ar: string;
    points: number;
    lifetime_spend_aed: number;
    next_tier: string | null;
    next_tier_ar: string | null;
    next_tier_points: number | null;
    progress_pct: number;
    perks_en: string;
    perks_ar: string;
  };
  spend_chart: Array<{
    month: string;
    rental_aed: number;
    service_aed: number;
    total_aed: number;
  }>;
  recommended_cars: Array<{
    vehicle_id: string;
    slug: string;
    make: string;
    model: string;
    year: number;
    category: string;
    branch_name: string;
    branch_emirate: string;
    daily_rate_aed: number;
    reason_en: string;
    reason_ar: string;
  }>;
  seasonal_offers: Array<{
    code: string;
    title_en: string;
    title_ar: string;
    subtitle_en: string;
    subtitle_ar: string;
    badge_en: string;
    badge_ar: string;
    discount_label: string;
    cta_route: string;
  }>;
  activity_feed: Array<{
    id: string;
    kind: "rental" | "service" | "general" | "alert";
    reference_code: string;
    title_en: string;
    title_ar: string;
    detail: string;
    status: string;
    timestamp: string;
    is_unread: boolean;
    route: string;
  }>;
  notifications_unread_count: number;
}
