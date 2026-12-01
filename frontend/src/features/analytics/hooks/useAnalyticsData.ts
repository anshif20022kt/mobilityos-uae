import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../../../app/AuthContext";
import { analyticsApi } from "../services/analyticsApi";
import type { StatLabRequest } from "../types/analytics";

export function useAnalyticsTenant() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  return {
    tenant: { accessToken, companyId, branchId },
    enabled: Boolean(accessToken && companyId && hasPermission("analytics:read")),
    canExport: hasPermission("analytics:export"),
    companyId,
    branchId,
  };
}

export function useBusinessAnalytics(dateFrom: string, dateTo: string, active: boolean) {
  const { tenant, enabled, companyId, branchId } = useAnalyticsTenant();
  return useQuery({
    queryKey: ["analytics-overview", companyId, branchId, dateFrom, dateTo],
    queryFn: () => analyticsApi.getOverview(tenant, dateFrom, dateTo),
    enabled: enabled && active,
  });
}

export function useFleetAnalytics(dateFrom: string, dateTo: string, active: boolean) {
  const { tenant, enabled, companyId, branchId } = useAnalyticsTenant();
  return useQuery({
    queryKey: ["analytics-fleet", companyId, branchId, dateFrom, dateTo],
    queryFn: () => analyticsApi.getFleet(tenant, dateFrom, dateTo),
    enabled: enabled && active,
  });
}

export function useCrmAnalytics(dateFrom: string, dateTo: string, active: boolean) {
  const { tenant, enabled, companyId, branchId } = useAnalyticsTenant();
  return useQuery({
    queryKey: ["analytics-crm", companyId, branchId, dateFrom, dateTo],
    queryFn: () => analyticsApi.getCrm(tenant, dateFrom, dateTo),
    enabled: enabled && active,
  });
}

export function useFinanceAnalytics(dateFrom: string, dateTo: string, active: boolean) {
  const { tenant, enabled, companyId, branchId } = useAnalyticsTenant();
  return useQuery({
    queryKey: ["analytics-finance", companyId, branchId, dateFrom, dateTo],
    queryFn: () => analyticsApi.getFinance(tenant, dateFrom, dateTo),
    enabled: enabled && active,
  });
}

export function usePredictiveAnalytics(dateFrom: string, dateTo: string, active: boolean) {
  const { tenant, enabled, companyId, branchId } = useAnalyticsTenant();
  return useQuery({
    queryKey: ["analytics-predictive", companyId, branchId, dateFrom, dateTo],
    queryFn: () => analyticsApi.getPredictive(tenant, dateFrom, dateTo),
    enabled: enabled && active,
  });
}

export function useStatisticalLab(payload: StatLabRequest, active: boolean) {
  const { tenant, enabled, companyId, branchId } = useAnalyticsTenant();
  return useQuery({
    queryKey: ["analytics-statlab", companyId, branchId, payload],
    queryFn: () => analyticsApi.runStatLab(tenant, payload),
    enabled: enabled && active,
  });
}
