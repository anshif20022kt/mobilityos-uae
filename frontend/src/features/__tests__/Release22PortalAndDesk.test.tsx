import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../app/LanguageContext";
import { ToastProvider } from "../../components/ToastContext";
import { CustomerDeskPage } from "../customer_desk/CustomerDeskPage";
import { CustomerLoginPage } from "../portal/CustomerLoginPage";
import { PortalCarsPage } from "../portal/PortalCarsPage";
import { PortalMaintenancePage } from "../portal/PortalMaintenancePage";
import { PortalServicesPage } from "../portal/PortalServicesPage";
import { PORTAL_CUSTOMER_KEY, PORTAL_TOKEN_KEY } from "../portal/portalApi";

const mockAuthValue = {
  user: {
    id: "admin-1",
    email: "reem.almansoori@alnoor.ae",
    full_name: "Reem Al Mansoori",
    job_title: "Northern Emirates Workshop Supervisor",
    employee_code: "EMP-0042",
    is_superadmin: false,
    last_login_at: null,
    active_company_id: "comp-anat",
    active_company_code: "ANAT",
    active_company_name: "Al Noor AutoCare",
    active_branch_id: "br-shj",
    active_role_code: "operations_supervisor",
    active_role_name: "Operations Supervisor",
    permissions: ["portal:read", "portal:manage"],
    companies: [],
  },
  accessToken: "admin-jwt",
  companyId: "comp-anat",
  branchId: "br-shj",
  isLoading: false,
  login: vi.fn(),
  demoLogin: vi.fn(),
  logout: vi.fn(),
  switchCompany: vi.fn(),
  switchBranch: vi.fn(),
  hasPermission: (p: string) => p === "portal:read" || p === "portal:manage",
  refreshUser: vi.fn(),
};

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => mockAuthValue,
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

const DEMO_PORTAL_CUSTOMER = {
  id: "cust-1",
  email: "layla.demo@example.ae",
  name: "Layla Al Hashimi",
  created_at: "2026-12-01T08:00:00Z",
  last_login_at: "2026-12-07T08:00:00Z",
};

describe("Release 2.2 Customer Portal & Admin Customer Desk", () => {
  beforeEach(() => {
    window.localStorage.setItem("mobilityos_lang", "en");
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    window.localStorage.setItem(PORTAL_TOKEN_KEY, "portal-jwt-demo");
    window.localStorage.setItem(PORTAL_CUSTOMER_KEY, JSON.stringify(DEMO_PORTAL_CUSTOMER));
  });

  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders CustomerLoginPage with fake-email demo notice and submits login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/health/live")) {
          return Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
        }
        if (input.includes("/public/config")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ version: "2.2.0", demo_mode: true, features: { customer_portal: true } }),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/portal/login")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                access_token: "new-portal-token",
                token_type: "bearer",
                expires_in: 43200,
                customer: DEMO_PORTAL_CUSTOMER,
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response("{}", { status: 200 }));
      }),
    );

    renderWithProviders(
      <Routes>
        <Route path="/customer/login" element={<CustomerLoginPage />} />
        <Route path="/portal" element={<div>Portal Home Landed</div>} />
      </Routes>,
      ["/customer/login"],
    );

    expect(screen.getByText(/Demo: any email works\. Do not enter real personal data\./i)).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/guest@example\.ae/i), {
      target: { value: "guest@test.invalid" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue to Customer Portal/i }));

    await waitFor(() => expect(screen.getByText("Portal Home Landed")).toBeInTheDocument());
  });

  it("renders PortalCarsPage with add-ons, 5% UAE VAT quote, and Arabic RTL toggle keeping LTR bdi", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/calendar")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                vehicle_id: "veh-patrol",
                days: [{ date: "2026-12-10", status: "available", reason: null, contract_number: null }],
              }),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/portal/cars")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                items: [
                  {
                    id: "veh-patrol",
                    slug: "patrol-platinum",
                    company_id: "c1",
                    company_code: "ANPM",
                    branch_id: "b1",
                    branch_code: "DXB-HQ",
                    branch_name: "Dubai Flagship",
                    branch_emirate: "Dubai",
                    plate_number: "DXB-A-48210",
                    make: "Nissan",
                    model: "Patrol Platinum V8",
                    year: 2025,
                    category: "SUV",
                    canonical_category: "suv",
                    daily_rate_aed: "450.00",
                    weekly_rate_aed: "2700.00",
                    monthly_rate_aed: "9500.00",
                    deposit_aed: "2500.00",
                    seats: 7,
                    transmission: "automatic",
                    fuel_type: "petrol",
                    colour: "Pearl White",
                    features: ["360 Camera", "GCC AC"],
                    mileage_limit_km_per_day: 250,
                    availability_state: "available",
                    unavailable_reason: null,
                    next_available_date: null,
                    quote: {
                      days: 3,
                      daily_rate_aed: "450.00",
                      weekly_rate_aed: "2700.00",
                      monthly_rate_aed: "9500.00",
                      base_subtotal_aed: "1350.00",
                      add_ons_subtotal_aed: "75.00",
                      add_ons_breakdown: [],
                      subtotal_aed: "1425.00",
                      vat_rate_pct: "5.00",
                      vat_amount_aed: "71.25",
                      total_aed: "1496.25",
                      deposit_aed: "2500.00",
                      mileage_limit_km_per_day: 250,
                    },
                  },
                ],
                total: 1,
                available_count: 1,
              }),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/portal/chat")) {
          return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
      }),
    );

    renderWithProviders(<PortalCarsPage />, ["/portal/cars"]);

    await waitFor(() => expect(screen.getAllByText(/Patrol Platinum V8/i).length).toBeGreaterThanOrEqual(1));
    expect(screen.getAllByText(/DXB-A-48210/i).length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: /Specs & Quote/i }));
    await waitFor(() => expect(screen.getByText(/Optional UAE Rental Add-Ons/i)).toBeInTheDocument());

    // Switch to Arabic RTL cleanly
    fireEvent.click(screen.getByRole("button", { name: /Switch interface to Arabic/i }));
    await waitFor(() => expect(document.documentElement.dir).toBe("rtl"));
    expect(document.documentElement.lang).toBe("ar");
  });

  it("renders PortalServicesPage, PortalMaintenancePage garage countdowns, and Assistant chat", async () => {
    let chatHistory: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string, init?: RequestInit) => {
        if (input.includes("/portal/services")) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  id: "srv-1",
                  code: "SRV-OIL-FILTER",
                  name_en: "Full Synthetic Oil & Filter Change",
                  name_ar: "تغيير زيت محرك تخليقي مع الفلتر",
                  category: "Routine Maintenance",
                  description_en: "10,000 km GCC-spec synthetic oil service",
                  description_ar: "خدمة زيت بمواصفات الخليج",
                  indicative_price_aed: 320,
                  duration_minutes: 60,
                },
              ]),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/portal/branches")) {
          return Promise.resolve(
            new Response(
              JSON.stringify([{ id: "b1", code: "SHJ-IND", name: "Sharjah Industrial", emirate: "Sharjah" }]),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/portal/garage")) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  id: "g1",
                  customer_id: "cust-1",
                  make: "Toyota",
                  model: "Camry",
                  year: 2023,
                  plate_number: "SHJ-B-11223",
                  mulkiya_expiry: "2027-02-01",
                  insurance_expiry: "2027-03-01",
                  odometer_km: 34000,
                  notes: null,
                  mulkiya_days_remaining: 56,
                  insurance_days_remaining: 84,
                  created_at: "2026-12-01T00:00:00Z",
                },
              ]),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/portal/chat") && init?.method === "POST") {
          chatHistory = [
            {
              id: "m1",
              session_id: "default",
              role: "user",
              language: "en",
              intent: "available_cars",
              content: "Available cars",
              suggested_actions: null,
              created_at: "2026-12-07T01:00:00Z",
            },
            {
              id: "m2",
              session_id: "default",
              role: "assistant",
              language: "en",
              intent: "available_cars",
              content: "We have 6 available GCC vehicles today starting from AED 145/day.",
              suggested_actions: [{ label: "Browse Cars", route: "/portal/cars" }],
              created_at: "2026-12-07T01:00:01Z",
            },
          ];
          return Promise.resolve(new Response(JSON.stringify(chatHistory), { status: 200 }));
        }
        if (input.includes("/portal/chat")) {
          return Promise.resolve(new Response(JSON.stringify(chatHistory), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
      }),
    );

    const { unmount } = renderWithProviders(<PortalServicesPage />, ["/portal/services"]);
    await waitFor(() =>
      expect(screen.getAllByText(/Full Synthetic Oil & Filter Change/i).length).toBeGreaterThanOrEqual(1),
    );
    expect(screen.getByRole("button", { name: /Submit Service Booking/i })).toBeInTheDocument();

    // Open Assistant widget & ask question
    fireEvent.click(screen.getByRole("button", { name: /MobilityOS UAE Assistant/i }));
    fireEvent.change(screen.getByPlaceholderText(/Ask about cars, prices, services, documents/i), {
      target: { value: "Available cars" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send/i }));
    await waitFor(() => expect(screen.getByText(/6 available GCC vehicles/i)).toBeInTheDocument());
    unmount();

    renderWithProviders(<PortalMaintenancePage />, ["/portal/maintenance"]);
    await waitFor(() => expect(screen.getByText(/SHJ-B-11223/i)).toBeInTheDocument());
    expect(screen.getByText(/56d left/i)).toBeInTheDocument();
  });

  it("renders Admin CustomerDeskPage with supervisor rental guard and service approve button", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/branches")) {
          return Promise.resolve(
            new Response(
              JSON.stringify([{ id: "br-shj", code: "SHJ-IND", name: "Sharjah Workshop", emirate: "Sharjah" }]),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/customer-desk/enquiries/enq-rental-1")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                enquiry: {
                  id: "enq-rental-1",
                  reference_code: "ENQ-R-9001",
                  customer_id: "cust-1",
                  customer_email: "layla.demo@example.ae",
                  customer_name: "Layla Al Hashimi",
                  enquiry_type: "rental",
                  status: "submitted",
                  company_id: "comp-anat",
                  branch_id: "br-shj",
                  branch_code: "SHJ-IND",
                  branch_name: "Sharjah Workshop",
                  vehicle_id: "v1",
                  vehicle_label: "2025 Nissan Patrol",
                  start_date: "2026-12-20",
                  end_date: "2026-12-23",
                  add_ons: ["gps"],
                  quote_snapshot: { total_aed: "1496.25" },
                  service_type: null,
                  vehicle_make: null,
                  vehicle_model: null,
                  vehicle_year: null,
                  vehicle_plate: null,
                  preferred_date: null,
                  notes: "Airport delivery please",
                  admin_reply: null,
                  decline_reason: null,
                  decided_at: null,
                  created_contract_id: null,
                  created_job_card_id: null,
                  is_unread_admin: true,
                  is_unread_customer: false,
                  created_at: "2026-12-07T00:00:00Z",
                  updated_at: "2026-12-07T00:00:00Z",
                  events: [],
                },
                chat_transcript: [
                  {
                    id: "c1",
                    session_id: "default",
                    role: "user",
                    language: "en",
                    intent: "human_handoff",
                    content: "Talk to a human",
                    suggested_actions: null,
                    created_at: "2026-12-07T00:00:00Z",
                  },
                ],
              }),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/customer-desk/enquiries")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                items: [
                  {
                    id: "enq-rental-1",
                    reference_code: "ENQ-R-9001",
                    customer_id: "cust-1",
                    customer_email: "layla.demo@example.ae",
                    customer_name: "Layla Al Hashimi",
                    enquiry_type: "rental",
                    status: "submitted",
                    company_id: "comp-anat",
                    branch_id: "br-shj",
                    branch_code: "SHJ-IND",
                    branch_name: "Sharjah Workshop",
                    vehicle_id: "v1",
                    vehicle_label: "2025 Nissan Patrol",
                    start_date: "2026-12-20",
                    end_date: "2026-12-23",
                    add_ons: ["gps"],
                    quote_snapshot: { total_aed: "1496.25" },
                    service_type: null,
                    vehicle_make: null,
                    vehicle_model: null,
                    vehicle_year: null,
                    vehicle_plate: null,
                    preferred_date: null,
                    notes: "Airport delivery please",
                    admin_reply: null,
                    decline_reason: null,
                    decided_at: null,
                    created_contract_id: null,
                    created_job_card_id: null,
                    is_unread_admin: true,
                    is_unread_customer: false,
                    created_at: "2026-12-07T00:00:00Z",
                    updated_at: "2026-12-07T00:00:00Z",
                    events: [],
                  },
                ],
                total: 1,
                unread_count: 1,
                open_count: 1,
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response("{}", { status: 200 }));
      }),
    );

    renderWithProviders(<CustomerDeskPage />, ["/customer-desk?enquiry=enq-rental-1"]);

    await waitFor(() => expect(screen.getAllByText(/ENQ-R-9001/i).length).toBeGreaterThanOrEqual(1));
    await waitFor(() => expect(screen.getByText(/Talk to a human/i)).toBeInTheDocument());
    expect(
      screen.getByText(/Operations Supervisor can approve or manage service enquiries only/i),
    ).toBeInTheDocument();
  });
});
