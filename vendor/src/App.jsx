import React, { Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { AuthProvider } from './context/AuthContext';
import { VendorProvider } from './context/VendorContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { VendorPortalLayout } from './components/VendorPortalLayout';
import { LoginPage } from './pages/LoginPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';

// Each page loads on demand so the first visit downloads only what it shows
const lazyPage = (load, name) => React.lazy(() => load().then((m) => ({ default: m[name] })));
const AuthCallbackPage = lazyPage(() => import('./pages/AuthCallbackPage'), 'AuthCallbackPage');
const AccessDeniedPage = lazyPage(() => import('./pages/AccessDeniedPage'), 'AccessDeniedPage');
const PasswordSetupPage = lazyPage(() => import('./pages/PasswordSetupPage'), 'PasswordSetupPage');
const DashboardHomePage = lazyPage(() => import('./pages/DashboardHomePage'), 'DashboardHomePage');
const OnboardingWizardPage = lazyPage(() => import('./pages/OnboardingWizardPage'), 'OnboardingWizardPage');
const KycCompliancePage = lazyPage(() => import('./pages/KycCompliancePage'), 'KycCompliancePage');
const BranchesPage = lazyPage(() => import('./pages/BranchesPage'), 'BranchesPage');
const StoreSettingsPage = lazyPage(() => import('./pages/StoreSettingsPage'), 'StoreSettingsPage');
const CatalogPage = lazyPage(() => import('./pages/CatalogPage'), 'CatalogPage');
const InventoryPage = lazyPage(() => import('./pages/InventoryPage'), 'InventoryPage');
const OrdersPage = lazyPage(() => import('./pages/OrdersPage'), 'OrdersPage');
const FinancePage = lazyPage(() => import('./pages/FinancePage'), 'FinancePage');
const CouponsPage = lazyPage(() => import('./pages/CouponsPage'), 'CouponsPage');
const FoodMenuPage = lazyPage(() => import('./pages/FoodMenuPage'), 'FoodMenuPage');
const ServicesPage = lazyPage(() => import('./pages/ServicesPage'), 'ServicesPage');
const RentalsPage = lazyPage(() => import('./pages/RentalsPage'), 'RentalsPage');
const PosTerminalPage = lazyPage(() => import('./pages/PosTerminalPage'), 'PosTerminalPage');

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

export function AppRoutes({ theme, toggleTheme }) {
  const wrapProtected = (element, options = {}) => (
    <ProtectedRoute
      blockWhenUnderReview={Boolean(options.blockWhenUnderReview)}
      requiredVertical={options.requiredVertical || null}
    >
      <VendorPortalLayout theme={theme} toggleTheme={toggleTheme}>
        <Suspense fallback={<PageFallback />}>{element}</Suspense>
      </VendorPortalLayout>
    </ProtectedRoute>
  );

  return (
    <Suspense fallback={<PageFallback />}>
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
    </Suspense>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('wynkie-vendor-theme') === 'dark' ? 'dark' : 'light';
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
      localStorage.setItem('wynkie-vendor-theme', next);
    } catch {
      // Preference simply is not remembered when storage is unavailable
    }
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
