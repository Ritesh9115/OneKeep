import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  ClipboardCheck,
  ShieldCheck,
  MapPin,
  Settings,
  Store,
  Moon,
  Sun,
  LogOut,
  ExternalLink,
  Menu,
  X,
  Building2,
  ChevronDown,
  PlusCircle,
  Package,
  Boxes,
  ShoppingBag,
  IndianRupee,
  Ticket,
  UtensilsCrossed,
  CalendarClock,
  KeyRound,
  Monitor,
  Bell,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Logo } from './Logo';
import { useAuth } from '../context/AuthContext';
import { useVendor } from '../context/VendorContext';
import { orderService } from '../services/api/orderService';
import { StatusBadge, VerifiedBadge } from './ui/StatusBadge';
import {
  isOrderSoundEnabled,
  playOrderRingtone,
  requestOrderNotificationPermission,
  setOrderSoundEnabled,
  showBrowserOrderNotification,
  unlockOrderAudio,
} from '../utils/orderAlertAudio';

export function VendorPortalLayout({ children, theme, toggleTheme }) {
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const {
    verifiedVendorScopes,
    activeVendorScope,
    activeVendorId,
    availableBranches,
    activeBranchId,
    requiresStoreSelection,
    selectVendor,
    selectBranch,
    pendingApplications,
    isUnderReviewOnly,
    hasCommerceVertical = false,
    hasFoodVertical = false,
    hasServiceVertical = false,
    hasRentalVertical = false,
  } = useVendor();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newOrderAlert, setNewOrderAlert] = useState(null);
  const [soundEnabled, setSoundEnabled] = useState(() => isOrderSoundEnabled());
  const seenOrderIdsRef = useRef(null);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const handleUnlock = () => unlockOrderAudio();
    document.addEventListener('pointerdown', handleUnlock, { passive: true });
    document.addEventListener('keydown', handleUnlock, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', handleUnlock);
      document.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  const normalizedPollBranchId = activeBranchId && activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const ordersPollQuery = useQuery({
    queryKey: ['vendor-orders-poll', activeVendorId, normalizedPollBranchId || 'ALL'],
    queryFn: ({ signal }) =>
      orderService.listVendorOrders(activeVendorId, {
        branchId: normalizedPollBranchId,
        limit: 30,
        signal,
      }),
    enabled: Boolean(activeVendorId),
    refetchInterval: 10000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });

  const polledOrders = React.useMemo(
    () => (Array.isArray(ordersPollQuery.data?.suborders) ? ordersPollQuery.data.suborders : []),
    [ordersPollQuery.data]
  );
  const newOrdersBadgeCount = polledOrders.filter((o) =>
    ['PLACED', 'PENDING_ACCEPTANCE', 'CONFIRMED', 'ACCEPTED'].includes(
      String(o.fulfillmentStatus || o.status || '').toUpperCase()
    )
  ).length;

  useEffect(() => {
    seenOrderIdsRef.current = null;
    setNewOrderAlert(null);
  }, [activeVendorId, normalizedPollBranchId]);

  useEffect(() => {
    if (!activeVendorId || !ordersPollQuery.data) return;
    const storageKey = `wynkie_vendor_alerted_orders_${activeVendorId}`;
    let storedIds = [];
    try {
      storedIds = JSON.parse(window.sessionStorage?.getItem(storageKey) || '[]');
      if (!Array.isArray(storedIds)) storedIds = [];
    } catch {
      storedIds = [];
    }
    const alertedSet = seenOrderIdsRef.current || new Set(storedIds);

    const awaitingActionStatuses = new Set(['PLACED', 'PENDING_ACCEPTANCE']);
    const brandNew = polledOrders.filter((o) => {
      const st = String(o.fulfillmentStatus || o.status || '').toUpperCase();
      if (alertedSet.has(o.id)) return false;
      if (seenOrderIdsRef.current === null) {
        return awaitingActionStatuses.has(st);
      }
      return awaitingActionStatuses.has(st) || ['CONFIRMED', 'ACCEPTED'].includes(st);
    });

    const nextSeen = new Set(alertedSet);
    polledOrders.forEach((o) => nextSeen.add(o.id));
    seenOrderIdsRef.current = nextSeen;
    try {
      window.sessionStorage?.setItem(storageKey, JSON.stringify(Array.from(nextSeen).slice(-100)));
    } catch {
      // Ignore storage quota errors
    }

    if (brandNew.length > 0) {
      const latest = brandNew[0];
      const orderNumber =
        latest.vendorOrderNumber || latest.suborderNumber || latest.orderNumber || latest.id.slice(0, 8);
      const totalAmount = Number(latest.totalAmount ?? latest.subtotalAmount ?? 0).toFixed(2);
      setNewOrderAlert({
        count: brandNew.length,
        orderNumber,
        totalAmount,
      });
      playOrderRingtone();
      showBrowserOrderNotification({ orderNumber, totalAmount, count: brandNew.length });
      queryClient.invalidateQueries({ queryKey: ['vendor-orders', activeVendorId] });
      queryClient.invalidateQueries({ queryKey: ['vendor-dashboard-orders', activeVendorId] });
    }
  }, [activeVendorId, ordersPollQuery.data, polledOrders, queryClient]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const defaultTitle = 'WYNKIE Vendor Hub';
    if (newOrderAlert) {
      document.title = `(${newOrderAlert.count}) New Order! — ${defaultTitle}`;
    } else if (newOrdersBadgeCount > 0) {
      document.title = `(${newOrdersBadgeCount}) Pending Orders — ${defaultTitle}`;
    } else {
      document.title = defaultTitle;
    }
    return () => {
      document.title = defaultTitle;
    };
  }, [newOrderAlert, newOrdersBadgeCount]);

  const handleToggleOrderSound = async () => {
    unlockOrderAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    setOrderSoundEnabled(next);
    if (next) {
      playOrderRingtone({ force: true });
      await requestOrderNotificationPermission();
    }
  };

  const primaryOnboardingId = activeVendorId || pendingApplications[0]?.id || null;

  const navItems = [
    { to: '/', label: isUnderReviewOnly ? 'Application Status' : 'Dashboard', icon: LayoutDashboard, end: true },
    ...(activeVendorId && hasCommerceVertical
      ? [
          { to: '/pos', label: 'Counter billing', icon: Monitor },
          { to: '/catalog', label: 'Products', icon: Package },
          { to: '/inventory', label: 'Stock', icon: Boxes },
        ]
      : []),
    ...(activeVendorId
      ? [
          { to: '/orders', label: 'Orders', icon: ShoppingBag, badge: newOrdersBadgeCount },
          { to: '/finance', label: 'Money', icon: IndianRupee },
          { to: '/coupons', label: 'Coupons', icon: Ticket },
        ]
      : []),
    ...(activeVendorId && hasFoodVertical
      ? [{ to: '/food-menu', label: 'Food menu', icon: UtensilsCrossed }]
      : []),
    ...(activeVendorId && hasServiceVertical
      ? [{ to: '/services', label: 'Services', icon: CalendarClock }]
      : []),
    ...(activeVendorId && hasRentalVertical
      ? [{ to: '/rentals', label: 'Rentals', icon: KeyRound }]
      : []),
    ...(!isUnderReviewOnly
      ? [
          {
            to: primaryOnboardingId ? `/onboarding/${primaryOnboardingId}` : '/onboarding',
            label: 'Set up shop',
            icon: ClipboardCheck,
          },
          {
            to: primaryOnboardingId ? `/onboarding/${primaryOnboardingId}/kyc` : '/onboarding',
            label: 'Shop papers',
            icon: ShieldCheck,
          },
          {
            to: activeVendorId
              ? '/settings/branches'
              : primaryOnboardingId
                ? `/onboarding/${primaryOnboardingId}/branches`
                : '/onboarding',
            label: 'Branches',
            icon: MapPin,
          },
        ]
      : []),
    ...(activeVendorId
      ? [{ to: '/settings/store', label: 'Shop settings', icon: Settings }]
      : []),
  ];

  const renderStoreSwitcher = () => {
    if (verifiedVendorScopes.length === 0) return null;
    return (
      <div className="relative">
        <label htmlFor="vendor-store-switcher" className="sr-only">
          Select active store
        </label>
        <select
          id="vendor-store-switcher"
          aria-label="Active store"
          value={activeVendorId || ''}
          onChange={(e) => {
            if (e.target.value) selectVendor(e.target.value);
          }}
          className="text-xs font-bold px-3 py-1.5 pr-7 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40 cursor-pointer w-full md:max-w-[180px] min-w-0 truncate"
        >
          {verifiedVendorScopes.length > 1 && !activeVendorId && (
            <option value="">Select Store...</option>
          )}
          {verifiedVendorScopes.map((vs) => (
            <option key={vs.vendorId} value={vs.vendorId}>
              {vs.vendorName}
            </option>
          ))}
        </select>
      </div>
    );
  };

  const renderBranchSwitcher = (idPrefix = 'desktop') => {
    if (!activeVendorScope) return null;
    return (
      <div className="relative">
        <label htmlFor={`${idPrefix}-branch-switcher`} className="sr-only">
          Select active branch
        </label>
        <select
          id={`${idPrefix}-branch-switcher`}
          aria-label="Active branch"
          value={activeBranchId || ''}
          onChange={(e) => {
            if (e.target.value) selectBranch(e.target.value);
          }}
          disabled={availableBranches.length === 0}
          className="text-xs font-semibold px-3 py-1.5 pr-7 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40 cursor-pointer w-full md:max-w-[200px] min-w-0 truncate disabled:opacity-50"
        >
          {activeVendorScope.isAllBranches !== false && availableBranches.length > 1 && (
            <option value="ALL">All Branches ({availableBranches.length})</option>
          )}
          {availableBranches.length === 0 && <option value="">No branches yet</option>}
          {availableBranches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} {b.city ? `(${b.city})` : ''}
            </option>
          ))}
        </select>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-main)] text-[var(--text-main)] overflow-x-hidden">
      {/* Top Header */}
      <header className="sticky top-0 z-40 w-full bg-[var(--bg-card)]/90 backdrop-blur-md border-b border-[var(--border-line)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
            >
              <Menu className="w-4 h-4" />
            </button>

            <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label="WYNKIE Vendor Hub">
              <Logo size="md" />
              <div className="hidden sm:block">
                <div className="flex items-center gap-1.5">
                  <span className="font-display font-bold text-base">Vendor Hub</span>
                  <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-[#FF5722]/10 text-[#FF5722] border border-[#FF5722]/20">
                    FOR SHOPS
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] truncate max-w-[200px]">
                  {activeVendorScope?.vendorName || 'Set up your shop'}
                </p>
              </div>
            </Link>

            <div className="hidden md:flex items-center gap-2">
              {renderStoreSwitcher()}
              {renderBranchSwitcher('desktop')}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {activeVendorScope ? (
              <div className="hidden sm:block">
                <VerifiedBadge />
              </div>
            ) : pendingApplications.length > 0 ? (
              <div className="hidden sm:block">
                <StatusBadge status={pendingApplications[0].verificationStatus || pendingApplications[0].status} />
              </div>
            ) : null}

            <a
              href="https://shop.wynkie.in"
              target="_blank"
              rel="noreferrer"
              className="hidden md:flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[#FF5722] px-2.5 py-1.5 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors"
            >
              <span>See shop as a customer</span>
              <ExternalLink className="w-3 h-3" />
            </a>

            {activeVendorId && (
              <button
                type="button"
                onClick={handleToggleOrderSound}
                aria-label={soundEnabled ? 'Order alert sound enabled' : 'Order alert sound muted'}
                title={soundEnabled ? 'Order ringtone ON (click to mute)' : 'Order ringtone MUTED (click to unmute & test)'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[11px] font-bold transition-colors ${
                  soundEnabled
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-muted)]'
                }`}
              >
                {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{soundEnabled ? 'Ring On' : 'Muted'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[var(--border-line)]">
              <div className="text-right max-w-[140px]">
                <p className="text-xs font-bold truncate">{user?.displayName || user?.email || 'Shop'}</p>
                <p className="text-[10px] text-[var(--text-muted)] truncate">
                  {activeVendorScope?.vendorRole?.replace(/_/g, ' ') || 'Applicant'}
                </p>
              </div>
              <button
                type="button"
                onClick={logout}
                aria-label="Sign out"
                title="Sign out"
                className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-rose-600 transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Store & Branch Switcher Strip */}
        {(verifiedVendorScopes.length > 0 || activeVendorScope) && (
          <div className="md:hidden px-4 pb-2.5 grid grid-cols-2 gap-2">
            <div className="min-w-0">{renderStoreSwitcher()}</div>
            <div className="min-w-0">{renderBranchSwitcher('mobile')}</div>
          </div>
        )}
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[var(--bg-card)] h-full border-r border-[var(--border-line)] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-[var(--border-line)]">
                <div className="flex items-center gap-2">
                  <Logo size="sm" />
                  <span className="font-display font-bold text-sm">WYNKIE Vendor Hub</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-1.5 rounded-xl text-[var(--text-muted)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav className="mt-4 space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  if (item.disabled) return null;
                  return (
                    <NavLink
                      key={item.label}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-semibold transition-colors ${
                          isActive
                            ? 'bg-[#FF5722]/15 text-[#FF5722]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-main)]'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="flex-1">{item.label}</span>
                      {item.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FF5722] text-white text-[10px] font-extrabold">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
                {!isUnderReviewOnly && pendingApplications.length === 0 && (
                  <Link
                    to="/onboarding"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-semibold text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-main)]"
                  >
                    <PlusCircle className="w-4 h-4 shrink-0" />
                    <span>New Store Application</span>
                  </Link>
                )}
              </nav>
            </div>

            <div className="pt-4 border-t border-[var(--border-line)]">
              <p className="text-xs font-bold truncate">{user?.displayName || user?.email}</p>
              <button
                type="button"
                onClick={logout}
                className="mt-3 w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex gap-6 pb-24 lg:pb-8">
        {/* Persistent Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col w-60 shrink-0 gap-4">
          <nav
            aria-label="Vendor Portal Navigation"
            className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-3 space-y-1 sticky top-24"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              if (item.disabled) {
                return null;
              }
              return (
                <NavLink
                  key={item.label}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#FF5722]/15 text-[#FF5722]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-main)]'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{item.label}</span>
                  {item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#FF5722] text-white text-[10px] font-extrabold">
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              );
            })}

            {!isUnderReviewOnly && pendingApplications.length === 0 && (
              <div className="pt-2 mt-2 border-t border-[var(--border-line)]">
                <Link
                  to="/onboarding"
                  className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl text-xs font-bold text-[#FF5722] hover:bg-[#FF5722]/10 transition-colors"
                >
                  <PlusCircle className="w-4 h-4 shrink-0" />
                  <span>Register Another Store</span>
                </Link>
              </div>
            )}
          </nav>
        </aside>

        {/* Page Body */}
        <main className="flex-1 min-w-0">
          {newOrderAlert && (
            <div
              role="status"
              className="mb-4 p-4 rounded-2xl bg-[#FF5722]/10 border border-[#FF5722]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#FF5722] text-white flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4 animate-bounce" />
                </div>
                <div>
                  <p className="text-xs font-extrabold text-[var(--text-main)]">
                    {newOrderAlert.count > 1
                      ? `${newOrderAlert.count} New Orders Received!`
                      : `New Order Received: #${newOrderAlert.orderNumber}`}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Latest order total: ₹{newOrderAlert.totalAmount}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to="/orders"
                  onClick={() => setNewOrderAlert(null)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold"
                >
                  View Orders
                </Link>
                <button
                  type="button"
                  onClick={() => setNewOrderAlert(null)}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  aria-label="Dismiss new order alert"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
          {requiresStoreSelection && !location.pathname.startsWith('/onboarding') ? (
            <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h1 className="font-display font-bold text-xl">Select a Store to Manage</h1>
                  <p className="text-sm text-[var(--text-muted)]">
                    You have more than one shop. Choose one to continue.
                  </p>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {verifiedVendorScopes.map((vs) => (
                  <button
                    key={vs.vendorId}
                    type="button"
                    onClick={() => selectVendor(vs.vendorId)}
                    className="text-left p-5 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/50 hover:border-[#FF5722] hover:bg-[#FF5722]/5 transition-all"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-base">{vs.vendorName}</span>
                      <VerifiedBadge />
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">
                      Role: {vs.vendorRole?.replace(/_/g, ' ')} •{' '}
                      {vs.isAllBranches !== false ? 'All Branches' : `${vs.branchIds?.length || 0} Branch(es)`}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border-line)] px-2 py-1.5 flex items-center justify-around"
      >
        {navItems
          .filter((item) => !item.disabled)
          .slice(0, 4)
          .map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.label}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[10px] font-bold ${
                    isActive ? 'text-[#FF5722]' : 'text-[var(--text-muted)]'
                  }`
                }
              >
                <Icon className="w-4 h-4" />
                <span>{item.label.split(' ')[0]}</span>
              </NavLink>
            );
          })}
      </nav>
    </div>
  );
}
