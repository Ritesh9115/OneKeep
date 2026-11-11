import React, { useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './context/ThemeContext';
import { LanguageProvider } from './context/LanguageContext';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ProfileModalProvider } from './context/ProfileModalContext';
import { ProfileModal } from './features/profile/components/ProfileModal';

// Navigation Components
import { SidebarNav } from './components/navigation/SidebarNav';
import { MobileBottomNav } from './components/navigation/MobileBottomNav';
import { CartDrawer } from './components/cart/CartDrawer';
import { AuthModal } from './features/auth/AuthModal';
import { NotificationDrawer } from './features/home/components/NotificationDrawer';
import { CreateModal } from './components/creation/CreateModal';

// Route-Level Dynamic Code Splitting (React.lazy)
const HomePage = React.lazy(() => import('./features/home/HomePage').then((m) => ({ default: m.HomePage || m.default })));
const DiscoveryPage = React.lazy(() => import('./features/discovery/DiscoveryPage').then((m) => ({ default: m.DiscoveryPage || m.default })));
const SearchPage = React.lazy(() => import('./features/search/SearchPage').then((m) => ({ default: m.SearchPage || m.default })));
const ReelsPage = React.lazy(() => import('./features/reels/ReelsPage').then((m) => ({ default: m.ReelsPage || m.default })));
const CartPage = React.lazy(() => import('./features/cart/CartPage').then((m) => ({ default: m.CartPage || m.default })));
const CheckoutPage = React.lazy(() => import('./features/checkout/CheckoutPage').then((m) => ({ default: m.CheckoutPage || m.default })));
const OrdersPage = React.lazy(() => import('./features/orders/OrdersPage').then((m) => ({ default: m.OrdersPage || m.default })));
const MessagesPage = React.lazy(() => import('./features/messaging/MessagesPage').then((m) => ({ default: m.MessagesPage || m.default })));
const ProfilePage = React.lazy(() => import('./features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage || m.default })));
const ProductDetailPage = React.lazy(() => import('./features/products/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage || m.default })));
const ShopDetailPage = React.lazy(() => import('./features/shops/ShopDetailPage').then((m) => ({ default: m.ShopDetailPage || m.default })));
const SettingsPage = React.lazy(() => import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage || m.default })));
const SecuritySettingsPage = React.lazy(() => import('./features/settings/SecuritySettingsPage').then((m) => ({ default: m.SecuritySettingsPage || m.default })));

import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { WynkieLoader } from './components/ui';
import { useLenis } from './hooks/useLenis';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2, // 2 minutes
      retry: 1,
    },
  },
});

function AppLayout() {
  const location = useLocation();
  // Determine if on full-bleed Reels view
  const isReelsView = location.pathname.startsWith('/reels');
  useLenis(!isReelsView);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] transition-colors">
      {/* 1. Desktop Persistent Vertical Navigation Sidebar (Left Rail) */}
      <SidebarNav
        onOpenNotifications={() => setIsNotificationOpen(true)}
        onOpenCreate={() => setIsCreateModalOpen(true)}
      />

      {/* 2. Main Content View Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 md:pl-20 ${
          isReelsView ? 'pb-0' : 'pb-24 md:pb-0'
        }`}
      >
        <main className="flex-1 w-full">
          <React.Suspense
            fallback={
              <div className="min-safe-h flex items-center justify-center py-24">
                <WynkieLoader size="sm" message="Loading experience..." />
              </div>
            }
          >
            <Routes>
              {/* Public Routes */}
              <Route path="/" element={<HomePage />} />
              <Route path="/home" element={<HomePage />} />
              <Route path="/discover" element={<DiscoveryPage />} />
              <Route path="/explore" element={<DiscoveryPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/products/:slug" element={<ProductDetailPage />} />
              <Route path="/shops/:slug" element={<ShopDetailPage />} />
              {/* Public vendor storefront alias */}
              <Route path="/v/:slug" element={<ShopDetailPage />} />
              <Route path="/reels" element={<ReelsPage />} />
              <Route path="/reels/:id" element={<ReelsPage />} />
              <Route path="/wynks" element={<ReelsPage />} />
              <Route path="/wynks/:id" element={<ReelsPage />} />
              <Route path="/cart" element={<CartPage />} />
              {/* Public user profile routes — privacy enforced server-side */}
              <Route path="/profile/:userId" element={<ProfilePage />} />
              <Route path="/u/:username" element={<ProfilePage />} />

              {/* Protected Routes */}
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
                path="/u/:username"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />              <Route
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

      {/* Global Slide-over Notification Drawer */}
      <NotificationDrawer
        isOpen={isNotificationOpen}
        onClose={() => setIsNotificationOpen(false)}
      />

      {/* Slide-over Cart Drawer */}
      <CartDrawer />

      {/* Phone OTP & Demo Auth Modal */}
      <AuthModal />

      {/* Mobile Floating Pill Bottom Navigation Bar */}
      <MobileBottomNav />

      {/* Global Creation Modal */}
      <CreateModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
      />

      {/* Reusable Global Profile Dialog */}
      <ProfileModal />
    </div>
  );
}

export const App = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <CartProvider>
              <BrowserRouter>
                <ProfileModalProvider>
                  <AppLayout />
                </ProfileModalProvider>
              </BrowserRouter>
            </CartProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
};

export default App;
