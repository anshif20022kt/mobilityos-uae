import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RtlChartBox, useChartTooltipStyle } from "../../../components/RtlChartBox";
import type { FleetAnalyticsResponse } from "../types/analytics";

const COLORS = ["#D4A338", "#38BDF8", "#10B981", "#A855F7"];

export function FleetCharts({ data }: { data: FleetAnalyticsResponse }) {
  const tooltipStyle = useChartTooltipStyle();
  return (
    <div className="space-y-6 bi-enter">
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Fleet Distribution by Branch */}
        <div className="lg:col-span-3 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Vehicle Allocation & Status by Branch</h3>
          <p className="text-xs text-slate-400 mb-4">Rented, available, and workshop units per authorized branch</p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.branch_distribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="branch_code" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="rented_vehicles" stackId="a" name="Rented" fill="#D4A338" />
                <Bar dataKey="available_vehicles" stackId="a" name="Available" fill="#10B981" />
                <Bar dataKey="maintenance_vehicles" stackId="a" name="Maintenance" fill="#F43F5E" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        {/* Category Donut */}
        <div className="lg:col-span-2 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Fleet Mix by Vehicle Class</h3>
          <p className="text-xs text-slate-400 mb-4">Active unit segmentation across UAE categories</p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.category_split}
                  dataKey="count"
                  nameKey="category"
                  cx="50%"
                  cy="45%"
                  innerRadius={56}
                  outerRadius={88}
                  paddingAngle={3}
                >
                  {data.category_split.map((entry, idx) => (
                    <Cell key={entry.category} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
              </PieChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>
      </div>

      {/* Fleet Performance Trend + Branch Table */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Utilization % & Maintenance Expenditure Trend</h3>
          <p className="text-xs text-slate-400 mb-4">Seasonal UAE utilization curve vs workshop cost (AED)</p>
          <RtlChartBox className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.performance_trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis yAxisId="left" stroke="#D4A3B8" fontSize={11} domain={[50, 100]} unit="%" />
                <YAxis yAxisId="right" orientation="right" stroke="#38BDF8" fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Line yAxisId="left" type="monotone" dataKey="utilization_pct" name="Utilization %" stroke="#D4A338" strokeWidth={2.5} />
                <Line yAxisId="right" type="monotone" dataKey="maintenance_spend_aed" name="Maint Spend (AED)" stroke="#38BDF8" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white mb-3">Branch Downtime & Maintenance Summary</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2 px-2">Branch</th>
                  <th className="py-2 px-2">Units</th>
                  <th className="py-2 px-2">Util %</th>
                  <th className="py-2 px-2">Downtime</th>
                  <th className="py-2 px-2">Maint Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {data.branch_distribution.map((b) => (
                  <tr key={b.branch_code} className="hover:bg-navy-850/60">
                    <td className="py-2.5 px-2 font-mono text-gold-400">{b.branch_code}</td>
                    <td className="py-2.5 px-2 text-slate-200">{b.total_vehicles}</td>
                    <td className="py-2.5 px-2 text-emerald-400 font-mono">{b.utilization_pct}%</td>
                    <td className="py-2.5 px-2 text-amber-300 font-mono">{b.downtime_hours}h</td>
                    <td className="py-2.5 px-2 text-slate-200 font-mono">
                      AED {b.maintenance_spend_aed.toLocaleString("en-AE")}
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
