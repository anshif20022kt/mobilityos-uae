/**
 * Shared vehicle category mapping used across the Public Landing Hero,
 * Browse Rows, Customer Portal Rent a Car, Admin Available Cars, and Fleet cards.
 *
 * Primary 4-group mapping (disjoint across all 26 seeded fleet models):
 * - economy      : sedans, hatchbacks & compact city cars up to ~AED 250/day
 * - suv          : SUVs & crossovers (and pickups when viewed in 3-tab hero mode)
 * - luxury       : luxury SUVs, executive sedans & premium EVs
 * - vans_pickups : commercial/passenger vans and 4x4 pickups
 */

export type PrimaryVehicleCategory = "economy" | "suv" | "luxury" | "vans_pickups";
export type VehicleFilterTab = "all" | PrimaryVehicleCategory;

export interface CategorizableVehicle {
  category?: string | null;
  canonical_category?: string | null;
  make?: string | null;
  model?: string | null;
  fuel_type?: string | null;
  daily_rate_aed?: number | string | null;
}

export function classifyVehicleCategory(car: CategorizableVehicle): PrimaryVehicleCategory {
  const cat = (car.canonical_category || car.category || "").toLowerCase().trim();
  const rawCat = (car.category || "").toLowerCase().trim();
  const model = `${car.make || ""} ${car.model || ""}`.toLowerCase();
  const fuel = (car.fuel_type || "").toLowerCase().trim();
  const daily = Number(car.daily_rate_aed ?? 0);

  if (
    cat === "van" ||
    cat === "pickup" ||
    rawCat.includes("van") ||
    rawCat.includes("pickup") ||
    model.includes("hiace") ||
    model.includes("carnival") ||
    model.includes("hilux") ||
    model.includes("f-150")
  ) {
    return "vans_pickups";
  }

  if (
    cat === "luxury" ||
    cat === "ev" ||
    rawCat.includes("luxury") ||
    rawCat.includes("executive") ||
    fuel === "electric" ||
    model.includes("lx 600") ||
    model.includes("patrol platinum") ||
    model.includes("e300") ||
    model.includes("530i") ||
    model.includes("model 3") ||
    model.includes("s450")
  ) {
    return "luxury";
  }

  if (
    cat === "suv" ||
    rawCat.includes("suv") ||
    model.includes("patrol") ||
    model.includes("land cruiser") ||
    model.includes("prado") ||
    model.includes("pajero") ||
    model.includes("outlander") ||
    model.includes("tucson") ||
    model.includes("sportage") ||
    model.includes("corolla cross")
  ) {
    return "suv";
  }

  if (daily > 380) {
    return "luxury";
  }
  return "economy";
}

export function matchesVehicleCategoryTab(
  car: CategorizableVehicle,
  tab: VehicleFilterTab,
  options: { heroThreeTabMode?: boolean } = {},
): boolean {
  if (tab === "all") return true;
  const primary = classifyVehicleCategory(car);
  if (primary === tab) return true;

  if (options.heroThreeTabMode && tab === "suv") {
    const raw = `${car.canonical_category || ""} ${car.category || ""} ${car.model || ""}`.toLowerCase();
    if (
      raw.includes("pickup") ||
      raw.includes("hilux") ||
      raw.includes("f-150")
    ) {
      return true;
    }
  }
  return false;
}

export function getVehicleCategoryCounts<T extends CategorizableVehicle>(
  cars: readonly T[],
  options: { heroThreeTabMode?: boolean } = {},
): Record<VehicleFilterTab, number> {
  const counts: Record<VehicleFilterTab, number> = {
    all: cars.length,
    economy: 0,
    suv: 0,
    luxury: 0,
    vans_pickups: 0,
  };
  for (const car of cars) {
    if (options.heroThreeTabMode) {
      if (matchesVehicleCategoryTab(car, "luxury", options)) counts.luxury += 1;
      if (matchesVehicleCategoryTab(car, "suv", options)) counts.suv += 1;
      if (matchesVehicleCategoryTab(car, "economy", options)) counts.economy += 1;
    } else {
      const p = classifyVehicleCategory(car);
      counts[p] += 1;
    }
  }
  return counts;
}

export function getCategoryDisplayLabel(tab: VehicleFilterTab, lang: "en" | "ar"): string {
  const labels: Record<VehicleFilterTab, { en: string; ar: string }> = {
    all: { en: "All", ar: "الكل" },
    economy: { en: "Economy", ar: "اقتصادية" },
    suv: { en: "SUV", ar: "دفع رباعي" },
    luxury: { en: "Luxury", ar: "فاخرة" },
    vans_pickups: { en: "Vans & Pickups", ar: "فانات وبيك أب" },
  };
  return labels[tab][lang];
}

export function computeRateTiers(car: {
  daily_rate_aed?: number | string | null;
  weekly_rate_aed?: number | string | null;
  monthly_rate_aed?: number | string | null;
}): { daily: number; weekly: number; monthly: number } {
  const daily = Math.round(Number(car.daily_rate_aed ?? 0));
  const weekly = Math.round(Number(car.weekly_rate_aed ?? daily * 6));
  const monthly = Math.round(Number(car.monthly_rate_aed ?? daily * 22));
  return { daily, weekly, monthly };
}
