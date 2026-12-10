import React, { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { AuthProvider } from './context/AuthContext';
import { VendorProvider } from './context/VendorContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { VendorPortalLayout } from './components/VendorPortalLayout';
import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { AuthCallbackPage } from './pages/AuthCallbackPage';
import { AccessDeniedPage } from './pages/AccessDeniedPage';
import { PasswordSetupPage } from './pages/PasswordSetupPage';
import { DashboardHomePage } from './pages/DashboardHomePage';
import { OnboardingWizardPage } from './pages/OnboardingWizardPage';
import { KycCompliancePage } from './pages/KycCompliancePage';
import { BranchesPage } from './pages/BranchesPage';
import { StoreSettingsPage } from './pages/StoreSettingsPage';
import { CatalogPage } from './pages/CatalogPage';
import { InventoryPage } from './pages/InventoryPage';
import { OrdersPage } from './pages/OrdersPage';
import { FinancePage } from './pages/FinancePage';
import { CouponsPage } from './pages/CouponsPage';
import { FoodMenuPage } from './pages/FoodMenuPage';
import { ServicesPage } from './pages/ServicesPage';
import { RentalsPage } from './pages/RentalsPage';
import { PosTerminalPage } from './pages/PosTerminalPage';

export function AppRoutes({ theme, toggleTheme }) {
  const wrapProtected = (element, options = {}) => (
    <ProtectedRoute
      blockWhenUnderReview={Boolean(options.blockWhenUnderReview)}
      requiredVertical={options.requiredVertical || null}
    >
      <VendorPortalLayout theme={theme} toggleTheme={toggleTheme}>
        {element}
      </VendorPortalLayout>
    </ProtectedRoute>
  );

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<LoginPage initialMode="SIGNUP" />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/auth/callback" element={<AuthCallbackPage />} />
      <Route path="/access-denied" element={<AccessDeniedPage />} />
      <Route
        path="/setup-password"
        element={
          <ProtectedRoute allowWithoutPassword>
            <PasswordSetupPage />
          </ProtectedRoute>
        }
      />

      <Route path="/" element={wrapProtected(<DashboardHomePage />)} />
      <Route path="/onboarding" element={wrapProtected(<OnboardingWizardPage />, { blockWhenUnderReview: true })} />
      <Route path="/onboarding/:vendorId" element={wrapProtected(<OnboardingWizardPage />, { blockWhenUnderReview: true })} />
      <Route path="/onboarding/:vendorId/kyc" element={wrapProtected(<KycCompliancePage />, { blockWhenUnderReview: true })} />
      <Route path="/onboarding/:vendorId/branches" element={wrapProtected(<BranchesPage />, { blockWhenUnderReview: true })} />
      <Route path="/settings/store" element={wrapProtected(<StoreSettingsPage />)} />
      <Route path="/settings/branches" element={wrapProtected(<BranchesPage />)} />
      <Route path="/catalog" element={wrapProtected(<CatalogPage />, { requiredVertical: 'COMMERCE' })} />
      <Route path="/inventory" element={wrapProtected(<InventoryPage />, { requiredVertical: 'COMMERCE' })} />
      <Route path="/orders" element={wrapProtected(<OrdersPage />)} />
      <Route path="/finance" element={wrapProtected(<FinancePage />)} />
      <Route path="/coupons" element={wrapProtected(<CouponsPage />)} />
      <Route path="/food-menu" element={wrapProtected(<FoodMenuPage />, { requiredVertical: 'FOOD_BEVERAGE' })} />
      <Route path="/services" element={wrapProtected(<ServicesPage />, { requiredVertical: 'SERVICE' })} />
      <Route path="/rentals" element={wrapProtected(<RentalsPage />, { requiredVertical: 'RENTAL' })} />
      <Route path="/pos" element={wrapProtected(<PosTerminalPage />, { requiredVertical: 'COMMERCE' })} />

      <Route path="*" element={<Navigate to="/" replace />} />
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

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <VendorProvider>
            <AppRoutes theme={theme} toggleTheme={toggleTheme} />
          </VendorProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
