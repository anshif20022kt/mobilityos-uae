import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calendar, Car, Plus, ShieldCheck, Sun, Trash2 } from "lucide-react";
import { useLanguage } from "../../app/LanguageContext";
import { useToast } from "../../components/ToastContext";
import { ApiError } from "../../lib/api";
import { validateUaePlate } from "../../lib/validation";
import type { PortalDashboardResponse, PortalGarageVehicle } from "../../types/api";
import { PortalShell } from "./PortalShell";
import { portalRequest } from "./portalApi";

const INTERVALS = [
  { km: "10,000 km", months: "6 Months", items: "Synthetic Oil & OEM Filter, Tyre Rotation, Cabin A/C Filter Check" },
  { km: "20,000 km", months: "12 Months", items: "A/C Cooling & Condenser Flush, Brake Pad Thickness Audit, Wheel Alignment" },
  { km: "40,000 km", months: "24 Months", items: "Brake Fluid Flush, High-Heat AGM Battery Load Test, Spark Plugs Inspect" },
  { km: "60,000 km", months: "36 Months", items: "Transmission Oil Service, Cooling System Hose & Radiator Check" },
];

const WARNING_LIGHTS = [
  { name: "Check Engine", severity: "Amber / Red", action: "Scan OBD diagnostics promptly; reduce highway speed if flashing." },
  { name: "Coolant Temperature", severity: "Critical", action: "Safely stop in shade; UAE 45C+ heat risks cylinder gasket failure." },
  { name: "Battery / Alternator", severity: "High", action: "High UAE heat drains cells every 18-24 months; schedule electrical check." },
  { name: "TPMS Tyre Pressure", severity: "Warning", action: "Check cold pressure (32-36 PSI) before high-speed Emirates highway travel." },
];

export function PortalMaintenancePage() {
  const { t } = useLanguage();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const { data: garage = [] } = useQuery({
    queryKey: ["portal-garage"],
    queryFn: () => portalRequest<PortalGarageVehicle[]>("/portal/garage"),
  });

  const { data: dashboard } = useQuery({
    queryKey: ["portal-dashboard"],
    queryFn: () => portalRequest<PortalDashboardResponse>("/portal/dashboard"),
  });

  const nextYear = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  const [form, setForm] = useState({
    make: "Nissan",
    model: "Patrol",
    year: "2024",
    plate_number: "DXB-B-55410",
    mulkiya_expiry: nextYear,
    insurance_expiry: nextYear,
    odometer_km: "28000",
  });
  const [err, setErr] = useState<string | null>(null);

  const addMut = useMutation({
    mutationFn: () =>
      portalRequest("/portal/garage", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          year: Number(form.year),
          odometer_km: Number(form.odometer_km),
          plate_number: form.plate_number.toUpperCase(),
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-garage"] });
      showToast({ variant: "success", title: "Saved to My Garage" });
    },
    onError: (e) => {
      setErr(e instanceof ApiError ? e.message : "Could not add vehicle");
    },
  });

  const delMut = useMutation({
    mutationFn: (id: string) => portalRequest(`/portal/garage/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-garage"] });
    },
  });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const plateErr = validateUaePlate(form.plate_number);
    if (plateErr) {
      setErr(plateErr);
      return;
    }
    setErr(null);
    addMut.mutate();
  };

  return (
    <PortalShell>
      <div className="space-y-6">
        <div className="flex items-center gap-2 text-xl font-bold text-white">
          <ShieldCheck className="h-5 w-5 text-gold-400" />
          <h1>{t("portal.maint.title")}</h1>
        </div>

        {/* Garage Health Score & Maintenance Calendar */}
        {dashboard?.garage_health && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 flex items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-gold-400">
                  {t("portal.dash.garageHealth")}
                </div>
                <div className="mt-1 text-3xl font-bold text-white">
                  <bdi dir="ltr">{dashboard.garage_health.health_score} / 100</bdi>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  {dashboard.garage_health.healthy_count} healthy • {dashboard.garage_health.expiring_soon_count} expiring &le; 30d
                </div>
              </div>
              <div className="h-16 w-16 shrink-0 rounded-full border-4 border-emerald-500/35 bg-navy-950 flex items-center justify-center font-mono text-sm font-bold text-emerald-300">
                <bdi dir="ltr">{dashboard.garage_health.health_score}%</bdi>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-2.5">
              <div className="text-xs font-bold text-white flex items-center gap-2">
                <Calendar className="h-4 w-4 text-sky-400" />
                {t("portal.dash.maintCalendar")}
              </div>
              {dashboard.garage_health.upcoming_milestones.length === 0 ? (
                <p className="text-xs text-slate-400">Add a vehicle below to populate renewal and service milestones.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  {dashboard.garage_health.upcoming_milestones.slice(0, 4).map((ms, idx) => (
                    <div key={`${ms.plate_number}-${ms.milestone_type}-${idx}`} className="rounded-xl border border-slate-800 bg-navy-950/80 px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          <bdi dir="ltr">{ms.plate_number}</bdi> • {ms.milestone_type.replace("_", " ")}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          <bdi dir="ltr">{ms.due_date}</bdi>
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                        ms.days_remaining <= 30 ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300"
                      }`}>
                        <bdi dir="ltr">{ms.days_remaining}d</bdi>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* My Garage + Renewal Countdowns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Car className="h-4 w-4 text-gold-400" />
              {t("portal.maint.garageTitle")}
            </h2>
            {garage.length === 0 ? (
              <p className="text-xs text-slate-400">Add your UAE vehicle on the right to track Mulkiya & Insurance countdowns.</p>
            ) : (
              <div className="space-y-3">
                {garage.map((g) => (
                  <div key={g.id} className="rounded-xl border border-slate-800 bg-navy-950/70 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-white">
                        <bdi dir="ltr">{g.year} {g.make} {g.model}</bdi> • <bdi dir="ltr" className="text-gold-400 font-mono">{g.plate_number}</bdi>
                      </div>
                      <div className="mt-2 space-y-1.5 text-[11px]">
                        <div>
                          <div className="flex justify-between font-mono mb-0.5">
                            <span className="text-slate-300">Mulkiya</span>
                            <span className={g.mulkiya_days_remaining <= 30 ? "text-amber-300" : "text-emerald-300"}>
                              <bdi dir="ltr">{g.mulkiya_days_remaining}d left ({g.mulkiya_expiry})</bdi>
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-navy-900 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${g.mulkiya_days_remaining <= 30 ? "bg-amber-400" : "bg-emerald-400"}`}
                              style={{ width: `${Math.max(8, Math.min(100, Math.round((g.mulkiya_days_remaining / 365) * 100)))}%` }}
                            />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between font-mono mb-0.5">
                            <span className="text-slate-300">Insurance</span>
                            <span className={g.insurance_days_remaining <= 30 ? "text-amber-300" : "text-sky-300"}>
                              <bdi dir="ltr">{g.insurance_days_remaining}d left ({g.insurance_expiry})</bdi>
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-navy-900 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${g.insurance_days_remaining <= 30 ? "bg-amber-400" : "bg-sky-400"}`}
                              style={{ width: `${Math.max(8, Math.min(100, Math.round((g.insurance_days_remaining / 365) * 100)))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${g.plate_number} from garage`}
                      onClick={() => delMut.mutate(g.id)}
                      className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Plus className="h-4 w-4 text-gold-400" />
              {t("portal.maint.addVehicle")}
            </h2>
            {err && <div className="rounded bg-rose-500/10 p-2 text-xs text-rose-300">{err}</div>}
            <form onSubmit={handleAdd} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Make" value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input required placeholder="Model" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input required type="number" min={1995} max={2027} dir="ltr" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input required dir="ltr" value={form.plate_number} onChange={(e) => setForm({ ...form, plate_number: e.target.value })} className="col-span-2 rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Mulkiya Expiry</label>
                  <input required type="date" dir="ltr" value={form.mulkiya_expiry} onChange={(e) => setForm({ ...form, mulkiya_expiry: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Insurance Expiry</label>
                  <input required type="date" dir="ltr" value={form.insurance_expiry} onChange={(e) => setForm({ ...form, insurance_expiry: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                </div>
              </div>
              <button type="submit" disabled={addMut.isPending} className="w-full rounded-lg bg-gold-500 py-2 font-semibold text-navy-950">
                {t("portal.maint.addVehicle")}
              </button>
            </form>
          </div>
        </div>

        {/* Service Intervals, Warning Lights, Mulkiya & UAE Summer Checklist */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white">Recommended UAE Service Intervals (km / months)</h3>
            <div className="divide-y divide-slate-800">
              {INTERVALS.map((iv) => (
                <div key={iv.km} className="py-2.5">
                  <div className="font-mono font-bold text-gold-400">
                    <bdi dir="ltr">{iv.km} • {iv.months}</bdi>
                  </div>
                  <div className="text-slate-300 mt-0.5">{iv.items}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400" /> Dashboard Warning Lights Explainer
            </h3>
            <div className="divide-y divide-slate-800">
              {WARNING_LIGHTS.map((wl) => (
                <div key={wl.name} className="py-2.5">
                  <div className="flex justify-between font-semibold text-white">
                    <span>{wl.name}</span>
                    <span className="text-amber-300">{wl.severity}</span>
                  </div>
                  <div className="text-slate-400 mt-0.5">{wl.action}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <h3 className="text-sm font-bold text-gold-300 flex items-center gap-1.5">
              <Sun className="h-4 w-4" /> UAE 50°C Summer Readiness Checklist
            </h3>
            <ul className="mt-2 list-disc ps-4 space-y-1 text-slate-300">
              <li>Inspect tyre tread & manufacture date code (&lt; 4 years old for RTA passing).</li>
              <li>Test AC cabin vent output below 8°C and clean cabin pollen filter monthly.</li>
              <li>Verify battery cold-cranking health before May–September peak heat.</li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-bold text-sky-300">Mulkiya & Insurance Renewal Tips</h3>
            <ul className="mt-2 list-disc ps-4 space-y-1 text-slate-300">
              <li>Settle all Salik tolls & Emirate traffic fines before RTA Tasjeel / ADNOC inspection.</li>
              <li>Renew motor insurance for 13 months to cover RTA registration buffer window.</li>
              <li>Need valet renewal assistance? Book our Mulkiya Concierge in the Services tab.</li>
            </ul>
          </div>
        </div>
      </div>
    </PortalShell>
  );
}
