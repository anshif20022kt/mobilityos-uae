import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RtlChartBox, useChartTooltipStyle } from "../../../components/RtlChartBox";
import type { BusinessPerformanceResponse } from "../types/analytics";

export function BusinessCharts({
  data,
  onSelectBranch,
}: {
  data: BusinessPerformanceResponse;
  onSelectBranch?: (branchId: string) => void;
}) {
  const tooltipStyle = useChartTooltipStyle();
  return (
    <div className="space-y-6 bi-enter">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue vs Expense Area Chart */}
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Revenue vs Expense Trajectory (AED)</h3>
          <p className="text-xs text-slate-400 mb-4">
            Monthly operating revenue, cost base, and net margin across authorized scope
          </p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthly_trends} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D4A338" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#D4A338" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="expGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#38BDF8" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Area type="monotone" dataKey="revenue_aed" name="Revenue (AED)" stroke="#D4A338" strokeWidth={2} fill="url(#revGrad)" />
                <Area type="monotone" dataKey="expense_aed" name="Expenses (AED)" stroke="#38BDF8" strokeWidth={2} fill="url(#expGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        {/* Quarterly KPI & Growth Trend */}
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Month-over-Month Growth & Live Audit Velocity</h3>
          <p className="text-xs text-slate-400 mb-4">
            Period growth (%) paired with real PostgreSQL audited activity count
          </p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.monthly_trends} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis yAxisId="left" stroke="#94A3B8" fontSize={11} unit="%" />
                <YAxis yAxisId="right" orientation="right" stroke="#10B981" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Line yAxisId="left" type="monotone" dataKey="growth_pct" name="MoM Growth (%)" stroke="#D4A338" strokeWidth={2.5} dot={{ r: 3 }} />
                <Line yAxisId="right" type="monotone" dataKey="audit_events_live" name="Live Audit Events" stroke="#10B981" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Authorized Company Comparison */}
        <div className="lg:col-span-2 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Authorized Company Comparison</h3>
          <p className="text-xs text-slate-400 mb-4">
            Scoped strictly to companies granted to your identity
          </p>
          <RtlChartBox className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.company_comparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="company_code" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="revenue_aed" name="Monthly Rev (AED)" fill="#D4A338" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expense_aed" name="Monthly Exp (AED)" fill="#38BDF8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        {/* Branch Drill-down Table */}
        <div className="lg:col-span-3 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Branch Performance Comparison</h3>
              <p className="text-xs text-slate-400">Click any Emirate branch row to drill down across the workspace</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2 px-2">Branch</th>
                  <th className="py-2 px-2">Emirate</th>
                  <th className="py-2 px-2">Depts (Live)</th>
                  <th className="py-2 px-2">Audits (Live)</th>
                  <th className="py-2 px-2">Rev Benchmark</th>
                  <th className="py-2 px-2">Util %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {data.branch_comparison.map((b) => (
                  <tr
                    key={b.branch_id}
                    onClick={() => onSelectBranch?.(b.branch_id)}
                    className="hover:bg-navy-850/80 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-2 font-mono font-semibold text-gold-400">{b.branch_code}</td>
                    <td className="py-2.5 px-2 text-slate-200">{b.emirate}</td>
                    <td className="py-2.5 px-2 font-mono text-emerald-300">{b.department_count_live}</td>
                    <td className="py-2.5 px-2 font-mono text-sky-300">{b.audit_events_live}</td>
                    <td className="py-2.5 px-2 font-mono text-slate-200">
                      AED {b.revenue_aed.toLocaleString("en-AE")}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-slate-300">{b.utilization_pct.toFixed(1)}%</td>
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
