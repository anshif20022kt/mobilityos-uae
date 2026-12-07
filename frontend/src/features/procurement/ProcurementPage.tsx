import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageSearch, Plus, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { DataQualityBadge, StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { apiRequest } from "../../lib/api";
import { detectLowQualityText, downloadCsv } from "../../lib/validation";

interface Supplier {
  id: string;
  name: string;
  trade_license_no: string;
  emirate: string;
  category: string;
  sla_score: string;
  risk_score: string;
  onboarding_status: string;
}

interface PurchaseOrder {
  id: string;
  po_number: string;
  rfq_ref: string | null;
  requisition_notes: string;
  total_aed: string;
  status: string;
  grn_received: boolean;
  three_way_matched: boolean;
}

export function ProcurementPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [showPo, setShowPo] = useState(false);
  const [poForm, setPoForm] = useState({ supplier_id: "", rfq_ref: "RFQ-2026-", requisition_notes: "", subtotal_aed: "12000" });

  const { data: summary } = useQuery({
    queryKey: ["proc-summary", companyId, branchId],
    queryFn: () => apiRequest<{
      total_suppliers: number;
      avg_supplier_sla: number;
      low_stock_parts: number;
      pending_approval_pos: number;
      three_way_matched_pos: number;
      total_po_spend_aed: number;
    }>("/procurement/summary", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("procurement:read")),
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ["proc-suppliers", companyId, branchId],
    queryFn: () => apiRequest<Supplier[]>("/procurement/suppliers", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("procurement:read")),
  });

  const { showToast } = useToast();
  const { data: pos = [], refetch: refetchPos } = useQuery({
    queryKey: ["proc-pos", companyId, branchId],
    queryFn: () => apiRequest<PurchaseOrder[]>("/procurement/purchase-orders", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("procurement:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchPos(), 45000);

  const { data: parts = [] } = useQuery({
    queryKey: ["proc-parts", companyId, branchId],
    queryFn: () => apiRequest<Array<{ id: string; sku: string; name: string; stock_qty: number; reorder_level: number; unit_cost_aed: string }>>("/procurement/parts", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("procurement:read")),
  });

  const createPo = useMutation({
    mutationFn: () =>
      apiRequest("/procurement/purchase-orders", {
        method: "POST",
        tenant,
        body: JSON.stringify({ ...poForm, subtotal_aed: Number(poForm.subtotal_aed) }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["proc-pos"] });
      await qc.invalidateQueries({ queryKey: ["proc-summary"] });
      setShowPo(false);
      showToast({ variant: "success", title: "Purchase order submitted" });
    },
  });

  const poAction = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "receive-grn" | "three-way-match" }) =>
      apiRequest(`/procurement/purchase-orders/${id}/${action}`, { method: "POST", tenant }),
    onSuccess: async (_res, vars) => {
      await qc.invalidateQueries({ queryKey: ["proc-pos"] });
      await qc.invalidateQueries({ queryKey: ["proc-summary"] });
      await qc.invalidateQueries({ queryKey: ["finance-invoices"] });
      showToast({ variant: "success", title: `PO ${vars.action.replace(/-/g, " ")} completed` });
    },
  });

  if (!hasPermission("procurement:read")) {
    return <AccessRestrictedCard permission="procurement:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("procurement.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("procurement.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          {hasPermission("procurement:write") && (
            <button
              onClick={() => { setPoForm((p) => ({ ...p, supplier_id: suppliers[0]?.id || "" })); setShowPo(true); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950"
            >
              <Plus className="h-3.5 w-3.5" /> {t("procurement.newPo")}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: t("procurement.kpi.suppliers"), val: `${summary?.total_suppliers ?? 0} (SLA ${summary?.avg_supplier_sla ?? 0}%)` },
          { label: t("procurement.kpi.pendingPos"), val: `${summary?.pending_approval_pos ?? 0}` },
          { label: t("procurement.kpi.matched"), val: `${summary?.three_way_matched_pos ?? 0}` },
          { label: t("procurement.kpi.lowStock"), val: `${summary?.low_stock_parts ?? 0}` },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className="mt-2 text-lg font-bold text-white font-mono">
              <bdi dir="ltr">{k.val}</bdi>
            </div>
          </div>
        ))}
      </div>

      {/* Purchase Orders & Three-Way Match Workflow */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <PackageSearch className="h-4 w-4 text-gold-400" /> {t("procurement.posTitle")} <bdi dir="ltr">({pos.length})</bdi>
          </div>
          <ExportCsvButton
            disabled={pos.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-purchase-orders.csv",
                ["PO #", "Notes", "Total AED", "Status", "GRN", "3-Way Match"],
                pos.map((po) => [
                  po.po_number,
                  po.requisition_notes,
                  po.total_aed,
                  po.status,
                  po.grn_received,
                  po.three_way_matched,
                ]),
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">{t("procurement.col.po")}</th>
                <th className="py-2 px-3">{t("procurement.col.notes")}</th>
                <th className="py-2 px-3">{t("procurement.col.total")}</th>
                <th className="py-2 px-3">{t("procurement.col.status")}</th>
                <th className="py-2 px-3">{t("procurement.col.grn3way")}</th>
                <th className="py-2 px-3">{t("procurement.col.action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {pos.map((po) => (
                <tr key={po.id} className="hover:bg-navy-850/60">
                  <td className="py-2.5 px-3 font-mono text-gold-400 font-semibold"><bdi dir="ltr">{po.po_number}</bdi></td>
                  <td className="py-2.5 px-3 text-slate-300 max-w-xs truncate">{po.requisition_notes}</td>
                  <td className="py-2.5 px-3 font-mono text-white"><bdi dir="ltr">AED {Number(po.total_aed).toLocaleString("en-AE")}</bdi></td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={po.status} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300">
                    <bdi dir="ltr">{po.grn_received ? "GRN ✓" : "No GRN"} • {po.three_way_matched ? "3-Way ✓" : "Unmatched"}</bdi>
                  </td>
                  <td className="py-2.5 px-3 flex flex-wrap gap-1.5">
                    {po.status === "pending_approval" && hasPermission("procurement:approve") && (
                      <button onClick={() => poAction.mutate({ id: po.id, action: "approve" })} className="rounded bg-gold-500/20 px-2 py-1 text-[10px] text-gold-300">{t("procurement.approve")}</button>
                    )}
                    {po.status === "approved" && !po.grn_received && hasPermission("procurement:write") && (
                      <button onClick={() => poAction.mutate({ id: po.id, action: "receive-grn" })} className="rounded bg-sky-500/20 px-2 py-1 text-[10px] text-sky-300">{t("procurement.receiveGrn")}</button>
                    )}
                    {po.grn_received && !po.three_way_matched && hasPermission("procurement:approve") && (
                      <button onClick={() => poAction.mutate({ id: po.id, action: "three-way-match" })} className="rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300">{t("procurement.threeWayMatch")}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Suppliers & Spare Parts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
          <h2 className="text-sm font-semibold text-white mb-3">{t("procurement.suppliersTitle")} <bdi dir="ltr">({suppliers.length})</bdi></h2>
          <div className="space-y-2.5">
            {suppliers.map((s) => (
              <div key={s.id} className="rounded-lg border border-slate-800 bg-navy-950/60 p-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-white">{s.name}</span>
                    <DataQualityBadge
                      reason={
                        detectLowQualityText(s.name, "Supplier name") ??
                        detectLowQualityText(s.trade_license_no, "Supplier Trade Licence")
                      }
                    />
                  </div>
                  <div className="text-[11px] text-slate-400">{s.emirate} • <bdi dir="ltr">{s.trade_license_no}</bdi></div>
                </div>
                <div className="text-end font-mono text-[11px]">
                  <div className="text-emerald-400"><bdi dir="ltr">SLA {s.sla_score}%</bdi></div>
                  <div className="text-slate-400"><bdi dir="ltr">Risk {s.risk_score}</bdi></div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
          <h2 className="text-sm font-semibold text-white mb-3">{t("procurement.partsTitle")} <bdi dir="ltr">({parts.length})</bdi></h2>
          <div className="space-y-2.5">
            {parts.map((pt) => (
              <div key={pt.id} className="rounded-lg border border-slate-800 bg-navy-950/60 p-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-mono text-gold-400 font-semibold"><bdi dir="ltr">{pt.sku}</bdi></div>
                  <div className="text-slate-200">{pt.name}</div>
                </div>
                <div className="text-end font-mono">
                  <div className={pt.stock_qty <= pt.reorder_level ? "text-rose-400" : "text-emerald-400"}>
                    <bdi dir="ltr">Qty: {pt.stock_qty} (Min {pt.reorder_level})</bdi>
                  </div>
                  <div className="text-[11px] text-slate-400"><bdi dir="ltr">AED {pt.unit_cost_aed}</bdi></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {showPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("procurement.modal.title")}</h3>
              <button onClick={() => setShowPo(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createPo.mutate(); }} className="space-y-3 text-xs">
              <select required value={poForm.supplier_id} onChange={(e) => setPoForm({ ...poForm, supplier_id: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              <input dir="ltr" placeholder="RFQ Reference" value={poForm.rfq_ref} onChange={(e) => setPoForm({ ...poForm, rfq_ref: e.target.value })} className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <textarea required placeholder="Requisition details" value={poForm.requisition_notes} onChange={(e) => setPoForm({ ...poForm, requisition_notes: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <input required dir="ltr" type="number" placeholder="Subtotal AED" value={poForm.subtotal_aed} onChange={(e) => setPoForm({ ...poForm, subtotal_aed: e.target.value })} className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <button type="submit" disabled={createPo.isPending} className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950">{t("procurement.modal.submit")}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
