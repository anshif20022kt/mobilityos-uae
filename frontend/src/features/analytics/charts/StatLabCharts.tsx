import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RtlChartBox, useChartTooltipStyle } from "../../../components/RtlChartBox";
import type { StatLabResponse } from "../types/analytics";

function heatColor(r: number): string {
  if (r >= 0.7) return "rgba(16, 185, 129, 0.45)";
  if (r >= 0.3) return "rgba(56, 189, 248, 0.30)";
  if (r <= -0.7) return "rgba(244, 63, 94, 0.45)";
  if (r <= -0.3) return "rgba(251, 146, 60, 0.30)";
  return "rgba(30, 45, 77, 0.45)";
}

export function StatLabCharts({ data }: { data: StatLabResponse }) {
  const tooltipStyle = useChartTooltipStyle();
  return (
    <div className="space-y-6 bi-enter">
      {/* Descriptive Statistics Table */}
      <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Descriptive Statistics</h3>
            <p className="text-[11px] text-slate-400">{data.method_explanations.descriptive}</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-2">Variable</th>
                <th className="py-2 px-2">N</th>
                <th className="py-2 px-2">Mean</th>
                <th className="py-2 px-2">Median</th>
                <th className="py-2 px-2">Std Dev</th>
                <th className="py-2 px-2">Min</th>
                <th className="py-2 px-2">IQR</th>
                <th className="py-2 px-2">Max</th>
                <th className="py-2 px-2">Skew</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {data.descriptive_stats.map((row) => (
                <tr key={row.variable} className="hover:bg-navy-850/60">
                  <td className="py-2 px-2 text-gold-400 font-semibold">{row.variable}</td>
                  <td className="py-2 px-2 text-slate-300">{row.count}</td>
                  <td className="py-2 px-2 text-slate-100">{row.mean}</td>
                  <td className="py-2 px-2 text-slate-200">{row.median}</td>
                  <td className="py-2 px-2 text-sky-300">{row.std_dev}</td>
                  <td className="py-2 px-2 text-slate-400">{row.min_val}</td>
                  <td className="py-2 px-2 text-slate-300">{row.iqr}</td>
                  <td className="py-2 px-2 text-slate-400">{row.max_val}</td>
                  <td className="py-2 px-2 text-slate-300">{row.skewness}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Correlation Heatmap + OLS Linear Regression */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Pearson Correlation Heatmap */}
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Pearson Correlation Matrix Heatmap</h3>
          <p className="text-[11px] text-slate-400 mb-4">{data.method_explanations.correlation}</p>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-[11px] font-mono border-collapse">
              <thead>
                <tr>
                  <th className="p-2 text-left text-slate-400">Var</th>
                  {data.variables.map((v) => (
                    <th key={v} className="p-2 text-slate-300 truncate max-w-[90px]" title={v}>
                      {v}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.correlation_matrix.map((row) => {
                  const rowVar = String(row.variable);
                  return (
                    <tr key={rowVar}>
                      <td className="p-2 text-left text-gold-400 font-semibold">{rowVar}</td>
                      {data.variables.map((colVar) => {
                        const val = Number(row[colVar] ?? 0);
                        return (
                          <td
                            key={colVar}
                            style={{ backgroundColor: heatColor(val) }}
                            className="p-2 border border-navy-950 text-white font-semibold rounded-sm"
                          >
                            {val.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* OLS Linear Regression Scatter */}
        {data.regression && (
          <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">
                OLS Linear Regression ({data.regression.x_variable} → {data.regression.y_variable})
              </h3>
              <span className="rounded bg-gold-500/15 px-2 py-0.5 text-[11px] font-mono text-gold-400">
                R² = {data.regression.r_squared.toFixed(3)} • p = {data.regression.p_value.toFixed(3)}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-1 mb-3">{data.regression.interpretation}</p>
            <RtlChartBox className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 12, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" />
                  <XAxis type="number" dataKey="x" name={data.regression.x_variable} stroke="#94A3B8" fontSize={11} />
                  <YAxis type="number" dataKey="y" name={data.regression.y_variable} stroke="#94A3B8" fontSize={11} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ strokeDasharray: "3 3" }} />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Scatter name="Observed Points" data={data.regression.points} fill="#38BDF8" />
                  <Scatter name="OLS Fitted Line" data={data.regression.points.map((p) => ({ x: p.x, y: p.fitted }))} fill="#D4A338" line />
                </ScatterChart>
              </ResponsiveContainer>
            </RtlChartBox>
          </div>
        )}
      </div>

      {/* Moving Averages + Time Series Decomposition */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Moving Averages (SMA & EMA)</h3>
          <p className="text-[11px] text-slate-400 mb-3">{data.method_explanations.moving_averages}</p>
          <RtlChartBox className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.moving_averages}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Line type="monotone" dataKey="actual" name="Observed" stroke="#64748B" strokeWidth={1.8} />
                <Line type="monotone" dataKey="sma" name="SMA" stroke="#38BDF8" strokeWidth={2.2} />
                <Line type="monotone" dataKey="ema" name="EMA" stroke="#D4A338" strokeWidth={2.2} />
              </LineChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Time-Series Decomposition</h3>
          <p className="text-[11px] text-slate-400 mb-3">{data.method_explanations.decomposition}</p>
          <RtlChartBox className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.time_series_decomposition}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Line type="monotone" dataKey="trend" name="Trend" stroke="#10B981" strokeWidth={2.2} />
                <Line type="monotone" dataKey="seasonal" name="Seasonal" stroke="#A855F7" strokeWidth={1.8} />
                <Line type="monotone" dataKey="residual" name="Residual" stroke="#F43F5E" strokeWidth={1.5} />
              </LineChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>
      </div>

      {/* Pareto 80/20 + Outlier Detection */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Pareto (80/20) Concentration Analysis</h3>
          <p className="text-[11px] text-slate-400 mb-3">{data.method_explanations.pareto}</p>
          <RtlChartBox className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.pareto}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                <YAxis yAxisId="left" stroke="#94A3B8" fontSize={11} />
                <YAxis yAxisId="right" orientation="right" stroke="#D4A338" fontSize={11} domain={[0, 100]} unit="%" />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar yAxisId="left" dataKey="value" name="Contribution" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                <Line yAxisId="right" type="monotone" dataKey="cumulative_pct" name="Cumulative %" stroke="#D4A338" strokeWidth={2.5} />
              </ComposedChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Outlier & Anomaly Detection (IsolationForest + Z-Score)</h3>
          <p className="text-[11px] text-slate-400 mb-3">{data.method_explanations.anomalies}</p>
          <div className="overflow-x-auto max-h-60 overflow-y-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 px-2">Observation</th>
                  <th className="py-2 px-2">Value</th>
                  <th className="py-2 px-2">Z-Score</th>
                  <th className="py-2 px-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {data.anomalies.map((a) => (
                  <tr key={a.period}>
                    <td className="py-2 px-2 text-slate-200">{a.period}</td>
                    <td className="py-2 px-2 text-slate-300">{a.metric_value}</td>
                    <td className="py-2 px-2 text-sky-300">{a.z_score}</td>
                    <td className="py-2 px-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] ${
                          a.is_anomaly
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-emerald-500/15 text-emerald-400"
                        }`}
                      >
                        {a.is_anomaly ? "Outlier" : "Normal"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
