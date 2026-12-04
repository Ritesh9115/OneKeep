import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { AdminAuthProvider, useAdminAuth } from './context/AdminAuthContext';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminForgotPasswordPage } from './pages/AdminForgotPasswordPage';
import { AdminResetPasswordPage } from './pages/AdminResetPasswordPage';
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

export function AdminRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<AdminLoginPage />} />
      <Route path="/forgot-password" element={<AdminForgotPasswordPage />} />
      <Route path="/reset-password" element={<AdminResetPasswordPage />} />
      <Route
        path="/kyc"
        element={
          <ProtectedAdminRoute>
            <KycQueuePage />
          </ProtectedAdminRoute>
        }
      />
      <Route
        path="/governance"
        element={
          <ProtectedAdminRoute>
            <GovernancePage />
          </ProtectedAdminRoute>
        }
      />
      <Route path="*" element={<Navigate to="/kyc" replace />} />
    </Routes>
  );
}

export default function App() {
  const [theme] = useState('light');

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AdminAuthProvider>
          <AdminRoutes />
        </AdminAuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
