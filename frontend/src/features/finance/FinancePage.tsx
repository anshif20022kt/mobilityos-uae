import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileDown, Landmark, Plus, RefreshCw, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { API_BASE_URL, apiRequest } from "../../lib/api";
import { downloadAuthorizedPdf, downloadCsv } from "../../lib/validation";

interface Invoice {
  id: string;
  invoice_number: string;
  invoice_type: string;
  issue_date: string;
  due_date: string;
  subtotal_aed: string;
  vat_amount_aed: string;
  total_aed: string;
  paid_aed: string;
  status: string;
  sync_status: string;
  bank_reconciled: boolean;
}

interface Payment {
  id: string;
  invoice_id: string;
  payment_date: string;
  amount_aed: string;
  method: string;
  reference_no: string;
  reconciled: boolean;
}

export function FinancePage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [showInv, setShowInv] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [invForm, setInvForm] = useState({
    invoice_type: "customer_invoice",
    due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
    subtotal_aed: "10000",
  });

  const { data: summary } = useQuery({
    queryKey: ["finance-summary", companyId, branchId],
    queryFn: () => apiRequest<{
      trn: string;
      vat_rate_pct: number;
      ar_outstanding_aed: number;
      ap_outstanding_aed: number;
      cash_collected_aed: number;
      net_vat_payable_aed: number;
      odoo_system_of_record: { configured: boolean; mode: string; pending_sync_count: number; boundary_note: string };
    }>("/finance/summary", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("finance:read")),
  });

  const { showToast } = useToast();
  const { data: invoices = [], refetch: refetchInvoices } = useQuery({
    queryKey: ["finance-invoices", companyId, branchId],
    queryFn: () => apiRequest<Invoice[]>("/finance/invoices", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("finance:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchInvoices(), 45000);

  const { data: payments = [] } = useQuery({
    queryKey: ["finance-payments", companyId, branchId],
    queryFn: () => apiRequest<Payment[]>("/finance/payments", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("finance:read")),
  });

  const createInv = useMutation({
    mutationFn: () =>
      apiRequest("/finance/invoices", {
        method: "POST",
        tenant,
        body: JSON.stringify({ ...invForm, subtotal_aed: Number(invForm.subtotal_aed) }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["finance-invoices"] });
      await qc.invalidateQueries({ queryKey: ["finance-summary"] });
      setShowInv(false);
      showToast({ variant: "success", title: "Tax invoice / bill created" });
    },
  });

  const payInv = useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: number }) =>
      apiRequest(`/finance/invoices/${id}/payments`, {
        method: "POST",
        tenant,
        body: JSON.stringify({ amount_aed: amount, method: "bank_transfer", reference_no: `FT-${Date.now().toString().slice(-6)}` }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["finance-invoices"] });
      await qc.invalidateQueries({ queryKey: ["finance-payments"] });
      await qc.invalidateQueries({ queryKey: ["finance-summary"] });
      showToast({ variant: "success", title: "Invoice settled", message: "Payment posted to ledger." });
    },
  });

  const reconcilePmt = useMutation({
    mutationFn: (id: string) => apiRequest(`/finance/payments/${id}/reconcile`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["finance-payments"] });
      await qc.invalidateQueries({ queryKey: ["finance-invoices"] });
      showToast({ variant: "success", title: "Payment reconciled" });
    },
  });

  const syncOdoo = useMutation({
    mutationFn: (id: string) => apiRequest<{ message: string }>(`/finance/invoices/${id}/sync-odoo`, { method: "POST", tenant }),
    onSuccess: (res) => {
      setSyncMsg(res.message);
      showToast({ variant: "info", title: "Odoo sync triggered", message: res.message });
    },
  });

  if (!hasPermission("finance:read")) {
    return <AccessRestrictedCard permission="finance:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("finance.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("finance.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          {hasPermission("finance:write") && (
            <button onClick={() => setShowInv(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950">
              <Plus className="h-3.5 w-3.5" /> {t("finance.issueBtn")}
            </button>
          )}
        </div>
      </div>

      {/* Odoo Boundary Banner */}
      {summary && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-gold-400">
              {t("finance.odooStatus", {
                mode: summary.odoo_system_of_record.mode.toUpperCase(),
                count: summary.odoo_system_of_record.pending_sync_count,
              })}
            </span>
            <span className="font-mono text-slate-300">
              <bdi dir="ltr">TRN {summary.trn} • {summary.vat_rate_pct}%</bdi> {t("shell.vatLabel")}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-300">{summary.odoo_system_of_record.boundary_note}</p>
          {syncMsg && <div className="mt-2 font-mono text-[11px] text-sky-300">{syncMsg}</div>}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: t("finance.kpi.ar"), val: `AED ${(summary?.ar_outstanding_aed ?? 0).toLocaleString("en-AE")}` },
          { label: t("finance.kpi.ap"), val: `AED ${(summary?.ap_outstanding_aed ?? 0).toLocaleString("en-AE")}` },
          { label: t("finance.kpi.cash"), val: `AED ${(summary?.cash_collected_aed ?? 0).toLocaleString("en-AE")}` },
          { label: t("finance.kpi.vat"), val: `AED ${(summary?.net_vat_payable_aed ?? 0).toLocaleString("en-AE")}` },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className="mt-2 text-lg font-bold text-white font-mono">
              <bdi dir="ltr">{k.val}</bdi>
            </div>
          </div>
        ))}
      </div>

      {/* Invoices Table */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Landmark className="h-4 w-4 text-gold-400" /> {t("finance.invoicesTitle")} <bdi dir="ltr">({invoices.length})</bdi>
          </div>
          <ExportCsvButton
            disabled={invoices.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-invoices.csv",
                ["Invoice #", "Type", "Issue Date", "Due Date", "Subtotal AED", "VAT AED", "Total AED", "Paid AED", "Status", "Odoo Sync"],
                invoices.map((i) => [
                  i.invoice_number,
                  i.invoice_type,
                  i.issue_date,
                  i.due_date,
                  i.subtotal_aed,
                  i.vat_amount_aed,
                  i.total_aed,
                  i.paid_aed,
                  i.status,
                  i.sync_status,
                ]),
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">{t("finance.col.number")}</th>
                <th className="py-2 px-3">{t("finance.col.type")}</th>
                <th className="py-2 px-3">{t("finance.col.total")}</th>
                <th className="py-2 px-3">{t("finance.col.paid")}</th>
                <th className="py-2 px-3">{t("finance.col.status")}</th>
                <th className="py-2 px-3">{t("finance.col.sync")}</th>
                <th className="py-2 px-3">{t("finance.col.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {invoices.map((inv) => {
                const rem = Math.max(0, Number(inv.total_aed) - Number(inv.paid_aed));
                return (
                  <tr key={inv.id} className="hover:bg-navy-850/60">
                    <td className="py-2.5 px-3 font-mono text-gold-400 font-semibold">
                      <bdi dir="ltr">{inv.invoice_number}</bdi>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 capitalize">{inv.invoice_type.replace("_", " ")}</td>
                    <td className="py-2.5 px-3 font-mono text-white">
                      <bdi dir="ltr">AED {Number(inv.total_aed).toLocaleString("en-AE")}</bdi>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-emerald-400">
                      <bdi dir="ltr">AED {Number(inv.paid_aed).toLocaleString("en-AE")}</bdi>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[10px] text-slate-400">{inv.sync_status}</td>
                    <td className="py-2.5 px-3 flex flex-wrap gap-1.5">
                      {hasPermission("finance:write") && rem > 0 && (
                        <button onClick={() => payInv.mutate({ id: inv.id, amount: rem })} className="rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300">
                          {t("finance.settleBtn")}
                        </button>
                      )}
                      {hasPermission("finance:write") && (
                        <button onClick={() => syncOdoo.mutate(inv.id)} className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[10px] text-sky-300">
                          <RefreshCw className="h-2.5 w-2.5" /> {t("finance.odooBtn")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void downloadAuthorizedPdf(
                            API_BASE_URL,
                            `/finance/invoices/${inv.id}/pdf`,
                            `${inv.invoice_number}.pdf`,
                            tenant,
                          ).then(() =>
                            showToast({ variant: "success", title: `Exported ${inv.invoice_number}.pdf` }),
                          ).catch((err) =>
                            showToast({
                              variant: "error",
                              title: "PDF export failed",
                              message: err instanceof Error ? err.message : "Permission or network error",
                            }),
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[10px] text-gold-300 hover:bg-navy-800"
                      >
                        <FileDown className="h-2.5 w-2.5" /> PDF
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bank Reconciliation */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-white">
            {t("finance.paymentsTitle")} <bdi dir="ltr">({payments.length})</bdi>
          </h2>
          <ExportCsvButton
            disabled={payments.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-payments.csv",
                ["Date", "Reference", "Method", "Amount AED", "Reconciled"],
                payments.map((p) => [p.payment_date, p.reference_no, p.method, p.amount_aed, p.reconciled]),
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">{t("finance.col.date")}</th>
                <th className="py-2 px-3">{t("finance.col.ref")}</th>
                <th className="py-2 px-3">{t("finance.col.method")}</th>
                <th className="py-2 px-3">{t("finance.col.amount")}</th>
                <th className="py-2 px-3">{t("finance.col.reconciled")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {payments.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 px-3 font-mono text-slate-300"><bdi dir="ltr">{p.payment_date}</bdi></td>
                  <td className="py-2 px-3 font-mono text-slate-200"><bdi dir="ltr">{p.reference_no}</bdi></td>
                  <td className="py-2 px-3 capitalize text-slate-300">{p.method.replace("_", " ")}</td>
                  <td className="py-2 px-3 font-mono text-emerald-400"><bdi dir="ltr">AED {Number(p.amount_aed).toLocaleString("en-AE")}</bdi></td>
                  <td className="py-2 px-3">
                    {p.reconciled ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> {t("finance.matched")}</span>
                    ) : (
                      hasPermission("finance:write") && (
                        <button onClick={() => reconcilePmt.mutate(p.id)} className="rounded bg-sky-500/20 px-2 py-1 text-[10px] text-sky-300">
                          {t("finance.reconcileBtn")}
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showInv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("finance.modal.title")}</h3>
              <button onClick={() => setShowInv(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createInv.mutate(); }} className="space-y-3 text-xs">
              <select value={invForm.invoice_type} onChange={(e) => setInvForm({ ...invForm, invoice_type: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                <option value="customer_invoice">{t("finance.modal.customerInv")}</option>
                <option value="vendor_bill">{t("finance.modal.vendorBill")}</option>
              </select>
              <input required dir="ltr" type="number" placeholder="Subtotal AED (excl. VAT)" value={invForm.subtotal_aed} onChange={(e) => setInvForm({ ...invForm, subtotal_aed: e.target.value })} className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <input type="date" dir="ltr" required value={invForm.due_date} onChange={(e) => setInvForm({ ...invForm, due_date: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <button type="submit" disabled={createInv.isPending} className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950">{t("finance.modal.submit")}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
