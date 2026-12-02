import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./app/AuthContext";
import { LanguageProvider } from "./app/LanguageContext";
import { BackendWakeupGate } from "./components/BackendWakeupGate";
import { ToastProvider } from "./components/ToastContext";
import { EnterpriseShell } from "./components/EnterpriseShell";
import { AiAgentsPage } from "./features/ai_agents/AiAgentsPage";
import { AnalyticsWorkspacePage } from "./features/analytics/pages/AnalyticsWorkspacePage";
import { AuditTrailPage } from "./features/audit/AuditTrailPage";
import { LoginPage } from "./features/auth/LoginPage";
import { AutomationPage } from "./features/automation/AutomationPage";
import { CrmPage } from "./features/crm/CrmPage";
import { CommandCentrePage } from "./features/dashboard/CommandCentrePage";
import { DocumentsPage } from "./features/documents/DocumentsPage";
import { FinancePage } from "./features/finance/FinancePage";
import { FleetPage } from "./features/fleet/FleetPage";
import { HrCompliancePage } from "./features/hr/HrCompliancePage";
import { IdentityPage } from "./features/identity/IdentityPage";
import { OrganizationPage } from "./features/organization/OrganizationPage";
import { ProcurementPage } from "./features/procurement/ProcurementPage";
import { RentalsPage } from "./features/rentals/RentalsPage";
import { PlannedModulePage } from "./features/roadmap/PlannedModulePage";
import { WorkshopPage } from "./features/workshop/WorkshopPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoutes() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-navy-950 flex items-center justify-center text-xs font-mono text-slate-400">
        Initializing MOBILITYOS UAE Tenant Context...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <EnterpriseShell>
      <Routes>
        <Route path="/" element={<CommandCentrePage />} />
        <Route path="/analytics" element={<AnalyticsWorkspacePage />} />
        <Route path="/organization" element={<OrganizationPage />} />
        <Route path="/crm" element={<CrmPage />} />
        <Route path="/fleet" element={<FleetPage />} />
        <Route path="/rentals" element={<RentalsPage />} />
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
    </EnterpriseShell>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <BackendWakeupGate>
          <AuthProvider>
            <ToastProvider>
              <HashRouter>
                <ProtectedRoutes />
              </HashRouter>
            </ToastProvider>
          </AuthProvider>
        </BackendWakeupGate>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

export default App;
