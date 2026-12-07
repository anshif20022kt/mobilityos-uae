import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, MessageSquare, Plus, Search, Users, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { DataQualityBadge, StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { ApiError, apiRequest } from "../../lib/api";
import { detectLowQualityText, downloadCsv, validateUaePhone, validateUaeTrn } from "../../lib/validation";

interface Customer {
  id: string;
  branch_id: string;
  customer_type: string;
  name: string;
  trade_license_no: string | null;
  trn: string | null;
  email: string | null;
  phone: string;
  emirate: string;
  segment: string;
  credit_limit_aed: string;
  lifetime_value_aed: string;
  churn_risk_score: string;
  status: string;
}

interface Opportunity {
  id: string;
  customer_id: string;
  title: string;
  stage: string;
  estimated_value_aed: string;
  probability_pct: number;
  quotation_ref: string | null;
}

interface CrmSummary {
  total_customers: number;
  corporate_customers: number;
  open_opportunities: number;
  pipeline_value_aed: number;
  conversion_rate_pct: number;
  total_ltv_aed: number;
  avg_churn_risk_score: number;
  whatsapp_adapter_mode: string;
}

export function CrmPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [search, setSearch] = useState("");
  const [showCustModal, setShowCustModal] = useState(false);
  const [showOppModal, setShowOppModal] = useState(false);
  const [selectedCustId, setSelectedCustId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [custForm, setCustForm] = useState({
    customer_type: "corporate",
    name: "",
    trade_license_no: "",
    trn: "",
    email: "",
    phone: "+971 50 ",
    emirate: "Dubai",
    segment: "Corporate Fleet",
  });

  const [oppForm, setOppForm] = useState({
    customer_id: "",
    title: "",
    stage: "qualified",
    estimated_value_aed: "150000",
    probability_pct: 40,
  });

  const { data: summary } = useQuery({
    queryKey: ["crm-summary", companyId, branchId],
    queryFn: () => apiRequest<CrmSummary>("/crm/summary", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("crm:read")),
  });

  const { showToast } = useToast();
  const { data: customers = [], refetch: refetchCustomers } = useQuery({
    queryKey: ["crm-customers", companyId, branchId],
    queryFn: () => apiRequest<Customer[]>("/crm/customers", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("crm:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchCustomers(), 45000);

  const { data: opportunities = [] } = useQuery({
    queryKey: ["crm-opps", companyId, branchId],
    queryFn: () => apiRequest<Opportunity[]>("/crm/opportunities", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("crm:read")),
  });

  const { data: c360 } = useQuery({
    queryKey: ["crm-360", selectedCustId],
    queryFn: () => apiRequest<{
      customer: Customer;
      opportunities: Opportunity[];
      interactions: Array<{ id: string; channel: string; summary: string; created_at: string }>;
      contracts_count: number;
      invoices_total_aed: number;
      outstanding_aed: number;
    }>(`/crm/customers/${selectedCustId}/360`, { tenant }),
    enabled: Boolean(selectedCustId && accessToken && hasPermission("crm:read")),
  });

  const createCust = useMutation({
    mutationFn: () =>
      apiRequest("/crm/customers", {
        method: "POST",
        tenant,
        body: JSON.stringify({
          ...custForm,
          trade_license_no: custForm.trade_license_no || null,
          trn: custForm.trn || null,
          email: custForm.email || null,
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["crm-customers"] });
      await qc.invalidateQueries({ queryKey: ["crm-summary"] });
      setShowCustModal(false);
      setErrorMsg(null);
      showToast({
        variant: "success",
        title: t("crm.toast.created"),
        message: t("crm.toast.createdMsg", { name: custForm.name }),
      });
    },
    onError: (e) => {
      const msg = e instanceof ApiError ? e.message : "Failed to create customer";
      setErrorMsg(msg);
      showToast({ variant: "error", title: t("crm.toast.valErr"), message: msg });
    },
  });

  const handleSubmitCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const phoneErr = validateUaePhone(custForm.phone);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      return;
    }
    const trnErr = validateUaeTrn(custForm.trn);
    if (trnErr) {
      setErrorMsg(trnErr);
      return;
    }
    setErrorMsg(null);
    createCust.mutate();
  };

  const createOpp = useMutation({
    mutationFn: () =>
      apiRequest("/crm/opportunities", {
        method: "POST",
        tenant,
        body: JSON.stringify({
          ...oppForm,
          estimated_value_aed: Number(oppForm.estimated_value_aed),
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["crm-opps"] });
      await qc.invalidateQueries({ queryKey: ["crm-summary"] });
      setShowOppModal(false);
      setErrorMsg(null);
    },
    onError: (e) => setErrorMsg(e instanceof ApiError ? e.message : "Failed to create opportunity"),
  });

  const advanceStage = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: string }) =>
      apiRequest(`/crm/opportunities/${id}`, {
        method: "PATCH",
        tenant,
        body: JSON.stringify({ stage, probability_pct: stage === "won" ? 100 : 75 }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["crm-opps"] });
      await qc.invalidateQueries({ queryKey: ["crm-summary"] });
    },
  });

  const filtered = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.emirate.toLowerCase().includes(search.toLowerCase()) ||
      c.segment.toLowerCase().includes(search.toLowerCase())
  );

  if (!hasPermission("crm:read")) {
    return <AccessRestrictedCard permission="crm:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("crm.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("crm.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          {hasPermission("crm:write") && (
            <>
              <button
                onClick={() => {
                  setErrorMsg(null);
                  setShowCustModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950"
              >
                <Plus className="h-3.5 w-3.5" /> {t("crm.newCustomer")}
              </button>
              <button
                onClick={() => {
                  setErrorMsg(null);
                  setOppForm((p) => ({ ...p, customer_id: customers[0]?.id || "" }));
                  setShowOppModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-navy-900 hover:bg-navy-800 px-3.5 py-2 text-xs font-medium text-slate-200"
              >
                <Plus className="h-3.5 w-3.5" /> {t("crm.newOpportunity")}
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: t("crm.kpi.total"),
            val: t("crm.kpi.totalVal", { total: summary?.total_customers ?? 0, corp: summary?.corporate_customers ?? 0 }),
            ltr: false,
          },
          {
            label: t("crm.kpi.pipeline"),
            val: `AED ${(summary?.pipeline_value_aed ?? 0).toLocaleString("en-AE")}`,
            ltr: true,
          },
          { label: t("crm.kpi.conversion"), val: `${summary?.conversion_rate_pct ?? 0}%`, ltr: true },
          {
            label: t("crm.kpi.ltv"),
            val: `AED ${(summary?.total_ltv_aed ?? 0).toLocaleString("en-AE")}`,
            ltr: true,
          },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className="mt-2 text-lg font-bold text-white font-mono">
              {k.ltr ? <bdi dir="ltr">{k.val}</bdi> : k.val}
            </div>
          </div>
        ))}
      </div>

      {/* Customers Table */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Users className="h-4 w-4 text-gold-400" /> {t("crm.registry")} <bdi dir="ltr">({filtered.length})</bdi>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute start-3 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("crm.searchPlaceholder")}
                className="w-full rounded-lg border border-slate-700 bg-navy-950 ps-8 pe-3 py-1.5 text-xs text-white"
              />
            </div>
            <ExportCsvButton
              disabled={filtered.length === 0}
              onClick={() =>
                downloadCsv(
                  "mobilityos-customers.csv",
                  ["Name", "Type", "Segment", "Emirate", "Phone", "Trade Licence", "TRN", "LTV AED", "Churn Risk %"],
                  filtered.map((c) => [
                    c.name,
                    c.customer_type,
                    c.segment,
                    c.emirate,
                    c.phone,
                    c.trade_license_no ?? "",
                    c.trn ?? "",
                    c.lifetime_value_aed,
                    c.churn_risk_score,
                  ]),
                )
              }
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2.5 px-3">{t("crm.col.customer")}</th>
                <th className="py-2.5 px-3">{t("crm.col.segment")}</th>
                <th className="py-2.5 px-3">{t("crm.col.emirate")}</th>
                <th className="py-2.5 px-3">{t("crm.col.licTrn")}</th>
                <th className="py-2.5 px-3">{t("crm.col.ltv")}</th>
                <th className="py-2.5 px-3">{t("crm.col.churn")}</th>
                <th className="py-2.5 px-3">{t("crm.col.view360")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filtered.map((c) => (
                <tr key={c.id} className="hover:bg-navy-850/60">
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-white">{c.name}</span>
                      <DataQualityBadge
                        reason={
                          detectLowQualityText(c.name, "Customer name") ??
                          detectLowQualityText(c.trade_license_no, "Trade Licence")
                        }
                      />
                    </div>
                    <div className="text-[11px] text-slate-400">
                      <bdi dir="ltr">{c.phone}</bdi>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-slate-300">
                    <span>{c.customer_type === "corporate" ? t("crm.corporate") : t("crm.individual")}</span> • {c.segment}
                  </td>
                  <td className="py-3 px-3 text-sky-300">{c.emirate}</td>
                  <td className="py-3 px-3 font-mono text-[11px] text-slate-400">
                    <bdi dir="ltr">
                      {c.trade_license_no ?? t("crm.individual")} {c.trn ? `• TRN ${c.trn}` : ""}
                    </bdi>
                  </td>
                  <td className="py-3 px-3 font-mono text-gold-400">
                    <bdi dir="ltr">AED {Number(c.lifetime_value_aed).toLocaleString("en-AE")}</bdi>
                  </td>
                  <td className="py-3 px-3 font-mono">
                    <span className={Number(c.churn_risk_score) >= 25 ? "text-amber-400" : "text-emerald-400"}>
                      <bdi dir="ltr">{c.churn_risk_score}%</bdi>
                    </span>
                  </td>
                  <td className="py-3 px-3">
                    <button
                      onClick={() => setSelectedCustId(c.id)}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-sky-300 hover:bg-navy-800"
                    >
                      <Eye className="h-3 w-3" /> {t("crm.col.view360")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sales Pipeline */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-white">
            {t("crm.pipelineTitle")} <bdi dir="ltr">({opportunities.length})</bdi>
          </h2>
          <ExportCsvButton
            disabled={opportunities.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-crm-pipeline.csv",
                ["Title", "Stage", "Estimated Value AED", "Probability %", "Quotation Ref"],
                opportunities.map((o) => [
                  o.title,
                  o.stage,
                  o.estimated_value_aed,
                  o.probability_pct,
                  o.quotation_ref ?? "",
                ]),
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">{t("crm.col.opp")}</th>
                <th className="py-2 px-3">{t("crm.col.stage")}</th>
                <th className="py-2 px-3">{t("crm.col.estVal")}</th>
                <th className="py-2 px-3">{t("crm.col.prob")}</th>
                <th className="py-2 px-3">{t("crm.col.quotation")}</th>
                <th className="py-2 px-3">{t("crm.col.action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {opportunities.map((o) => (
                <tr key={o.id}>
                  <td className="py-2.5 px-3 font-medium text-slate-100">{o.title}</td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={o.stage} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-gold-400">
                    <bdi dir="ltr">AED {Number(o.estimated_value_aed).toLocaleString("en-AE")}</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-300">
                    <bdi dir="ltr">{o.probability_pct}%</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-400">
                    <bdi dir="ltr">{o.quotation_ref ?? "—"}</bdi>
                  </td>
                  <td className="py-2.5 px-3">
                    {hasPermission("crm:write") && o.stage !== "won" && (
                      <button
                        onClick={() => advanceStage.mutate({ id: o.id, stage: "won" })}
                        className="rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/30"
                      >
                        {t("crm.markWon")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Customer 360 Modal */}
      {selectedCustId && c360 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-navy-900 p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                {t("crm.modal.360Title", { name: c360.customer.name })}
              </h3>
              <button onClick={() => setSelectedCustId(null)} className="text-slate-400 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-navy-950 p-3 border border-slate-800">
                <div className="text-slate-400">{t("crm.modal.contracts")}</div>
                <div className="mt-1 font-mono font-bold text-white"><bdi dir="ltr">{c360.contracts_count}</bdi></div>
              </div>
              <div className="rounded-lg bg-navy-950 p-3 border border-slate-800">
                <div className="text-slate-400">{t("crm.modal.totalBilled")}</div>
                <div className="mt-1 font-mono font-bold text-gold-400"><bdi dir="ltr">AED {c360.invoices_total_aed.toLocaleString("en-AE")}</bdi></div>
              </div>
              <div className="rounded-lg bg-navy-950 p-3 border border-slate-800">
                <div className="text-slate-400">{t("crm.modal.outstandingAr")}</div>
                <div className="mt-1 font-mono font-bold text-amber-300"><bdi dir="ltr">AED {c360.outstanding_aed.toLocaleString("en-AE")}</bdi></div>
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-200 mb-2 flex items-center gap-1.5">
                <MessageSquare className="h-3.5 w-3.5 text-emerald-400" /> {t("crm.modal.interactions")}
              </div>
              <div className="space-y-2">
                {c360.interactions.length === 0 ? (
                  <div className="text-xs text-slate-500">{t("crm.modal.noInteractions")}</div>
                ) : (
                  c360.interactions.map((i) => (
                    <div key={i.id} className="rounded-lg border border-slate-800 bg-navy-950/70 p-2.5 text-xs">
                      <span className="font-mono uppercase text-[10px] text-sky-400">{i.channel}</span>
                      <div className="mt-1 text-slate-200">{i.summary}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Customer Modal */}
      {showCustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("crm.modal.newCustomer")}</h3>
              <button onClick={() => setShowCustModal(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            {errorMsg && <div className="mb-3 rounded bg-rose-500/10 p-2 text-xs text-rose-300">{errorMsg}</div>}
            <form onSubmit={handleSubmitCustomer} className="space-y-3 text-xs">
              <input required placeholder="Customer / Company Name" value={custForm.name} onChange={(e) => setCustForm({ ...custForm, name: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <div className="grid grid-cols-2 gap-2">
                <select value={custForm.customer_type} onChange={(e) => setCustForm({ ...custForm, customer_type: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                  <option value="corporate">{t("crm.corporate")}</option>
                  <option value="individual">{t("crm.individual")}</option>
                </select>
                <select value={custForm.emirate} onChange={(e) => setCustForm({ ...custForm, emirate: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                  {["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Al Ain"].map((em) => <option key={em} value={em}>{em}</option>)}
                </select>
              </div>
              <input required dir="ltr" placeholder="UAE Phone (+971 ...)" value={custForm.phone} onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })} className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <div className="grid grid-cols-2 gap-2">
                <input dir="ltr" placeholder="Trade Licence (optional)" value={custForm.trade_license_no} onChange={(e) => setCustForm({ ...custForm, trade_license_no: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input dir="ltr" placeholder="TRN (15 digits)" value={custForm.trn} onChange={(e) => setCustForm({ ...custForm, trn: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <button type="submit" disabled={createCust.isPending} className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950">{t("crm.modal.createCustomer")}</button>
            </form>
          </div>
        </div>
      )}

      {/* Create Opportunity Modal */}
      {showOppModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("crm.modal.newOpp")}</h3>
              <button onClick={() => setShowOppModal(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createOpp.mutate(); }} className="space-y-3 text-xs">
              <select required value={oppForm.customer_id} onChange={(e) => setOppForm({ ...oppForm, customer_id: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input required placeholder="Deal Title" value={oppForm.title} onChange={(e) => setOppForm({ ...oppForm, title: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <input required dir="ltr" type="number" placeholder="Estimated Value (AED)" value={oppForm.estimated_value_aed} onChange={(e) => setOppForm({ ...oppForm, estimated_value_aed: e.target.value })} className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <button type="submit" disabled={createOpp.isPending} className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950">{t("crm.modal.createOpp")}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
