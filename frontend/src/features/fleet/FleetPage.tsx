import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Car, LayoutGrid, Navigation, Plus, Table2, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { useToast } from "../../components/ToastContext";
import { ApiError, apiRequest } from "../../lib/api";
import { downloadCsv, validateUaePlate } from "../../lib/validation";
import {
  classifyVehicleCategory,
  getCategoryDisplayLabel,
  getVehicleCategoryCounts,
  matchesVehicleCategoryTab,
  type VehicleFilterTab,
} from "../../lib/vehicleCategories";
import type { Branch } from "../../types/api";

interface Vehicle {
  id: string;
  branch_id: string;
  vin: string;
  plate_number: string;
  make: string;
  model: string;
  year: number;
  category: string;
  status: string;
  daily_rate_aed: string;
  odometer_km: number;
  insurance_expiry: string;
  mulkiya_expiry: string;
  salik_tag: string | null;
  fuel_expense_aed: string;
  maintenance_expense_aed: string;
  telemetry_is_simulated: boolean;
  seats?: number | null;
  transmission?: string | null;
  fuel_type?: string | null;
  colour?: string | null;
  features?: string[] | null;
  mileage_limit_km_per_day?: number | null;
  weekly_rate_aed?: string | null;
  monthly_rate_aed?: string | null;
  deposit_aed?: string | null;
}

export function FleetPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, lang, isRtl } = useLanguage();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [classTab, setClassTab] = useState<VehicleFilterTab>("all");
  const [showAdd, setShowAdd] = useState(false);
  const [transferVeh, setTransferVeh] = useState<Vehicle | null>(null);
  const [targetBranchId, setTargetBranchId] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    vin: "",
    plate_number: "",
    make: "Toyota",
    model: "Camry Hybrid",
    year: 2025,
    category: "Executive Sedan",
    daily_rate_aed: "260",
    monthly_rate_aed: "5600",
    odometer_km: 12000,
    insurance_expiry: "2027-06-30",
    mulkiya_expiry: "2027-06-30",
  });

  const { data: summary } = useQuery({
    queryKey: ["fleet-summary", companyId, branchId],
    queryFn: () => apiRequest<{
      total_vehicles: number;
      rented_vehicles: number;
      available_vehicles: number;
      utilization_pct: number;
      expiring_within_30d: Array<{ plate_number: string; insurance_expiry: string; mulkiya_expiry: string }>;
      fuel_expense_aed: number;
      maintenance_expense_aed: number;
      salik_and_fines_aed: number;
    }>("/fleet/summary", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("fleet:read")),
  });

  const { showToast } = useToast();
  const { data: vehicles = [], refetch: refetchVehicles } = useQuery({
    queryKey: ["fleet-vehicles", companyId, branchId],
    queryFn: () => apiRequest<Vehicle[]>("/fleet/vehicles", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("fleet:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchVehicles(), 45000);

  const { data: branches = [] } = useQuery({
    queryKey: ["branches", companyId],
    queryFn: () => apiRequest<Branch[]>("/branches", { tenant: { accessToken, companyId } }),
    enabled: Boolean(accessToken && companyId && hasPermission("branches:read")),
  });

  const { data: telematics } = useQuery({
    queryKey: ["fleet-telematics", companyId, branchId],
    queryFn: () => apiRequest<{
      disclaimer: string;
      units: Array<{ vehicle_id: string; plate_number: string; make_model: string; lat: number; lng: number; speed_kmh: number; is_simulated: boolean }>;
    }>("/fleet/telematics", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("fleet:read")),
  });

  const createVeh = useMutation({
    mutationFn: () =>
      apiRequest("/fleet/vehicles", {
        method: "POST",
        tenant,
        body: JSON.stringify({
          ...form,
          daily_rate_aed: Number(form.daily_rate_aed),
          monthly_rate_aed: Number(form.monthly_rate_aed),
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["fleet-vehicles"] });
      await qc.invalidateQueries({ queryKey: ["fleet-summary"] });
      setShowAdd(false);
      setErr(null);
      showToast({
        variant: "success",
        title: t("fleet.toast.registered"),
        message: t("fleet.toast.registeredMsg", { plate: form.plate_number.toUpperCase() }),
      });
    },
    onError: (e) => {
      const msg = e instanceof ApiError ? e.message : "Failed to register vehicle";
      setErr(msg);
      showToast({ variant: "error", title: t("fleet.toast.regError"), message: msg });
    },
  });

  const handleRegisterVehicle = (e: React.FormEvent) => {
    e.preventDefault();
    const plateErr = validateUaePlate(form.plate_number);
    if (plateErr) {
      setErr(plateErr);
      return;
    }
    setErr(null);
    createVeh.mutate();
  };

  const doTransfer = useMutation({
    mutationFn: () =>
      apiRequest(`/fleet/vehicles/${transferVeh?.id}/transfer`, {
        method: "POST",
        tenant,
        body: JSON.stringify({ target_branch_id: targetBranchId, notes: "Operational branch rebalancing" }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["fleet-vehicles"] });
      showToast({
        variant: "success",
        title: t("fleet.toast.transferred"),
        message: t("fleet.toast.transferredMsg", { plate: transferVeh?.plate_number ?? "" }),
      });
      setTransferVeh(null);
    },
  });

  if (!hasPermission("fleet:read")) {
    return <AccessRestrictedCard permission="fleet:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("fleet.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("fleet.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          {hasPermission("fleet:write") && (
            <button onClick={() => { setErr(null); setShowAdd(true); }} className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950">
              <Plus className="h-3.5 w-3.5" /> {t("fleet.registerBtn")}
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: t("fleet.kpi.units"),
            val: t("fleet.kpi.avail", {
              total: summary?.total_vehicles ?? 0,
              avail: summary?.available_vehicles ?? 0,
            }),
            ltr: false,
          },
          { label: t("fleet.kpi.util"), val: `${summary?.utilization_pct ?? 0}%`, ltr: true },
          {
            label: t("fleet.kpi.maint"),
            val: `AED ${((summary?.fuel_expense_aed ?? 0) + (summary?.maintenance_expense_aed ?? 0)).toLocaleString("en-AE")}`,
            ltr: true,
          },
          {
            label: t("fleet.kpi.salik"),
            val: `AED ${(summary?.salik_and_fines_aed ?? 0).toLocaleString("en-AE")}`,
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

      {/* Expiry Alert Banner */}
      {(summary?.expiring_within_30d.length ?? 0) > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200 flex items-center gap-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <span>
            <strong>{t("fleet.expiryAlert")}</strong>{" "}
            {summary?.expiring_within_30d.map((d, idx) => (
              <span key={`${d.plate_number}-${idx}`}>
                {idx > 0 && " • "}
                <bdi dir="ltr">
                  {d.plate_number} ({d.mulkiya_expiry})
                </bdi>
              </span>
            ))}
          </span>
        </div>
      )}

      {/* Vehicle Registry */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Car className="h-4 w-4 text-gold-400" /> {t("fleet.registry")}{" "}
            <bdi dir="ltr">({vehicles.length})</bdi>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-700 bg-navy-950 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                  viewMode === "cards" ? "bg-gold-500 text-navy-950 font-semibold" : "text-slate-300 hover:text-white"
                }`}
              >
                <LayoutGrid className="h-3 w-3" /> {t("fleet.view.cards")}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                  viewMode === "table" ? "bg-gold-500 text-navy-950 font-semibold" : "text-slate-300 hover:text-white"
                }`}
              >
                <Table2 className="h-3 w-3" /> {t("fleet.view.table")}
              </button>
            </div>
            <ExportCsvButton
              disabled={vehicles.length === 0}
              onClick={() =>
                downloadCsv(
                  "mobilityos-fleet.csv",
                  ["Plate", "VIN", "Make", "Model", "Year", "Category", "Status", "Daily AED", "Odometer km", "Mulkiya Expiry"],
                  vehicles.map((v) => [
                    v.plate_number,
                    v.vin,
                    v.make,
                    v.model,
                    v.year,
                    v.category,
                    v.status,
                    v.daily_rate_aed,
                    v.odometer_km,
                    v.mulkiya_expiry,
                  ]),
                )
              }
            />
          </div>
        </div>
        {viewMode === "cards" && (
          <div className="flex flex-wrap gap-1.5 mb-4" role="tablist" aria-label={t("portal.cars.categoryClassesTitle")}>
            {(["all", "economy", "suv", "luxury", "vans_pickups"] as const).map((tab) => {
              const counts = getVehicleCategoryCounts(vehicles);
              const active = classTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setClassTab(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    active ? "bg-gold-500 text-navy-950" : "border border-slate-800 bg-navy-950 text-slate-300 hover:text-white"
                  }`}
                >
                  <span>{getCategoryDisplayLabel(tab, lang)}</span>
                  <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${active ? "bg-navy-950/20 text-navy-950" : "bg-navy-900 text-slate-400"}`}>
                    <bdi dir="ltr">{counts[tab]}</bdi>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {viewMode === "cards" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {vehicles.filter((v) => matchesVehicleCategoryTab(v, classTab)).map((v) => {
              const weekly = Number(v.weekly_rate_aed ?? Number(v.daily_rate_aed) * 6);
              const sharedClass = getCategoryDisplayLabel(classifyVehicleCategory(v), lang);
              return (
                <div key={v.id} className="rounded-xl border border-slate-800 bg-navy-950/70 p-4 space-y-3">
                  <VehicleIllustration category={v.category} colour={v.colour} plateNumber={v.plate_number} model={v.model} />
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="mb-1">
                        <span className="inline-flex rounded-full border border-gold-500/35 bg-gold-500/10 px-2 py-0.5 text-[10px] font-semibold text-gold-300">
                          {sharedClass}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-white">
                        <bdi dir="ltr">{v.year} {v.make} {v.model}</bdi>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {v.category}{v.colour ? ` • ${v.colour}` : ""}
                      </div>
                    </div>
                    <StatusBadge status={v.status} />
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] text-slate-300">
                    {v.seats && <span className="rounded bg-navy-900 px-2 py-0.5">{t("fleet.seatsCount", { count: v.seats })}</span>}
                    {v.fuel_type && <span className="rounded bg-navy-900 px-2 py-0.5">{v.fuel_type}</span>}
                    {v.mileage_limit_km_per_day && (
                      <span className="rounded bg-navy-900 px-2 py-0.5">
                        <bdi dir="ltr">{t("fleet.mileageDay", { km: v.mileage_limit_km_per_day })}</bdi>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-800 pt-2.5 text-xs">
                    <div>
                      <div className="font-mono font-bold text-gold-400">
                        <bdi dir="ltr">AED {v.daily_rate_aed} {t("rentals.avail.perDay")}</bdi>
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        <bdi dir="ltr">{t("fleet.weeklyRate")}: AED {weekly.toLocaleString("en-AE")}</bdi>
                      </div>
                    </div>
                    {hasPermission("fleet:write") && branches.length > 1 && (
                      <button
                        onClick={() => { setTransferVeh(v); setTargetBranchId(branches.find((b) => b.id !== v.branch_id)?.id || ""); }}
                        className="rounded border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-navy-800"
                      >
                        {t("fleet.transferBtn")}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">{t("fleet.col.plateVin")}</th>
                <th className="py-2 px-3">{t("fleet.col.vehicle")}</th>
                <th className="py-2 px-3">{t("fleet.col.status")}</th>
                <th className="py-2 px-3">{t("fleet.col.dailyRate")}</th>
                <th className="py-2 px-3">{t("fleet.col.odometer")}</th>
                <th className="py-2 px-3">{t("fleet.col.mulkiyaExp")}</th>
                <th className="py-2 px-3">{t("fleet.col.transfer")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {vehicles.map((v) => (
                <tr key={v.id} className="hover:bg-navy-850/60">
                  <td className="py-2.5 px-3">
                    <div className="font-mono font-semibold text-gold-400">
                      <bdi dir="ltr">{v.plate_number}</bdi>
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      <bdi dir="ltr">{v.vin}</bdi>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-slate-100">
                    <bdi dir="ltr">
                      {v.year} {v.make} {v.model}
                    </bdi>
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={v.status} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-200">
                    <bdi dir="ltr">AED {v.daily_rate_aed}</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-300">
                    <bdi dir="ltr">{v.odometer_km.toLocaleString()} km</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-300">
                    <bdi dir="ltr">{v.mulkiya_expiry}</bdi>
                  </td>
                  <td className="py-2.5 px-3">
                    {hasPermission("fleet:write") && branches.length > 1 && (
                      <button
                        onClick={() => { setTransferVeh(v); setTargetBranchId(branches.find((b) => b.id !== v.branch_id)?.id || ""); }}
                        className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-navy-800"
                      >
                        {t("fleet.transferBtn")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </div>

      {/* Simulated GPS Telematics Panel */}
      {telematics && (
        <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Navigation className="h-4 w-4 text-sky-400" /> {t("fleet.telematics")}
            </div>
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-mono text-amber-300">
              {t("fleet.simulatedBadge")}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mb-3">{telematics.disclaimer}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {telematics.units.map((u) => (
              <div key={u.vehicle_id} className="rounded-lg border border-slate-800 bg-navy-950/70 p-3 text-xs">
                <div className="font-mono font-semibold text-gold-400">
                  <bdi dir="ltr">{u.plate_number}</bdi>
                </div>
                <div className="text-slate-300 text-[11px]">{u.make_model}</div>
                <div className="mt-1.5 font-mono text-[10px] text-sky-300">
                  <bdi dir="ltr">
                    {u.lat.toFixed(4)}°N, {u.lng.toFixed(4)}°E • {u.speed_kmh} km/h
                  </bdi>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Register Vehicle Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("fleet.modal.registerTitle")}</h3>
              <button onClick={() => setShowAdd(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            {err && <div className="mb-3 rounded bg-rose-500/10 p-2 text-xs text-rose-300">{err}</div>}
            <form onSubmit={handleRegisterVehicle} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input required dir="ltr" placeholder={t("fleet.modal.vin")} value={form.vin} onChange={(e) => setForm({ ...form, vin: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input required dir="ltr" placeholder={t("fleet.modal.plate")} value={form.plate_number} onChange={(e) => setForm({ ...form, plate_number: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder={t("fleet.modal.make")} value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input required placeholder={t("fleet.modal.model")} value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input required dir="ltr" type="number" placeholder={t("fleet.modal.dailyRate")} value={form.daily_rate_aed} onChange={(e) => setForm({ ...form, daily_rate_aed: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input required dir="ltr" type="number" placeholder={t("fleet.modal.monthlyRate")} value={form.monthly_rate_aed} onChange={(e) => setForm({ ...form, monthly_rate_aed: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <button type="submit" disabled={createVeh.isPending} className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950">{t("fleet.modal.save")}</button>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Modal */}
      {transferVeh && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <h3 className="text-sm font-semibold text-white mb-3">
              {t("fleet.modal.transferTitle", { plate: transferVeh.plate_number })}
            </h3>
            <select value={targetBranchId} onChange={(e) => setTargetBranchId(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white mb-4">
              {branches.filter((b) => b.id !== transferVeh.branch_id).map((b) => (
                <option key={b.id} value={b.id}>{b.code} — {b.name}</option>
              ))}
            </select>
            <div className="flex gap-2">
              <button onClick={() => setTransferVeh(null)} className="flex-1 rounded-lg border border-slate-700 py-2 text-xs text-slate-300">{t("fleet.modal.cancel")}</button>
              <button onClick={() => doTransfer.mutate()} className="flex-1 rounded-lg bg-gold-500 py-2 text-xs font-semibold text-navy-950">{t("fleet.modal.confirmTransfer")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
