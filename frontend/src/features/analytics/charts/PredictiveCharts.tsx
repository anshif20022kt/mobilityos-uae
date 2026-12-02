import { AlertTriangle, Cpu, ShieldAlert } from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RtlChartBox, useChartTooltipStyle } from "../../../components/RtlChartBox";
import type { PredictiveAnalyticsResponse } from "../types/analytics";

export function PredictiveCharts({ data }: { data: PredictiveAnalyticsResponse }) {
  const tooltipStyle = useChartTooltipStyle();
  return (
    <div className="space-y-6 bi-enter">
      {/* Model Architecture Transparency */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-white mb-2">
          <Cpu className="h-4 w-4 text-sky-400" />
          Scikit-learn Execution Pipeline (Live Python Inference)
        </div>
        <ul className="space-y-1 text-[11px] text-slate-400 list-disc list-inside">
          {data.model_notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>

      {/* Revenue & Rental Demand Forecasts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">3-Month Revenue Forecast (AED)</h3>
          <p className="text-xs text-slate-400 mb-4">
            Ridge Regression with seasonal harmonics + 95% confidence envelope
          </p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.revenue_forecast}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Area type="monotone" dataKey="upper_bound" name="Upper 95% CI" stroke="none" fill="#38BDF8" fillOpacity={0.14} />
                <Area type="monotone" dataKey="lower_bound" name="Lower 95% CI" stroke="none" fill="#060A13" fillOpacity={0.75} />
                <Line type="monotone" dataKey="actual" name="Observed (Demo)" stroke="#10B981" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="predicted" name="Scikit-learn Forecast" stroke="#D4A338" strokeDasharray="5 4" strokeWidth={2.5} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Rental Demand Unit Forecast</h3>
          <p className="text-xs text-slate-400 mb-4">
            Projected active rented fleet units across next 3 monthly horizons
          </p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.rental_demand_forecast}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Area type="monotone" dataKey="upper_bound" name="Upper CI" stroke="none" fill="#A855F7" fillOpacity={0.14} />
                <Line type="monotone" dataKey="actual" name="Observed Units" stroke="#38BDF8" strokeWidth={2.5} />
                <Line type="monotone" dataKey="predicted" name="Predicted Units" stroke="#F59E0B" strokeDasharray="5 4" strokeWidth={2.5} />
              </ComposedChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>
      </div>

      {/* Risk Classification Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            Vehicle Maintenance Risk Scoring (RandomForest)
          </h3>
          <div className="space-y-2.5">
            {data.maintenance_risk_predictions.map((item) => (
              <div
                key={item.entity_id}
                className="rounded-lg border border-slate-800 bg-navy-950/60 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100 truncate">{item.entity_label}</div>
                  <div className="text-[11px] text-slate-400 truncate">{item.primary_driver}</div>
                </div>
                <div className="shrink-0 text-right">
                  <span
                    className={`rounded px-2 py-0.5 text-[10px] font-mono font-semibold uppercase ${
                      item.risk_band === "high"
                        ? "bg-rose-500/20 text-rose-300"
                        : item.risk_band === "medium"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {item.risk_score}% ({item.risk_band})
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            Customer Churn Risk & IsolationForest Anomalies
          </h3>
          <div className="space-y-2.5">
            {data.customer_churn_predictions.map((item) => (
              <div
                key={item.entity_id}
                className="rounded-lg border border-slate-800 bg-navy-950/60 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100 truncate">{item.entity_label}</div>
                  <div className="text-[11px] text-slate-400 truncate">{item.primary_driver}</div>
                </div>
                <span
                  className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-mono font-semibold uppercase ${
                    item.risk_band === "high"
                      ? "bg-rose-500/20 text-rose-300"
                      : item.risk_band === "medium"
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-emerald-500/20 text-emerald-300"
                  }`}
                >
                  {item.risk_score}% ({item.risk_band})
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800">
            <div className="text-xs font-semibold text-slate-200 mb-2">
              Detected Revenue Series Anomalies (IsolationForest + Z-Score)
            </div>
            <div className="flex flex-wrap gap-2">
              {data.anomalies.map((a) => (
                <span
                  key={a.period}
                  className={`rounded border px-2 py-1 text-[10px] font-mono ${
                    a.is_anomaly
                      ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                      : "border-slate-800 bg-navy-950 text-slate-400"
                  }`}
                >
                  {a.period}: Z={a.z_score} {a.is_anomaly ? "• ANOMALY" : ""}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
