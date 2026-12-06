from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

DataOrigin = Literal["live_postgresql", "synthetic_uae_demo", "hybrid"]


class DataProvenance(BaseModel):
    origin: DataOrigin
    title: str
    explanation: str
    live_records_count: int = 0
    accounting_boundary_note: str | None = None


class AnalyticsScopeMeta(BaseModel):
    company_id: UUID
    company_code: str
    company_name: str
    branch_id: UUID | None = None
    branch_scope_label: str
    allowed_branch_codes: list[str]
    date_from: date
    date_to: date
    currency: str = "AED"
    vat_rate: float = 5.0
    generated_at: datetime


class KpiMetric(BaseModel):
    key: str
    label: str
    value: float
    unit: str
    formatted_value: str
    delta_pct: float | None = None
    trend_direction: Literal["up", "down", "flat"] = "flat"
    data_origin: DataOrigin


class MonthlyBusinessPoint(BaseModel):
    period: str
    quarter: str
    revenue_aed: float
    expense_aed: float
    net_margin_aed: float
    growth_pct: float
    audit_events_live: int


class CompanyComparisonItem(BaseModel):
    company_code: str
    company_name: str
    branch_count: int
    department_count: int
    active_users: int
    revenue_aed: float
    expense_aed: float
    margin_pct: float
    is_active_tenant: bool


class BranchPerformanceItem(BaseModel):
    branch_id: UUID
    branch_code: str
    branch_name: str
    emirate: str
    department_count_live: int
    audit_events_live: int
    revenue_aed: float
    expense_aed: float
    utilization_pct: float


class BusinessPerformanceResponse(BaseModel):
    meta: AnalyticsScopeMeta
    provenance: DataProvenance
    kpis: list[KpiMetric]
    monthly_trends: list[MonthlyBusinessPoint]
    quarterly_summary: list[dict[str, Any]]
    company_comparison: list[CompanyComparisonItem]
    branch_comparison: list[BranchPerformanceItem]


class FleetBranchDistribution(BaseModel):
    branch_code: str
    branch_name: str
    emirate: str
    total_vehicles: int
    rented_vehicles: int
    available_vehicles: int
    maintenance_vehicles: int
    utilization_pct: float
    downtime_hours: float
    maintenance_spend_aed: float


class FleetTrendPoint(BaseModel):
    period: str
    utilization_pct: float
    available_count: int
    rented_count: int
    downtime_hours: float
    maintenance_spend_aed: float


class FleetAnalyticsResponse(BaseModel):
    meta: AnalyticsScopeMeta
    provenance: DataProvenance
    kpis: list[KpiMetric]
    category_split: list[dict[str, Any]]
    branch_distribution: list[FleetBranchDistribution]
    performance_trends: list[FleetTrendPoint]


class PipelineStageItem(BaseModel):
    stage: str
    deals_count: int
    pipeline_value_aed: float
    conversion_pct: float


class EnquiryFunnelItem(BaseModel):
    stage: str
    count: int
    conversion_pct: float


class CohortRetentionRow(BaseModel):
    cohort: str
    initial_accounts: int
    m1_pct: float
    m2_pct: float
    m3_pct: float
    m4_pct: float


class CrmAnalyticsResponse(BaseModel):
    meta: AnalyticsScopeMeta
    provenance: DataProvenance
    kpis: list[KpiMetric]
    pipeline_funnel: list[PipelineStageItem]
    enquiry_funnel: list[EnquiryFunnelItem] = []
    segmentation: list[dict[str, Any]]
    acquisition_trends: list[dict[str, Any]]
    top_corporate_accounts: list[dict[str, Any]]
    cohort_retention: list[CohortRetentionRow]


class FinancialTrendPoint(BaseModel):
    period: str
    recognized_revenue_aed: float
    operating_expense_aed: float
    collected_cash_aed: float
    outstanding_ar_aed: float
    vat_output_aed: float
    vat_input_aed: float
    net_vat_payable_aed: float


class FinancialAnalyticsResponse(BaseModel):
    meta: AnalyticsScopeMeta
    provenance: DataProvenance
    kpis: list[KpiMetric]
    monthly_financials: list[FinancialTrendPoint]
    receivables_aging: list[dict[str, Any]]
    branch_financials: list[dict[str, Any]]
    vat_summary: dict[str, Any]


class ForecastPoint(BaseModel):
    period: str
    actual: float | None = None
    predicted: float
    lower_bound: float
    upper_bound: float
    is_forecast: bool


class RiskPredictionItem(BaseModel):
    entity_id: str
    entity_label: str
    branch_code: str
    risk_score: float
    risk_band: Literal["high", "medium", "low"]
    primary_driver: str


class AnomalyPoint(BaseModel):
    period: str
    metric_value: float
    z_score: float
    isolation_score: float
    is_anomaly: bool
    reason: str


class PredictiveAnalyticsResponse(BaseModel):
    meta: AnalyticsScopeMeta
    provenance: DataProvenance
    model_notes: list[str]
    revenue_forecast: list[ForecastPoint]
    rental_demand_forecast: list[ForecastPoint]
    maintenance_risk_predictions: list[RiskPredictionItem]
    customer_churn_predictions: list[RiskPredictionItem]
    anomalies: list[AnomalyPoint]


class DescriptiveStatRow(BaseModel):
    variable: str
    count: int
    mean: float
    median: float
    std_dev: float
    min_val: float
    q25: float
    q75: float
    iqr: float
    max_val: float
    skewness: float


class RegressionSummary(BaseModel):
    x_variable: str
    y_variable: str
    slope: float
    intercept: float
    r_squared: float
    p_value: float
    interpretation: str
    points: list[dict[str, float | str]]


class ParetoItem(BaseModel):
    label: str
    value: float
    share_pct: float
    cumulative_pct: float
    vital_few: bool


class StatLabRequest(BaseModel):
    dataset: Literal[
        "live_organization_telemetry",
        "live_audit_daily_activity",
        "demo_fleet_operations",
        "demo_branch_financials",
    ] = "live_organization_telemetry"
    x_variable: str | None = None
    y_variable: str | None = None
    moving_average_window: int = Field(default=3, ge=2, le=6)
    date_from: date | None = None
    date_to: date | None = None


class StatLabDatasetOption(BaseModel):
    id: str
    label: str
    origin: DataOrigin
    description: str
    numeric_variables: list[str]


class StatLabResponse(BaseModel):
    meta: AnalyticsScopeMeta
    provenance: DataProvenance
    available_datasets: list[StatLabDatasetOption]
    active_dataset: str
    variables: list[str]
    descriptive_stats: list[DescriptiveStatRow]
    correlation_matrix: list[dict[str, Any]]
    regression: RegressionSummary | None = None
    moving_averages: list[dict[str, Any]]
    time_series_decomposition: list[dict[str, Any]]
    pareto: list[ParetoItem]
    anomalies: list[AnomalyPoint]
    method_explanations: dict[str, str]
