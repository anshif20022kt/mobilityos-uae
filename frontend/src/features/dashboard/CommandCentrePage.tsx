import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";
import type { DashboardSummary } from "../../types/api";

export function CommandCentrePage() {
  const { accessToken, companyId, branchId } = useAuth();
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard-summary", companyId, branchId],
    queryFn: () =>
      apiRequest<DashboardSummary>("/dashboard/summary", {
        tenant: { accessToken, companyId, branchId },
      }),
    enabled: Boolean(accessToken && companyId),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetch(), 45000);

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 rounded-xl bg-navy-900 border border-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-navy-900 border border-slate-800" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-300">
        Failed to load Executive Command Centre metrics. Verify API connectivity.
      </div>
    );
  }

  const kpis = [
    {
      label: t("dash.kpi.branches"),
      value: `${data.accessible_branches} / ${data.total_branches}`,
      sub: data.active_branch_scope_name,
      icon: MapPin,
      accent: "text-gold-400",
      route: "/organization",
    },
    {
      label: t("dash.kpi.workforce"),
      value: `${data.active_users} Staff`,
      sub: `${data.total_departments} Departments in ${data.company_code}`,
      icon: Users,
      accent: "text-sky-400",
      route: "/hr",
    },
    {
      label: t("dash.kpi.vat"),
      value: `${data.currency} • ${data.vat_rate.toFixed(2)}% VAT`,
      sub: `TRN ${data.trn} • Lic ${data.trade_license_no}`,
      icon: Building2,
      accent: "text-emerald-400",
      route: "/finance",
    },
    {
      label: t("dash.kpi.audit"),
      value: `${data.total_audit_events} Logged`,
      sub: `${data.security_denied_events_24h} Denied attempts (24h)`,
      icon: data.security_denied_events_24h > 0 ? ShieldAlert : ShieldCheck,
      accent: data.security_denied_events_24h > 0 ? "text-amber-400" : "text-emerald-400",
      route: "/audit",
    },
  ];

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-800/90 bg-gradient-to-r from-navy-900 via-navy-850 to-charcoal-900 p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-gold-400">
            {t("dash.eyebrow")} • {data.company_code}
          </div>
          <h1 className="mt-1 text-2xl font-bold text-white">{data.company_name}</h1>
          <p className="mt-1 text-xs text-slate-400">
            {t("dash.activeScope")}: <span className="text-slate-200 font-medium">{data.active_branch_scope_name}</span> •{" "}
            {data.total_companies_in_group} Operating Entities in Al Noor Mobility Group
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          <div className="rounded-xl border border-slate-700/80 bg-navy-950/70 px-4 py-2.5 text-end">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">{t("dash.primaryCurrency")}</div>
            <div className="text-sm font-mono font-semibold text-gold-400">AED (UAE Dirham)</div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => navigate(kpi.route)}
              className="text-start rounded-xl border border-slate-800/90 bg-navy-900/90 p-5 hover:border-gold-500/50 hover:bg-navy-900 transition-colors focus:outline-none focus:ring-1 focus:ring-gold-500"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-400">{kpi.label}</span>
                <Icon className={`h-4 w-4 ${kpi.accent}`} />
              </div>
              <div className="mt-3 text-xl font-bold text-white tracking-tight">{kpi.value}</div>
              <div className="mt-1 text-[11px] text-slate-400 truncate" title={kpi.sub}>
                {kpi.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Emirate Footprint Chart */}
        <div className="lg:col-span-3 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-white">
                {t("dash.emirateChart")}
              </h2>
              <p className="text-xs text-slate-400">
                Live branches & departments visible under your current tenant scope
              </p>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.emirate_distribution} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="emirate" stroke="#94A3B8" fontSize={12} tickLine={false} />
                <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1120",
                    borderColor: "#334155",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="branch_count" name="Branches" fill="#D4A338" radius={[4, 4, 0, 0]} />
                <Bar dataKey="department_count" name="Departments" fill="#38BDF8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent Security & Audit Activity Feed */}
        <div className="lg:col-span-2 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5 flex flex-col">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-white">{t("dash.recentAudit")}</h2>
              <p className="text-xs text-slate-400">
                Real-time immutable events for {data.company_code}
              </p>
            </div>
            <ExportCsvButton
              disabled={data.recent_audit_events.length === 0}
              onClick={() =>
                downloadCsv(
                  "mobilityos-recent-audit.csv",
                  ["Action", "Actor", "Resource Type", "Status", "Created At"],
                  data.recent_audit_events.map((evt) => [
                    evt.action,
                    evt.actor_email ?? "system",
                    evt.resource_type,
                    evt.status,
                    evt.created_at,
                  ]),
                )
              }
            />
          </div>

          <div className="space-y-2.5 flex-1 overflow-y-auto max-h-64 pr-1">
            {data.recent_audit_events.length === 0 ? (
              <div className="text-xs text-slate-500 py-8 text-center">
                No audit events recorded for this company yet.
              </div>
            ) : (
              data.recent_audit_events.map((evt) => (
                <div
                  key={evt.id}
                  className="rounded-lg border border-slate-800 bg-navy-950/70 px-3 py-2.5 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-mono text-slate-200 truncate">{evt.action}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {evt.actor_email ?? "system"} • {evt.resource_type}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      evt.status === "success"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : evt.status === "denied"
                        ? "bg-amber-500/15 text-amber-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {evt.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* 12-Module Platform Roadmap Matrix */}
      <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Enterprise Platform Architecture — 12 Core Modules
            </h2>
            <p className="text-xs text-slate-400">
              Release 1 establishes multi-company isolation, RBAC, and audit governance for all downstream modules.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {data.modules.map((mod) => {
            const isActive = mod.status === "active";
            return (
              <div
                key={mod.code}
                className={`rounded-lg border p-3.5 ${
                  isActive
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : "border-slate-800 bg-navy-950/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isActive ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-slate-500 shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-slate-100">{mod.name}</span>
                  </div>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-mono ${
                      isActive
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {mod.release} • {isActive ? "LIVE" : "PLANNED"}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">
                  {mod.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
