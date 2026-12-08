import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { ArrowRight, Calendar, ChevronLeft, ChevronRight, Fuel, Gauge, Search, Sparkles, Users } from "lucide-react";
import { useLanguage } from "../../app/LanguageContext";
import {
  computeRateTiers,
  getVehicleCategoryCounts,
  matchesVehicleCategoryTab,
  type PrimaryVehicleCategory,
} from "../../lib/vehicleCategories";
import type { ShowcaseCarItem } from "./CarShowcaseRow";
import { HeroPhotoTiltStage } from "./HeroPhotoTiltStage";

const HeroThreeStageLazy = lazy(() =>
  import("./HeroThreeStage").then((m) => ({ default: m.HeroThreeStage })),
);

export type HeroVisualMode = "photo_tilt" | "3d";

/**
 * Default visual stage mode selected after comparing 1440x900 & 390x844
 * Quality Gate screenshots of Three.js procedural geometry vs 1400px
 * transparent studio WebP cutouts + pointer/gyroscope parallax tilt.
 * Keep `?hero=3d` / `?hero=photo` active so both remain switchable cleanly.
 */
export const DEFAULT_HERO_VISUAL_MODE: HeroVisualMode = "photo_tilt";

const HERO_TABS: Array<"luxury" | "suv" | "economy"> = ["luxury", "suv", "economy"];

function addDaysIso(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

function detectHeroEnvironment(): { reducedMotion: boolean; saveData: boolean; webglOk: boolean } {
  if (typeof window === "undefined") {
    return { reducedMotion: false, saveData: false, webglOk: false };
  }
  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const conn = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
  const saveData = Boolean(conn?.saveData);
  let webglOk = false;
  try {
    const canvas = document.createElement("canvas");
    webglOk = Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    webglOk = false;
  }
  return { reducedMotion, saveData, webglOk };
}

interface LandingHeroShowcaseProps {
  cars: ShowcaseCarItem[];
  onRentCar: (carId: string) => void;
  onSearchBooking?: (params: { category: PrimaryVehicleCategory; start: string; end: string }) => void;
  forcedHeroMode?: HeroVisualMode;
  variant?: "landing" | "portal";
  showSearchStrip?: boolean;
}

export function LandingHeroShowcase({
  cars,
  onRentCar,
  onSearchBooking,
  forcedHeroMode,
  variant = "landing",
  showSearchStrip = true,
}: LandingHeroShowcaseProps) {
  const { t, isRtl } = useLanguage();
  const [activeTab, setActiveTab] = useState<"luxury" | "suv" | "economy">("luxury");
  const [slideIdx, setSlideIdx] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);

  const [searchCat, setSearchCat] = useState<"luxury" | "suv" | "economy">("luxury");
  const [startDate, setStartDate] = useState(addDaysIso(1));
  const [endDate, setEndDate] = useState(addDaysIso(5));
  const [dateError, setDateError] = useState<string | null>(null);

  const [afterPaint, setAfterPaint] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);
  const envCaps = useMemo(() => detectHeroEnvironment(), []);

  const queryModeOverride = useMemo<HeroVisualMode | null>(() => {
    if (forcedHeroMode) return forcedHeroMode;
    if (typeof window === "undefined") return null;
    const raw =
      new URLSearchParams(window.location.search).get("hero") ||
      new URLSearchParams(window.location.hash.split("?")[1] || "").get("hero");
    if (raw === "3d") return "3d";
    if (raw === "photo" || raw === "photo_tilt") return "photo_tilt";
    return null;
  }, [forcedHeroMode]);

  const requestedMode: HeroVisualMode = queryModeOverride ?? DEFAULT_HERO_VISUAL_MODE;
  const canRun3d =
    requestedMode === "3d" &&
    afterPaint &&
    !webglFailed &&
    envCaps.webglOk &&
    !envCaps.reducedMotion &&
    !envCaps.saveData;

  useEffect(() => {
    if (requestedMode !== "3d") return;
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (typeof ric === "function") {
      const id = ric(() => setAfterPaint(true));
      return () => {
        (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(() => setAfterPaint(true), 60);
    return () => window.clearTimeout(timer);
  }, [requestedMode]);

  const tabCounts = useMemo(
    () => getVehicleCategoryCounts(cars, { heroThreeTabMode: true }),
    [cars],
  );

  const tabCars = useMemo(() => {
    const matched = cars.filter((c) => matchesVehicleCategoryTab(c, activeTab, { heroThreeTabMode: true }));
    return matched.length > 0 ? matched : cars;
  }, [cars, activeTab]);

  const safeIdx = tabCars.length > 0 ? slideIdx % tabCars.length : 0;
  const activeCar = tabCars[safeIdx] ?? cars[0];
  const rates = computeRateTiers(activeCar);

  const switchTab = (nextTab: "luxury" | "suv" | "economy") => {
    setActiveTab(nextTab);
    setSearchCat(nextTab);
    setSlideIdx(0);
    setDirection(1);
  };

  const goNext = () => {
    if (tabCars.length <= 1) return;
    setDirection(1);
    setSlideIdx((prev) => (prev + 1) % tabCars.length);
  };

  const goPrev = () => {
    if (tabCars.length <= 1) return;
    setDirection(-1);
    setSlideIdx((prev) => (prev - 1 + tabCars.length) % tabCars.length);
  };

  const handleHeroKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (isRtl) goPrev();
      else goNext();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (isRtl) goNext();
      else goPrev();
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDate || !endDate || endDate <= startDate) {
      setDateError(t("hero.search.invalidDates"));
      return;
    }
    setDateError(null);
    onSearchBooking?.({
      category: searchCat,
      start: startDate,
      end: endDate,
    });
  };

  const isPortalVariant = variant === "portal";

  return (
    <section
      aria-label={isPortalVariant ? t("portal.home.showroomTitle") : t("landing.heroTitle")}
      className="space-y-4"
      data-testid="landing-hero-showcase"
    >
      {/* Hero Eyebrow + Heading + Class Selector Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-500/35 bg-gold-500/10 px-3 py-1 text-[11px] font-medium text-gold-400">
            <Sparkles className="h-3.5 w-3.5" />
            {isPortalVariant ? t("portal.home.showroomBadge") : t("landing.heroBadge")}
          </span>
          {isPortalVariant ? (
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-tight">
              {t("portal.home.showroomTitle")}
            </h2>
          ) : (
            <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
              {t("landing.heroTitle")}
            </h1>
          )}
          <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
            {isPortalVariant ? t("portal.home.showroomSub") : t("landing.heroSubtitle")}
          </p>
        </div>

        {/* Category Tabs: Economy | SUV | Luxury (default Luxury) */}
        <div
          role="tablist"
          aria-label={t("portal.cars.categoryClassesTitle")}
          className="inline-flex rounded-xl border border-slate-800 bg-navy-900/90 p-1 gap-1 self-start lg:self-auto"
        >
          {(["economy", "suv", "luxury"] as const).map((tab) => {
            const active = activeTab === tab;
            const labelKey =
              tab === "economy" ? "hero.stage.economy" : tab === "suv" ? "hero.stage.suv" : "hero.stage.luxury";
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`hero-tab-${tab}`}
                onClick={() => switchTab(tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
                  active
                    ? "bg-gold-500 text-navy-950 shadow-md shadow-gold-500/20"
                    : "text-slate-300 hover:bg-navy-800 hover:text-white"
                }`}
              >
                <span>{t(labelKey)}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                    active ? "bg-navy-950/20 text-navy-950 font-bold" : "bg-navy-950 text-slate-400"
                  }`}
                >
                  <bdi dir="ltr">{tabCounts[tab]}</bdi>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Showroom Stage */}
      <div
        role="region"
        tabIndex={0}
        aria-roledescription="carousel"
        aria-label={`${t("hero.stage." + activeTab)} showcase`}
        onKeyDown={handleHeroKeyDown}
        data-testid="landing-hero-stage"
        className="relative overflow-hidden rounded-3xl border border-slate-800/90 bg-gradient-to-br from-[#080d1a] via-[#0f1930] to-[#080d1a] p-5 sm:p-7 shadow-2xl focus:outline-none focus:ring-2 focus:ring-gold-500"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Details Column with Text Cross-Fade */}
          <div key={`text-${activeCar.id}`} className="lg:col-span-5 space-y-4 hero-text-fade order-2 lg:order-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-gold-500/40 bg-gold-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-gold-300">
                {t(`hero.stage.${activeTab}`)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-navy-950/80 px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                {activeCar.emirate}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[10px] font-medium text-sky-300">
                {canRun3d ? t("hero.stage.modeBadge3d") : t("hero.stage.modeBadgePhoto")}
              </span>
            </div>

            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white leading-snug" data-testid="hero-car-title">
                <bdi dir="ltr">
                  {activeCar.year} {activeCar.make} {activeCar.model}
                </bdi>
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                {activeCar.colour} • <bdi dir="ltr" className="font-mono">{activeCar.plate_number}</bdi>
              </p>
            </div>

            {/* Pricing Tiers */}
            <div className="space-y-1.5">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl sm:text-3xl font-bold font-mono text-gold-400">
                  <bdi dir="ltr">AED {rates.daily.toLocaleString("en-AE")}</bdi>
                </span>
                <span className="text-xs text-slate-400">{t("rentals.avail.perDay")}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300 font-mono">
                <span className="rounded-lg border border-slate-800 bg-navy-950/80 px-2.5 py-1">
                  {t("hero.stage.weekly")}: <bdi dir="ltr">AED {rates.weekly.toLocaleString("en-AE")}</bdi>
                </span>
                <span className="rounded-lg border border-slate-800 bg-navy-950/80 px-2.5 py-1">
                  {t("hero.stage.monthly")}: <bdi dir="ltr">AED {rates.monthly.toLocaleString("en-AE")}</bdi>
                </span>
              </div>
            </div>

            {/* Spec Chips */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-navy-950 px-3 py-1">
                <Users className="h-3.5 w-3.5 text-gold-400" />
                {t("hero.stage.seatsChip", { count: activeCar.seats })}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-navy-950 px-3 py-1">
                <Fuel className="h-3.5 w-3.5 text-gold-400" />
                {t(`rentals.avail.fuel.${activeCar.fuel_type}`)}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-navy-950 px-3 py-1">
                <Gauge className="h-3.5 w-3.5 text-gold-400" />
                <bdi dir="ltr">{activeCar.mileage_limit_km_per_day ?? 250} km/d</bdi>
              </span>
            </div>

            {/* CTA + Controls */}
            <div className="pt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-testid="hero-rent-cta"
                onClick={() => onRentCar(activeCar.id)}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-gold-500 to-gold-400 hover:from-gold-400 hover:to-gold-300 px-5 py-2.5 text-xs sm:text-sm font-bold text-navy-950 shadow-lg shadow-gold-500/20 transition-all"
              >
                <span>{t("hero.stage.rentThisCar")}</span>
                <ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </button>

              <div className="flex items-center gap-1.5" dir="ltr">
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label={t("hero.stage.prevVehicle")}
                  data-testid="hero-prev-btn"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-navy-950/90 text-slate-200 hover:border-gold-400 hover:text-gold-400"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label={t("hero.stage.nextVehicle")}
                  data-testid="hero-next-btn"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-navy-950/90 text-slate-200 hover:border-gold-400 hover:text-gold-400"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Visual Studio Stage Column */}
          <div className="lg:col-span-7 order-1 lg:order-2">
            {canRun3d ? (
              <Suspense
                fallback={
                  <HeroPhotoTiltStage
                    car={activeCar}
                    direction={direction}
                    reducedMotion={envCaps.reducedMotion}
                    onSwipeNext={goNext}
                    onSwipePrev={goPrev}
                  />
                }
              >
                <HeroThreeStageLazy
                  car={activeCar}
                  onUnavailable={() => setWebglFailed(true)}
                  onSwipeNext={goNext}
                  onSwipePrev={goPrev}
                />
              </Suspense>
            ) : (
              <HeroPhotoTiltStage
                car={activeCar}
                direction={direction}
                reducedMotion={envCaps.reducedMotion}
                onSwipeNext={goNext}
                onSwipePrev={goPrev}
              />
            )}
          </div>
        </div>

        {/* Dot Indicators */}
        {tabCars.length > 1 && (
          <div className="mt-3 flex items-center justify-center gap-1" role="tablist" aria-label={t("hero.browseFleetTitle")}>
            {tabCars.map((c, idx) => {
              const selected = idx === safeIdx;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-label={t("hero.stage.slideDot", { index: idx + 1, total: tabCars.length })}
                  onClick={() => {
                    setDirection(idx >= safeIdx ? 1 : -1);
                    setSlideIdx(idx);
                  }}
                  className="inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full p-1"
                >
                  <span
                    className={`h-2 rounded-full transition-all ${
                      selected ? "w-7 bg-gold-400" : "w-2 bg-slate-700 hover:bg-slate-500"
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Search Strip Under Hero */}
      {showSearchStrip && (
        <form
          onSubmit={handleSearchSubmit}
          data-testid="landing-search-strip"
          className="rounded-2xl border border-slate-800/90 bg-navy-900/95 p-4 shadow-xl"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-4">
              <span className="block text-[11px] font-medium text-slate-400 mb-1.5">
                {t("hero.search.category")}
              </span>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-navy-950 p-1">
                {HERO_TABS.map((cat) => {
                  const active = searchCat === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSearchCat(cat)}
                      className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                        active ? "bg-gold-500 text-navy-950" : "text-slate-300 hover:text-white"
                      }`}
                    >
                      {t(`hero.stage.${cat}`)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-3">
              <label htmlFor="hero-search-start" className="block text-[11px] font-medium text-slate-400 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-gold-400" />
                  {t("hero.search.pickup")}
                </span>
              </label>
              <input
                id="hero-search-start"
                type="date"
                dir="ltr"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setDateError(null);
                }}
                className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="lg:col-span-3">
              <label htmlFor="hero-search-end" className="block text-[11px] font-medium text-slate-400 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-gold-400" />
                  {t("hero.search.dropoff")}
                </span>
              </label>
              <input
                id="hero-search-end"
                type="date"
                dir="ltr"
                required
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setDateError(null);
                }}
                className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="lg:col-span-2">
              <button
                type="submit"
                data-testid="landing-search-submit"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-400 px-4 py-2.5 text-xs font-bold text-navy-950 shadow-lg shadow-gold-500/15"
              >
                <Search className="h-3.5 w-3.5" />
                <span>{t("hero.search.submit")}</span>
              </button>
            </div>
          </div>
          {dateError && (
            <p role="alert" className="mt-2 text-xs text-rose-400 font-medium">
              {dateError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
