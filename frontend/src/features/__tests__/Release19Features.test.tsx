import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanguageProvider } from "../../app/LanguageContext";
import { App } from "../../App";
import { BusinessCharts } from "../analytics/charts/BusinessCharts";
import { ToastProvider } from "../../components/ToastContext";
import { AiAgentsPage } from "../ai_agents/AiAgentsPage";
import { AuditTrailPage } from "../audit/AuditTrailPage";
import { AutomationPage } from "../automation/AutomationPage";
import { CrmPage } from "../crm/CrmPage";
import { FinancePage } from "../finance/FinancePage";
import { HrCompliancePage } from "../hr/HrCompliancePage";
import { OrganizationPage } from "../organization/OrganizationPage";
import { ProcurementPage } from "../procurement/ProcurementPage";
import { RentalsPage } from "../rentals/RentalsPage";
import { WorkshopPage } from "../workshop/WorkshopPage";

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

function buildFetchMock() {
  return vi.fn().mockImplementation((input: string) => {
    if (input.includes("/health")) {
      return Promise.resolve(new Response(JSON.stringify({ status: "ok", version: "1.8.0", environment: "development" }), { status: 200 }));
    }
    if (input.includes("/dashboard/summary")) {
      return Promise.resolve(new Response(JSON.stringify({ company_code: "ANPM", company_name: "Al Noor Prestige Motors LLC", active_branch_scope_name: "All Company Branches", total_companies_in_group: 3, accessible_branches: 2, total_branches: 2, active_users: 4, total_departments: 5, currency: "AED", vat_rate: 5, trn: "100482910400003", trade_license_no: "CN-2481903", total_audit_events: 10, security_denied_events_24h: 0, emirate_distribution: [{ emirate: "Dubai", branch_count: 1, department_count: 3 }], recent_audit_events: [], modules: [] }), { status: 200 }));
    }
    if (input.includes("/crm/summary")) {
      return Promise.resolve(new Response(JSON.stringify({ total_customers: 5, corporate_customers: 3, open_opportunities: 2, pipeline_value_aed: 320000, conversion_rate_pct: 40, total_ltv_aed: 950000, avg_churn_risk_score: 12, whatsapp_adapter_mode: "sandbox" }), { status: 200 }));
    }
    if (input.includes("/crm/customers")) {
      return Promise.resolve(new Response(JSON.stringify([{ id: "c-1", branch_id: "b-1", customer_type: "corporate", name: "Emirates Mobility Co", trade_license_no: "CN-992100", trn: "100482910400003", email: "ops@em.ae", phone: "+971501234567", emirate: "Dubai", segment: "Corporate Fleet", credit_limit_aed: "100000", lifetime_value_aed: "450000", churn_risk_score: "10", status: "active" }]), { status: 200 }));
    }
    if (input.includes("/rentals/summary")) {
      return Promise.resolve(new Response(JSON.stringify({ total_contracts: 3, active_contracts: 2, overdue_contracts: 0, contracted_revenue_aed: 45000, deposits_held_aed: 7500 }), { status: 200 }));
    }
    if (input.includes("/rentals/contracts")) {
      return Promise.resolve(new Response(JSON.stringify([{ id: "r-1", contract_number: "RNT-2026-0041", customer_id: "c-1", vehicle_id: "v-1", driver_name: "Rashid Al Nuaimi", driver_license_no: "DXB-DL-7721", start_date: "2026-12-01", end_date: "2026-12-10", daily_rate_aed: "300", subtotal_aed: "3000", vat_amount_aed: "150", total_aed: "3150", paid_aed: "3150", status: "active" }]), { status: 200 }));
    }
    if (input.includes("/finance/summary")) {
      return Promise.resolve(new Response(JSON.stringify({ trn: "100482910400003", vat_rate_pct: 5, ar_outstanding_aed: 18500, ap_outstanding_aed: 4200, cash_collected_aed: 95000, net_vat_payable_aed: 4750, odoo_system_of_record: { configured: false, mode: "sandbox", pending_sync_count: 1, boundary_note: "Odoo outbox" } }), { status: 200 }));
    }
    if (input.includes("/finance/invoices")) {
      return Promise.resolve(new Response(JSON.stringify([{ id: "inv-1", invoice_number: "INV-ANPM-2026-011", invoice_type: "customer_invoice", issue_date: "2026-12-01", due_date: "2026-12-31", subtotal_aed: "10000", vat_amount_aed: "500", total_aed: "10500", paid_aed: "0", status: "pending", sync_status: "queued", bank_reconciled: false }]), { status: 200 }));
    }
    if (input.includes("/hr/summary")) {
      return Promise.resolve(new Response(JSON.stringify({ total_employees: 6, emirati_nationals: 2, emiratisation_pct: 33.3, monthly_gross_payroll_aed: 82000, pending_leave_requests: 1, expiring_documents_45d: [], compliance_disclaimer: "UAE Labour" }), { status: 200 }));
    }
    if (input.includes("/hr/employees")) {
      return Promise.resolve(new Response(JSON.stringify([{ id: "e-1", employee_code: "EMP-101", full_name: "Ahmed Al Mansoori", nationality: "UAE", is_emirati: true, job_title: "Fleet Lead", contract_type: "limited", basic_salary_aed: "18000", allowances_aed: "4000", emirates_id_no: "784-1990-1234567-1", emirates_id_expiry: "2028-05-01", visa_expiry: null, status: "active" }]), { status: 200 }));
    }
    if (input.includes("/audit-logs")) {
      return Promise.resolve(new Response(JSON.stringify({ total: 1, limit: 20, offset: 0, items: [{ id: "aud-1", company_id: "comp-1", branch_id: "DXB-HQ", actor_user_id: "u-1", actor_email: "khalid.alnuaimi@alnoor.ae", action: "rentals:contract_created", resource_type: "rental_contract", resource_id: "r-1", status: "success", request_id: "req_19", ip_address: "10.0.0.5", before_state: null, after_state: { total: 3150 }, created_at: "2026-12-02T10:00:00Z" }] }), { status: 200 }));
    }
    if (input.includes("/companies")) {
      return Promise.resolve(new Response(JSON.stringify([{ id: "comp-1", code: "ANPM", name: "Al Noor Prestige Motors LLC", legal_name_ar: "النور للسيارات الفاخرة", emirate: "Dubai", trade_license_no: "CN-2481903", trn: "100482910400003", currency: "AED", vat_rate: 5 }]), { status: 200 }));
    }
    if (input.includes("/branches")) {
      return Promise.resolve(new Response(JSON.stringify([{ id: "b-1", code: "DXB-HQ", name: "Dubai Headquarters", emirate: "Dubai", manager_name: "Khalid", address: "Sheikh Zayed Rd", is_headquarters: true }]), { status: 200 }));
    }
    if (input.includes("/orchestration/consistency-checks")) {
      return Promise.resolve(new Response(JSON.stringify({ checked_records: 12, fleet_contract_state_mismatches: 0, invoice_payment_discrepancies: [], healthy: true }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify([]), { status: 200 }));
  });
}

describe("Release 1.9 Features", () => {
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

  it("renders all 10 remaining enterprise pages in Arabic RTL with LTR bdi for AED, TRN & Emirates ID", async () => {
    window.localStorage.setItem("mobilityos_lang", "ar");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <ToastProvider>
            <MemoryRouter>
              <CrmPage />
              <RentalsPage />
              <FinancePage />
              <HrCompliancePage />
              <WorkshopPage />
              <ProcurementPage />
              <AiAgentsPage />
              <AutomationPage />
              <OrganizationPage />
              <AuditTrailPage />
            </MemoryRouter>
          </ToastProvider>
        </LanguageProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("إدارة العملاء واستخبارات المبيعات")).toBeInTheDocument();
      expect(screen.getByText("إدارة التأجير والعقود")).toBeInTheDocument();
      expect(screen.getByText("المالية وضريبة القيمة المضافة ونظام Odoo ERP")).toBeInTheDocument();
      expect(screen.getByText("الموارد البشرية والامتثال لقانون العمل وحماية الأجور (WPS)")).toBeInTheDocument();
      expect(screen.getByText("إدارة الورش والصيانة الفنية")).toBeInTheDocument();
      expect(screen.getByText("المشتريات وقطع الغيار والموردون")).toBeInTheDocument();
      expect(screen.getByText("الذكاء الاصطناعي ووكلاء LangGraph والتكامل مع ERP")).toBeInTheDocument();
      expect(screen.getByText("أتمتة سير العمل والتنسيق عبر الوحدات")).toBeInTheDocument();
      expect(screen.getByText("الهيكل التنظيمي ودليل الإمارات")).toBeInTheDocument();
      expect(screen.getByText("الأمن وسجل التدقيق والإدارة المؤسسية")).toBeInTheDocument();
    });

    const aed = await screen.findByText("AED 10,500");
    expect(aed.closest('[dir="ltr"]')).not.toBeNull();

    const trnEls = await screen.findAllByText(/TRN 100482910400003/);
    expect(trnEls.length).toBeGreaterThanOrEqual(1);
    expect(trnEls[0].closest('[dir="ltr"]')).not.toBeNull();

    const eid = await screen.findByText("784-1990-1234567-1");
    expect(eid.closest('[dir="ltr"]')).not.toBeNull();

    // Open Audit detail drawer under RTL (border-s)
    fireEvent.click(screen.getByRole("button", { name: /التفاصيل/i }));
    await waitFor(() => {
      expect(screen.getByText("الحالة السابقة (Before)")).toBeInTheDocument();
      expect(screen.getByText("req_19")).toBeInTheDocument();
    });
  });

  it("isolates Recharts SVG containers in dir='ltr' when Arabic RTL is active", () => {
    window.localStorage.setItem("mobilityos_lang", "ar");
    const mockData = {
      data_origin_note: "Live",
      monthly_trends: [{ period: "2026-10", revenue_aed: 50000, expense_aed: 20000, growth_pct: 4.5, audit_events_live: 12 }],
      company_comparison: [{ company_code: "ANPM", revenue_aed: 50000, expense_aed: 20000 }],
      branch_comparison: [{ branch_id: "b-1", branch_code: "DXB-HQ", emirate: "Dubai", department_count_live: 4, audit_events_live: 12, revenue_aed: 50000, utilization_pct: 82.0 }],
    } as never;

    const { container } = render(
      <LanguageProvider>
        <div dir="rtl">
          <BusinessCharts data={mockData} />
        </div>
      </LanguageProvider>,
    );

    const chartBoxes = container.querySelectorAll('[data-chart-container="recharts"]');
    expect(chartBoxes.length).toBe(3);
    chartBoxes.forEach((box) => {
      expect(box).toHaveAttribute("dir", "ltr");
    });
  });

  it("uses React.lazy route code splitting and renders lazy page cleanly inside App", async () => {
    const { container } = render(<App />);
    await waitFor(() => {
      expect(container.querySelector("h1, h2, h3")).not.toBeNull();
    });
  });
});
