import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Wrench } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { useToast } from "../../components/ToastContext";
import { ApiError } from "../../lib/api";
import { validateUaePlate } from "../../lib/validation";
import type { Branch, PortalServiceItem } from "../../types/api";
import { PortalShell } from "./PortalShell";
import { portalRequest } from "./portalApi";

export function PortalServicesPage() {
  const { t, lang } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: services = [] } = useQuery({
    queryKey: ["portal-services"],
    queryFn: () => portalRequest<PortalServiceItem[]>("/portal/services"),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ["portal-branches"],
    queryFn: () => portalRequest<Branch[]>("/portal/branches"),
  });

  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const [form, setForm] = useState({
    service_type: "SRV-OIL-FILTER",
    branch_id: "",
    vehicle_make: "Toyota",
    vehicle_model: "Camry",
    vehicle_year: "2024",
    vehicle_plate: "DXB-A-48210",
    preferred_date: tomorrow,
    notes: "",
    website: "",
  });
  const [err, setErr] = useState<string | null>(null);

  const bookMut = useMutation({
    mutationFn: () =>
      portalRequest("/portal/enquiries/service", {
        method: "POST",
        body: JSON.stringify({
          service_type: form.service_type,
          branch_id: form.branch_id || branches[0]?.id || undefined,
          vehicle_make: form.vehicle_make,
          vehicle_model: form.vehicle_model,
          vehicle_year: Number(form.vehicle_year),
          vehicle_plate: form.vehicle_plate.toUpperCase(),
          preferred_date: form.preferred_date,
          notes: form.notes || undefined,
          website: form.website || undefined,
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
      showToast({
        variant: "success",
        title: lang === "ar" ? "تم استلام طلب الصيانة" : "Service booking submitted",
        message: `${form.vehicle_make} ${form.vehicle_model} (${form.vehicle_plate.toUpperCase()})`,
      });
      navigate("/portal/enquiries");
    },
    onError: (e) => {
      setErr(e instanceof ApiError ? e.message : "Could not submit service booking");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const plateErr = validateUaePlate(form.vehicle_plate);
    if (plateErr) {
      setErr(plateErr);
      return;
    }
    setErr(null);
    bookMut.mutate();
  };

  return (
    <PortalShell>
      <div className="space-y-6">
        <div className="flex items-center gap-2 text-xl font-bold text-white">
          <Wrench className="h-5 w-5 text-gold-400" />
          <h1>{t("portal.services.title")}</h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {services.map((srv) => {
              const selected = form.service_type === srv.code;
              return (
                <button
                  key={srv.id}
                  type="button"
                  onClick={() => setForm({ ...form, service_type: srv.code })}
                  className={`text-start rounded-xl border p-4 transition-colors space-y-2 ${
                    selected
                      ? "border-gold-500 bg-gold-500/10"
                      : "border-slate-800 bg-navy-900/90 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-bold text-white">
                      {lang === "ar" ? srv.name_ar : srv.name_en}
                    </span>
                    <span className="shrink-0 font-mono text-xs font-bold text-gold-400">
                      <bdi dir="ltr">AED {srv.indicative_price_aed}</bdi>
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {lang === "ar" ? srv.description_ar : srv.description_en}
                  </p>
                  <div className="flex items-center gap-1.5 text-[11px] text-sky-300">
                    <Clock className="h-3 w-3" />
                    <bdi dir="ltr">{srv.duration_minutes} mins</bdi>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-4 sticky top-20">
              <h2 className="text-base font-bold text-white">{t("portal.services.bookTitle")}</h2>
              {err && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                  {err}
                </div>
              )}
              <form onSubmit={handleSubmit} className="space-y-3 text-xs">
                <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} className="sr-only" />
                <div>
                  <label className="block text-slate-400 mb-1">Service Package</label>
                  <select
                    value={form.service_type}
                    onChange={(e) => setForm({ ...form, service_type: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  >
                    {services.map((s) => (
                      <option key={s.code} value={s.code}>
                        {lang === "ar" ? s.name_ar : s.name_en} (AED {s.indicative_price_aed})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Emirate Workshop Branch</label>
                  <select
                    value={form.branch_id}
                    onChange={(e) => setForm({ ...form, branch_id: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>{b.code} — {b.name} ({b.emirate})</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input required placeholder="Make" value={form.vehicle_make} onChange={(e) => setForm({ ...form, vehicle_make: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                  <input required placeholder="Model" value={form.vehicle_model} onChange={(e) => setForm({ ...form, vehicle_model: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input required type="number" min={1995} max={2027} dir="ltr" placeholder="Year" value={form.vehicle_year} onChange={(e) => setForm({ ...form, vehicle_year: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                  <input required dir="ltr" placeholder="DXB-A-48210" value={form.vehicle_plate} onChange={(e) => setForm({ ...form, vehicle_plate: e.target.value })} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Preferred Appointment Date</label>
                  <input required type="date" dir="ltr" min={new Date().toISOString().slice(0, 10)} value={form.preferred_date} onChange={(e) => setForm({ ...form, preferred_date: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                </div>

                <textarea rows={2} maxLength={1000} placeholder="Symptoms or valet pickup instructions..." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />

                <button type="submit" disabled={bookMut.isPending} className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-gold-500 hover:bg-gold-400 py-2.5 font-semibold text-navy-950 disabled:opacity-50">
                  <CheckCircle2 className="h-4 w-4" />
                  {t("portal.services.submitBtn")}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </PortalShell>
  );
}
