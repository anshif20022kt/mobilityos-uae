import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FinancialAnalyticsResponse } from "../types/analytics";

const TOOLTIP_STYLE = {
  backgroundColor: "#060A13",
  borderColor: "#334155",
  borderRadius: "8px",
  fontSize: "12px",
};

export function FinanceCharts({ data }: { data: FinancialAnalyticsResponse }) {
  return (
    <div className="space-y-6 bi-enter">
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Revenue vs Expense & Cash Collection */}
        <div className="lg:col-span-3 rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
          <h3 className="text-sm font-semibold text-white">Revenue, Expenses & Cash Collection (AED)</h3>
          <p className="text-xs text-slate-400 mb-4">
            Projected cash collection efficiency and operating expense comparison
          </p>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.monthly_financials}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" vertical={false} />
                <XAxis dataKey="period" stroke="#94A3B8" fontSize={11} />
                <YAxis stroke="#94A3B8" fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="recognized_revenue_aed" name="Revenue (AED)" fill="#D4A338" radius={[4, 4, 0, 0]} />
                <Bar dataKey="operating_expense_aed" name="Expense (AED)" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                <Line type="monotone" dataKey="collected_cash_aed" name="Collected Cash (AED)" stroke="#10B981" strokeWidth={2.5} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Receivables Aging + UAE VAT Summary */}
        <div className="lg:col-span-2 space-y-6">
          <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
            <h3 className="text-sm font-semibold text-white mb-3">Receivables Aging Buckets (AED)</h3>
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.receivables_aging} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E2D4D" horizontal={false} />
                  <XAxis type="number" stroke="#94A3B8" fontSize={10} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                  <YAxis type="category" dataKey="bucket" width={115} stroke="#CBD5E1" fontSize={10} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="amount_aed" name="AR (AED)" fill="#F59E0B" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
            <h3 className="text-sm font-semibold text-white">UAE VAT Ledger Summary</h3>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between text-slate-400">
                <span>Active TRN</span>
                <span className="font-mono text-slate-200">{data.vat_summary.trn}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Output VAT ({data.vat_summary.vat_rate_pct}%)</span>
                <span className="font-mono text-slate-200">
                  AED {data.vat_summary.total_output_vat_aed.toLocaleString("en-AE")}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Recoverable Input VAT</span>
                <span className="font-mono text-emerald-400">
                  AED {data.vat_summary.total_input_vat_aed.toLocaleString("en-AE")}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-800 flex justify-between font-semibold">
                <span className="text-white">Net VAT Payable</span>
                <span className="font-mono text-gold-400">
                  AED {data.vat_summary.net_vat_payable_aed.toLocaleString("en-AE")}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Branch Financial Table */}
      <div className="rounded-xl border border-slate-800/90 bg-navy-900/90 p-5">
        <h3 className="text-sm font-semibold text-white mb-3">Branch-Level Financial Comparison</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2 px-3">Branch</th>
                <th className="py-2 px-3">Emirate</th>
                <th className="py-2 px-3">Monthly Revenue</th>
                <th className="py-2 px-3">Operating Expense</th>
                <th className="py-2 px-3">Outstanding AR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {data.branch_financials.map((bf) => (
                <tr key={bf.branch_code} className="hover:bg-navy-850/60">
                  <td className="py-2.5 px-3 text-gold-400 font-semibold">{bf.branch_code}</td>
                  <td className="py-2.5 px-3 font-sans text-slate-200">{bf.emirate}</td>
                  <td className="py-2.5 px-3 text-slate-100">AED {bf.revenue_aed.toLocaleString("en-AE")}</td>
                  <td className="py-2.5 px-3 text-sky-300">AED {bf.expense_aed.toLocaleString("en-AE")}</td>
                  <td className="py-2.5 px-3 text-amber-300">AED {bf.outstanding_ar_aed.toLocaleString("en-AE")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
