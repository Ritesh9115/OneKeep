import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { AdminAuthProvider, useAdminAuth } from './context/AdminAuthContext';
import { AdminLayout } from './components/AdminLayout';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminForgotPasswordPage } from './pages/AdminForgotPasswordPage';
import { AdminResetPasswordPage } from './pages/AdminResetPasswordPage';
import { RoleDashboardPage } from './pages/RoleDashboardPage';
import { EmployeeRegistryPage } from './pages/EmployeeRegistryPage';
import { EmployeeDetailPage } from './pages/EmployeeDetailPage';
import { HiringGeneratorPage } from './pages/HiringGeneratorPage';
import { HiringRequestsPage } from './pages/HiringRequestsPage';
import { GeographyPage } from './pages/GeographyPage';
import { WorkforceAuditPage } from './pages/WorkforceAuditPage';
import { HierarchicalKycPage } from './pages/HierarchicalKycPage';
import { VendorManagementPage } from './pages/VendorManagementPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { OrdersDisputesPage } from './pages/OrdersDisputesPage';
import { CustomerCarePage } from './pages/CustomerCarePage';
import { AnalyticsIntelligencePage } from './pages/AnalyticsIntelligencePage';
import { FinanceSettlementsPage } from './pages/FinanceSettlementsPage';
import { DeliveryOperationsPage } from './pages/DeliveryOperationsPage';
import { WorkforcePerformancePage } from './pages/WorkforcePerformancePage';
import { PlatformControlCenterPage } from './pages/PlatformControlCenterPage';
import { KycQueuePage } from './pages/KycQueuePage';
import { GovernancePage } from './pages/GovernancePage';

function ProtectedAdminRoute({ children }) {
  const { isAuthenticated, isBootstrapping } = useAdminAuth();
  if (isBootstrapping) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] text-xs text-[var(--text-muted)]">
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
        {element}
      </AdminLayout>
    </ProtectedAdminRoute>
  );

  return (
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
      <Route path="/kyc" element={<ProtectedAdminRoute><KycQueuePage /></ProtectedAdminRoute>} />
      <Route path="/governance" element={<ProtectedAdminRoute><GovernancePage /></ProtectedAdminRoute>} />

      <Route path="*" element={<ProtectedAdminRoute><DefaultWorkspaceRedirect /></ProtectedAdminRoute>} />
    </Routes>
  );
}

export default function App() {
  const [theme, setTheme] = useState('light');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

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
