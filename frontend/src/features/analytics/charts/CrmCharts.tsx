import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { RtlChartBox, useChartTooltipStyle } from "../../../components/RtlChartBox";
import type { CrmAnalyticsResponse } from "../types/analytics";

const COLORS = ["#D4A338", "#38BDF8", "#10B981", "#8B5CF6"];

export function CrmCharts({ data }: { data: CrmAnalyticsResponse }) {
  const tooltipStyle = useChartTooltipStyle();
  return (
    <div className="space-y-6 bi-enter">
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Sales Pipeline Funnel */}
        <div className="lg:col-span-3 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Sales Pipeline Performance & Conversion</h3>
          <p className="text-xs text-slate-400 mb-4">Deal progression from inbound tender to signed lease contract</p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.pipeline_funnel} layout="vertical" margin={{ left: 30, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" horizontal={false} />
                <XAxis type="number" stroke="#94A3B8" fontSize={11} />
                <YAxis type="category" dataKey="stage" width={150} stroke="#CBD5E1" fontSize={11} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="deals_count" name="Deals" fill="#D4A338" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        {/* Customer Segmentation Donut */}
        <div className="lg:col-span-2 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Customer Revenue Segmentation</h3>
          <p className="text-xs text-slate-400 mb-4">Share of revenue across UAE client tiers (%)</p>
          <RtlChartBox className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.segmentation}
                  dataKey="revenue_share_pct"
                  nameKey="segment"
                  cx="50%"
                  cy="45%"
                  innerRadius={52}
                  outerRadius={84}
                  paddingAngle={3}
                >
                  {data.segmentation.map((entry, idx) => (
                    <Cell key={entry.segment} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
              </PieChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Acquisition Trends */}
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Customer Acquisition & Churn Velocity</h3>
          <p className="text-xs text-slate-400 mb-4">Monthly corporate vs individual onboarding</p>
          <RtlChartBox className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.acquisition_trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Area type="monotone" dataKey="new_corporate" name="Corporate Accounts" stroke="#38BDF8" fill="#38BDF8" fillOpacity={0.2} />
                <Area type="monotone" dataKey="new_individual" name="Individual VIP" stroke="#10B981" fill="#10B981" fillOpacity={0.18} />
              </AreaChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>

        {/* Cohort Retention Matrix */}
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Customer Cohort Retention Matrix</h3>
          <p className="text-xs text-slate-400 mb-4">Percentage of onboarded corporate accounts retained over 4 quarters</p>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2 px-2 text-left">Cohort</th>
                  <th className="py-2 px-2">Accounts</th>
                  <th className="py-2 px-2">M1</th>
                  <th className="py-2 px-2">M2</th>
                  <th className="py-2 px-2">M3</th>
                  <th className="py-2 px-2">M4</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {data.cohort_retention.map((row) => (
                  <tr key={row.cohort}>
                    <td className="py-2.5 px-2 text-left text-gold-400 font-semibold">{row.cohort}</td>
                    <td className="py-2.5 px-2 text-slate-200">{row.initial_accounts}</td>
                    {[row.m1_pct, row.m2_pct, row.m3_pct, row.m4_pct].map((pct, i) => (
                      <td key={i} className="py-2 px-1">
                        <span
                          className="inline-block w-full rounded py-1 text-[11px]"
                          style={{
                            backgroundColor: `rgba(16, 185, 129, ${Math.max(0.12, (pct - 75) / 35)})`,
                            color: "#ECFDF5",
                          }}
                        >
                          {pct.toFixed(1)}%
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Customer Portal Enquiry Funnel */}
      {(data.enquiry_funnel?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Customer Portal Enquiry Funnel</h3>
          <p className="text-xs text-slate-400 mb-4">
            Conversion across Submitted, Approved, and Contract / Booked portal enquiries
          </p>
          <RtlChartBox className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.enquiry_funnel} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="stage" stroke="#94A3B8" fontSize={12} />
                <YAxis stroke="#94A3B8" fontSize={12} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Enquiries" fill="#38BDF8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </RtlChartBox>
        </div>
      )}

      {/* Corporate Accounts Table */}
      <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
        <h3 className="text-sm font-semibold text-white mb-3">Key UAE Corporate Fleet Accounts</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2 px-3">Account Name</th>
                <th className="py-2 px-3">Emirate</th>
                <th className="py-2 px-3">Active Units</th>
                <th className="py-2 px-3">Annual Value</th>
                <th className="py-2 px-3">Retention Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {data.top_corporate_accounts.map((acc) => (
                <tr key={acc.account} className="hover:bg-navy-850/60">
                  <td className="py-2.5 px-3 font-medium text-slate-100">{acc.account}</td>
                  <td className="py-2.5 px-3 text-sky-300">{acc.emirate}</td>
                  <td className="py-2.5 px-3 font-mono text-slate-200">{acc.active_units}</td>
                  <td className="py-2.5 px-3 font-mono text-gold-400">
                    AED {acc.annual_value_aed.toLocaleString("en-AE")}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-emerald-400">{acc.retention_score}/100</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
