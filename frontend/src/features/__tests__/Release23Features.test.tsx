import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../app/LanguageContext";
import { ToastProvider } from "../../components/ToastContext";
import { VehicleAvailabilityCalendar } from "../../components/VehicleAvailabilityCalendar";
import { CommandCentrePage } from "../dashboard/CommandCentrePage";
import { PortalHomePage } from "../portal/PortalHomePage";
import { PORTAL_CUSTOMER_KEY, PORTAL_TOKEN_KEY } from "../portal/portalApi";
import { LandingPage } from "../public/LandingPage";

const mockAuthState = {
  user: {
    id: "u-ceo",
    email: "tariq.almaktoum@alnoor.ae",
    full_name: "Tariq Al Maktoum",
    job_title: "Group CEO",
    employee_code: "EMP-0001",
    is_superadmin: true,
    last_login_at: null,
    active_company_id: "comp-anpm",
    active_company_code: "ANPM",
    active_company_name: "Al Noor Prestige Motors LLC",
    active_branch_id: null,
    active_role_code: "group_executive",
    active_role_name: "Group Executive",
    permissions: ["dashboard:read", "ai:read"],
    companies: [],
  },
  accessToken: "admin-jwt",
  companyId: "comp-anpm",
  branchId: null,
  isLoading: false,
  login: vi.fn(),
  demoLogin: vi.fn(),
  logout: vi.fn(),
  switchCompany: vi.fn(),
  switchBranch: vi.fn(),
  hasPermission: (p: string) => mockAuthState.user.permissions.includes(p),
  refreshUser: vi.fn(),
};

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => mockAuthState,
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

describe("Release 2.3 Frontend Showcase, Calendar, Portal Dashboard & AI Briefing", () => {
  beforeEach(() => {
    localStorage.clear();
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Landing Page with Admin & Customers entry points, 3 size-grouped car rows, and Photo Credits modal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/public/config")) {
          return new Response(
            JSON.stringify({
              demo_mode: true,
              environment: "demo",
              customer_portal_enabled: true,
              whatsapp_number: "971500000000",
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }),
    );

    renderWithProviders(<LandingPage />, ["/"]);
    expect(screen.getAllByRole("button", { name: /Admin/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId("landing-inline-customer-signin")).toBeInTheDocument();
    expect(screen.getByText(/Compact Cars & Sedans/i)).toBeInTheDocument();
    expect(screen.getByText(/SUVs & Crossovers/i)).toBeInTheDocument();
    expect(screen.getByText(/Vans, Pickups & Luxury/i)).toBeInTheDocument();

    const creditsBtn = screen.getByRole("button", { name: /Photo Credits/i });
    fireEvent.click(creditsBtn);
    await waitFor(() => expect(screen.getAllByText(/CC BY-SA|CC0/i).length).toBeGreaterThanOrEqual(1));
  });

  it("renders interactive month-grid availability calendar and rejects spans crossing blocked days", () => {
    const onSelect = vi.fn();
    const tomorrow = new Date(Date.now() + 86_400_000);
    // Guarantee d1..d3 are in tomorrow's month; navigate next month if tomorrow is in next month
    const d1Dt = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), Math.min(25, tomorrow.getDate()));
    const d2Dt = new Date(d1Dt.getTime() + 86_400_000);
    const d3Dt = new Date(d1Dt.getTime() + 2 * 86_400_000);
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const d1 = fmt(d1Dt);
    const d2 = fmt(d2Dt);
    const d3 = fmt(d3Dt);

    renderWithProviders(
      <VehicleAvailabilityCalendar
        startDate=""
        endDate=""
        days={[
          { date: d1, status: "available", block_type: null, reason: null, contract_number: null },
          { date: d2, status: "rented", block_type: null, reason: "Active rental", renter_name: "Layla", contract_number: "CNT-10" },
          { date: d3, status: "available", block_type: null, reason: null, contract_number: null },
        ]}
        onSelectRange={onSelect}
      />,
    );

    expect(screen.getByText(/Availability/i)).toBeInTheDocument();
    if (tomorrow.getMonth() !== new Date().getMonth()) {
      fireEvent.click(screen.getByRole("button", { name: /Next month/i }));
    }
    fireEvent.click(screen.getByRole("button", { name: new RegExp(d1) }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(d3) }));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("renders rich PortalHomePage dashboard with live return countdown, loyalty tier, spend chart & recommendations", async () => {
    localStorage.setItem(PORTAL_TOKEN_KEY, "portal-jwt");
    localStorage.setItem(
      PORTAL_CUSTOMER_KEY,
      JSON.stringify({ id: "p-1", email: "layla.demo@example.ae", name: "Layla" }),
    );

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/portal/notifications")) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes("/portal/dashboard")) {
          return new Response(
            JSON.stringify({
              customer: {
                id: "p-1",
                email: "layla.demo@example.ae",
                name: "Layla",
                created_at: "2026-01-01T00:00:00Z",
                last_login_at: "2026-12-01T00:00:00Z",
              },
              active_rentals: [
                {
                  enquiry_id: "e-act-1",
                  reference_code: "ENQ-R23-0001",
                  contract_number: "CNT-991",
                  vehicle_id: "v-1",
                  slug: "tesla-model-3-performance",
                  vehicle_label: "2025 Tesla Model 3 Performance",
                  plate_number: "DXB-E-90011",
                  branch_name: "Dubai HQ",
                  branch_emirate: "Dubai",
                  start_date: "2026-12-05",
                  end_date: "2026-12-09",
                  days_total: 4,
                  days_remaining: 2,
                  hours_remaining: 52,
                  total_aed: 1932,
                  is_overdue: false,
                  estimated_late_fee_aed: 0,
                  late_fee_policy: "1.50x daily",
                  status: "active",
                },
              ],
              upcoming_rentals: [],
              past_rentals: [
                {
                  enquiry_id: "e-past-1",
                  reference_code: "ENQ-R23-0003",
                  vehicle_id: "v-2",
                  slug: "hyundai-sonata-hybrid",
                  vehicle_label: "2025 Hyundai Sonata Hybrid",
                  plate_number: "DXB-S-41208",
                  branch_name: "Dubai HQ",
                  branch_emirate: "Dubai",
                  start_date: "2026-11-01",
                  end_date: "2026-11-05",
                  days: 4,
                  daily_rate_aed: 205,
                  total_aed: 861,
                  status: "completed",
                },
              ],
              service_tracker: [],
              garage_health: {
                health_score: 85,
                total_vehicles: 2,
                expiring_soon_count: 1,
                healthy_count: 1,
                upcoming_milestones: [],
              },
              loyalty: {
                tier: "Silver",
                tier_ar: "فضي",
                points: 279,
                lifetime_spend_aed: 2793,
                next_tier: "Gold",
                next_tier_ar: "ذهبي",
                next_tier_points: 500,
                progress_pct: 37,
                perks_en: "Fast-track Dubai & Abu Dhabi check-in.",
                perks_ar: "أولوية تسجيل الدخول في دبي وأبوظبي.",
              },
              spend_chart: [
                { month: "2026-11", rental_aed: 861, service_aed: 295, total_aed: 1156 },
                { month: "2026-12", rental_aed: 1932, service_aed: 360, total_aed: 2292 },
              ],
              recommended_cars: [],
              seasonal_offers: [
                {
                  code: "UAE-SUMMER-AC",
                  title_en: "UAE Summer AC Refresh",
                  title_ar: "صيانة المكيف الصيفية",
                  subtitle_en: "24-point check + regas.",
                  subtitle_ar: "فحص شامل للمكيف.",
                  badge_en: "Summer Shield",
                  badge_ar: "حماية الصيف",
                  discount_label: "AED 360 Flat",
                  cta_route: "/portal/services",
                },
              ],
              activity_feed: [],
              notifications_unread_count: 0,
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    renderWithProviders(<PortalHomePage />, ["/portal"]);
    await waitFor(() => expect(screen.getByText(/CNT-991/)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Request Extension/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Quick Rebook/i })).toBeInTheDocument();
    expect(screen.getByText(/Silver/i)).toBeInTheDocument();
    expect(screen.getByText(/UAE Summer AC Refresh/i)).toBeInTheDocument();
    expect(screen.getByTestId("portal-home-hero-showcase")).toBeInTheDocument();
    expect(screen.getByTestId("hero-tab-luxury")).toBeInTheDocument();
    expect(screen.getByTestId("hero-tab-suv")).toBeInTheDocument();
    expect(screen.getByTestId("hero-tab-economy")).toBeInTheDocument();
    expect(screen.getByTestId("portal-spend-summary-line")).toBeInTheDocument();
    expect(screen.queryByText(/6-Month UAE Mobility Spend/i)).not.toBeInTheDocument();
  });

  it("renders Daily Operations AI Briefing card on CommandCentrePage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/dashboard/summary")) {
          return new Response(
            JSON.stringify({
              company_id: "comp-anpm",
              company_code: "ANPM",
              company_name: "Al Noor Prestige Motors LLC",
              active_branch_scope_name: "All Company Branches",
              total_companies_in_group: 3,
              accessible_branches: 2,
              total_branches: 2,
              active_users: 4,
              total_departments: 5,
              currency: "AED",
              vat_rate: 5,
              trn: "100482910400003",
              trade_license_no: "CN-2481903",
              total_audit_events: 100,
              emirate_distribution: [],
              recent_audit_events: [],
              modules: [],
            }),
            { status: 200 },
          );
        }
        if (url.includes("/ai/daily-briefing")) {
          return new Response(
            JSON.stringify({
              headline_en: "Operations Brief — ANPM",
              headline_ar: "الملخص اليومي",
              source_label: "Rule-Based Daily Briefing",
              highlights_en: ["Rentals watch: 1 overdue and 1 scheduled for return today."],
              highlights_ar: ["متابعة الإيجارات: عقد واحد متأخر."],
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    renderWithProviders(<CommandCentrePage />, ["/"]);
    await waitFor(() => expect(screen.getByText(/Daily Operations AI Briefing/i)).toBeInTheDocument());
    expect(screen.getByText(/Rentals watch: 1 overdue/i)).toBeInTheDocument();
  });
});
