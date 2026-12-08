import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clock, Search, X } from "lucide-react";
import { useLanguage } from "../../app/LanguageContext";
import {
  classifyVehicleCategory,
  getCategoryDisplayLabel,
  type VehicleFilterTab,
} from "../../lib/vehicleCategories";
import type { PortalCarItem } from "../../types/api";

export const RECENT_SEARCHES_KEY = "mobilityos_portal_recent_searches";

export interface TypeaheadSuggestion {
  kind: "recent" | "model" | "brand" | "category" | "emirate";
  label: string;
  queryValue: string;
  categoryTab?: VehicleFilterTab;
}

export function loadRecentSearches(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function saveRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (!clean || typeof window === "undefined") return loadRecentSearches();
  const prev = loadRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...prev].slice(0, 5);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota restrictions
  }
  return next;
}

export function HighlightedText({ text, query }: { text: string; query: string }) {
  const clean = query.trim();
  if (!clean) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(clean.toLowerCase());
  if (idx === -1) return <>{text}</>;
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + clean.length);
  const after = text.slice(idx + clean.length);
  return (
    <>
      {before}
      <mark className="rounded bg-gold-500/25 px-0.5 font-semibold text-gold-300">{match}</mark>
      {after}
    </>
  );
}

interface PortalCarsSearchPanelProps {
  value: string;
  onChange: (next: string) => void;
  onApplySuggestion: (suggestion: TypeaheadSuggestion) => void;
  catalogCars: PortalCarItem[];
  showingCount: number;
  totalCount: number;
}

export function PortalCarsSearchPanel({
  value,
  onChange,
  onApplySuggestion,
  catalogCars,
  showingCount,
  totalCount,
}: PortalCarsSearchPanelProps) {
  const { t, lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const grouped = useMemo(() => {
    const q = value.trim().toLowerCase();
    const models: TypeaheadSuggestion[] = [];
    const brands: TypeaheadSuggestion[] = [];
    const categories: TypeaheadSuggestion[] = [];
    const emirates: TypeaheadSuggestion[] = [];

    const seenModels = new Set<string>();
    const seenBrands = new Set<string>();
    const seenEmirates = new Set<string>();

    for (const c of catalogCars) {
      const fullModel = `${c.make} ${c.model}`;
      if (!seenModels.has(fullModel) && (!q || fullModel.toLowerCase().includes(q) || c.plate_number.toLowerCase().includes(q))) {
        seenModels.add(fullModel);
        models.push({ kind: "model", label: fullModel, queryValue: c.model });
      }
      if (!seenBrands.has(c.make) && (!q || c.make.toLowerCase().includes(q))) {
        seenBrands.add(c.make);
        brands.push({ kind: "brand", label: c.make, queryValue: c.make });
      }
      if (!seenEmirates.has(c.branch_emirate) && (!q || c.branch_emirate.toLowerCase().includes(q))) {
        seenEmirates.add(c.branch_emirate);
        emirates.push({ kind: "emirate", label: c.branch_emirate, queryValue: c.branch_emirate });
      }
    }

    const catKeys: VehicleFilterTab[] = ["luxury", "suv", "economy", "vans_pickups"];
    for (const ck of catKeys) {
      const lbl = getCategoryDisplayLabel(ck, lang);
      if (!q || lbl.toLowerCase().includes(q) || ck.includes(q)) {
        categories.push({ kind: "category", label: lbl, queryValue: "", categoryTab: ck });
      }
    }

    const recents: TypeaheadSuggestion[] = recentSearches
      .filter((r) => !q || r.toLowerCase().includes(q))
      .map((r) => ({ kind: "recent", label: r, queryValue: r }));

    return {
      recent: recents.slice(0, 5),
      models: models.slice(0, 4),
      brands: brands.slice(0, 4),
      categories: categories.slice(0, 4),
      emirates: emirates.slice(0, 4),
    };
  }, [value, catalogCars, recentSearches, lang]);

  const flatSuggestions = useMemo(
    () => [
      ...grouped.recent,
      ...grouped.models,
      ...grouped.brands,
      ...grouped.categories,
      ...grouped.emirates,
    ],
    [grouped],
  );

  const commitSearch = (item: TypeaheadSuggestion) => {
    if (item.queryValue) {
      setRecentSearches(saveRecentSearch(item.queryValue));
    }
    onApplySuggestion(item);
    setOpen(false);
    setActiveIdx(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setOpen(true);
      setActiveIdx(0);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (flatSuggestions.length > 0) {
        setActiveIdx((prev) => (prev + 1) % flatSuggestions.length);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (flatSuggestions.length > 0) {
        setActiveIdx((prev) => (prev - 1 + flatSuggestions.length) % flatSuggestions.length);
      }
    } else if (e.key === "Enter") {
      if (open && activeIdx >= 0 && flatSuggestions[activeIdx]) {
        e.preventDefault();
        commitSearch(flatSuggestions[activeIdx]);
      } else if (value.trim()) {
        setRecentSearches(saveRecentSearch(value));
        setOpen(false);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      setActiveIdx(-1);
    }
  };

  const renderGroup = (
    heading: string,
    items: TypeaheadSuggestion[],
    startOffset: number,
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="py-1.5">
        <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {heading}
        </div>
        {items.map((item, idx) => {
          const flatIndex = startOffset + idx;
          const isActive = flatIndex === activeIdx;
          return (
            <button
              key={`${item.kind}-${item.label}`}
              id={`portal-car-suggestion-${flatIndex}`}
              role="option"
              aria-selected={isActive}
              type="button"
              onMouseDown={(ev) => {
                ev.preventDefault();
                commitSearch(item);
              }}
              className={`w-full px-3 py-1.5 text-start text-xs flex items-center justify-between gap-2 transition-colors ${
                isActive ? "bg-gold-500/20 text-gold-300" : "text-slate-200 hover:bg-navy-800"
              }`}
            >
              <span className="inline-flex items-center gap-2 truncate">
                {item.kind === "recent" && <Clock className="h-3 w-3 text-slate-400 shrink-0" />}
                <HighlightedText text={item.label} query={value} />
              </span>
              {item.categoryTab && (
                <span className="text-[10px] text-gold-400 font-medium">
                  {t("portal.cars.categoryClassesTitle")}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  };

  const recentOff = 0;
  const modelsOff = grouped.recent.length;
  const brandsOff = modelsOff + grouped.models.length;
  const catOff = brandsOff + grouped.brands.length;
  const emirateOff = catOff + grouped.categories.length;

  // Ensure classifyVehicleCategory helper remains cleanly integrated
  void classifyVehicleCategory;

  return (
    <div ref={wrapRef} className="relative flex-1">
      <div className="relative flex items-center">
        <Search className="h-4 w-4 text-gold-400 absolute start-3.5 pointer-events-none" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="portal-cars-typeahead-listbox"
          aria-activedescendant={activeIdx >= 0 ? `portal-car-suggestion-${activeIdx}` : undefined}
          aria-label={t("portal.cars.searchHeroPlaceholder")}
          data-testid="portal-cars-search-input"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActiveIdx(-1);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t("portal.cars.searchHeroPlaceholder")}
          className="w-full rounded-xl border border-slate-700 bg-navy-950 ps-10 pe-24 py-2.5 text-sm text-white placeholder-slate-400 focus:border-gold-500 focus:outline-none"
        />
        <div className="absolute end-2 flex items-center gap-1.5">
          {value && (
            <button
              type="button"
              data-testid="portal-cars-clear-search"
              aria-label={t("portal.cars.clearSearch")}
              onClick={() => {
                onChange("");
                setActiveIdx(-1);
              }}
              className="rounded-lg p-1 text-slate-400 hover:bg-navy-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <span
            data-testid="portal-cars-result-count"
            className="hidden sm:inline-flex rounded-lg border border-slate-800 bg-navy-900 px-2 py-0.5 text-[11px] font-mono text-slate-300"
          >
            <bdi dir="ltr">{t("portal.cars.showingCount", { count: showingCount, total: totalCount })}</bdi>
          </span>
        </div>
      </div>

      {open && flatSuggestions.length > 0 && (
        <div
          id="portal-cars-typeahead-listbox"
          role="listbox"
          data-testid="portal-cars-suggestions"
          className="absolute z-40 mt-1.5 w-full rounded-xl border border-slate-700 bg-navy-900 shadow-2xl divide-y divide-slate-800/80 max-h-80 overflow-y-auto"
        >
          {renderGroup(t("portal.cars.recentSearches"), grouped.recent, recentOff)}
          {renderGroup(t("portal.cars.suggestionsModels"), grouped.models, modelsOff)}
          {renderGroup(t("portal.cars.suggestionsBrands"), grouped.brands, brandsOff)}
          {renderGroup(t("portal.cars.suggestionsCategories"), grouped.categories, catOff)}
          {renderGroup(t("portal.cars.suggestionsEmirates"), grouped.emirates, emirateOff)}
        </div>
      )}
    </div>
  );
}
