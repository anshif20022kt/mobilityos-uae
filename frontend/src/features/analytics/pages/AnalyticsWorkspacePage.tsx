import { useState } from "react";
import {
  BarChart3,
  Bot,
  Calendar,
  Car,
  Download,
  FlaskConical,
  Landmark,
  TrendingUp,
  Users,
} from "lucide-react";
import { useAuth } from "../../../app/AuthContext";
import { BusinessCharts } from "../charts/BusinessCharts";
import { CrmCharts } from "../charts/CrmCharts";
import { FinanceCharts } from "../charts/FinanceCharts";
import { FleetCharts } from "../charts/FleetCharts";
import { PredictiveCharts } from "../charts/PredictiveCharts";
import { StatLabCharts } from "../charts/StatLabCharts";
import { AnalyticsSkeleton } from "../components/AnalyticsSkeleton";
import { AnimatedKpiCard } from "../components/AnimatedKpiCard";
import { DataOriginBanner } from "../components/DataOriginBanner";
import {
  useAnalyticsTenant,
  useBusinessAnalytics,
  useCrmAnalytics,
  useFinanceAnalytics,
  useFleetAnalytics,
  usePredictiveAnalytics,
  useStatisticalLab,
} from "../hooks/useAnalyticsData";
import { analyticsApi } from "../services/analyticsApi";
import type { StatLabRequest } from "../types/analytics";

type AnalyticsTab = "business" | "fleet" | "crm" | "finance" | "predictive" | "lab";

const TABS: Array<{
  id: AnalyticsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "business", label: "Business Performance", icon: TrendingUp },
  { id: "fleet", label: "Fleet Analytics", icon: Car },
  { id: "crm", label: "CRM & Customers", icon: Users },
  { id: "finance", label: "Financial Analytics", icon: Landmark },
  { id: "predictive", label: "Predictive AI & ML", icon: Bot },
  { id: "lab", label: "Statistical Lab", icon: FlaskConical },
];

function formatDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function AnalyticsWorkspacePage() {
  const { hasPermission, switchBranch } = useAuth();
  const { tenant, canExport } = useAnalyticsTenant();

  const today = new Date();
  const sixMonthsAgo = new Date(today);
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);

  const [activeTab, setActiveTab] = useState<AnalyticsTab>("business");
  const [dateFrom, setDateFrom] = useState<string>(() => formatDateInput(sixMonthsAgo));
  const [dateTo, setDateTo] = useState<string>(() => formatDateInput(today));
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const [labConfig, setLabConfig] = useState<StatLabRequest>({
    dataset: "live_organization_telemetry",
    x_variable: undefined,
    y_variable: undefined,
    moving_average_window: 3,
    date_from: dateFrom,
    date_to: dateTo,
  });

  const canReadAnalytics = hasPermission("analytics:read");
  const businessQ = useBusinessAnalytics(dateFrom, dateTo, canReadAnalytics && activeTab === "business");
  const fleetQ = useFleetAnalytics(dateFrom, dateTo, canReadAnalytics && activeTab === "fleet");
  const crmQ = useCrmAnalytics(dateFrom, dateTo, canReadAnalytics && activeTab === "crm");
  const financeQ = useFinanceAnalytics(dateFrom, dateTo, canReadAnalytics && activeTab === "finance");
  const predictiveQ = usePredictiveAnalytics(dateFrom, dateTo, canReadAnalytics && activeTab === "predictive");
  const labQ = useStatisticalLab(
    { ...labConfig, date_from: dateFrom, date_to: dateTo },
    canReadAnalytics && activeTab === "lab"
  );

  if (!canReadAnalytics) {
    return (
      <div
        role="alert"
        data-testid="access-restricted-banner"
        className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-300"
      >
        Your active RBAC role does not hold `analytics:read` permission.
      </div>
    );
  }

  const applyPreset = (months: number) => {
    const end = new Date();
    const start = new Date(end);
    start.setMonth(start.getMonth() - months);
    setDateFrom(formatDateInput(start));
    setDateTo(formatDateInput(end));
  };

  const handleExportCsv = async () => {
    const sectionMap: Record<AnalyticsTab, "overview" | "fleet" | "crm" | "finance"> = {
      business: "overview",
      fleet: "fleet",
      crm: "crm",
      finance: "finance",
      predictive: "overview",
      lab: "overview",
    };
    setExporting(true);
    setExportMessage(null);
    try {
      await analyticsApi.downloadCsv(tenant, sectionMap[activeTab], dateFrom, dateTo);
      setExportMessage("CSV exported & recorded in Audit Trail.");
      setTimeout(() => setExportMessage(null), 3500);
    } catch (err) {
      setExportMessage(err instanceof Error ? err.message : "CSV export failed");
    } finally {
      setExporting(false);
    }
  };

  const activeQuery =
    activeTab === "business"
      ? businessQ
      : activeTab === "fleet"
      ? fleetQ
      : activeTab === "crm"
      ? crmQ
      : activeTab === "finance"
      ? financeQ
      : activeTab === "predictive"
      ? predictiveQ
      : labQ;

  return (
    <div className="space-y-6">
      {/* Top BI Workspace Header */}
      <div className="rounded-2xl border border-slate-800/90 bg-gradient-to-r from-navy-900 via-navy-850 to-charcoal-900 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-gold-400">
              <BarChart3 className="h-3.5 w-3.5" />
              Enterprise BI & Statistical Intelligence
            </div>
            <h1 className="mt-1 text-2xl font-bold text-white">Analytics & Intelligence</h1>
            <p className="mt-1 text-xs text-slate-400">
              Multi-company & Emirate-scoped executive analytics, predictive scikit-learn models, and statistical laboratory.
            </p>
          </div>

          {/* Date Filter & Export Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-navy-950/80 p-1">
              {[
                { label: "3M", m: 2 },
                { label: "6M", m: 5 },
                { label: "12M", m: 11 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(preset.m)}
                  className="rounded px-2 py-1 text-[11px] font-mono text-slate-300 hover:bg-navy-800 hover:text-gold-400 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-navy-950/80 px-2.5 py-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="date"
                aria-label="Analytics start date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="bg-transparent text-slate-200 text-xs focus:outline-none"
              />
              <span className="text-slate-600">→</span>
              <input
                type="date"
                aria-label="Analytics end date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="bg-transparent text-slate-200 text-xs focus:outline-none"
              />
            </div>

            {canExport && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={exporting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 disabled:opacity-50 px-3.5 py-2 text-xs font-semibold text-navy-950 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting ? "Exporting..." : "Export CSV"}
              </button>
            )}
          </div>
        </div>

        {exportMessage && (
          <div className="mt-3 text-[11px] font-mono text-emerald-300">{exportMessage}</div>
        )}

        {/* Section Tabs */}
        <div className="mt-5 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-4">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-all ${
                  isActive
                    ? "bg-navy-800 text-gold-400 border border-gold-500/35 shadow-sm"
                    : "text-slate-400 hover:text-slate-200 hover:bg-navy-900/70 border border-transparent"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Loading / Error / Content */}
      {activeQuery.isLoading ? (
        <AnalyticsSkeleton />
      ) : activeQuery.isError || !activeQuery.data ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-300">
          Unable to load analytics data for the selected company or branch scope.
        </div>
      ) : (
        <div className="space-y-6">
          <DataOriginBanner provenance={activeQuery.data.provenance} />

          {/* KPI Strip for Business, Fleet, CRM, Finance */}
          {"kpis" in activeQuery.data && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {activeQuery.data.kpis.map((kpi, idx) => (
                <AnimatedKpiCard key={kpi.key} kpi={kpi} delayMs={idx * 45} />
              ))}
            </div>
          )}

          {activeTab === "business" && businessQ.data && (
            <BusinessCharts data={businessQ.data} onSelectBranch={(id) => switchBranch(id)} />
          )}

          {activeTab === "fleet" && fleetQ.data && <FleetCharts data={fleetQ.data} />}

          {activeTab === "crm" && crmQ.data && <CrmCharts data={crmQ.data} />}

          {activeTab === "finance" && financeQ.data && <FinanceCharts data={financeQ.data} />}

          {activeTab === "predictive" && predictiveQ.data && (
            <PredictiveCharts data={predictiveQ.data} />
          )}

          {activeTab === "lab" && labQ.data && (
            <div className="space-y-6">
              {/* Interactive Statistical Controls */}
              <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1.5">Dataset Source</label>
                    <select
                      value={labConfig.dataset}
                      onChange={(e) =>
                        setLabConfig({
                          ...labConfig,
                          dataset: e.target.value as StatLabRequest["dataset"],
                          x_variable: undefined,
                          y_variable: undefined,
                        })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-slate-100"
                    >
                      {labQ.data.available_datasets.map((ds) => (
                        <option key={ds.id} value={ds.id}>
                          {ds.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1.5">Predictor Variable (X)</label>
                    <select
                      value={labQ.data.regression?.x_variable ?? labQ.data.variables[0] ?? ""}
                      onChange={(e) =>
                        setLabConfig({ ...labConfig, x_variable: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-slate-100 font-mono"
                    >
                      {labQ.data.variables.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1.5">Response / Target Variable (Y)</label>
                    <select
                      value={labQ.data.regression?.y_variable ?? labQ.data.variables[1] ?? ""}
                      onChange={(e) =>
                        setLabConfig({ ...labConfig, y_variable: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-slate-100 font-mono"
                    >
                      {labQ.data.variables.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-400 mb-1.5">
                      Moving Avg Window ({labConfig.moving_average_window} periods)
                    </label>
                    <input
                      type="range"
                      min={2}
                      max={6}
                      value={labConfig.moving_average_window}
                      onChange={(e) =>
                        setLabConfig({
                          ...labConfig,
                          moving_average_window: Number(e.target.value),
                        })
                      }
                      className="w-full accent-gold-500 mt-2"
                    />
                  </div>
                </div>
              </div>

              <StatLabCharts data={labQ.data} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
