import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../app/LanguageContext";
import { ToastProvider } from "../../components/ToastContext";
import landingCarsData from "../../data/landingCars.json";
import {
  classifyVehicleCategory,
  getVehicleCategoryCounts,
  matchesVehicleCategoryTab,
} from "../../lib/vehicleCategories";
import { CustomerLoginPage } from "../portal/CustomerLoginPage";
import { PortalCarsPage } from "../portal/PortalCarsPage";
import { PORTAL_CUSTOMER_KEY, PORTAL_TOKEN_KEY } from "../portal/portalApi";
import { RECENT_SEARCHES_KEY } from "../portal/PortalCarsSearchPanel";
import type { ShowcaseCarItem } from "../public/CarShowcaseRow";
import { LandingHeroShowcase } from "../public/LandingHeroShowcase";
import { LandingPage } from "../public/LandingPage";

const ALL_26_CARS = landingCarsData as ShowcaseCarItem[];

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    accessToken: null,
    companyId: null,
    branchId: null,
    isLoading: false,
    login: vi.fn(),
    demoLogin: vi.fn(),
    logout: vi.fn(),
    switchCompany: vi.fn(),
    switchBranch: vi.fn(),
    hasPermission: () => false,
    refreshUser: vi.fn(),
  }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

function renderWithProviders(ui: React.ReactElement, initialEntries = ["/"]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <LanguageProvider>
        <ToastProvider>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </ToastProvider>
      </LanguageProvider>
    </QueryClientProvider>,
  );
}

const PORTAL_CATALOG_MOCK = [
  {
    id: "car-lx",
    slug: "lx-600",
    company_id: "c1",
    company_code: "ANPM",
    branch_id: "b1",
    branch_code: "DXB-HQ",
    branch_name: "Dubai Flagship",
    branch_emirate: "Dubai",
    plate_number: "DXB-L-81209",
    make: "Lexus",
    model: "LX 600",
    year: 2025,
    category: "luxury",
    canonical_category: "luxury",
    daily_rate_aed: "950.00",
    weekly_rate_aed: "5700.00",
    monthly_rate_aed: "21000.00",
    deposit_aed: "5000.00",
    seats: 7,
    transmission: "automatic",
    fuel_type: "petrol",
    colour: "Obsidian Black",
    features: ["Leather", "360 Camera"],
    mileage_limit_km_per_day: 250,
    availability_state: "available",
    unavailable_reason: null,
    next_available_date: null,
    quote: {
      days: 4,
      daily_rate_aed: "950.00",
      weekly_rate_aed: "5700.00",
      monthly_rate_aed: "21000.00",
      base_subtotal_aed: "3800.00",
      add_ons_subtotal_aed: "0.00",
      add_ons_breakdown: [],
      subtotal_aed: "3800.00",
      vat_rate_pct: "5.00",
      vat_amount_aed: "190.00",
      total_aed: "3990.00",
      deposit_aed: "5000.00",
      mileage_limit_km_per_day: 250,
    },
  },
  {
    id: "car-prado",
    slug: "land-cruiser-prado",
    company_id: "c2",
    company_code: "ANFL",
    branch_id: "b2",
    branch_code: "AUH-01",
    branch_name: "Abu Dhabi Hub",
    branch_emirate: "Abu Dhabi",
    plate_number: "DXB-C-50114",
    make: "Toyota",
    model: "Land Cruiser Prado",
    year: 2024,
    category: "suv",
    canonical_category: "suv",
    daily_rate_aed: "340.00",
    weekly_rate_aed: "2040.00",
    monthly_rate_aed: "7400.00",
    deposit_aed: "2500.00",
    seats: 7,
    transmission: "automatic",
    fuel_type: "petrol",
    colour: "Pearl White",
    features: ["4WD", "Cool Box"],
    mileage_limit_km_per_day: 300,
    availability_state: "available",
    unavailable_reason: null,
    next_available_date: null,
    quote: {
      days: 4,
      daily_rate_aed: "340.00",
      weekly_rate_aed: "2040.00",
      monthly_rate_aed: "7400.00",
      base_subtotal_aed: "1360.00",
      add_ons_subtotal_aed: "0.00",
      add_ons_breakdown: [],
      subtotal_aed: "1360.00",
      vat_rate_pct: "5.00",
      vat_amount_aed: "68.00",
      total_aed: "1428.00",
      deposit_aed: "2500.00",
      mileage_limit_km_per_day: 300,
    },
  },
  {
    id: "car-sunny",
    slug: "sunny-sv",
    company_id: "c2",
    company_code: "ANFL",
    branch_id: "b3",
    branch_code: "DXB-AQZ",
    branch_name: "Al Quoz Depot",
    branch_emirate: "Dubai",
    plate_number: "DXB-R-11805",
    make: "Nissan",
    model: "Sunny SV",
    year: 2025,
    category: "sedan",
    canonical_category: "sedan",
    daily_rate_aed: "115.00",
    weekly_rate_aed: "690.00",
    monthly_rate_aed: "2530.00",
    deposit_aed: "1500.00",
    seats: 5,
    transmission: "automatic",
    fuel_type: "petrol",
    colour: "Midnight Blue",
    features: ["Bluetooth", "Cruise Control"],
    mileage_limit_km_per_day: 250,
    availability_state: "available",
    unavailable_reason: null,
    next_available_date: null,
    quote: {
      days: 4,
      daily_rate_aed: "115.00",
      weekly_rate_aed: "690.00",
      monthly_rate_aed: "2530.00",
      base_subtotal_aed: "460.00",
      add_ons_subtotal_aed: "0.00",
      add_ons_breakdown: [],
      subtotal_aed: "460.00",
      vat_rate_pct: "5.00",
      vat_amount_aed: "23.00",
      total_aed: "483.00",
      deposit_aed: "1500.00",
      mileage_limit_km_per_day: 250,
    },
  },
];

describe("Release 2.4 Studio Hero, Shared Categories & Portal Search", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem("mobilityos_lang", "en");
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    delete window.__MOBILITYOS_WARMUP__;
  });

  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    delete window.__MOBILITYOS_WARMUP__;
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("classifies all 26 vehicles consistently and computes exact category counts", () => {
    expect(ALL_26_CARS.length).toBe(26);
    const fullCounts = getVehicleCategoryCounts(ALL_26_CARS);
    expect(fullCounts).toEqual({
      all: 26,
      economy: 5,
      suv: 10,
      luxury: 6,
      vans_pickups: 5,
    });

    const heroCounts = getVehicleCategoryCounts(ALL_26_CARS, { heroThreeTabMode: true });
    expect(heroCounts.luxury).toBe(6);
    expect(heroCounts.suv).toBe(12); // 10 SUVs + 2 pickups in 3-tab hero
    expect(heroCounts.economy).toBe(5);

    const bmw = ALL_26_CARS.find((c) => c.slug === "530i-m-sport")!;
    const hilux = ALL_26_CARS.find((c) => c.slug === "hilux-4x4-double-cab")!;
    expect(classifyVehicleCategory(bmw)).toBe("luxury");
    expect(classifyVehicleCategory(hilux)).toBe("vans_pickups");
    expect(matchesVehicleCategoryTab(hilux, "suv", { heroThreeTabMode: true })).toBe(true);
  });

  it("supports Hero swipe by arrow buttons and keyboard arrows, plus no-WebGL fallback cleanly", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

    const onRentCar = vi.fn();
    const onSearchBooking = vi.fn();

    renderWithProviders(
      <LandingHeroShowcase
        cars={ALL_26_CARS}
        forcedHeroMode="3d"
        onRentCar={onRentCar}
        onSearchBooking={onSearchBooking}
      />,
    );

    // Default tab is Luxury showing flagship 2025 Lexus LX 600
    expect(screen.getByTestId("hero-car-title")).toHaveTextContent(/2025 Lexus LX 600/i);
    // No WebGL available -> automatically rendered Photo-Tilt stage with crisp hero WebP cutout
    const heroImg = screen.getByAltText("2025 Lexus LX 600") as HTMLImageElement;
    expect(heroImg.getAttribute("src")).toContain("/cars/hero/lx-600.webp");

    // Swipe via Next button -> slides to 2025 Nissan Patrol Platinum V8
    fireEvent.click(screen.getByTestId("hero-next-btn"));
    expect(screen.getByTestId("hero-car-title")).toHaveTextContent(/2025 Nissan Patrol Platinum V8/i);

    // Swipe via keyboard ArrowRight & ArrowLeft
    const stage = screen.getByTestId("landing-hero-stage");
    fireEvent.keyDown(stage, { key: "ArrowRight" });
    expect(screen.getByTestId("hero-car-title")).toHaveTextContent(/2024 Mercedes-Benz E300 AMG/i);
    fireEvent.keyDown(stage, { key: "ArrowLeft" });
    expect(screen.getByTestId("hero-car-title")).toHaveTextContent(/2025 Nissan Patrol Platinum V8/i);

    // Invalid date range blocks submit with helpful error
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: "2026-12-20" } });
    fireEvent.change(screen.getByLabelText(/Return Date/i), { target: { value: "2026-12-18" } });
    fireEvent.click(screen.getByTestId("landing-search-submit"));
    expect(screen.getByRole("alert")).toHaveTextContent(/Return date must be after start date/i);
    expect(onSearchBooking).not.toHaveBeenCalled();
  });

  it("prefills PortalCarsPage category & dates from Landing search flow and handles Arabic RTL", async () => {
    window.localStorage.setItem(PORTAL_TOKEN_KEY, "portal-jwt");
    window.localStorage.setItem(
      PORTAL_CUSTOMER_KEY,
      JSON.stringify({ id: "c1", email: "layla.demo@example.ae", name: "Layla", created_at: "2026-12-01" }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/public/config")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ version: "2.4.0", demo_mode: true, features: { customer_portal: true } }),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/health/live")) {
          return Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
        }
        if (input.includes("/portal/login")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                access_token: "portal-jwt-2",
                token_type: "bearer",
                expires_in: 43200,
                customer: { id: "c1", email: "layla.demo@example.ae", name: "Layla", created_at: "2026-12-01" },
              }),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/portal/cars")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                items: PORTAL_CATALOG_MOCK,
                total: 3,
                available_count: 3,
                best_value_car_id: "car-sunny",
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
      }),
    );

    renderWithProviders(
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/customer/login" element={<CustomerLoginPage />} />
        <Route path="/portal/cars" element={<PortalCarsPage />} />
      </Routes>,
      ["/"],
    );

    // Switch landing search bar to SUV and submit -> CustomerLoginPage -> PortalCarsPage
    const strip = screen.getByTestId("landing-search-strip");
    fireEvent.click(strip.querySelectorAll("button")[1]); // SUV option in search strip
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: "2027-01-10" } });
    fireEvent.change(screen.getByLabelText(/Return Date/i), { target: { value: "2027-01-15" } });
    fireEvent.click(screen.getByTestId("landing-search-submit"));

    await waitFor(() => expect(screen.getByPlaceholderText(/guest@example\.ae/i)).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText(/guest@example\.ae/i), {
      target: { value: "layla.demo@example.ae" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue to Customer Portal/i }));

    await waitFor(() => expect(screen.getByTestId("portal-cat-tab-suv")).toHaveAttribute("aria-selected", "true"));
    expect((screen.getByLabelText(/Pickup Date/i) as HTMLInputElement).value).toBe("2027-01-10");
    expect((screen.getByLabelText(/Return Date/i) as HTMLInputElement).value).toBe("2027-01-15");

    // Typeahead grouped suggestions + keyboard navigation + recent searches in localStorage
    const searchInput = screen.getByTestId("portal-cars-search-input");
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: "Abu" } });
    await waitFor(() => expect(screen.getByTestId("portal-cars-suggestions")).toBeInTheDocument());
    expect(screen.getByText("Emirates")).toBeInTheDocument();

    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    fireEvent.keyDown(searchInput, { key: "Enter" });
    const recents = JSON.parse(window.localStorage.getItem(RECENT_SEARCHES_KEY) || "[]");
    expect(recents).toContain("Abu Dhabi");

    // Clear search button resets query cleanly
    fireEvent.click(screen.getByTestId("portal-cars-clear-search"));
    expect((searchInput as HTMLInputElement).value).toBe("");
    await waitFor(() => expect(screen.getByTestId("portal-car-card-land-cruiser-prado")).toBeInTheDocument());

    // Switch interface to Arabic RTL & verify translated labels
    fireEvent.click(screen.getByRole("button", { name: /Switch interface to Arabic/i }));
    await waitFor(() => expect(document.documentElement.dir).toBe("rtl"));
    expect(screen.getByTestId("portal-cat-tab-luxury")).toHaveTextContent("فاخرة");
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: /إرسال طلب حجز/i }).length).toBeGreaterThanOrEqual(1),
    );
  });
});
