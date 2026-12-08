import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Car,
  CheckCircle2,
  Fuel,
  Gauge,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
  Wrench,
} from "lucide-react";
import { apiRequest } from "../../lib/api";
import { ExportCsvButton } from "../../components/DataTableUtils";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { useLanguage } from "../../app/LanguageContext";
import {
  classifyVehicleCategory,
  getCategoryDisplayLabel,
  getVehicleCategoryCounts,
  matchesVehicleCategoryTab,
  type VehicleFilterTab,
} from "../../lib/vehicleCategories";
import type { AvailableVehicleItem, AvailableVehiclesResponse, Branch } from "../../types/api";
import { downloadCsv } from "../../lib/validation";
import { CarDetailDrawer } from "./CarDetailDrawer";

interface AvailableCarsTabProps {
  tenant: { accessToken: string | null; companyId: string | null; branchId: string | null };
  branches: Branch[];
  canBook: boolean;
  onBookNow: (vehicle: AvailableVehicleItem, startDate: string, endDate: string) => void;
}

const CATEGORIES = ["", "suv", "sedan", "pickup", "van", "hatchback", "luxury", "ev"] as const;

function addDaysIso(offsetDays: number): string {
  const dt = new Date(Date.now() + offsetDays * 86_400_000);
  return dt.toISOString().slice(0, 10);
}

export const AvailableCarsTab: React.FC<AvailableCarsTabProps> = ({
  tenant,
  branches,
  canBook,
  onBookNow,
}) => {
  const { t, lang, isRtl } = useLanguage();
  const [startDate, setStartDate] = useState(addDaysIso(0));
  const [endDate, setEndDate] = useState(addDaysIso(4));
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [classTab, setClassTab] = useState<VehicleFilterTab>("all");
  const [category, setCategory] = useState<string>("");
  const [fuelType, setFuelType] = useState("");
  const [seatsMin, setSeatsMin] = useState("");
  const [maxDailyRate, setMaxDailyRate] = useState<number>(1200);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<"available_first" | "price_asc" | "price_desc" | "year_desc">("available_first");
  const [selectedVehicle, setSelectedVehicle] = useState<AvailableVehicleItem | null>(null);

  const dateRangeValid = useMemo(() => {
    if (!startDate || !endDate) return false;
    const diffDays = (new Date(endDate).getTime() - new Date(startDate).getTime()) / 86_400_000;
    return diffDays > 0 && diffDays <= 365;
  }, [startDate, endDate]);

  const queryParams = useMemo(() => {
    const qs = new URLSearchParams();
    if (dateRangeValid) {
      qs.set("start", startDate);
      qs.set("end", endDate);
    }
    if (selectedBranchId) qs.set("branch_id", selectedBranchId);
    if (category) qs.set("category", category);
    if (fuelType) qs.set("fuel_type", fuelType);
    if (seatsMin) qs.set("seats_min", seatsMin);
    if (maxDailyRate < 1200) qs.set("max_daily_rate", String(maxDailyRate));
    if (searchQuery.trim()) qs.set("q", searchQuery.trim());
    qs.set("sort", sortBy);
    return qs.toString();
  }, [dateRangeValid, startDate, endDate, selectedBranchId, category, fuelType, seatsMin, maxDailyRate, searchQuery, sortBy]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["rentals-available-vehicles", tenant.companyId, tenant.branchId, queryParams],
    queryFn: () =>
      apiRequest<AvailableVehiclesResponse>(`/rentals/available-vehicles?${queryParams}`, {
        tenant,
      }),
    enabled: Boolean(tenant.accessToken && tenant.companyId && dateRangeValid),
  });

  const resetFilters = () => {
    setStartDate(addDaysIso(0));
    setEndDate(addDaysIso(4));
    setSelectedBranchId("");
    setClassTab("all");
    setCategory("");
    setFuelType("");
    setSeatsMin("");
    setMaxDailyRate(1200);
    setSearchQuery("");
    setSortBy("available_first");
  };

  const rawItems = data?.items ?? [];
  const classCounts = useMemo(() => getVehicleCategoryCounts(rawItems), [rawItems]);
  const items = useMemo(
    () => (classTab === "all" ? rawItems : rawItems.filter((v) => matchesVehicleCategoryTab(v, classTab))),
    [rawItems, classTab],
  );

  const renderStateBadge = (v: AvailableVehicleItem) => {
    if (v.availability_state === "available") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
          <CheckCircle2 className="h-3 w-3" /> {t("rentals.avail.state.available")}
        </span>
      );
    }
    if (v.availability_state === "rented_until") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
          <bdi dir="ltr">
            {v.next_available_date
              ? t("rentals.avail.state.rented_until", { date: v.next_available_date })
              : t("rentals.avail.state.rented_active")}
          </bdi>
        </span>
      );
    }
    if (v.availability_state === "in_workshop") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
          <Wrench className="h-3 w-3" /> {t("rentals.avail.state.in_workshop")}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
        {t("rentals.avail.state.not_rentable")}
      </span>
    );
  };

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-4">
      {/* Filter Bar */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <SlidersHorizontal className="h-4 w-4 text-gold-400" />
            <span>{t("rentals.tab.available")}</span>
            {data && (
              <span className="rounded-full bg-gold-500/15 px-2.5 py-0.5 text-xs font-mono text-gold-300">
                <bdi dir="ltr">{t("rentals.avail.count", { avail: data.available_count, total: data.total })}</bdi>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-navy-800"
            >
              <RotateCcw className="h-3 w-3" /> {t("rentals.avail.clearFilters")}
            </button>
            <ExportCsvButton
              disabled={items.length === 0}
              onClick={() =>
                downloadCsv(
                  "mobilityos-available-cars.csv",
                  ["Plate", "Branch", "Make", "Model", "Year", "Category", "Seats", "Fuel", "Daily AED", "Weekly AED", "Availability"],
                  items.map((v) => [
                    v.plate_number,
                    v.branch_code,
                    v.make,
                    v.model,
                    v.year,
                    v.canonical_category,
                    v.seats,
                    v.fuel_type,
                    v.daily_rate_aed,
                    v.weekly_rate_aed,
                    v.availability_state,
                  ]),
                )
              }
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">{t("rentals.avail.pickupDate")}</label>
            <input
              type="date"
              dir="ltr"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">{t("rentals.avail.returnDate")}</label>
            <input
              type="date"
              dir="ltr"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">{t("org.col.emirate")}</label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-2 text-white"
            >
              <option value="">{t("rentals.avail.allBranches")}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">{t("rentals.avail.allFuels")}</label>
            <select
              value={fuelType}
              onChange={(e) => setFuelType(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-2 text-white"
            >
              <option value="">{t("rentals.avail.allFuels")}</option>
              <option value="petrol">{t("rentals.avail.fuel.petrol")}</option>
              <option value="hybrid">{t("rentals.avail.fuel.hybrid")}</option>
              <option value="electric">{t("rentals.avail.fuel.electric")}</option>
              <option value="diesel">{t("rentals.avail.fuel.diesel")}</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">{t("rentals.avail.minSeats")}</label>
            <select
              value={seatsMin}
              onChange={(e) => setSeatsMin(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-2 text-white"
            >
              <option value="">{t("rentals.avail.allCategories")}</option>
              <option value="5">5+</option>
              <option value="7">7+</option>
              <option value="8">8+</option>
              <option value="12">12+</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-slate-400 mb-1">{t("rentals.avail.sortLabel")}</label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-2 text-white"
            >
              <option value="available_first">{t("rentals.avail.sort.availableFirst")}</option>
              <option value="price_asc">{t("rentals.avail.sort.priceAsc")}</option>
              <option value="price_desc">{t("rentals.avail.sort.priceDesc")}</option>
              <option value="year_desc">{t("rentals.avail.sort.yearDesc")}</option>
            </select>
          </div>
        </div>

        {/* Shared Fleet Class Tabs with counts + Fine-Grain Category Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pb-1 border-b border-slate-800/80" role="tablist" aria-label={t("portal.cars.categoryClassesTitle")}>
          {(["all", "economy", "suv", "luxury", "vans_pickups"] as const).map((tab) => {
            const active = classTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setClassTab(tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  active ? "bg-gold-500 text-navy-950" : "border border-slate-800 bg-navy-950 text-slate-300 hover:text-white"
                }`}
              >
                <span>{getCategoryDisplayLabel(tab, lang)}</span>
                <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${active ? "bg-navy-950/20 text-navy-950" : "bg-navy-900 text-slate-400"}`}>
                  <bdi dir="ltr">{classCounts[tab]}</bdi>
                </span>
              </button>
            );
          })}
        </div>

        {/* Category chips + Max Rate Slider + Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Vehicle category filters">
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              const label = cat === "" ? t("rentals.avail.allCategories") : t(`rentals.avail.cat.${cat}`);
              return (
                <button
                  key={cat || "all"}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-gold-500 text-navy-950 font-semibold"
                      : "border border-slate-700 bg-navy-950 text-slate-300 hover:border-slate-500"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-[11px] text-slate-300">
              <span>{t("rentals.avail.maxRate")}:</span>
              <input
                type="range"
                min={100}
                max={1200}
                step={25}
                value={maxDailyRate}
                onChange={(e) => setMaxDailyRate(Number(e.target.value))}
                className="w-24 accent-gold-400"
              />
              <bdi dir="ltr" className="font-mono text-gold-400">
                {maxDailyRate >= 1200 ? "All" : `≤ AED ${maxDailyRate}`}
              </bdi>
            </div>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute top-2.5 start-2.5" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("rentals.avail.searchPlaceholder")}
                className="w-full rounded-lg border border-slate-700 bg-navy-950 ps-8 pe-3 py-1.5 text-xs text-white placeholder:text-slate-500"
              />
            </div>
          </div>
        </div>

        {!dateRangeValid && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{t("rentals.avail.invalidRange")}</span>
          </div>
        )}
      </div>

      {/* Results Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-72 animate-pulse rounded-xl border border-slate-800 bg-navy-900/70" />
          ))}
        </div>
      ) : isError ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-center text-xs text-rose-200">
          Failed to load vehicle availability. Verify your branch scope and retry.
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-navy-900/80 p-10 text-center space-y-2">
          <Car className="h-8 w-8 text-slate-500 mx-auto" />
          <div className="text-sm font-semibold text-white">{t("rentals.avail.emptyTitle")}</div>
          <p className="text-xs text-slate-400">{t("rentals.avail.emptyDesc")}</p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-2 inline-flex items-center gap-1 rounded-lg bg-gold-500 px-3.5 py-2 text-xs font-semibold text-navy-950"
          >
            {t("rentals.avail.clearFilters")}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((v) => (
            <div
              key={v.id}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-navy-900/90 p-4 hover:border-gold-500/40 transition-colors space-y-3"
            >
              <div className="space-y-3">
                <VehicleIllustration
                  category={v.canonical_category}
                  colour={v.colour}
                  plateNumber={v.plate_number}
                  model={v.model}
                />

                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="mb-1">
                      <span className="inline-flex rounded-full border border-gold-500/35 bg-gold-500/10 px-2 py-0.5 text-[10px] font-semibold text-gold-300">
                        {getCategoryDisplayLabel(classifyVehicleCategory(v), lang)}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-white">
                      <bdi dir="ltr">{v.year} {v.make} {v.model}</bdi>
                    </h3>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
                      <MapPin className="h-3 w-3 text-gold-400" />
                      <span>{v.branch_emirate} • <bdi dir="ltr">{v.branch_code}</bdi></span>
                      <span>•</span>
                      <span>{v.colour}</span>
                    </div>
                  </div>
                  {renderStateBadge(v)}
                </div>

                {/* Concise Spec Strip */}
                <div className="grid grid-cols-3 gap-1.5 text-[11px] text-slate-300">
                  <div className="rounded-md bg-navy-950/70 px-2 py-1 flex items-center gap-1">
                    <Users className="h-3 w-3 text-gold-400 shrink-0" />
                    <span>{t("fleet.seatsCount", { count: v.seats })}</span>
                  </div>
                  <div className="rounded-md bg-navy-950/70 px-2 py-1 flex items-center gap-1">
                    <Fuel className="h-3 w-3 text-gold-400 shrink-0" />
                    <span>{t(`rentals.avail.fuel.${v.fuel_type}`)}</span>
                  </div>
                  <div className="rounded-md bg-navy-950/70 px-2 py-1 flex items-center gap-1">
                    <Gauge className="h-3 w-3 text-gold-400 shrink-0" />
                    <bdi dir="ltr">{v.mileage_limit_km_per_day} km/d</bdi>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1">
                  {v.features.slice(0, 3).map((feat) => (
                    <span
                      key={feat}
                      className="rounded border border-slate-800 bg-navy-950 px-1.5 py-0.5 text-[10px] text-slate-300"
                    >
                      {feat}
                    </span>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-800 pt-3 space-y-2.5">
                <div className="flex items-end justify-between gap-2">
                  <div>
                    <div className="font-mono text-base font-bold text-gold-400">
                      <bdi dir="ltr">AED {Number(v.daily_rate_aed).toLocaleString("en-AE")}</bdi>{" "}
                      <span className="text-[11px] font-normal text-slate-400">{t("rentals.avail.perDay")}</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400">
                      <bdi dir="ltr">
                        AED {Number(v.weekly_rate_aed).toLocaleString("en-AE")} {t("rentals.avail.perWeek")}
                      </bdi>
                    </div>
                  </div>
                  {v.quote && (
                    <div className="text-end">
                      <div className="text-[10px] text-slate-400"><bdi dir="ltr">{v.quote.days}d incl. 5% VAT</bdi></div>
                      <div className="font-mono text-xs font-semibold text-white">
                        <bdi dir="ltr">AED {Number(v.quote.total_aed).toLocaleString("en-AE")}</bdi>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedVehicle(v)}
                    className="flex-1 rounded-lg border border-slate-700 bg-navy-950 py-2 text-xs font-medium text-slate-200 hover:border-gold-500/50 hover:text-white"
                  >
                    {t("rentals.avail.detailsBtn")}
                  </button>
                  {canBook && (
                    <button
                      type="button"
                      disabled={v.availability_state !== "available"}
                      onClick={() => onBookNow(v, startDate, endDate)}
                      className="flex-1 rounded-lg bg-gold-500 hover:bg-gold-400 py-2 text-xs font-semibold text-navy-950 disabled:opacity-40"
                    >
                      {t("rentals.avail.bookNow")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <CarDetailDrawer
        vehicle={selectedVehicle ? items.find((i) => i.id === selectedVehicle.id) ?? selectedVehicle : null}
        startDate={startDate}
        endDate={endDate}
        tenant={tenant}
        canBook={canBook}
        onRangeChange={(nextStart, nextEnd) => {
          setStartDate(nextStart);
          setEndDate(nextEnd);
        }}
        onClose={() => setSelectedVehicle(null)}
        onBookNow={(veh) => {
          setSelectedVehicle(null);
          onBookNow(veh, startDate, endDate);
        }}
      />
    </div>
  );
};
