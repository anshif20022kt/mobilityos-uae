import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCircle2, Fuel, MapPin, RotateCcw, Sparkles, Tag, Users, X } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { useToast } from "../../components/ToastContext";
import { VehicleAvailabilityCalendar } from "../../components/VehicleAvailabilityCalendar";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { ApiError } from "../../lib/api";
import {
  classifyVehicleCategory,
  computeRateTiers,
  getCategoryDisplayLabel,
  getVehicleCategoryCounts,
  matchesVehicleCategoryTab,
  type VehicleFilterTab,
} from "../../lib/vehicleCategories";
import type { Branch, PortalCarItem, VehicleAvailabilityCalendarResponse } from "../../types/api";
import {
  HighlightedText,
  PortalCarsSearchPanel,
  type TypeaheadSuggestion,
} from "./PortalCarsSearchPanel";
import { PortalShell } from "./PortalShell";
import { portalRequest } from "./portalApi";

const ADD_ONS = [
  { code: "gps", labelEn: "GPS Navigation (+AED 25/d)", labelAr: "نظام ملاحة GPS (+25 درهم/يوم)", rate: 25 },
  { code: "child_seat", labelEn: "Child Seat (+AED 35/d)", labelAr: "مقعد أطفال (+35 درهم/يوم)", rate: 35 },
  { code: "extra_driver", labelEn: "Extra Driver (+AED 45/d)", labelAr: "سائق إضافي (+45 درهم/يوم)", rate: 45 },
  { code: "full_insurance", labelEn: "Full Insurance SCDW (+AED 75/d)", labelAr: "تأمين شامل (+75 درهم/يوم)", rate: 75 },
] as const;

const CATEGORY_TABS: VehicleFilterTab[] = ["all", "economy", "suv", "luxury", "vans_pickups"];

type SortOption = "available_first" | "price_asc" | "price_desc" | "best_value";

function addDaysIso(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

function normalizeUrlTab(raw: string | null): VehicleFilterTab {
  const low = (raw || "").toLowerCase().trim();
  if (low === "economy" || low === "suv" || low === "luxury" || low === "vans_pickups" || low === "all") {
    return low;
  }
  if (low === "sedan" || low === "hatchback") return "economy";
  if (low === "ev") return "luxury";
  if (low === "van" || low === "pickup") return "vans_pickups";
  return "all";
}

export function PortalCarsPage() {
  const { t, lang, isRtl } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCat = normalizeUrlTab(searchParams.get("category"));
  const [startDate, setStartDate] = useState(searchParams.get("start") || addDaysIso(1));
  const [endDate, setEndDate] = useState(searchParams.get("end") || addDaysIso(5));
  const [branchId, setBranchId] = useState("");
  const [categoryTab, setCategoryTab] = useState<VehicleFilterTab>(initialCat);
  const [fuelType, setFuelType] = useState("");
  const [seatsMin, setSeatsMin] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("available_first");
  const [searchInput, setSearchInput] = useState(searchParams.get("q") || "");
  const [debouncedQuery, setDebouncedQuery] = useState(searchParams.get("q") || "");
  const [maxRate, setMaxRate] = useState(1200);
  const [selectedAddOns, setSelectedAddOns] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [activeCar, setActiveCar] = useState<PortalCarItem | null>(null);
  const bookingSectionRef = useRef<HTMLDivElement | null>(null);

  // Sync inbound URL parameters from Landing Search Strip or Portal Assistant chips
  useEffect(() => {
    const paramCat = searchParams.get("category");
    const paramStart = searchParams.get("start");
    const paramEnd = searchParams.get("end");
    const paramQ = searchParams.get("q");
    if (paramCat !== null) {
      setCategoryTab(normalizeUrlTab(paramCat));
    }
    if (paramStart && paramEnd && paramEnd > paramStart) {
      setStartDate(paramStart);
      setEndDate(paramEnd);
    }
    if (paramQ !== null) {
      setSearchInput(paramQ);
      setDebouncedQuery(paramQ);
    }
  }, [searchParams]);

  // Debounce non-empty search text cleanly; flush instant clear when empty
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (!trimmed) {
      setDebouncedQuery("");
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const validDates = Boolean(startDate && endDate && endDate > startDate);
  const rentalDays = useMemo(() => {
    if (!validDates) return 0;
    return Math.max(1, Math.round((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86_400_000));
  }, [validDates, startDate, endDate]);

  // Base fleet catalog query (dates + branch + add_ons + server q) for accurate live category tab counts & suggestions
  const baseQs = useMemo(() => {
    const qs = new URLSearchParams();
    if (validDates) {
      qs.set("start", startDate);
      qs.set("end", endDate);
    }
    if (branchId) qs.set("branch_id", branchId);
    if (selectedAddOns.length > 0) qs.set("add_ons", selectedAddOns.join(","));
    return qs.toString();
  }, [validDates, startDate, endDate, branchId, selectedAddOns]);

  const filteredQs = useMemo(() => {
    const qs = new URLSearchParams(baseQs);
    if (categoryTab !== "all") qs.set("category", categoryTab);
    if (fuelType) qs.set("fuel_type", fuelType);
    if (seatsMin) qs.set("seats_min", seatsMin);
    if (maxRate < 1200) qs.set("max_daily_rate", String(maxRate));
    if (debouncedQuery) qs.set("q", debouncedQuery);
    qs.set("sort", sortBy === "best_value" ? "available_first" : sortBy);
    return qs.toString();
  }, [baseQs, categoryTab, fuelType, seatsMin, maxRate, debouncedQuery, sortBy]);

  const { data: branches = [] } = useQuery({
    queryKey: ["portal-branches"],
    queryFn: () => portalRequest<Branch[]>("/portal/branches"),
  });

  const { data: catalogData } = useQuery({
    queryKey: ["portal-cars-catalog", baseQs],
    queryFn: () =>
      portalRequest<{
        items: PortalCarItem[];
        total: number;
        available_count: number;
        best_value_car_id?: string | null;
      }>(`/portal/cars?${baseQs}`),
    enabled: validDates,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["portal-cars", filteredQs],
    queryFn: () =>
      portalRequest<{
        items: PortalCarItem[];
        total: number;
        available_count: number;
        best_value_car_id?: string | null;
        best_value_reason_en?: string | null;
        best_value_reason_ar?: string | null;
      }>(`/portal/cars?${filteredQs}`),
    enabled: validDates,
  });

  const catalogItems = catalogData?.items ?? data?.items ?? [];

  const categoryCounts = useMemo(
    () => getVehicleCategoryCounts(catalogItems),
    [catalogItems],
  );

  // Client-side guard ensures instant & consistent filtering even against mock responses
  const displayItems = useMemo(() => {
    const rawItems = data?.items ?? [];
    const qLow = debouncedQuery.toLowerCase();
    const minSeatsNum = seatsMin ? Number(seatsMin) : 0;

    const filtered = rawItems.filter((car) => {
      if (!matchesVehicleCategoryTab(car, categoryTab)) return false;
      if (fuelType && car.fuel_type.toLowerCase() !== fuelType.toLowerCase()) return false;
      if (minSeatsNum > 0 && car.seats < minSeatsNum) return false;
      if (maxRate < 1200 && Number(car.daily_rate_aed) > maxRate) return false;
      if (qLow) {
        const hay = `${car.make} ${car.model} ${car.plate_number} ${car.colour} ${car.branch_emirate} ${car.branch_name} ${classifyVehicleCategory(car)}`.toLowerCase();
        if (!hay.includes(qLow)) return false;
      }
      return true;
    });

    if (sortBy === "price_asc") {
      return [...filtered].sort((a, b) => Number(a.daily_rate_aed) - Number(b.daily_rate_aed));
    }
    if (sortBy === "price_desc") {
      return [...filtered].sort((a, b) => Number(b.daily_rate_aed) - Number(a.daily_rate_aed));
    }
    if (sortBy === "best_value") {
      const bvId = data?.best_value_car_id;
      return [...filtered].sort((a, b) => {
        if (a.id === bvId) return -1;
        if (b.id === bvId) return 1;
        if (a.availability_state === "available" && b.availability_state !== "available") return -1;
        if (b.availability_state === "available" && a.availability_state !== "available") return 1;
        return Number(a.daily_rate_aed) - Number(b.daily_rate_aed);
      });
    }
    return filtered;
  }, [data?.items, data?.best_value_car_id, categoryTab, fuelType, seatsMin, maxRate, debouncedQuery, sortBy]);

  useEffect(() => {
    const targetCar = searchParams.get("car");
    if (!targetCar || catalogItems.length === 0) return;
    const match = catalogItems.find((c) => c.id === targetCar || c.slug === targetCar);
    if (match) {
      setActiveCar(match);
      const next = new URLSearchParams(searchParams);
      next.delete("car");
      setSearchParams(next, { replace: true });
    }
  }, [catalogItems, searchParams, setSearchParams]);

  const refreshedActiveCar = useMemo(
    () => (activeCar ? catalogItems.find((c) => c.id === activeCar.id) ?? activeCar : null),
    [activeCar, catalogItems],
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

  const resetAllFilters = () => {
    setCategoryTab("all");
    setBranchId("");
    setFuelType("");
    setSeatsMin("");
    setMaxRate(1200);
    setSearchInput("");
    setDebouncedQuery("");
    setSortBy("available_first");
    setStartDate(addDaysIso(1));
    setEndDate(addDaysIso(5));
  };

  const handleApplySuggestion = (item: TypeaheadSuggestion) => {
    if (item.categoryTab) {
      setCategoryTab(item.categoryTab);
      setSearchInput("");
      setDebouncedQuery("");
    } else {
      setSearchInput(item.queryValue);
      setDebouncedQuery(item.queryValue);
    }
  };

  const openCarDrawer = (car: PortalCarItem, focusBooking = false) => {
    setActiveCar(car);
    if (focusBooking) {
      window.setTimeout(() => {
        bookingSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }, 120);
    }
  };

  return (
    <PortalShell>
      <div className="space-y-5">
        {/* Sticky Search & Filter Panel */}
        <div
          data-testid="portal-cars-sticky-panel"
          className="sticky top-0 z-20 rounded-2xl border border-slate-800/95 bg-navy-900/95 backdrop-blur-md p-4 space-y-3.5 shadow-xl"
        >
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <PortalCarsSearchPanel
              value={searchInput}
              onChange={setSearchInput}
              onApplySuggestion={handleApplySuggestion}
              catalogCars={catalogItems}
              showingCount={displayItems.length}
              totalCount={catalogItems.length}
            />

            <div className="flex items-center gap-2 shrink-0">
              {data && (
                <span className="rounded-full bg-gold-500/15 border border-gold-500/30 px-3 py-1 text-xs font-mono text-gold-300">
                  <bdi dir="ltr">{t("rentals.avail.count", { avail: data.available_count, total: data.total })}</bdi>
                </span>
              )}
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs text-slate-300 hover:border-gold-500/50 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("rentals.avail.clearFilters")}</span>
              </button>
            </div>
          </div>

          {/* Category Tabs: Economy | SUV | Luxury | Vans & Pickups | All with live counts */}
          <div
            role="tablist"
            aria-label={t("portal.cars.categoryClassesTitle")}
            className="flex flex-wrap gap-1.5"
          >
            {CATEGORY_TABS.map((tab) => {
              const active = categoryTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`portal-cat-tab-${tab}`}
                  onClick={() => setCategoryTab(tab)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-gold-500 text-navy-950 shadow-sm"
                      : "border border-slate-800 bg-navy-950/90 text-slate-300 hover:border-gold-500/40 hover:text-white"
                  }`}
                >
                  <span>{getCategoryDisplayLabel(tab, lang)}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      active ? "bg-navy-950/20 text-navy-950 font-bold" : "bg-navy-900 text-slate-400"
                    }`}
                  >
                    <bdi dir="ltr">{categoryCounts[tab]}</bdi>
                  </span>
                </button>
              );
            })}
          </div>

          {/* Filters Row: Dates, Branch, Fuel, Seats, Price Slider, Sort */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            <input
              type="date"
              dir="ltr"
              aria-label={t("rentals.avail.pickupDate")}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
            />
            <input
              type="date"
              dir="ltr"
              aria-label={t("rentals.avail.returnDate")}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
            />
            <select
              aria-label={t("rentals.avail.allBranches")}
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
            >
              <option value="">{t("rentals.avail.allBranches")}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.emirate}
                </option>
              ))}
            </select>
            <select
              aria-label={t("rentals.avail.allFuels")}
              value={fuelType}
              onChange={(e) => setFuelType(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
            >
              <option value="">{t("rentals.avail.allFuels")}</option>
              <option value="petrol">{t("rentals.avail.fuel.petrol")}</option>
              <option value="hybrid">{t("rentals.avail.fuel.hybrid")}</option>
              <option value="electric">{t("rentals.avail.fuel.electric")}</option>
              <option value="diesel">{t("rentals.avail.fuel.diesel")}</option>
            </select>
            <select
              aria-label={t("rentals.avail.minSeats")}
              value={seatsMin}
              onChange={(e) => setSeatsMin(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
            >
              <option value="">{t("rentals.avail.minSeats")}: {t("hero.stage.all")}</option>
              <option value="5">5+</option>
              <option value="7">7+</option>
              <option value="8">8+</option>
              <option value="12">12+</option>
            </select>
            <select
              aria-label={t("rentals.avail.sortLabel")}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
            >
              <option value="available_first">{t("rentals.avail.sort.availableFirst")}</option>
              <option value="price_asc">{t("rentals.avail.sort.priceAsc")}</option>
              <option value="price_desc">{t("rentals.avail.sort.priceDesc")}</option>
              <option value="best_value">{t("portal.cars.sortBestValue")}</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
            <div className="flex items-center gap-3">
              <label htmlFor="portal-cars-max-rate">{t("rentals.avail.maxRate")}:</label>
              <input
                id="portal-cars-max-rate"
                type="range"
                min={100}
                max={1200}
                step={25}
                value={maxRate}
                onChange={(e) => setMaxRate(Number(e.target.value))}
                className="w-36 accent-gold-400"
              />
              <bdi dir="ltr" className="font-mono text-gold-400">
                {maxRate >= 1200 ? "All" : `<= AED ${maxRate}`}
              </bdi>
            </div>
            <span className="sm:hidden text-[11px] font-mono text-slate-400">
              <bdi dir="ltr">{t("portal.cars.showingCount", { count: displayItems.length, total: catalogItems.length })}</bdi>
            </span>
          </div>

          {!validDates && (
            <p role="alert" className="text-xs text-rose-400 font-medium">
              {t("rentals.avail.invalidRange")}
            </p>
          )}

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
                  const winner = catalogItems.find((c) => c.id === data.best_value_car_id);
                  if (winner) openCarDrawer(winner, true);
                }}
                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-navy-950 hover:bg-emerald-400"
              >
                {t("portal.cars.requestBooking")}
              </button>
            </div>
          )}
        </div>

        {/* Cars Grid / Skeletons / Helpful Empty State */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-busy="true">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="rounded-2xl border border-slate-800 bg-navy-900/70 p-4 space-y-3 animate-pulse">
                <div className="h-36 rounded-xl bg-navy-800/80" />
                <div className="h-4 w-2/3 rounded bg-navy-800" />
                <div className="h-3 w-1/2 rounded bg-navy-800/70" />
                <div className="h-10 rounded-xl bg-navy-800/60" />
              </div>
            ))}
          </div>
        ) : displayItems.length === 0 ? (
          <div
            data-testid="portal-cars-empty-state"
            className="rounded-2xl border border-slate-800 bg-navy-900/90 p-8 text-center space-y-3"
          >
            <h2 className="text-base font-bold text-white">{t("portal.cars.emptyTitle")}</h2>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              {t("portal.cars.emptyHint")}
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-400 px-4 py-2 text-xs font-bold text-navy-950"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t("portal.cars.resetAll")}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {displayItems.map((car) => {
              const primaryClass = classifyVehicleCategory(car);
              const rates = computeRateTiers(car);
              const isBestValue = data?.best_value_car_id === car.id;
              // Real seasonal WEEKLY-6FOR7 offer applies strictly on SUV fleet or 7+ day bookings
              const hasRealSeasonalOffer = primaryClass === "suv" || rentalDays >= 7;

              return (
                <article
                  key={car.id}
                  data-testid={`portal-car-card-${car.slug}`}
                  className={`relative rounded-2xl border bg-navy-900/95 p-4 flex flex-col justify-between gap-3.5 shadow-lg transition-colors ${
                    isBestValue ? "border-emerald-500/60 ring-1 ring-emerald-500/20" : "border-slate-800 hover:border-gold-500/40"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="inline-flex items-center rounded-full border border-gold-500/35 bg-gold-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-gold-300">
                        {getCategoryDisplayLabel(primaryClass, lang)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isBestValue && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <Sparkles className="h-3 w-3" /> {t("portal.cars.bestValue")}
                          </span>
                        )}
                        {hasRealSeasonalOffer && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/40 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            <Tag className="h-2.5 w-2.5" /> {t("portal.cars.offerRibbon")}
                          </span>
                        )}
                      </div>
                    </div>

                    <VehicleIllustration
                      category={car.canonical_category}
                      colour={car.colour}
                      plateNumber={car.plate_number}
                      model={car.model}
                      slug={car.slug}
                    />

                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-sm font-bold text-white truncate">
                          <bdi dir="ltr">
                            <HighlightedText text={`${car.year} ${car.make} ${car.model}`} query={debouncedQuery} />
                          </bdi>
                        </h2>
                        <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                          <MapPin className="h-3 w-3 text-gold-400 shrink-0" />
                          <span>
                            <HighlightedText text={car.branch_emirate} query={debouncedQuery} /> •{" "}
                            <bdi dir="ltr">{car.branch_code}</bdi>
                          </span>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          car.availability_state === "available"
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {car.availability_state === "available"
                          ? t("rentals.avail.state.available")
                          : car.unavailable_reason || car.availability_state}
                      </span>
                    </div>

                    {/* Three Rate Tiers */}
                    <div className="rounded-xl border border-slate-800/90 bg-navy-950/80 p-2.5 grid grid-cols-3 gap-2 text-center">
                      <div>
                        <div className="text-[10px] text-slate-400">{t("rentals.avail.perDay").replace("/", "").trim()}</div>
                        <div className="font-mono text-sm font-bold text-gold-400">
                          <bdi dir="ltr">AED {rates.daily.toLocaleString("en-AE")}</bdi>
                        </div>
                      </div>
                      <div className="border-x border-slate-800/90 px-1">
                        <div className="text-[10px] text-slate-400">{t("hero.stage.weekly")}</div>
                        <div className="font-mono text-xs font-semibold text-slate-200">
                          <bdi dir="ltr">AED {rates.weekly.toLocaleString("en-AE")}</bdi>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">{t("hero.stage.monthly")}</div>
                        <div className="font-mono text-xs font-semibold text-slate-200">
                          <bdi dir="ltr">AED {rates.monthly.toLocaleString("en-AE")}</bdi>
                        </div>
                      </div>
                    </div>

                    {/* Short Fact Tick-List (True Demo Capabilities Only) */}
                    <ul className="space-y-1 text-[11px] text-slate-300">
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>{t("portal.cars.factMileage", { km: car.mileage_limit_km_per_day })}</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>
                          {t("portal.cars.factSeatsFuel", {
                            seats: car.seats,
                            fuel: t(`rentals.avail.fuel.${car.fuel_type}`),
                          })}
                        </span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>{t("portal.cars.factInsurance")}</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>{t("portal.cars.factVat")}</span>
                      </li>
                    </ul>
                  </div>

                  {/* Quote Total + View details & Send enquiry Buttons */}
                  <div className="border-t border-slate-800 pt-3 space-y-2.5">
                    {car.quote && (
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                        <span><bdi dir="ltr">{car.quote.days}d incl. 5% VAT</bdi></span>
                        <span className="font-bold text-gold-400">
                          <bdi dir="ltr">AED {Number(car.quote.total_aed).toLocaleString("en-AE")}</bdi>
                        </span>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-label={`${t("portal.cars.viewDetails")} — ${t("rentals.avail.detailsBtn")}`}
                        onClick={() => openCarDrawer(car, false)}
                        className="rounded-xl border border-slate-700 bg-navy-950 hover:border-gold-500/60 px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white"
                      >
                        {t("portal.cars.viewDetails")}
                      </button>
                      <button
                        type="button"
                        disabled={car.availability_state !== "available"}
                        onClick={() => openCarDrawer(car, true)}
                        className="rounded-xl bg-gold-500 hover:bg-gold-400 px-3 py-2 text-xs font-bold text-navy-950 disabled:opacity-45"
                      >
                        {t("portal.cars.sendEnquiry")}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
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

            <div className="flex items-center gap-3 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5 text-gold-400" />{refreshedActiveCar.seats}</span>
              <span className="inline-flex items-center gap-1"><Fuel className="h-3.5 w-3.5 text-gold-400" />{t(`rentals.avail.fuel.${refreshedActiveCar.fuel_type}`)}</span>
              <bdi dir="ltr" className="font-mono text-gold-400">{refreshedActiveCar.mileage_limit_km_per_day} km/d</bdi>
            </div>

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

            <div ref={bookingSectionRef} className="space-y-3">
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
        </div>
      )}
    </PortalShell>
  );
}
