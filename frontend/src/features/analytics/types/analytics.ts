export type DataOrigin = "live_postgresql" | "synthetic_uae_demo" | "hybrid";

export interface DataProvenance {
  origin: DataOrigin;
  title: string;
  explanation: string;
  live_records_count: number;
  accounting_boundary_note?: string | null;
}

export interface AnalyticsScopeMeta {
  company_id: string;
  company_code: string;
  company_name: string;
  branch_id: string | null;
  branch_scope_label: string;
  allowed_branch_codes: string[];
  date_from: string;
  date_to: string;
  currency: string;
  vat_rate: number;
  generated_at: string;
}

export interface KpiMetric {
  key: string;
  label: string;
  value: number;
  unit: string;
  formatted_value: string;
  delta_pct: number | null;
  trend_direction: "up" | "down" | "flat";
  data_origin: DataOrigin;
}

export interface MonthlyBusinessPoint {
  period: string;
  quarter: string;
  revenue_aed: number;
  expense_aed: number;
  net_margin_aed: number;
  growth_pct: number;
  audit_events_live: number;
}

export interface CompanyComparisonItem {
  company_code: string;
  company_name: string;
  branch_count: number;
  department_count: number;
  active_users: number;
  revenue_aed: number;
  expense_aed: number;
  margin_pct: number;
  is_active_tenant: boolean;
}

export interface BranchPerformanceItem {
  branch_id: string;
  branch_code: string;
  branch_name: string;
  emirate: string;
  department_count_live: number;
  audit_events_live: number;
  revenue_aed: number;
  expense_aed: number;
  utilization_pct: number;
}

export interface BusinessPerformanceResponse {
  meta: AnalyticsScopeMeta;
  provenance: DataProvenance;
  kpis: KpiMetric[];
  monthly_trends: MonthlyBusinessPoint[];
  quarterly_summary: Array<{
    quarter: string;
    revenue_aed: number;
    expense_aed: number;
    net_margin_aed: number;
  }>;
  company_comparison: CompanyComparisonItem[];
  branch_comparison: BranchPerformanceItem[];
}

export interface FleetBranchDistribution {
  branch_code: string;
  branch_name: string;
  emirate: string;
  total_vehicles: number;
  rented_vehicles: number;
  available_vehicles: number;
  maintenance_vehicles: number;
  utilization_pct: number;
  downtime_hours: number;
  maintenance_spend_aed: number;
}

export interface FleetTrendPoint {
  period: string;
  utilization_pct: number;
  available_count: number;
  rented_count: number;
  downtime_hours: number;
  maintenance_spend_aed: number;
}

export interface FleetAnalyticsResponse {
  meta: AnalyticsScopeMeta;
  provenance: DataProvenance;
  kpis: KpiMetric[];
  category_split: Array<{ category: string; count: number; avg_daily_aed: number }>;
  branch_distribution: FleetBranchDistribution[];
  performance_trends: FleetTrendPoint[];
}

export interface PipelineStageItem {
  stage: string;
  deals_count: number;
  pipeline_value_aed: number;
  conversion_pct: number;
}

export interface CohortRetentionRow {
  cohort: string;
  initial_accounts: number;
  m1_pct: number;
  m2_pct: number;
  m3_pct: number;
  m4_pct: number;
}

export interface EnquiryFunnelItem {
  stage: string;
  count: number;
  conversion_pct: number;
}

export interface CrmAnalyticsResponse {
  meta: AnalyticsScopeMeta;
  provenance: DataProvenance;
  kpis: KpiMetric[];
  pipeline_funnel: PipelineStageItem[];
  enquiry_funnel?: EnquiryFunnelItem[];
  segmentation: Array<{ segment: string; accounts: number; revenue_share_pct: number }>;
  acquisition_trends: Array<{
    period: string;
    new_corporate: number;
    new_individual: number;
    churned_accounts: number;
  }>;
  top_corporate_accounts: Array<{
    account: string;
    emirate: string;
    active_units: number;
    annual_value_aed: number;
    retention_score: number;
  }>;
  cohort_retention: CohortRetentionRow[];
}

export interface FinancialTrendPoint {
  period: string;
  recognized_revenue_aed: number;
  operating_expense_aed: number;
  collected_cash_aed: number;
  outstanding_ar_aed: number;
  vat_output_aed: number;
  vat_input_aed: number;
  net_vat_payable_aed: number;
}

export interface FinancialAnalyticsResponse {
  meta: AnalyticsScopeMeta;
  provenance: DataProvenance;
  kpis: KpiMetric[];
  monthly_financials: FinancialTrendPoint[];
  receivables_aging: Array<{ bucket: string; amount_aed: number }>;
  branch_financials: Array<{
    branch_code: string;
    emirate: string;
    revenue_aed: number;
    expense_aed: number;
    outstanding_ar_aed: number;
  }>;
  vat_summary: {
    trn: string;
    vat_rate_pct: number;
    total_output_vat_aed: number;
    total_input_vat_aed: number;
    net_vat_payable_aed: number;
    system_of_record: string;
  };
}

export interface ForecastPoint {
  period: string;
  actual: number | null;
  predicted: number;
  lower_bound: number;
  upper_bound: number;
  is_forecast: boolean;
}

export interface RiskPredictionItem {
  entity_id: string;
  entity_label: string;
  branch_code: string;
  risk_score: number;
  risk_band: "high" | "medium" | "low";
  primary_driver: string;
}

export interface AnomalyPoint {
  period: string;
  metric_value: number;
  z_score: number;
  isolation_score: number;
  is_anomaly: boolean;
  reason: string;
}

export interface PredictiveAnalyticsResponse {
  meta: AnalyticsScopeMeta;
  provenance: DataProvenance;
  model_notes: string[];
  revenue_forecast: ForecastPoint[];
  rental_demand_forecast: ForecastPoint[];
  maintenance_risk_predictions: RiskPredictionItem[];
  customer_churn_predictions: RiskPredictionItem[];
  anomalies: AnomalyPoint[];
}

export interface DescriptiveStatRow {
  variable: string;
  count: number;
  mean: number;
  median: number;
  std_dev: number;
  min_val: number;
  q25: number;
  q75: number;
  iqr: number;
  max_val: number;
  skewness: number;
}

export interface RegressionSummary {
  x_variable: string;
  y_variable: string;
  slope: number;
  intercept: number;
  r_squared: number;
  p_value: number;
  interpretation: string;
  points: Array<{ label: string; x: number; y: number; fitted: number }>;
}

export interface ParetoItem {
  label: string;
  value: number;
  share_pct: number;
  cumulative_pct: number;
  vital_few: boolean;
}

export interface StatLabDatasetOption {
  id: string;
  label: string;
  origin: DataOrigin;
  description: string;
  numeric_variables: string[];
}

export interface StatLabRequest {
  dataset:
    | "live_organization_telemetry"
    | "live_audit_daily_activity"
    | "demo_fleet_operations"
    | "demo_branch_financials";
  x_variable?: string;
  y_variable?: string;
  moving_average_window: number;
  date_from?: string;
  date_to?: string;
}

export interface StatLabResponse {
  meta: AnalyticsScopeMeta;
  provenance: DataProvenance;
  available_datasets: StatLabDatasetOption[];
  active_dataset: string;
  variables: string[];
  descriptive_stats: DescriptiveStatRow[];
  correlation_matrix: Array<Record<string, string | number>>;
  regression: RegressionSummary | null;
  moving_averages: Array<{ period: string; actual: number; sma: number; ema: number }>;
  time_series_decomposition: Array<{
    period: string;
    observed: number;
    trend: number;
    seasonal: number;
    residual: number;
  }>;
  pareto: ParetoItem[];
  anomalies: AnomalyPoint[];
  method_explanations: Record<string, string>;
}
