import React, { Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { AdminAuthProvider, useAdminAuth } from './context/AdminAuthContext';
import { AdminLayout } from './components/AdminLayout';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminResetPasswordPage } from './pages/AdminResetPasswordPage';
import { AdminForgotPasswordPage } from './pages/AdminForgotPasswordPage';

// Each page loads on demand so the first visit downloads only what it shows
const lazyPage = (load, name) => React.lazy(() => load().then((m) => ({ default: m[name] })));
const RoleDashboardPage = lazyPage(() => import('./pages/RoleDashboardPage'), 'RoleDashboardPage');
const EmployeeRegistryPage = lazyPage(() => import('./pages/EmployeeRegistryPage'), 'EmployeeRegistryPage');
const EmployeeDetailPage = lazyPage(() => import('./pages/EmployeeDetailPage'), 'EmployeeDetailPage');
const HiringGeneratorPage = lazyPage(() => import('./pages/HiringGeneratorPage'), 'HiringGeneratorPage');
const HiringRequestsPage = lazyPage(() => import('./pages/HiringRequestsPage'), 'HiringRequestsPage');
const GeographyPage = lazyPage(() => import('./pages/GeographyPage'), 'GeographyPage');
const WorkforceAuditPage = lazyPage(() => import('./pages/WorkforceAuditPage'), 'WorkforceAuditPage');
const HierarchicalKycPage = lazyPage(() => import('./pages/HierarchicalKycPage'), 'HierarchicalKycPage');
const VendorManagementPage = lazyPage(() => import('./pages/VendorManagementPage'), 'VendorManagementPage');
const UserManagementPage = lazyPage(() => import('./pages/UserManagementPage'), 'UserManagementPage');
const OrdersDisputesPage = lazyPage(() => import('./pages/OrdersDisputesPage'), 'OrdersDisputesPage');
const CustomerCarePage = lazyPage(() => import('./pages/CustomerCarePage'), 'CustomerCarePage');
const AnalyticsIntelligencePage = lazyPage(() => import('./pages/AnalyticsIntelligencePage'), 'AnalyticsIntelligencePage');
const FinanceSettlementsPage = lazyPage(() => import('./pages/FinanceSettlementsPage'), 'FinanceSettlementsPage');
const DeliveryOperationsPage = lazyPage(() => import('./pages/DeliveryOperationsPage'), 'DeliveryOperationsPage');
const WorkforcePerformancePage = lazyPage(() => import('./pages/WorkforcePerformancePage'), 'WorkforcePerformancePage');
const PlatformControlCenterPage = lazyPage(() => import('./pages/PlatformControlCenterPage'), 'PlatformControlCenterPage');
const KycQueuePage = lazyPage(() => import('./pages/KycQueuePage'), 'KycQueuePage');
const GovernancePage = lazyPage(() => import('./pages/GovernancePage'), 'GovernancePage');

// Keeps the portal frame in place while a page's code loads
function PageFallback() {
  return (
    <div role="status" aria-label="Loading page" className="space-y-4 animate-pulse motion-reduce:animate-none">
      <div className="h-7 w-48 rounded-xl bg-[var(--bg-secondary)]" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-2xl bg-[var(--bg-secondary)]" />
        ))}
      </div>
      <div className="h-64 rounded-2xl bg-[var(--bg-secondary)]" />
    </div>
  );
}

function ProtectedAdminRoute({ children }) {
  const { isAuthenticated, isBootstrapping } = useAdminAuth();
  if (isBootstrapping) {
    return (
      <div role="status" className="min-h-screen flex flex-col items-center justify-center gap-4 bg-[var(--bg-main)] text-xs text-[var(--text-muted)]">
        <img src="/assets/wynkie-favicon.webp" alt="" className="w-12 h-12 animate-pulse motion-reduce:animate-none" />
        Verifying admin session...
      </div>
    );
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function DefaultWorkspaceRedirect() {
  const { workspaceRoute } = useAdminAuth();
  return <Navigate to={workspaceRoute || '/core/dashboard'} replace />;
}

export function AdminRoutes({ theme, toggleTheme }) {
  const wrap = (element) => (
    <ProtectedAdminRoute>
      <AdminLayout theme={theme} toggleTheme={toggleTheme}>
        <Suspense fallback={<PageFallback />}>{element}</Suspense>
      </AdminLayout>
    </ProtectedAdminRoute>
  );

  return (
    <Suspense fallback={<PageFallback />}>
    <Routes>
      <Route path="/login" element={<AdminLoginPage />} />
      <Route path="/forgot-password" element={<AdminForgotPasswordPage />} />
      <Route path="/reset-password" element={<AdminResetPasswordPage />} />

      {/* Role Workspaces */}
      <Route path="/core/dashboard" element={wrap(<RoleDashboardPage expectedRole="CORE_ADMIN" />)} />
      <Route path="/regional/dashboard" element={wrap(<RoleDashboardPage expectedRole="REGIONAL_ADMIN" />)} />
      <Route path="/district/dashboard" element={wrap(<RoleDashboardPage expectedRole="DISTRICT_ADMIN" />)} />
      <Route path="/support/supervisor" element={wrap(<RoleDashboardPage expectedRole="CUSTOMER_CARE_SUPERVISOR" />)} />
      <Route path="/support/agent" element={wrap(<RoleDashboardPage expectedRole="CUSTOMER_CARE_AGENT" />)} />

      {/* Phase 3 Intelligence, Finance, Delivery, Performance & Control Center */}
      <Route path="/intelligence/analytics" element={wrap(<AnalyticsIntelligencePage />)} />
      <Route path="/intelligence/finance" element={wrap(<FinanceSettlementsPage />)} />
      <Route path="/intelligence/delivery" element={wrap(<DeliveryOperationsPage />)} />
      <Route path="/intelligence/performance" element={wrap(<WorkforcePerformancePage />)} />
      <Route path="/intelligence/control" element={wrap(<PlatformControlCenterPage />)} />

      {/* Phase 2 Business Operations & Customer Care */}
      <Route path="/ops/kyc" element={wrap(<HierarchicalKycPage />)} />
      <Route path="/ops/vendors" element={wrap(<VendorManagementPage />)} />
      <Route path="/ops/users" element={wrap(<UserManagementPage />)} />
      <Route path="/ops/orders" element={wrap(<OrdersDisputesPage />)} />
      <Route path="/ops/support" element={wrap(<CustomerCarePage />)} />

      {/* Phase 1 Workforce & Geography */}
      <Route path="/workforce/employees" element={wrap(<EmployeeRegistryPage />)} />
      <Route path="/workforce/employees/:employeeId" element={wrap(<EmployeeDetailPage />)} />
      <Route path="/workforce/hiring" element={wrap(<HiringGeneratorPage />)} />
      <Route path="/workforce/requests" element={wrap(<HiringRequestsPage />)} />
      <Route path="/workforce/geography" element={wrap(<GeographyPage />)} />
      <Route path="/workforce/audit" element={wrap(<WorkforceAuditPage />)} />

      {/* Existing Core Admin Governance */}
      <Route path="/kyc" element={wrap(<KycQueuePage />)} />
      <Route path="/governance" element={wrap(<GovernancePage />)} />

      <Route path="*" element={<ProtectedAdminRoute><DefaultWorkspaceRedirect /></ProtectedAdminRoute>} />
    </Routes>
    </Suspense>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('wynkie-admin-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    try {
      localStorage.setItem('wynkie-admin-theme', next);
    } catch {
      // Preference simply is not remembered when storage is unavailable
    }
  };

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AdminAuthProvider>
          <AdminRoutes theme={theme} toggleTheme={toggleTheme} />
        </AdminAuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
