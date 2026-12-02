import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider, useLanguage } from "../LanguageContext";
import { EnterpriseShell } from "../../components/EnterpriseShell";
import { StatusBadge } from "../../components/StatusBadge";
import { ToastProvider } from "../../components/ToastContext";
import { LoginPage } from "../../features/auth/LoginPage";
import { CommandCentrePage } from "../../features/dashboard/CommandCentrePage";
import { DocumentsPage } from "../../features/documents/DocumentsPage";
import { FleetPage } from "../../features/fleet/FleetPage";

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
    hasPermission: () => true,
  }),
}));

function buildFetchMock() {
  return vi.fn().mockImplementation((input: string) => {
    if (input.includes("/dashboard/summary")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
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
            total_audit_events: 366,
            security_denied_events_24h: 0,
            emirate_distribution: [{ emirate: "Dubai", branch_count: 1, department_count: 3 }],
            recent_audit_events: [],
            modules: [{ code: "M1", name: "Fleet & Assets", release: "R2", status: "active", description: "Live" }],
          }),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/documents/samples")) {
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    }
    if (input.includes("/documents")) {
      return Promise.resolve(
        new Response(
          JSON.stringify([
            {
              id: "doc-1",
              doc_number: "DOC-ANPM-2026-0091",
              doc_type: "vendor_invoice",
              title: "Al Futtaim Parts Invoice",
              file_name: "alfuttaim-tax-invoice.pdf",
              branch_code: "DXB-HQ",
              uploaded_by: "khalid.alnuaimi@alnoor.ae",
              status: "verified",
              confidence_score: 0.94,
              extracted_fields: {
                trn: "100482910400003",
                total_aed: "14,250.00 AED",
              },
              created_at: "2026-12-01T10:15:00Z",
            },
          ]),
          { status: 200 },
        ),
      );
    }
    if (input.includes("/fleet/summary")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            total_vehicles: 8,
            rented_vehicles: 5,
            available_vehicles: 3,
            utilization_pct: 62.5,
            expiring_within_30d: [],
            fuel_expense_aed: 4500,
            maintenance_expense_aed: 3200,
            salik_and_fines_aed: 950,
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
              id: "veh-1",
              branch_id: "b-1",
              vin: "JTDBR32E820123456",
              plate_number: "DXB-A-1020",
              make: "Toyota",
              model: "Camry Hybrid",
              year: 2025,
              category: "Sedan",
              status: "available",
              daily_rate_aed: "260.00",
              odometer_km: 12500,
              insurance_expiry: "2027-06-30",
              mulkiya_expiry: "2027-06-30",
              salik_tag: "SLK-8821",
              fuel_expense_aed: "500.00",
              maintenance_expense_aed: "200.00",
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
    if (input.includes("/notifications")) {
      return Promise.resolve(new Response(JSON.stringify({ company_code: "ANPM", total: 0, items: [] }), { status: 200 }));
    }
    if (input.includes("/branches")) {
      return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ version: "1.8.0", environment: "development" }), { status: 200 }));
  });
}

describe("Arabic / English i18n and RTL layout", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("fetch", buildFetchMock());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.documentElement.dir = "ltr";
    document.documentElement.lang = "en";
    window.localStorage.clear();
  });

  it("persists Arabic selection in localStorage and restores RTL on reload", async () => {
    function LangProbe() {
      const { lang, isRtl, toggleLanguage, t } = useLanguage();
      return (
        <div>
          <span data-testid="state">{`${lang}:${isRtl}`}</span>
          <span>{t("dash.eyebrow")}</span>
          <button type="button" onClick={toggleLanguage}>
            toggle
          </button>
        </div>
      );
    }

    const first = render(
      <LanguageProvider>
        <LangProbe />
      </LanguageProvider>,
    );

    expect(screen.getByTestId("state")).toHaveTextContent("en:false");
    expect(document.documentElement.dir).toBe("ltr");

    fireEvent.click(screen.getByRole("button", { name: "toggle" }));
    expect(window.localStorage.getItem("mobilityos_lang")).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(screen.getByText("مركز القيادة التنفيذي")).toBeInTheDocument();

    // Unmount and remount fresh provider to simulate full browser reload
    first.unmount();

    render(
      <LanguageProvider>
        <LangProbe />
      </LanguageProvider>,
    );
    expect(screen.getByTestId("state")).toHaveTextContent("ar:true");
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(screen.getByText("مركز القيادة التنفيذي")).toBeInTheDocument();
  });

  it("translates LoginPage & StatusBadges and keeps LTR dir on numbers, AED and TRN", async () => {
    window.localStorage.setItem("mobilityos_lang", "ar");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ToastProvider>
            <MemoryRouter>
              <LoginPage />
              <EnterpriseShell>
                <CommandCentrePage />
                <DocumentsPage />
                <FleetPage />
                <StatusBadge status="verified" />
                <StatusBadge status="flagged" />
              </EnterpriseShell>
            </MemoryRouter>
          </ToastProvider>
        </LanguageProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("تسجيل الدخول إلى وحدة العمليات")).toBeInTheDocument();
      expect(screen.getAllByText(/مركز القيادة التنفيذي/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("استيراد الوثائق والتعرف الضوئي (OCR)")).toBeInTheDocument();
      expect(screen.getByText("إدارة الأسطول والمركبات")).toBeInTheDocument();
    });

    // Status badges translated into UAE business Arabic
    await waitFor(() => {
      expect(screen.getAllByText("مُعتمد").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("مُعلّم للمراجعة").length).toBeGreaterThanOrEqual(1);
    });

    // TRN, AED, plate number and Doc number retain dir="ltr" inside RTL layout
    const trnEl = await screen.findByText(/TRN 100482910400003/);
    expect(trnEl.closest('[dir="ltr"]')).not.toBeNull();

    const aedEl = await screen.findByText("AED 260.00");
    expect(aedEl.closest('[dir="ltr"]')).not.toBeNull();

    const plateEl = await screen.findByText("DXB-A-1020");
    expect(plateEl.closest('[dir="ltr"]')).not.toBeNull();

    const docNoEl = await screen.findByText("DOC-ANPM-2026-0091");
    expect(docNoEl.closest('[dir="ltr"]')).not.toBeNull();

    // Toggling back to English switches root html back to ltr/en
    const toggleButtons = screen.getAllByRole("button", { name: /Switch interface to English/i });
    fireEvent.click(toggleButtons[0]);
    await waitFor(() => {
      expect(document.documentElement.dir).toBe("ltr");
      expect(document.documentElement.lang).toBe("en");
      expect(window.localStorage.getItem("mobilityos_lang")).toBe("en");
    });
  });
});
