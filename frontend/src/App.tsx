import { Suspense, lazy, type ComponentType } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./app/AuthContext";
import { LanguageProvider, useLanguage } from "./app/LanguageContext";
import { BackendWakeupGate } from "./components/BackendWakeupGate";
import { ToastProvider } from "./components/ToastContext";
import { EnterpriseShell } from "./components/EnterpriseShell";

function lazyRetry<T extends ComponentType<unknown>>(
  importer: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await importer();
    } catch {
      await new Promise((r) => setTimeout(r, 250));
      return importer();
    }
  });
}

const LandingPage = lazyRetry(() =>
  import("./features/public/LandingPage").then((m) => ({ default: m.LandingPage })),
);
const CustomerPortalPage = lazyRetry(() =>
  import("./features/public/CustomerPortalPage").then((m) => ({ default: m.CustomerPortalPage })),
);
const CustomerLoginPage = lazyRetry(() =>
  import("./features/portal/CustomerLoginPage").then((m) => ({ default: m.CustomerLoginPage })),
);
const PortalHomePage = lazyRetry(() =>
  import("./features/portal/PortalHomePage").then((m) => ({ default: m.PortalHomePage })),
);
const PortalCarsPage = lazyRetry(() =>
  import("./features/portal/PortalCarsPage").then((m) => ({ default: m.PortalCarsPage })),
);
const PortalServicesPage = lazyRetry(() =>
  import("./features/portal/PortalServicesPage").then((m) => ({ default: m.PortalServicesPage })),
);
const PortalMaintenancePage = lazyRetry(() =>
  import("./features/portal/PortalMaintenancePage").then((m) => ({ default: m.PortalMaintenancePage })),
);
const PortalEnquiriesPage = lazyRetry(() =>
  import("./features/portal/PortalEnquiriesPage").then((m) => ({ default: m.PortalEnquiriesPage })),
);
const CustomerDeskPage = lazyRetry(() =>
  import("./features/customer_desk/CustomerDeskPage").then((m) => ({ default: m.CustomerDeskPage })),
);
const AiAgentsPage = lazyRetry(() =>
  import("./features/ai_agents/AiAgentsPage").then((m) => ({ default: m.AiAgentsPage })),
);
const AnalyticsWorkspacePage = lazyRetry(() =>
  import("./features/analytics/pages/AnalyticsWorkspacePage").then((m) => ({
    default: m.AnalyticsWorkspacePage,
  })),
);
const AuditTrailPage = lazyRetry(() =>
  import("./features/audit/AuditTrailPage").then((m) => ({ default: m.AuditTrailPage })),
);
const LoginPage = lazyRetry(() =>
  import("./features/auth/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const AutomationPage = lazyRetry(() =>
  import("./features/automation/AutomationPage").then((m) => ({ default: m.AutomationPage })),
);
const CrmPage = lazyRetry(() =>
  import("./features/crm/CrmPage").then((m) => ({ default: m.CrmPage })),
);
const CommandCentrePage = lazyRetry(() =>
  import("./features/dashboard/CommandCentrePage").then((m) => ({ default: m.CommandCentrePage })),
);
const DocumentsPage = lazyRetry(() =>
  import("./features/documents/DocumentsPage").then((m) => ({ default: m.DocumentsPage })),
);
const FinancePage = lazyRetry(() =>
  import("./features/finance/FinancePage").then((m) => ({ default: m.FinancePage })),
);
const FleetPage = lazyRetry(() =>
  import("./features/fleet/FleetPage").then((m) => ({ default: m.FleetPage })),
);
const HrCompliancePage = lazyRetry(() =>
  import("./features/hr/HrCompliancePage").then((m) => ({ default: m.HrCompliancePage })),
);
const IdentityPage = lazyRetry(() =>
  import("./features/identity/IdentityPage").then((m) => ({ default: m.IdentityPage })),
);
const OrganizationPage = lazyRetry(() =>
  import("./features/organization/OrganizationPage").then((m) => ({ default: m.OrganizationPage })),
);
const ProcurementPage = lazyRetry(() =>
  import("./features/procurement/ProcurementPage").then((m) => ({ default: m.ProcurementPage })),
);
const RentalsPage = lazyRetry(() =>
  import("./features/rentals/RentalsPage").then((m) => ({ default: m.RentalsPage })),
);
const PlannedModulePage = lazyRetry(() =>
  import("./features/roadmap/PlannedModulePage").then((m) => ({ default: m.PlannedModulePage })),
);
const WorkshopPage = lazyRetry(() =>
  import("./features/workshop/WorkshopPage").then((m) => ({ default: m.WorkshopPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RouteLoadingFallback() {
  const { t } = useLanguage();
  return (
    <div className="min-h-[40vh] flex items-center justify-center text-xs font-mono text-slate-400">
      {t("shell.initializing")}
    </div>
  );
}

function ProtectedRoutes() {
  const { user, isLoading } = useAuth();
  const { t } = useLanguage();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-navy-950 flex items-center justify-center text-xs font-mono text-slate-400">
        {t("shell.initializing")}
      </div>
    );
  }

  if (!user) {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/admin/login" element={<LoginPage />} />
          <Route path="/login" element={<Navigate to="/admin/login" replace />} />
          <Route path="/customer/login" element={<CustomerLoginPage />} />
          <Route path="/customer/preview" element={<CustomerPortalPage />} />
          <Route path="/portal" element={<PortalHomePage />} />
          <Route path="/portal/cars" element={<PortalCarsPage />} />
          <Route path="/portal/services" element={<PortalServicesPage />} />
          <Route path="/portal/maintenance" element={<PortalMaintenancePage />} />
          <Route path="/portal/enquiries" element={<PortalEnquiriesPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <BackendWakeupGate>
      <EnterpriseShell>
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/" element={<CommandCentrePage />} />
            <Route path="/admin/login" element={<Navigate to="/" replace />} />
            <Route path="/customer/login" element={<Navigate to="/" replace />} />
            <Route path="/analytics" element={<AnalyticsWorkspacePage />} />
            <Route path="/organization" element={<OrganizationPage />} />
            <Route path="/crm" element={<CrmPage />} />
            <Route path="/fleet" element={<FleetPage />} />
            <Route path="/rentals" element={<RentalsPage />} />
            <Route path="/customer-desk" element={<CustomerDeskPage />} />
            <Route path="/finance" element={<FinancePage />} />
            <Route path="/workshop" element={<WorkshopPage />} />
            <Route path="/procurement" element={<ProcurementPage />} />
            <Route path="/hr" element={<HrCompliancePage />} />
            <Route path="/identity" element={<IdentityPage />} />
            <Route path="/documents" element={<DocumentsPage />} />
            <Route path="/automation" element={<AutomationPage />} />
            <Route path="/ai-agents" element={<AiAgentsPage />} />
            <Route path="/audit" element={<AuditTrailPage />} />
            <Route path="/module/:moduleId" element={<PlannedModulePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </EnterpriseShell>
    </BackendWakeupGate>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <AuthProvider>
          <ToastProvider>
            <HashRouter>
              <ProtectedRoutes />
            </HashRouter>
          </ToastProvider>
        </AuthProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

export default App;
