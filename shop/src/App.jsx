import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient as queryClient } from './lib/queryClient';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider } from './context/LanguageContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ProfileModalProvider, useProfileModal } from './context/ProfileModalContext';

// Navigation Components
import { SidebarNav } from './components/navigation/SidebarNav';
import { MobileTopBar } from './components/navigation/MobileTopBar';
import { MobileBottomNav } from './components/navigation/MobileBottomNav';
import { CartDrawer } from './components/cart/CartDrawer';

// Modals code-split for fast initial page paint
const AuthModal = React.lazy(() => import('./features/auth/AuthModal').then((m) => ({ default: m.AuthModal })));
const ProfileModal = React.lazy(() => import('./features/profile/components/ProfileModal').then((m) => ({ default: m.ProfileModal })));
const NotificationDrawer = React.lazy(() => import('./features/home/components/NotificationDrawer').then((m) => ({ default: m.NotificationDrawer || m.default })));
const CreateModal = React.lazy(() => import('./components/creation/CreateModal').then((m) => ({ default: m.CreateModal || m.default })));

// Route-Level Dynamic Code Splitting (React.lazy)
const HomePage = React.lazy(() => import('./features/home/HomePage').then((m) => ({ default: m.HomePage || m.default })));
const DiscoveryPage = React.lazy(() => import('./features/discovery/DiscoveryPage').then((m) => ({ default: m.DiscoveryPage || m.default })));
const PostDetailPage = React.lazy(() => import('./features/discovery/PostDetailPage').then((m) => ({ default: m.PostDetailPage || m.default })));
const SearchPage = React.lazy(() => import('./features/search/SearchPage').then((m) => ({ default: m.SearchPage || m.default })));
const ReelsPage = React.lazy(() => import('./features/reels/ReelsPage').then((m) => ({ default: m.ReelsPage || m.default })));
const CartPage = React.lazy(() => import('./features/cart/CartPage').then((m) => ({ default: m.CartPage || m.default })));
const CheckoutPage = React.lazy(() => import('./features/checkout/CheckoutPage').then((m) => ({ default: m.CheckoutPage || m.default })));
const OrdersPage = React.lazy(() => import('./features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage || m.default })));
const OrderDetailPage = React.lazy(() => import('./features/orders/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage || m.default })));
const MessagesPage = React.lazy(() => import('./features/messaging/MessagesPage').then((m) => ({ default: m.MessagesPage || m.default })));
const ProfilePage = React.lazy(() => import('./features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage || m.default })));
const ProductDetailPage = React.lazy(() => import('./features/products/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage || m.default })));
const ShopDetailPage = React.lazy(() => import('./features/shops/ShopDetailPage').then((m) => ({ default: m.ShopDetailPage || m.default })));
const VerticalMarketplacePage = React.lazy(() => import('./features/verticals/VerticalMarketplacePage').then((m) => ({ default: m.VerticalMarketplacePage || m.default })));
const GroupCartPage = React.lazy(() => import('./features/group-cart/GroupCartPage').then((m) => ({ default: m.GroupCartPage || m.default })));
const SettingsPage = React.lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage || m.default })));
const SecuritySettingsPage = React.lazy(() => import('./features/settings/SecuritySettingsPage').then((m) => ({ default: m.SecuritySettingsPage || m.default })));

// Full-screen Auth Pages
const LoginPage = React.lazy(() => import('./features/auth/LoginPage'));
const SignupPage = React.lazy(() => import('./features/auth/SignupPage'));
const ForgotPasswordPage = React.lazy(() => import('./features/auth/ForgotPasswordPage'));
const ResetPasswordPage = React.lazy(() => import('./features/auth/ResetPasswordPage'));
const AuthCallbackPage = React.lazy(() => import('./features/auth/AuthCallbackPage'));
const PasswordSetupPage = React.lazy(() => import('./features/auth/PasswordSetupPage'));

import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { WynkieLoader } from './components/ui';
import { useLenis } from './hooks/useLenis';
import { ErrorBoundary } from './components/common/ErrorBoundary';

function AppLayout() {
  const location = useLocation();
  const { isAuthModalOpen } = useAuth();
  const { isProfileOpen } = useProfileModal();
  // Determine if on full-bleed Reels view, Profile view, Home view, or standalone Auth view
  const isReelsView = location.pathname.startsWith('/reels') || location.pathname.startsWith('/wynks');
  const isHomeView = location.pathname === '/' || location.pathname === '/home';
  const isProfileView = location.pathname.startsWith('/profile') || location.pathname.startsWith('/u/');
  const isAuthView = ['/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback', '/setup-password'].some((p) =>
    location.pathname.startsWith(p)
  );
  const showSharedMobileTopBar = !isAuthView && !isReelsView && !isProfileView && !isHomeView;

  useLenis(!isReelsView && !isAuthView);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] transition-colors overflow-x-hidden">
      {/* 1. Desktop Persistent Vertical Navigation Sidebar (Hidden on standalone Auth pages) */}
      {!isAuthView && (
        <SidebarNav
          onOpenNotifications={() => setIsNotificationOpen(true)}
          onOpenCreate={() => setIsCreateModalOpen(true)}
        />
      )}

      {/* 2. Main Content View Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 ${
          isAuthView ? 'md:pl-0 pb-0' : isReelsView ? 'md:pl-20 pb-0' : 'md:pl-20 pb-24 md:pb-0'
        }`}
      >
        {showSharedMobileTopBar && (
          <MobileTopBar
            onOpenCreate={() => setIsCreateModalOpen(true)}
            onOpenNotifications={() => setIsNotificationOpen(true)}
          />
        )}
        <main className="flex-1 w-full min-w-0">
          <React.Suspense
            fallback={
              <div className="min-safe-h flex items-center justify-center py-24">
                <WynkieLoader size="md" message="Loading experience..." />
              </div>
            }
          >
            <Routes>
              {/* Standalone Authentication Routes (Unprotected) */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route
                path="/setup-password"
                element={
                  <ProtectedRoute allowWithoutPassword>
                    <PasswordSetupPage />
                  </ProtectedRoute>
                }
              />

              {/* Protected Routes (Authentication Mandatory on shop.wynkie.in) */}
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <HomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/home"
                element={
                  <ProtectedRoute>
                    <HomePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/discover"
                element={
                  <ProtectedRoute>
                    <DiscoveryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/explore"
                element={
                  <ProtectedRoute>
                    <DiscoveryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/verticals"
                element={
                  <ProtectedRoute>
                    <VerticalMarketplacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/group-carts"
                element={
                  <ProtectedRoute>
                    <GroupCartPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/post/:postId"
                element={
                  <ProtectedRoute>
                    <PostDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/posts/:postId"
                element={
                  <ProtectedRoute>
                    <PostDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/search"
                element={
                  <ProtectedRoute>
                    <SearchPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/products/:slug"
                element={
                  <ProtectedRoute>
                    <ProductDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/shops/:slug"
                element={
                  <ProtectedRoute>
                    <ShopDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/v/:slug"
                element={
                  <ProtectedRoute>
                    <ShopDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reels"
                element={
                  <ProtectedRoute>
                    <ReelsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reels/:id"
                element={
                  <ProtectedRoute>
                    <ReelsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/wynks"
                element={
                  <ProtectedRoute>
                    <ReelsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/wynks/:id"
                element={
                  <ProtectedRoute>
                    <ReelsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/cart"
                element={
                  <ProtectedRoute>
                    <CartPage />
                  </ProtectedRoute>
                }
              />
              {/* User profile routes */}
              <Route
                path="/profile/:userId"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/u/:username"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/checkout"
                element={
                  <ProtectedRoute>
                    <CheckoutPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/orders"
                element={
                  <ProtectedRoute>
                    <OrdersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/orders/:orderId"
                element={
                  <ProtectedRoute>
                    <OrderDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/messages"
                element={
                  <ProtectedRoute>
                    <MessagesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/messages/:conversationId"
                element={
                  <ProtectedRoute>
                    <MessagesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute>
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings/security"
                element={
                  <ProtectedRoute>
                    <SecuritySettingsPage />
                  </ProtectedRoute>
                }
              />

              {/* Dedicated Route for Mascot Loader Inspection & QA */}
              <Route
                path="/loader"
                element={
                  <div className="min-h-[80vh] flex items-center justify-center p-6 bg-gradient-blush-hero">
                    <WynkieLoader size="lg" message="WYNKIE is locating nearby shops & services..." />
                  </div>
                }
              />

              {/* Catch-all */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </React.Suspense>
        </main>
      </div>

      {/* Global Slide-over Notification Drawer (Loaded on Demand) */}
      {!isAuthView && isNotificationOpen && (
        <React.Suspense fallback={null}>
          <NotificationDrawer
            isOpen={isNotificationOpen}
            onClose={() => setIsNotificationOpen(false)}
          />
        </React.Suspense>
      )}

      {/* Slide-over Cart Drawer */}
      {!isAuthView && <CartDrawer />}

      {/* Authentication Modal (Google OAuth & Email/Password) */}
      {isAuthModalOpen && (
        <React.Suspense fallback={null}>
          <AuthModal />
        </React.Suspense>
      )}

      {/* Mobile Floating Pill Bottom Navigation Bar */}
      {!isAuthView && <MobileBottomNav />}

      {/* Global Creation Modal (Loaded on Demand) */}
      {!isAuthView && isCreateModalOpen && (
        <React.Suspense fallback={null}>
          <CreateModal
            isOpen={isCreateModalOpen}
            onClose={() => setIsCreateModalOpen(false)}
          />
        </React.Suspense>
      )}

      {/* Reusable Global Profile Dialog */}
      {!isAuthView && isProfileOpen && (
        <React.Suspense fallback={null}>
          <ProfileModal />
        </React.Suspense>
      )}
    </div>
  );
}

export const App = () => {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <LanguageProvider>
            <AuthProvider>
              <CartProvider>
                <BrowserRouter>
                  <ProfileModalProvider>
                    <ErrorBoundary>
                      <AppLayout />
                    </ErrorBoundary>
                  </ProfileModalProvider>
                </BrowserRouter>
              </CartProvider>
            </AuthProvider>
          </LanguageProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;
