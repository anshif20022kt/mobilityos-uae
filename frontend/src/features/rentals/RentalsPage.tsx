import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, CalendarClock, Car, FileDown, FileSpreadsheet, Plus, RotateCcw, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { API_BASE_URL, ApiError, apiRequest } from "../../lib/api";
import { downloadAuthorizedPdf, downloadCsv } from "../../lib/validation";
import type { AvailableVehicleItem, Branch } from "../../types/api";
import { AvailableCarsTab } from "./AvailableCarsTab";
import { RentalTrackerTab } from "./RentalTrackerTab";

interface RentalContract {
  id: string;
  contract_number: string;
  customer_id: string;
  vehicle_id: string;
  driver_name: string;
  driver_license_no: string;
  start_date: string;
  end_date: string;
  daily_rate_aed: string;
  subtotal_aed: string;
  vat_amount_aed: string;
  total_aed: string;
  paid_aed: string;
  status: string;
}

export function RentalsPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const activeTab: "available" | "agreements" | "tracker" =
    tabParam === "available" ? "available" : tabParam === "tracker" ? "tracker" : "agreements";
  const tenant = { accessToken, companyId, branchId };
  const [showCreate, setShowCreate] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    customer_id: "",
    vehicle_id: "",
    driver_name: "",
    driver_license_no: "DXB-DL-",
    start_date: new Date().toISOString().slice(0, 10),
    end_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    deposit_aed: "2500",
  });

  const { data: summary } = useQuery({
    queryKey: ["rentals-summary", companyId, branchId],
    queryFn: () => apiRequest<{
      total_contracts: number;
      active_contracts: number;
      overdue_contracts: number;
      contracted_revenue_aed: number;
      deposits_held_aed: number;
    }>("/rentals/summary", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("rentals:read")),
  });

  const { showToast } = useToast();
  const { data: contracts = [], refetch: refetchContracts } = useQuery({
    queryKey: ["rentals-contracts", companyId, branchId],
    queryFn: () => apiRequest<RentalContract[]>("/rentals/contracts", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("rentals:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchContracts(), 45000);

  const { data: customers = [] } = useQuery({
    queryKey: ["crm-customers", companyId, branchId],
    queryFn: () => apiRequest<Array<{ id: string; name: string }>>("/crm/customers", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("crm:read")),
  });

  const { data: vehicles = [] } = useQuery({
    queryKey: ["fleet-vehicles", companyId, branchId],
    queryFn: () => apiRequest<Array<{ id: string; plate_number: string; make: string; model: string; status: string; daily_rate_aed: string }>>("/fleet/vehicles", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("fleet:read")),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ["branches", companyId],
    queryFn: () => apiRequest<Branch[]>("/branches", { tenant: { accessToken, companyId } }),
    enabled: Boolean(accessToken && companyId && hasPermission("branches:read")),
  });

  const availVehicles = vehicles.filter((v) => v.status === "available");

  const setActiveTab = (tab: "available" | "agreements" | "tracker") => {
    const next = new URLSearchParams(searchParams);
    if (tab === "available" || tab === "tracker") next.set("tab", tab);
    else next.delete("tab");
    setSearchParams(next, { replace: true });
  };

  const handleBookFromAvailability = (veh: AvailableVehicleItem, sDate: string, eDate: string) => {
    setErr(null);
    setForm((p) => ({
      ...p,
      customer_id: p.customer_id || customers[0]?.id || "",
      vehicle_id: veh.id,
      start_date: sDate || p.start_date,
      end_date: eDate || p.end_date,
      deposit_aed: String(Math.round(Number(veh.deposit_aed) || 2500)),
    }));
    setShowCreate(true);
    showToast({
      variant: "info",
      title: t("rentals.avail.toastPrefilled"),
      message: t("rentals.avail.toastPrefilledMsg", {
        vehicle: `${veh.year} ${veh.make} ${veh.model}`,
        plate: veh.plate_number,
      }),
    });
  };

  const createContract = useMutation({
    mutationFn: () =>
      apiRequest("/rentals/contracts", {
        method: "POST",
        tenant,
        body: JSON.stringify({ ...form, deposit_aed: Number(form.deposit_aed) }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["rentals-contracts"] });
      await qc.invalidateQueries({ queryKey: ["rentals-summary"] });
      await qc.invalidateQueries({ queryKey: ["rentals-available-vehicles"] });
      await qc.invalidateQueries({ queryKey: ["fleet-vehicles"] });
      await qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setShowCreate(false);
      setErr(null);
      showToast({ variant: "success", title: t("rentals.toast.issued"), message: t("rentals.toast.issuedMsg") });
    },
    onError: (e) => {
      const msg = e instanceof ApiError ? e.message : "Failed to create rental contract";
      setErr(msg);
      showToast({ variant: "error", title: "Contract error", message: msg });
    },
  });

  const returnVehicle = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/rentals/contracts/${id}/return`, {
        method: "POST",
        tenant,
        body: JSON.stringify({ return_notes: "Inspection passed on return", extra_charges_aed: 0 }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["rentals-contracts"] });
      await qc.invalidateQueries({ queryKey: ["rentals-summary"] });
      await qc.invalidateQueries({ queryKey: ["rentals-available-vehicles"] });
      await qc.invalidateQueries({ queryKey: ["fleet-vehicles"] });
      await qc.invalidateQueries({ queryKey: ["finance-invoices"] });
      await qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
      showToast({ variant: "success", title: t("rentals.toast.returned"), message: t("rentals.toast.returnedMsg") });
    },
  });

  if (!hasPermission("rentals:read")) {
    return <AccessRestrictedCard permission="rentals:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("rentals.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("rentals.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          {hasPermission("rentals:write") && (
            <button
              onClick={() => {
                setErr(null);
                setForm((p) => ({
                  ...p,
                  customer_id: customers[0]?.id || "",
                  vehicle_id: availVehicles[0]?.id || "",
                }));
                setShowCreate(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950"
            >
              <Plus className="h-3.5 w-3.5" /> {t("rentals.newBtn")}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: t("rentals.kpi.active"), val: `${summary?.active_contracts ?? 0}` },
          { label: t("rentals.kpi.overdue"), val: `${summary?.overdue_contracts ?? 0}` },
          { label: t("rentals.kpi.revenue"), val: `AED ${(summary?.contracted_revenue_aed ?? 0).toLocaleString("en-AE")}` },
          { label: t("rentals.kpi.deposits"), val: `AED ${(summary?.deposits_held_aed ?? 0).toLocaleString("en-AE")}` },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className="mt-2 text-lg font-bold text-white font-mono">
              <bdi dir="ltr">{k.val}</bdi>
            </div>
          </div>
        ))}
      </div>

      {(summary?.overdue_contracts ?? 0) > 0 && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" />
          <span>{t("rentals.overdueBanner", { count: summary?.overdue_contracts ?? 0 })}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("available")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === "available"
              ? "bg-gold-500 text-navy-950"
              : "border border-slate-800 bg-navy-900 text-slate-300 hover:text-white"
          }`}
        >
          <Car className="h-3.5 w-3.5" /> {t("rentals.tab.available")}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("agreements")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === "agreements"
              ? "bg-gold-500 text-navy-950"
              : "border border-slate-800 bg-navy-900 text-slate-300 hover:text-white"
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" /> {t("rentals.tab.agreements")}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("tracker")}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === "tracker"
              ? "bg-gold-500 text-navy-950"
              : "border border-slate-800 bg-navy-900 text-slate-300 hover:text-white"
          }`}
        >
          <CalendarClock className="h-3.5 w-3.5" /> {t("rentals.tab.tracker")}
        </button>
      </div>

      {activeTab === "available" ? (
        <AvailableCarsTab
          tenant={tenant}
          branches={branches}
          canBook={hasPermission("rentals:write")}
          onBookNow={handleBookFromAvailability}
        />
      ) : activeTab === "tracker" ? (
        <RentalTrackerTab
          tenant={tenant}
          branches={branches}
          canManage={hasPermission("rentals:write")}
        />
      ) : (
      <>
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <FileSpreadsheet className="h-4 w-4 text-gold-400" /> {t("rentals.tableTitle")} <bdi dir="ltr">({contracts.length})</bdi>
          </div>
          <ExportCsvButton
            disabled={contracts.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-rentals.csv",
                ["Contract #", "Driver", "Licence", "Start", "End", "Subtotal AED", "VAT AED", "Total AED", "Status"],
                contracts.map((c) => [
                  c.contract_number,
                  c.driver_name,
                  c.driver_license_no,
                  c.start_date,
                  c.end_date,
                  c.subtotal_aed,
                  c.vat_amount_aed,
                  c.total_aed,
                  c.status,
                ]),
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">{t("rentals.col.contract")}</th>
                <th className="py-2 px-3">{t("rentals.col.driver")}</th>
                <th className="py-2 px-3">{t("rentals.col.period")}</th>
                <th className="py-2 px-3">{t("rentals.col.subtotal")}</th>
                <th className="py-2 px-3">{t("rentals.col.vat")}</th>
                <th className="py-2 px-3">{t("rentals.col.total")}</th>
                <th className="py-2 px-3">{t("rentals.col.status")}</th>
                <th className="py-2 px-3">{t("rentals.col.action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {contracts.map((c) => (
                <tr key={c.id} className="hover:bg-navy-850/60">
                  <td className="py-2.5 px-3 font-mono font-semibold text-gold-400">
                    <bdi dir="ltr">{c.contract_number}</bdi>
                  </td>
                  <td className="py-2.5 px-3 text-slate-200">
                    <div>{c.driver_name}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      <bdi dir="ltr">{c.driver_license_no}</bdi>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300">
                    <bdi dir="ltr">{c.start_date} → {c.end_date}</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-300">
                    <bdi dir="ltr">AED {Number(c.subtotal_aed).toLocaleString("en-AE")}</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-400">
                    <bdi dir="ltr">AED {Number(c.vat_amount_aed).toLocaleString("en-AE")}</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-white font-semibold">
                    <bdi dir="ltr">AED {Number(c.total_aed).toLocaleString("en-AE")}</bdi>
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="py-2.5 px-3 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void downloadAuthorizedPdf(
                          API_BASE_URL,
                          `/rentals/contracts/${c.id}/pdf`,
                          `${c.contract_number}.pdf`,
                          tenant,
                        ).then(() =>
                          showToast({ variant: "success", title: `Exported ${c.contract_number}.pdf` }),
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
                      <FileDown className="h-3 w-3" /> {t("rentals.pdfBtn")}
                    </button>
                    {hasPermission("rentals:write") && c.status !== "completed" && (
                      <button
                        onClick={() => returnVehicle.mutate(c.id)}
                        className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/30"
                      >
                        <RotateCcw className="h-3 w-3" /> {t("rentals.returnBtn")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("rentals.modal.title")}</h3>
              <button onClick={() => setShowCreate(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            {err && <div className="mb-3 rounded bg-rose-500/10 p-2 text-xs text-rose-300">{err}</div>}
            <form onSubmit={(e) => { e.preventDefault(); createContract.mutate(); }} className="space-y-3 text-xs">
              <select required value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select required value={form.vehicle_id} onChange={(e) => setForm({ ...form, vehicle_id: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                {availVehicles.length === 0 ? <option value="">{t("rentals.modal.noVehicles")}</option> : availVehicles.map((v) => (
                  <option key={v.id} value={v.id}>{v.plate_number} — {v.make} {v.model} (AED {v.daily_rate_aed}/day)</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Driver Name" value={form.driver_name} onChange={(e) => setForm({ ...form, driver_name: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input required dir="ltr" placeholder="UAE Licence #" value={form.driver_license_no} onChange={(e) => setForm({ ...form, driver_license_no: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="date" dir="ltr" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input type="date" dir="ltr" required value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-1">{t("fleet.deposit")} (AED)</label>
                <input
                  type="number"
                  min={0}
                  step="50"
                  dir="ltr"
                  required
                  value={form.deposit_aed}
                  onChange={(e) => setForm({ ...form, deposit_aed: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                />
              </div>
              <button type="submit" disabled={createContract.isPending || availVehicles.length === 0} className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950 disabled:opacity-50">
                {t("rentals.modal.submit")}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
