import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./app/AuthContext";
import { EnterpriseShell } from "./components/EnterpriseShell";
import { AnalyticsWorkspacePage } from "./features/analytics/pages/AnalyticsWorkspacePage";
import { AuditTrailPage } from "./features/audit/AuditTrailPage";
import { LoginPage } from "./features/auth/LoginPage";
import { CommandCentrePage } from "./features/dashboard/CommandCentrePage";
import { IdentityPage } from "./features/identity/IdentityPage";
import { OrganizationPage } from "./features/organization/OrganizationPage";
import { PlannedModulePage } from "./features/roadmap/PlannedModulePage";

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
        <Route path="/identity" element={<IdentityPage />} />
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
      <AuthProvider>
        <BrowserRouter>
          <ProtectedRoutes />
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
