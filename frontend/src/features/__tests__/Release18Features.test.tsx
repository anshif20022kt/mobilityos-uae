import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../app/LanguageContext";
import { EnterpriseShell } from "../../components/EnterpriseShell";
import { ToastProvider } from "../../components/ToastContext";
import { AuditTrailPage } from "../audit/AuditTrailPage";
import { LoginPage } from "../auth/LoginPage";
import { CommandCentrePage } from "../dashboard/CommandCentrePage";

const mockLogin = vi.fn().mockResolvedValue(undefined);
const mockDemoLogin = vi.fn().mockResolvedValue(undefined);

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    accessToken: "test-token",
    companyId: "comp-1",
    branchId: null,
    user: {
      id: "user-1",
      email: "tariq.almaktoum@alnoor.ae",
      full_name: "Tariq Al Maktoum",
      job_title: "Group CEO",
      active_role_name: "Group Superadmin",
      companies: [{ id: "comp-1", code: "ANPM", name: "Al Noor Premium Motors", currency: "AED", vat_rate: 5, scope_all_branches: true }],
    },
    switchCompany: vi.fn(),
    switchBranch: vi.fn(),
    logout: vi.fn(),
    login: mockLogin,
    demoLogin: mockDemoLogin,
    hasPermission: () => true,
  }),
}));

describe("Release 1.8 Features", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    if (typeof window.localStorage?.clear === "function") {
      window.localStorage.clear();
    }
    mockLogin.mockClear();
    mockDemoLogin.mockClear();
  });

  it("shows 5 role-labeled quick-login buttons in development/demo and hides them in production", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/public/config")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ version: "2.1.0", demo_mode: true, environment: "development", features: { customer_portal: false } }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ status: "ok", version: "2.1.0", environment: "development" }), { status: 200 }),
        );
      }),
    );

    const { unmount } = render(
      <MemoryRouter>
        <LanguageProvider>
          <LoginPage />
        </LanguageProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Demo accounts/i)).toBeInTheDocument();
      expect(screen.getByText(/Group CEO \(Superadmin\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Compliance Auditor \(Read-Only\)/i)).toBeInTheDocument();
      expect(screen.getByText("Group123!")).toBeInTheDocument();
    });

    // Show/hide password toggle works
    const pwdInput = screen.getByLabelText(/^Password$/i) as HTMLInputElement;
    expect(pwdInput.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: /Show password/i }));
    expect(pwdInput.type).toBe("text");

    // Clicking email autofills email & password visibly and invokes standard login(email, password)
    fireEvent.click(screen.getByRole("button", { name: "tariq.almaktoum@alnoor.ae" }));
    await waitFor(() => {
      expect((screen.getByLabelText(/Corporate Email/i) as HTMLInputElement).value).toBe("tariq.almaktoum@alnoor.ae");
      expect(pwdInput.value).toBe("Group123!");
      expect(mockLogin).toHaveBeenCalledWith("tariq.almaktoum@alnoor.ae", "Group123!");
    });
    unmount();

    // Production hides demo buttons completely when demo_mode=false
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/public/config")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ version: "2.1.0", demo_mode: false, environment: "production", features: { customer_portal: false } }),
              { status: 200 },
            ),
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ status: "ok", version: "2.1.0", environment: "production" }), { status: 200 }),
        );
      }),
    );

    render(
      <MemoryRouter>
        <LanguageProvider>
          <LoginPage />
        </LanguageProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Sign in to Operations Console")).toBeInTheDocument();
      expect(screen.queryByText(/Demo accounts/i)).not.toBeInTheDocument();
    });
  });

  it("toggles English/Arabic language and applies RTL layout to navigation and Dashboard", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/dashboard/summary")) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                company_code: "ANPM",
                company_name: "Al Noor Premium Motors",
                active_branch_scope_name: "All Accessible Branches",
                total_companies_in_group: 3,
                accessible_branches: 2,
                total_branches: 7,
                active_users: 12,
                total_departments: 6,
                currency: "AED",
                vat_rate: 5,
                trn: "100234567890003",
                trade_license_no: "DED-11022",
                total_audit_events: 48,
                security_denied_events_24h: 0,
                emirate_distribution: [{ emirate: "Dubai", branch_count: 1, department_count: 3 }],
                recent_audit_events: [],
                modules: [
                  { name: "Fleet & Assets", release: "R2", status: "active", note: "Operational" },
                ],
              }),
              { status: 200 },
            ),
          );
        }
        if (input.includes("/notifications")) {
          return Promise.resolve(new Response(JSON.stringify({ company_code: "ANPM", total: 0, items: [] }), { status: 200 }));
        }
        if (input.includes("/branches")) {
          return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ version: "1.8.0", environment: "development" }), { status: 200 }));
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ToastProvider>
            <MemoryRouter>
              <EnterpriseShell>
                <CommandCentrePage />
              </EnterpriseShell>
            </MemoryRouter>
          </ToastProvider>
        </LanguageProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Accessible Emirate Branches")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Switch interface to Arabic/i }));
    await waitFor(() => {
      expect(document.documentElement.dir).toBe("rtl");
      expect(document.documentElement.lang).toBe("ar");
      expect(window.localStorage.getItem("mobilityos_lang")).toBe("ar");
      expect(screen.getByText("فروع الإمارات المتاحة")).toBeInTheDocument();
      expect(screen.getByText("إدارة الوثائق (OCR)")).toBeInTheDocument();
      expect(screen.getByText(/TRN 100234567890003/)).toHaveAttribute("dir", "ltr");
    });
  });

  it("renders Security & Audit filters and opens event detail side panel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            total: 1,
            limit: 20,
            offset: 0,
            items: [
              {
                id: "evt-1",
                company_id: "comp-1",
                branch_id: null,
                actor_user_id: "user-1",
                actor_email: "tariq.almaktoum@alnoor.ae",
                action: "finance:invoice_exported_pdf",
                resource_type: "finance_invoice",
                resource_id: "inv-99",
                status: "success",
                request_id: "req_abc123",
                ip_address: "127.0.0.1",
                before_state: null,
                after_state: { invoice_number: "INV-ANPM-2026-01" },
                created_at: "2026-12-02T12:00:00Z",
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuditTrailPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("finance:invoice_exported_pdf")).toBeInTheDocument();
    });

    expect(screen.getByLabelText("Filter by user email")).toBeInTheDocument();
    expect(screen.getByLabelText("Filter by module")).toBeInTheDocument();
    expect(screen.getByLabelText("Date from")).toBeInTheDocument();
    expect(screen.getByLabelText("Date to")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Details/i }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: /Audit event detail/i })).toBeInTheDocument();
      expect(screen.getByText("req_abc123")).toBeInTheDocument();
      expect(screen.getByText(/INV-ANPM-2026-01/)).toBeInTheDocument();
    });
  });
});
