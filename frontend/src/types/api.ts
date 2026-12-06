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
