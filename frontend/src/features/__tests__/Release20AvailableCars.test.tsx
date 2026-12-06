import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../app/LanguageContext";
import { ToastProvider } from "../../components/ToastContext";
import { CommandCentrePage } from "../dashboard/CommandCentrePage";
import { FleetPage } from "../fleet/FleetPage";
import { RentalsPage } from "../rentals/RentalsPage";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    accessToken: "test-token",
    companyId: "comp-1",
    branchId: null,
    isLoading: false,
    user: {
      id: "user-1",
      email: "tariq.almaktoum@alnoor.ae",
      full_name: "Tariq Al Maktoum",
      job_title: "Group CEO",
      active_role_name: "Group Superadmin",
      companies: [
        {
          id: "comp-1",
          code: "ANPM",
          name: "Al Noor Prestige Motors LLC",
          currency: "AED",
          vat_rate: 5,
          scope_all_branches: true,
        },
      ],
    },
    switchCompany: vi.fn(),
    switchBranch: vi.fn(),
    logout: vi.fn(),
    login: vi.fn(),
    refreshUser: vi.fn(),
    hasPermission: () => true,
  }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const MOCK_VEHICLES = [
  {
    id: "veh-ev-1",
    company_id: "comp-1",
    branch_id: "b-dxb",
    branch_code: "DXB-HQ",
    branch_name: "Dubai Flagship HQ",
    branch_emirate: "Dubai",
    vin: "5YJ3E1EB9PF600119",
    plate_number: "DXB-E-90011",
    make: "Tesla",
    model: "Model 3 Performance",
    year: 2025,
    category: "ev",
    canonical_category: "ev",
    status: "available",
    daily_rate_aed: "460.00",
    weekly_rate_aed: "2760.00",
    monthly_rate_aed: "10120.00",
    deposit_aed: "3500.00",
    odometer_km: 9400,
    insurance_expiry: "2027-08-01",
    mulkiya_expiry: "2027-07-15",
    salik_tag: "SLK-20108",
    seats: 5,
    transmission: "automatic",
    fuel_type: "electric",
    colour: "Midnight Blue",
    features: ["Autopilot", "DEWA Green Charger", "Glass Roof"],
    mileage_limit_km_per_day: 300,
    image_url: null,
    availability_state: "available",
    unavailable_reason: null,
    next_available_date: "2026-12-06",
    active_contract_end: null,
    quote: {
      days: 4,
      daily_rate_aed: "460.00",
      weekly_rate_aed: "2760.00",
      monthly_rate_aed: "10120.00",
      subtotal_aed: "1840.00",
      vat_rate_pct: "5.00",
      vat_amount_aed: "92.00",
      total_aed: "1932.00",
      deposit_aed: "3500.00",
      mileage_limit_km_per_day: 300,
    },
  },
  {
    id: "veh-suv-2",
    company_id: "comp-1",
    branch_id: "b-auh",
    branch_code: "AUH-01",
    branch_name: "Abu Dhabi Corniche",
    branch_emirate: "Abu Dhabi",
    vin: "JN8AY2NY9P9204511",
    plate_number: "DXB-A-71892",
    make: "Nissan",
    model: "Patrol SE Platinum",
    year: 2025,
    category: "suv",
    canonical_category: "suv",
    status: "rented",
    daily_rate_aed: "520.00",
    weekly_rate_aed: "3120.00",
    monthly_rate_aed: "11440.00",
    deposit_aed: "4000.00",
    odometer_km: 19400,
    insurance_expiry: "2027-09-01",
    mulkiya_expiry: "2027-08-20",
    salik_tag: "SLK-20102",
    seats: 7,
    transmission: "automatic",
    fuel_type: "petrol",
    colour: "Obsidian Black",
    features: ["7 Seats", "4WD", "Cool Box"],
    mileage_limit_km_per_day: 300,
    image_url: null,
    availability_state: "rented_until",
    unavailable_reason: "Rented until 2026-12-14",
    next_available_date: "2026-12-14",
    active_contract_end: "2026-12-14",
    quote: {
      days: 4,
      daily_rate_aed: "520.00",
      weekly_rate_aed: "3120.00",
      monthly_rate_aed: "11440.00",
      subtotal_aed: "2080.00",
      vat_rate_pct: "5.00",
      vat_amount_aed: "104.00",
      total_aed: "2184.00",
      deposit_aed: "4000.00",
      mileage_limit_km_per_day: 300,
    },
  },
];

function buildFetchMock() {
  return vi.fn().mockImplementation((input: string) => {
    if (input.includes("/rentals/available-vehicles")) {
      const url = new URL(input, "http://localhost");
      const cat = url.searchParams.get("category");
      const items = cat ? MOCK_VEHICLES.filter((v) => v.canonical_category === cat) : MOCK_VEHICLES;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            items,
            total: items.length,
            available_count: items.filter((v) => v.availability_state === "available").length,
            start_date: url.searchParams.get("start"),
            end_date: url.searchParams.get("end"),
            currency: "AED",
            vat_rate_pct: 5,
          }),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/availability-calendar")) {
      const days = Array.from({ length: 90 }, (_, idx) => ({
        date: `2026-12-${String((idx % 28) + 1).padStart(2, "0")}`,
        status: idx === 1 ? "rented" : "available",
        reason: idx === 1 ? "Booked" : null,
        contract_number: null,
      }));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            vehicle_id: "veh-ev-1",
            plate_number: "DXB-E-90011",
            make: "Tesla",
            model: "Model 3 Performance",
            year: 2025,
            branch_code: "DXB-HQ",
            start_date: "2026-12-06",
            end_date: "2027-03-05",
            days,
          }),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/quote-pdf")) {
      return Promise.resolve(new Response("%PDF-1.4\nQuote", { status: 200 }));
    }
    if (input.includes("/rentals/summary")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({ total_contracts: 2, active_contracts: 1, overdue_contracts: 0, contracted_revenue_aed: 12000, deposits_held_aed: 3500 }),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/rentals/contracts")) {
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    }
    if (input.includes("/crm/customers")) {
      return Promise.resolve(new Response(JSON.stringify([{ id: "cust-1", name: "Yas Bay Mobility" }]), { status: 200 }));
    }
    if (input.includes("/fleet/summary")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            total_vehicles: 2,
            rented_vehicles: 1,
            available_vehicles: 1,
            utilization_pct: 50,
            expiring_within_30d: [],
            fuel_expense_aed: 500,
            maintenance_expense_aed: 300,
            salik_and_fines_aed: 100,
          }),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/fleet/vehicles")) {
      return Promise.resolve(
        new Response(
          JSON.stringify([
            {
              id: "veh-ev-1",
              branch_id: "b-dxb",
              vin: "5YJ3E1EB9PF600119",
              plate_number: "DXB-E-90011",
              make: "Tesla",
              model: "Model 3 Performance",
              year: 2025,
              category: "ev",
              status: "available",
              daily_rate_aed: "460.00",
              weekly_rate_aed: "2760.00",
              seats: 5,
              fuel_type: "electric",
              colour: "Midnight Blue",
              mileage_limit_km_per_day: 300,
              odometer_km: 9400,
              insurance_expiry: "2027-08-01",
              mulkiya_expiry: "2027-07-15",
              salik_tag: "SLK-20108",
              fuel_expense_aed: "180.00",
              maintenance_expense_aed: "310.00",
              telemetry_is_simulated: true,
            },
          ]),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/fleet/telematics")) {
      return Promise.resolve(new Response(JSON.stringify({ disclaimer: "Simulated", units: [] }), { status: 200 }));
    }
    if (input.includes("/branches")) {
      return Promise.resolve(
        new Response(
          JSON.stringify([
            { id: "b-dxb", company_id: "comp-1", code: "DXB-HQ", name: "Dubai Flagship HQ", emirate: "Dubai", address: "SZR", phone: null, manager_name: "Khalid", is_headquarters: true, is_active: true, created_at: "2026-01-01" },
          ]),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/dashboard/summary")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            company_id: "comp-1",
            company_code: "ANPM",
            company_name: "Al Noor Prestige Motors LLC",
            trade_license_no: "CN-2481903",
            trn: "100482910400003",
            currency: "AED",
            vat_rate: 5,
            active_branch_scope_name: "All Company Branches",
            total_companies_in_group: 3,
            total_branches: 2,
            accessible_branches: 2,
            total_departments: 5,
            active_users: 4,
            security_denied_events_24h: 0,
            total_audit_events: 15,
            available_vehicles_now: 11,
            total_vehicles_in_scope: 14,
            emirate_distribution: [{ emirate: "Dubai", branch_count: 1, department_count: 3, branch_codes: ["DXB-HQ"] }],
            modules: [],
            recent_audit_events: [],
          }),
          { status: 200 },
        ),
      );
    }
    return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
  });
}

function wrap(ui: React.ReactElement, initialEntries = ["/"]) {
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

describe("Release 2.0 Available Rental Cars UI", () => {
  beforeEach(() => {
    window.localStorage.setItem("mobilityos_lang", "en");
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    vi.stubGlobal("ResizeObserver", ResizeObserverMock);
    vi.stubGlobal("fetch", buildFetchMock());
  });

  afterEach(() => {
    window.localStorage.setItem("mobilityos_lang", "en");
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders Available Cars tab, filters by category, opens 90-day drawer, and prefills Book Now modal", async () => {
    wrap(<RentalsPage />, ["/rentals?tab=available"]);

    await waitFor(() => expect(screen.getByText(/Tesla Model 3 Performance/i)).toBeTruthy());
    expect(screen.getByText(/Nissan Patrol SE Platinum/i)).toBeTruthy();
    expect(screen.getByText(/1 available of 2/i)).toBeTruthy();

    // Filter to EV category chip and wait for filtered response count
    fireEvent.click(screen.getByRole("button", { name: "Electric / EV" }));
    await waitFor(() => expect(screen.getByText(/1 available of 1/i)).toBeTruthy());
    expect(screen.queryByText(/Nissan Patrol SE Platinum/i)).toBeNull();
    expect(screen.getByText(/Tesla Model 3 Performance/i)).toBeTruthy();

    // Open Specs & Quote detail drawer and check 90-day calendar
    fireEvent.click(screen.getByRole("button", { name: /Specs & Quote/i }));
    await waitFor(() => expect(screen.getByLabelText("90-day availability calendar grid")).toBeTruthy());
    expect(screen.getAllByText(/1,932/i).length).toBeGreaterThan(0);

    // Click Book Now inside drawer to open prefilled New Rental Contract modal
    const bookBtns = screen.getAllByRole("button", { name: "Book Now" });
    fireEvent.click(bookBtns[bookBtns.length - 1]);
    await waitFor(() => expect(screen.getByText("New Rental Contract")).toBeTruthy());
    const depositInput = screen.getByDisplayValue("3500") as HTMLInputElement;
    expect(depositInput.value).toBe("3500");
  });

  it("supports Arabic RTL mode on Available Cars with LTR bdi isolation", async () => {
    window.localStorage.setItem("mobilityos_lang", "ar");
    wrap(<RentalsPage />, ["/rentals?tab=available"]);

    const plateBdis = await screen.findAllByText("DXB-E-90011");
    expect(plateBdis.length).toBeGreaterThan(0);
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(plateBdis.some((el) => el.closest("bdi")?.getAttribute("dir") === "ltr")).toBe(true);
  });

  it("toggles Fleet view between Table and SVG Car Cards", async () => {
    wrap(<FleetPage />, ["/fleet"]);

    await waitFor(() => expect(screen.getByText(/DXB-E-90011/i)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Cards" }));
    await waitFor(() => expect(screen.getByRole("img", { name: /ev illustration/i })).toBeTruthy());
  });

  it("displays Available Cars Now KPI on Command Centre linking to /rentals?tab=available", async () => {
    wrap(
      <Routes>
        <Route path="/" element={<CommandCentrePage />} />
        <Route path="/rentals" element={<div data-testid="rentals-dest">Rentals Target</div>} />
      </Routes>,
      ["/"],
    );

    await waitFor(() => expect(screen.getByText(/11 of 14/i)).toBeTruthy());
    fireEvent.click(screen.getByText(/Available Cars Now/i).closest("button")!);
    await waitFor(() => expect(screen.getByTestId("rentals-dest")).toBeTruthy());
  });
});
