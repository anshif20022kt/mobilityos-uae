import { apiRequest, type TenantHeaders } from "../../../lib/api";
import type {
  BusinessPerformanceResponse,
  CrmAnalyticsResponse,
  FinancialAnalyticsResponse,
  FleetAnalyticsResponse,
  PredictiveAnalyticsResponse,
  StatLabRequest,
  StatLabResponse,
} from "../types/analytics";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") || "http://localhost:8000/api/v1";

function buildDateQuery(dateFrom: string, dateTo: string): string {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  return params.toString();
}

export const analyticsApi = {
  getOverview: (tenant: TenantHeaders, dateFrom: string, dateTo: string) =>
    apiRequest<BusinessPerformanceResponse>(
      `/analytics/overview?${buildDateQuery(dateFrom, dateTo)}`,
      { tenant }
    ),

  getFleet: (tenant: TenantHeaders, dateFrom: string, dateTo: string) =>
    apiRequest<FleetAnalyticsResponse>(
      `/analytics/fleet?${buildDateQuery(dateFrom, dateTo)}`,
      { tenant }
    ),

  getCrm: (tenant: TenantHeaders, dateFrom: string, dateTo: string) =>
    apiRequest<CrmAnalyticsResponse>(
      `/analytics/crm?${buildDateQuery(dateFrom, dateTo)}`,
      { tenant }
    ),

  getFinance: (tenant: TenantHeaders, dateFrom: string, dateTo: string) =>
    apiRequest<FinancialAnalyticsResponse>(
      `/analytics/finance?${buildDateQuery(dateFrom, dateTo)}`,
      { tenant }
    ),

  getPredictive: (tenant: TenantHeaders, dateFrom: string, dateTo: string) =>
    apiRequest<PredictiveAnalyticsResponse>(
      `/analytics/predictive?${buildDateQuery(dateFrom, dateTo)}`,
      { tenant }
    ),

  runStatLab: (tenant: TenantHeaders, payload: StatLabRequest) =>
    apiRequest<StatLabResponse>("/analytics/lab/analyze", {
      method: "POST",
      tenant,
      body: JSON.stringify(payload),
    }),

  downloadCsv: async (
    tenant: TenantHeaders,
    section: "overview" | "fleet" | "crm" | "finance",
    dateFrom: string,
    dateTo: string
  ) => {
    const query = buildDateQuery(dateFrom, dateTo);
    const headers = new Headers();
    if (tenant.accessToken) headers.set("Authorization", `Bearer ${tenant.accessToken}`);
    if (tenant.companyId) headers.set("X-Company-Id", tenant.companyId);
    if (tenant.branchId) headers.set("X-Branch-Id", tenant.branchId);

    const res = await fetch(
      `${API_BASE_URL}/analytics/export/csv?section=${section}&${query}`,
      { headers }
    );
    if (!res.ok) {
      let msg = "CSV export failed";
      try {
        const err = await res.json();
        msg = err?.error?.message || msg;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }

    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || `mobilityos_${section}.csv`;

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
