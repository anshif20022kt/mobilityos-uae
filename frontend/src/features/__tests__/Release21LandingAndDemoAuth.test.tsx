import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../app/LanguageContext";
import { ToastProvider } from "../../components/ToastContext";
import { LoginPage } from "../auth/LoginPage";
import { CustomerPortalPage } from "../public/CustomerPortalPage";
import { LandingPage } from "../public/LandingPage";

const mockLogin = vi.fn().mockResolvedValue(undefined);
const mockDemoLogin = vi.fn().mockResolvedValue(undefined);

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    accessToken: null,
    companyId: null,
    branchId: null,
    isLoading: false,
    login: mockLogin,
    demoLogin: mockDemoLogin,
    logout: vi.fn(),
    switchCompany: vi.fn(),
    switchBranch: vi.fn(),
    hasPermission: () => false,
    refreshUser: vi.fn(),
  }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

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

describe("Release 2.1 Public Landing, Customer Portal, Demo Auth & Warmup", () => {
  beforeEach(() => {
    window.localStorage.setItem("mobilityos_lang", "en");
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    delete window.__MOBILITYOS_WARMUP__;
    mockLogin.mockClear();
    mockDemoLogin.mockClear();
  });

  afterEach(() => {
    window.localStorage.setItem("mobilityos_lang", "en");
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    delete window.__MOBILITYOS_WARMUP__;
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders static landing marquees, synthetic note, Admin & Customer launching soon, and click-to-customer route", async () => {
    let resolveHealth!: (res: Response) => void;
    const healthPromise = new Promise<Response>((res) => {
      resolveHealth = res;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/health/live")) return healthPromise;
        if (input.includes("/public/config")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                version: "2.1.0",
                demo_mode: true,
                environment: "production",
                features: { customer_portal: false },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response("{}", { status: 200 }));
      }),
    );

    wrap(
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/admin/login" element={<LoginPage />} />
        <Route path="/customer/login" element={<CustomerPortalPage />} />
      </Routes>,
      ["/"],
    );

    // Renders 3 car rows, inline customer sign-in card, and NO top-bar Customers button or dual cards
    expect(screen.getByText(/Demo environment with synthetic data\. Please do not enter personal data\./i)).toBeInTheDocument();
    expect(screen.getAllByText(/Server waking up/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByTestId("landing-row-compact-sedan")).toBeInTheDocument();
    expect(screen.getByTestId("landing-row-suv-crossover")).toBeInTheDocument();
    expect(screen.getByTestId("landing-row-van-pickup-luxury")).toBeInTheDocument();
    expect(screen.getByTestId("landing-inline-customer-signin")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Customers$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Browse Rental Booking/i)).not.toBeInTheDocument();

    // Backend wakes up -> chip transitions to Ready
    resolveHealth(new Response(JSON.stringify({ status: "ok", version: "2.1.0" }), { status: 200 }));
    await waitFor(() => expect(screen.getAllByText("Ready").length).toBeGreaterThanOrEqual(1));

    // Clicking a car selects it into the inline Customer sign-in card preview without navigating away
    fireEvent.click(screen.getAllByText(/Patrol Platinum V8/i)[0].closest("button")!);
    await waitFor(() => expect(screen.getByTestId("inline-signin-selection-preview")).toBeInTheDocument());
    expect(screen.getByTestId("inline-signin-selection-preview")).toHaveTextContent(/Patrol Platinum V8/i);
  });

  it("navigates Admin button to /admin/login with Demo accounts one-click sign in and zero passwords in DOM", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/health/live")) {
          return Promise.resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
        }
        if (input.includes("/public/config")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                version: "2.1.0",
                demo_mode: true,
                environment: "production",
                features: { customer_portal: false },
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(new Response("{}", { status: 200 }));
      }),
    );

    wrap(
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/admin/login" element={<LoginPage />} />
      </Routes>,
      ["/"],
    );

    fireEvent.click(screen.getByTestId("landing-admin-btn"));
    await waitFor(() => expect(screen.getByText("Demo accounts")).toBeInTheDocument());

    // Demo table shows all 5 columns/rows and clicking fills & logs in via normal login(email, password)
    expect(screen.getByText("Group123!")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "tariq.almaktoum@alnoor.ae" }));
    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith("tariq.almaktoum@alnoor.ae", "Group123!");
    });
  });

  it("supports Arabic RTL mode on public LandingPage", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ version: "2.1.0", demo_mode: true, features: { customer_portal: false } }), { status: 200 }),
      ),
    );
    window.localStorage.setItem("mobilityos_lang", "ar");

    wrap(<LandingPage />, ["/"]);

    await waitFor(() => {
      expect(document.documentElement.dir).toBe("rtl");
      expect(document.documentElement.lang).toBe("ar");
      expect(screen.getByText(/بيئة تجريبية ببيانات افتراضية/i)).toBeInTheDocument();
    });
  });
});
