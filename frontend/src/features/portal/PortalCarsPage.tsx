import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Fuel, MapPin, Search, Sparkles, Users, X } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { useToast } from "../../components/ToastContext";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { VehicleAvailabilityCalendar } from "../../components/VehicleAvailabilityCalendar";
import { ApiError } from "../../lib/api";
import type { Branch, PortalCarItem, VehicleAvailabilityCalendarResponse } from "../../types/api";
import { PortalShell } from "./PortalShell";
import { portalRequest } from "./portalApi";

const ADD_ONS = [
  { code: "gps", labelEn: "GPS Navigation (+AED 25/d)", labelAr: "نظام ملاحة GPS (+25 درهم/يوم)", rate: 25 },
  { code: "child_seat", labelEn: "Child Seat (+AED 35/d)", labelAr: "مقعد أطفال (+35 درهم/يوم)", rate: 35 },
  { code: "extra_driver", labelEn: "Extra Driver (+AED 45/d)", labelAr: "سائق إضافي (+45 درهم/يوم)", rate: 45 },
  { code: "full_insurance", labelEn: "Full Insurance SCDW (+AED 75/d)", labelAr: "تأمين شامل (+75 درهم/يوم)", rate: 75 },
] as const;

function addDaysIso(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

export function PortalCarsPage() {
  const { t, lang, isRtl } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [startDate, setStartDate] = useState(addDaysIso(1));
  const [endDate, setEndDate] = useState(addDaysIso(5));
  const [branchId, setBranchId] = useState("");
  const [category, setCategory] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [maxRate, setMaxRate] = useState(1200);
  const [selectedAddOns, setSelectedAddOns] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [activeCar, setActiveCar] = useState<PortalCarItem | null>(null);

  const validDates = Boolean(startDate && endDate && endDate > startDate);
  const queryQs = useMemo(() => {
    const qs = new URLSearchParams();
    if (validDates) {
      qs.set("start", startDate);
      qs.set("end", endDate);
    }
    if (branchId) qs.set("branch_id", branchId);
    if (category) qs.set("category", category);
    if (searchQuery.trim()) qs.set("q", searchQuery.trim());
    if (maxRate < 1200) qs.set("max_daily_rate", String(maxRate));
    if (selectedAddOns.length > 0) qs.set("add_ons", selectedAddOns.join(","));
    return qs.toString();
  }, [validDates, startDate, endDate, branchId, category, searchQuery, maxRate, selectedAddOns]);

  const { data: branches = [] } = useQuery({
    queryKey: ["portal-branches"],
    queryFn: () => portalRequest<Branch[]>("/portal/branches"),
  });

  const { data, isLoading } = useQuery({
    queryKey: ["portal-cars", queryQs],
    queryFn: () =>
      portalRequest<{
        items: PortalCarItem[];
        total: number;
        available_count: number;
        best_value_car_id?: string | null;
        best_value_reason_en?: string | null;
        best_value_reason_ar?: string | null;
      }>(`/portal/cars?${queryQs}`),
    enabled: validDates,
  });

  const items = data?.items ?? [];

  useEffect(() => {
    const targetCar = searchParams.get("car");
    if (!targetCar || items.length === 0) return;
    const match = items.find((c) => c.id === targetCar || c.slug === targetCar);
    if (match) {
      setActiveCar(match);
      const next = new URLSearchParams(searchParams);
      next.delete("car");
      setSearchParams(next, { replace: true });
    }
  }, [items, searchParams, setSearchParams]);

  // Refresh activeCar quote when add-ons change
  const refreshedActiveCar = useMemo(
    () => (activeCar ? items.find((c) => c.id === activeCar.id) ?? activeCar : null),
    [activeCar, items],
  );

  const { data: calendar } = useQuery({
    queryKey: ["portal-car-calendar", refreshedActiveCar?.id],
    queryFn: () =>
      portalRequest<VehicleAvailabilityCalendarResponse>(
        `/portal/cars/${refreshedActiveCar!.id}/calendar`,
      ),
    enabled: Boolean(refreshedActiveCar?.id),
  });

  const submitEnquiry = useMutation({
    mutationFn: () =>
      portalRequest("/portal/enquiries/rental", {
        method: "POST",
        body: JSON.stringify({
          vehicle_id: refreshedActiveCar!.id,
          branch_id: refreshedActiveCar!.branch_id,
          start_date: startDate,
          end_date: endDate,
          add_ons: selectedAddOns,
          notes: notes.trim() || undefined,
          website: honeypot || undefined,
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
      showToast({
        variant: "success",
        title: lang === "ar" ? "تم إرسال طلب الحجز" : "Rental booking enquiry sent",
        message: `${refreshedActiveCar?.make} ${refreshedActiveCar?.model}`,
      });
      setActiveCar(null);
      setNotes("");
      navigate("/portal/enquiries");
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Booking failed",
        message: err instanceof ApiError ? err.message : "Could not submit enquiry",
      });
    },
  });

  const toggleAddOn = (code: string) => {
    setSelectedAddOns((prev) =>
      prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code],
    );
  };

  return (
    <PortalShell>
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-lg font-bold text-white">{t("portal.nav.cars")}</h1>
            {data && (
              <span className="rounded-full bg-gold-500/15 px-3 py-0.5 text-xs font-mono text-gold-300">
                <bdi dir="ltr">{t("rentals.avail.count", { avail: data.available_count, total: data.total })}</bdi>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
            <input type="date" dir="ltr" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
            <input type="date" dir="ltr" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
              <option value="">{t("rentals.avail.allBranches")}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.code} — {b.emirate}</option>
              ))}
            </select>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
              <option value="">{t("rentals.avail.allCategories")}</option>
              <option value="suv">SUV</option>
              <option value="sedan">Sedan</option>
              <option value="luxury">Luxury</option>
              <option value="ev">EV</option>
              <option value="van">Van</option>
              <option value="pickup">Pickup</option>
              <option value="hatchback">Hatchback</option>
            </select>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute top-2.5 start-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("rentals.avail.searchPlaceholder")}
                className="w-full rounded-lg border border-slate-700 bg-navy-950 ps-8 pe-3 py-2 text-white"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-300">
            <span>{t("rentals.avail.maxRate")}:</span>
            <input
              type="range"
              min={100}
              max={1200}
              step={25}
              value={maxRate}
              onChange={(e) => setMaxRate(Number(e.target.value))}
              className="w-32 accent-gold-400"
            />
            <bdi dir="ltr" className="font-mono text-gold-400">
              {maxRate >= 1200 ? "All" : `≤ AED ${maxRate}`}
            </bdi>
          </div>
          {data?.best_value_car_id && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-200">
                <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span className="font-semibold">{t("portal.cars.bestValue")}:</span>
                <span>{lang === "ar" ? data.best_value_reason_ar : data.best_value_reason_en}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const winner = items.find((c) => c.id === data.best_value_car_id);
                  if (winner) setActiveCar(winner);
                }}
                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-navy-950 hover:bg-emerald-400"
              >
                {t("portal.cars.requestBooking")}
              </button>
            </div>
          )}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-64 animate-pulse rounded-xl border border-slate-800 bg-navy-900/70" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {items.map((car) => (
              <div key={car.id} className={`rounded-xl border bg-navy-900/90 p-4 flex flex-col justify-between gap-3 ${
                data?.best_value_car_id === car.id ? "border-emerald-500/60 ring-1 ring-emerald-500/20" : "border-slate-800"
              }`}>
                <div className="space-y-2.5">
                  {data?.best_value_car_id === car.id && (
                    <div className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                      <Sparkles className="h-3 w-3" /> {t("portal.cars.bestValue")}
                    </div>
                  )}
                  <VehicleIllustration
                    category={car.canonical_category}
                    colour={car.colour}
                    plateNumber={car.plate_number}
                    model={car.model}
                    slug={car.slug}
                  />
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-white">
                        <bdi dir="ltr">{car.year} {car.make} {car.model}</bdi>
                      </h2>
                      <div className="text-[11px] text-slate-400 flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-gold-400" />
                        <span>{car.branch_emirate} • <bdi dir="ltr">{car.branch_code}</bdi></span>
                      </div>
                    </div>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      car.availability_state === "available"
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                        : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                    }`}>
                      {car.availability_state === "available" ? t("rentals.avail.state.available") : car.unavailable_reason || car.availability_state}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-slate-300">
                    <span className="inline-flex items-center gap-1"><Users className="h-3 w-3 text-gold-400" />{car.seats}</span>
                    <span className="inline-flex items-center gap-1"><Fuel className="h-3 w-3 text-gold-400" />{car.fuel_type}</span>
                    <bdi dir="ltr">{car.mileage_limit_km_per_day} km/d</bdi>
                  </div>
                </div>

                <div className="border-t border-slate-800 pt-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-sm font-bold text-gold-400">
                      <bdi dir="ltr">AED {Number(car.daily_rate_aed).toLocaleString("en-AE")}</bdi>
                    </div>
                    {car.quote && (
                      <div className="text-[10px] text-slate-400 font-mono">
                        <bdi dir="ltr">{car.quote.days}d total: AED {Number(car.quote.total_aed).toLocaleString("en-AE")}</bdi>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveCar(car)}
                    className="rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950"
                  >
                    {t("rentals.avail.detailsBtn")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Booking & Add-ons Drawer */}
      {refreshedActiveCar && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70" dir={isRtl ? "rtl" : "ltr"}>
          <div className="h-full w-full max-w-lg overflow-y-auto border-s border-slate-800 bg-navy-900 p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  <bdi dir="ltr">{refreshedActiveCar.year} {refreshedActiveCar.make} {refreshedActiveCar.model}</bdi>
                </h3>
                <p className="text-xs text-slate-400">
                  {refreshedActiveCar.branch_name} • <bdi dir="ltr">{refreshedActiveCar.plate_number}</bdi>
                </p>
              </div>
              <button type="button" onClick={() => setActiveCar(null)} className="rounded border border-slate-700 p-1 text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <VehicleIllustration
              category={refreshedActiveCar.canonical_category}
              colour={refreshedActiveCar.colour}
              plateNumber={refreshedActiveCar.plate_number}
              model={refreshedActiveCar.model}
              slug={refreshedActiveCar.slug}
            />

            {/* Optional Add-ons */}
            <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-slate-200">{t("portal.cars.addOnsTitle")}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {ADD_ONS.map((ao) => {
                  const checked = selectedAddOns.includes(ao.code);
                  return (
                    <label key={ao.code} className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 cursor-pointer ${checked ? "border-gold-500/60 bg-gold-500/10 text-gold-200" : "border-slate-800 bg-navy-900 text-slate-300"}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleAddOn(ao.code)} className="accent-gold-500" />
                      <span>{lang === "ar" ? ao.labelAr : ao.labelEn}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {refreshedActiveCar.quote && (
              <div className="rounded-xl border border-gold-500/35 bg-gold-500/5 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-300">
                  <span>{refreshedActiveCar.quote.days}d Base Subtotal</span>
                  <bdi dir="ltr" className="font-mono">AED {refreshedActiveCar.quote.base_subtotal_aed}</bdi>
                </div>
                {Number(refreshedActiveCar.quote.add_ons_subtotal_aed) > 0 && (
                  <div className="flex justify-between text-slate-300">
                    <span>Add-Ons Subtotal</span>
                    <bdi dir="ltr" className="font-mono">AED {refreshedActiveCar.quote.add_ons_subtotal_aed}</bdi>
                  </div>
                )}
                <div className="flex justify-between text-slate-400">
                  <span>{t("rentals.avail.vat5")}</span>
                  <bdi dir="ltr" className="font-mono">AED {refreshedActiveCar.quote.vat_amount_aed}</bdi>
                </div>
                <div className="flex justify-between border-t border-slate-800 pt-1.5 font-bold text-white">
                  <span>{t("rentals.avail.totalVat")}</span>
                  <bdi dir="ltr" className="font-mono text-gold-400">AED {refreshedActiveCar.quote.total_aed}</bdi>
                </div>
              </div>
            )}

            {calendar?.days?.length ? (
              <VehicleAvailabilityCalendar
                days={calendar.days}
                startDate={startDate}
                endDate={endDate}
                staffMode={false}
                onSelectRange={(nextStart, nextEnd) => {
                  setStartDate(nextStart);
                  setEndDate(nextEnd);
                }}
              />
            ) : null}

            <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="sr-only" />
            <textarea
              rows={2}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("portal.cars.notesPlaceholder")}
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
            />

            <button
              type="button"
              disabled={refreshedActiveCar.availability_state !== "available" || submitEnquiry.isPending}
              onClick={() => submitEnquiry.mutate()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-400 py-2.5 text-xs font-bold text-navy-950 disabled:opacity-45"
            >
              <CheckCircle2 className="h-4 w-4" />
              {t("portal.cars.requestBooking")}
            </button>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
