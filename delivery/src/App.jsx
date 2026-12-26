import React, { useState, useEffect, useRef, useCallback } from 'react';
import { IndianRupee, Map as MapIcon, Package, User } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { DeliveryAuthPanel } from './components/DeliveryAuthPanel';
import { DeliveryDashboard } from './features/dashboard/DeliveryDashboard';
import { RouteMapPanel } from './features/routes/RouteMapPanel';
import { DeliveryHistory } from './features/history/DeliveryHistory';
import { RiderProfile } from './features/profile/RiderProfile';
import { NotificationsDrawer } from './features/notifications/NotificationsDrawer';
import { PartnerOnboardingPortal } from './features/onboarding/PartnerOnboardingPortal';
import { PartnerBatchPanel } from './features/routes/PartnerBatchPanel';
import { PartnerEarningsPanel } from './features/earnings/PartnerEarningsPanel';
import { PartnerSafetyPanel } from './features/safety/PartnerSafetyPanel';
import {
  DEMO_RIDERS,
  INITIAL_DELIVERY_TASKS,
  deliveryApi,
  bootstrapDeliverySession,
  clearDeliveryAccessToken,
  isDeliveryDemoMode,
} from './services/api/deliveryApi';
import { useRiderLocation } from './hooks/useRiderLocation';
import { isActive, shopOf } from './lib/task';

const TABS = [
  { id: 'tasks', label: 'Orders', icon: Package },
  { id: 'map', label: 'Map', icon: MapIcon },
  { id: 'earnings', label: 'Earnings', icon: IndianRupee },
  { id: 'profile', label: 'Account', icon: User },
];

const DESKTOP_QUERY = '(min-width: 1024px)';

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(() => Boolean(window.matchMedia?.(DESKTOP_QUERY)?.matches));
  useEffect(() => {
    const query = window.matchMedia?.(DESKTOP_QUERY);
    if (!query?.addEventListener) return undefined;
    const onChange = () => setIsDesktop(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return isDesktop;
}

export function App() {
  const demoMode = isDeliveryDemoMode();
  const [authStatus, setAuthStatus] = useState(demoMode ? 'authenticated' : 'loading');
  const [authError, setAuthError] = useState(null);
  const [rider, setRider] = useState(() => {
    if (!demoMode) return null;
    try {
      const saved = localStorage.getItem('wynkie-delivery-rider');
      return saved ? JSON.parse(saved) : DEMO_RIDERS[0];
    } catch {
      return DEMO_RIDERS[0];
    }
  });

  const [tasks, setTasks] = useState(() => (demoMode ? INITIAL_DELIVERY_TASKS : []));
  const [earningsSummary, setEarningsSummary] = useState(null);
  const [activeBatch, setActiveBatch] = useState(null);
  const [onboardingState, setOnboardingState] = useState(null);
  const [activeTab, setActiveTab] = useState('tasks');
  const [selectedTaskForMap, setSelectedTaskForMap] = useState(null);
  const [taskActionError, setTaskActionError] = useState(null);
  // The server decides who is online. Assuming "online" on every load hid riders who were getting no orders.
  const [isOnline, setIsOnline] = useState(demoMode);
  const [isSwitching, setIsSwitching] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState(null);
  const [connectionLost, setConnectionLost] = useState(false);
  const isDesktop = useIsDesktop();
  const gps = useRiderLocation(isOnline && authStatus === 'authenticated');
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [newTaskBanner, setNewTaskBanner] = useState(null);
  const seenTaskIdsRef = useRef(null);
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('wynkie-delivery-theme') || 'light';
    } catch {
      return 'light';
    }
  });

  // Theme Sync
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('wynkie-delivery-theme', theme);
    } catch {}
  }, [theme]);

  // Startup authentication bootstrap & initial task load
  // quiet: refresh in place, so the joining form keeps what the person has typed
  const runAuthBootstrap = async ({ quiet = false } = {}) => {
    if (isDeliveryDemoMode()) {
      setAuthStatus('authenticated');
      setAuthError(null);
      try {
        const liveTasks = await deliveryApi.getTasks();
        if (Array.isArray(liveTasks) && liveTasks.length > 0) {
          setTasks(liveTasks);
        }
      } catch {
        // Explicit demo mode keeps demo tasks
      }
      return;
    }

    if (!quiet) setAuthStatus('loading');
    setAuthError(null);
    try {
      const session = await bootstrapDeliverySession();
      if (!session.authenticated) {
        setRider(null);
        setTasks([]);
        setAuthStatus('unauthenticated');
        return;
      }
      if (session.rider) {
        setRider(session.rider);
      }

      // Check authoritative Phase 2 activation profile before granting operational dashboard access
      let partnerOnboarding = null;
      if (typeof deliveryApi.getOnboardingState === 'function') {
        try {
          partnerOnboarding = await deliveryApi.getOnboardingState();
        } catch (onboardingErr) {
          if (onboardingErr?.status === 401 || onboardingErr?.status === 403) {
            clearDeliveryAccessToken();
            setRider(null);
            setTasks([]);
            setAuthStatus('unauthenticated');
            return;
          }
          setTasks([]);
          setIsOnline(false);
          setAuthError(onboardingErr?.message || 'We could not open your account.');
          setAuthStatus('error');
          return;
        }
      }
      setOnboardingState(partnerOnboarding);

      if (!partnerOnboarding || partnerOnboarding.profile?.activationStatus !== 'ACTIVE') {
        setTasks([]);
        setIsOnline(false);
        setAuthStatus('onboarding');
        return;
      }

      setAuthStatus('authenticated');
      try {
        const [liveTasks, batch, liveNotifs, liveEarnings, availability] = await Promise.all([
          deliveryApi.getTasks(),
          typeof deliveryApi.getActiveBatch === 'function'
            ? deliveryApi.getActiveBatch().catch(() => null)
            : Promise.resolve(null),
          typeof deliveryApi.getNotifications === 'function'
            ? deliveryApi.getNotifications().catch(() => [])
            : Promise.resolve([]),
          typeof deliveryApi.getPartnerEarnings === 'function'
            ? deliveryApi.getPartnerEarnings().catch(() => null)
            : Promise.resolve(null),
          deliveryApi.getAvailability().catch(() => null),
        ]);
        const safeTasks = Array.isArray(liveTasks) ? liveTasks : [];
        seenTaskIdsRef.current = new Set(safeTasks.map((t) => t.id));
        setTasks(safeTasks);
        setActiveBatch(batch);
        setNotifications(Array.isArray(liveNotifs) ? liveNotifs : []);
        setEarningsSummary(liveEarnings || null);
        setIsOnline(Boolean(availability?.isOnline));
      } catch (taskErr) {
        if (taskErr?.status === 401 || taskErr?.status === 403) {
          setTasks([]);
          setIsOnline(false);
          setAuthStatus(partnerOnboarding ? 'onboarding' : 'unauthenticated');
          if (!partnerOnboarding) {
            clearDeliveryAccessToken();
            setRider(null);
          }
          return;
        }
        // Say so instead of showing an empty list; the 20-second refresh fills it in
        setConnectionLost(true);
      }
    } catch (err) {
      setRider(null);
      setTasks([]);
      setAuthError(err?.message || 'We could not open your account.');
      setAuthStatus('error');
    }
  };

  useEffect(() => {
    runAuthBootstrap();
  }, []);

  // Tell the server every minute that the rider is still here, with the latest real position if there is one
  const { getFreshLocation } = gps;
  useEffect(() => {
    if (demoMode || authStatus !== 'authenticated' || !isOnline) return undefined;
    const timer = setInterval(() => {
      deliveryApi.updateAvailability(true, getFreshLocation()).catch(() => setConnectionLost(true));
    }, 60000);
    return () => clearInterval(timer);
  }, [demoMode, authStatus, isOnline, getFreshLocation]);

  // Poll live delivery tasks, batch & notifications every 20 seconds
  useEffect(() => {
    if (demoMode || authStatus !== 'authenticated') return undefined;
    const playTaskChime = () => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        [784, 1046.5].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.14);
          gain.gain.setValueAtTime(0.001, now + idx * 0.14);
          gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.28);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.14);
          osc.stop(now + idx * 0.14 + 0.3);
        });
      } catch {}
    };

    const pollUpdates = async () => {
      try {
        const [liveTasks, batch, liveNotifs] = await Promise.all([
          deliveryApi.getTasks(),
          typeof deliveryApi.getActiveBatch === 'function'
            ? deliveryApi.getActiveBatch().catch(() => null)
            : Promise.resolve(null),
          typeof deliveryApi.getNotifications === 'function'
            ? deliveryApi.getNotifications().catch(() => [])
            : Promise.resolve([]),
        ]);
        const safeTasks = Array.isArray(liveTasks) ? liveTasks : [];
        if (seenTaskIdsRef.current instanceof Set) {
          const fresh = safeTasks.filter((t) => !seenTaskIdsRef.current.has(t.id));
          if (fresh.length > 0) {
            const latest = fresh[0];
            setNewTaskBanner({
              count: fresh.length,
              storeName: shopOf(latest).name,
            });
            playTaskChime();
            navigator.vibrate?.([200, 100, 200]);
          }
        }
        seenTaskIdsRef.current = new Set(safeTasks.map((t) => t.id));
        setTasks(safeTasks);
        setActiveBatch(batch);
        if (Array.isArray(liveNotifs)) setNotifications(liveNotifs);
        setConnectionLost(false);
      } catch {
        setConnectionLost(true);
      }
    };

    const pollTimer = setInterval(pollUpdates, 20000);
    return () => clearInterval(pollTimer);
  }, [demoMode, authStatus]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const handleToggleOnline = async () => {
    const nextState = !isOnline;
    setIsOnline(nextState);
    setTaskActionError(null);
    if (demoMode) return;
    setIsSwitching(true);
    try {
      await deliveryApi.updateAvailability(nextState, nextState ? getFreshLocation() : null);
    } catch (err) {
      setIsOnline(!nextState);
      setTaskActionError(
        `You are still ${nextState ? 'offline' : 'online'}. ${err?.message || 'Please try again.'}`
      );
    } finally {
      setIsSwitching(false);
    }
  };

  const handleSignOut = async () => {
    if (demoMode) {
      handleSwitchRider(DEMO_RIDERS[0]);
      return;
    }
    if (isOnline) await deliveryApi.updateAvailability(false).catch(() => {});
    await deliveryApi.logout().catch(() => {});
    clearDeliveryAccessToken();
    setIsOnline(false);
    setRider(null);
    setTasks([]);
    setOnboardingState(null);
    setAuthStatus('unauthenticated');
  };

  const handleSwitchRider = (newRider) => {
    setRider(newRider);
    try {
      localStorage.setItem('wynkie-delivery-rider', JSON.stringify(newRider));
    } catch {}
  };

  const handleSelectForMap = (task) => {
    setSelectedTaskForMap(task);
    setActiveTab('map');
  };

  // Order steps only; delivery and payment are confirmed by their own server checks below
  const handleUpdateTaskStatus = async (taskId, newStatus, metadata = {}, { throwOnError = false } = {}) => {
    setTaskActionError(null);
    const previous = tasks.find((t) => t.id === taskId);
    const patchTask = (changes) =>
      setTasks((prevTasks) => prevTasks.map((t) => (t.id === taskId ? { ...t, ...changes } : t)));
    patchTask({ taskStatus: newStatus });
    if (!demoMode) setBusyTaskId(taskId);
    try {
      await deliveryApi.updateStatus(taskId, newStatus, { ...metadata, location: getFreshLocation() });
    } catch (err) {
      patchTask({ taskStatus: previous?.taskStatus });
      if (throwOnError) throw err;
      setTaskActionError(err?.message || 'We could not save that. Please try again.');
    } finally {
      setBusyTaskId(null);
    }
  };

  const refreshEarnings = useCallback(() => {
    if (demoMode) return;
    deliveryApi.getPartnerEarnings().then((data) => data && setEarningsSummary(data)).catch(() => {});
  }, [demoMode]);

  const handleVerifyOtp = async (taskId, otp) => {
    setTaskActionError(null);
    const result = await deliveryApi.verifyOtp(taskId, otp);
    if (result?.success) {
      if (result.isDelivered) refreshEarnings();
      setTasks((prevTasks) =>
        prevTasks.map((t) => {
          if (t.id !== taskId) return t;
          const nextStatus = result.pendingPayment
            ? 'HANDOVER_VERIFIED_PAYMENT_PENDING'
            : result.isDelivered
              ? 'DELIVERED'
              : t.taskStatus;
          return {
            ...t,
            isOtpVerified: true,
            taskStatus: nextStatus,
            completedAt: nextStatus === 'DELIVERED' ? new Date().toISOString() : t.completedAt,
          };
        })
      );
    }
    return result;
  };

  const handleVerifyPodPayment = async (taskId, qrCodeId = null) => {
    setTaskActionError(null);
    const result = await deliveryApi.verifyPodPayment(taskId, qrCodeId);
    if (result?.isPaid) {
      refreshEarnings();
      setTasks((prevTasks) =>
        prevTasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                paymentStatus: 'PAID',
                taskStatus: 'DELIVERED',
                completedAt: new Date().toISOString(),
              }
            : t
        )
      );
    }
    return result;
  };

  const activeTasks = tasks.filter(isActive);

  if (authStatus === 'loading') {
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--bg-main)] p-6 text-[var(--text-main)]">
        <div className="text-center" role="status">
          <img src="/assets/wynkie-favicon.webp" alt="" width="56" height="56" className="mx-auto animate-pulse" />
          <p className="mt-4 text-[15px] text-[var(--text-muted)]">Opening your account…</p>
        </div>
      </div>
    );
  }

  if (authStatus === 'onboarding') {
    return (
      <PartnerOnboardingPortal
        onboardingState={onboardingState}
        onReload={() => runAuthBootstrap({ quiet: true })}
        onSignOut={handleSignOut}
      />
    );
  }

  if (authStatus === 'unauthenticated') {
    return <DeliveryAuthPanel onAuthenticated={() => runAuthBootstrap({ quiet: true })} />;
  }

  if (authStatus === 'error') {
    return (
      <div className="grid min-h-screen place-items-center bg-[var(--bg-main)] p-6 text-[var(--text-main)]">
        <div className="card w-full max-w-sm space-y-4 p-6 text-center">
          <h1 className="font-display text-xl font-bold">We could not open your account</h1>
          <p className="text-[15px] text-[var(--text-muted)]">{authError}</p>
          <button type="button" onClick={() => runAuthBootstrap()} className="btn-main w-full">
            Try again
          </button>
        </div>
      </div>
    );
  }

  const mapPanel = (
    <RouteMapPanel tasks={activeTasks} selectedTask={selectedTaskForMap} onSelectTask={setSelectedTaskForMap} gps={gps} />
  );

  return (
    <div className="min-h-screen bg-[var(--bg-main)] pb-24 text-[var(--text-main)] lg:pb-8">
      <Navbar
        rider={rider}
        isOnline={isOnline}
        isSwitching={isSwitching}
        onToggleOnline={handleToggleOnline}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onOpenHelp={() => setActiveTab('help')}
        unreadCount={demoMode ? 1 : notifications.filter((n) => !n.isRead).length}
      />

      <main className="mx-auto max-w-6xl gap-6 px-3 py-4 sm:px-4 lg:grid lg:grid-cols-[190px_minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <nav
          aria-label="Main menu"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-[var(--border-line)] bg-[var(--bg-card)] pb-[env(safe-area-inset-bottom)] lg:sticky lg:top-20 lg:grid-cols-1 lg:gap-1 lg:border-0 lg:bg-transparent lg:pb-0"
        >
          {TABS.map(({ id, label, icon: Icon }) => {
            const selected = activeTab === id;
            const count = id === 'tasks' ? activeTasks.length : 0;
            return (
              <button
                key={id}
                type="button"
                aria-current={selected ? 'page' : undefined}
                aria-label={count > 0 ? `${label}, ${count} to deliver` : undefined}
                onClick={() => {
                  setActiveTab(id);
                  window.scrollTo?.(0, 0);
                }}
                className={`flex min-h-[60px] flex-col items-center justify-center gap-0.5 text-[13px] font-semibold lg:min-h-[48px] lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-4 lg:text-[15px] ${
                  selected
                    ? 'text-[#C2380C] dark:text-[#FF8A65] lg:bg-[var(--bg-card)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <span className="relative">
                  <Icon className="h-6 w-6" strokeWidth={selected ? 2.5 : 2} />
                  {count > 0 && (
                    <span className="absolute -right-3 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#D9400F] px-1 text-xs font-bold text-white">
                      {count}
                    </span>
                  )}
                </span>
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className={`min-w-0 space-y-4 ${activeTab === 'tasks' && isDesktop ? '' : 'lg:col-span-2 lg:max-w-2xl'}`}>
          {connectionLost && (
            <p role="status" className="note-wait">
              No connection to WYNKIE. New orders may be late. We keep trying.
            </p>
          )}
          {newTaskBanner && (
            <div role="status" className="flex items-center justify-between gap-3 rounded-2xl bg-[#D9400F] p-4 text-white">
              <p className="text-base font-bold">
                {newTaskBanner.count > 1 ? `${newTaskBanner.count} new orders` : `New order from ${newTaskBanner.storeName}`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('tasks');
                  setNewTaskBanner(null);
                }}
                className="btn shrink-0 bg-white text-[#B5340B]"
              >
                See order
              </button>
            </div>
          )}
          {taskActionError && (
            <p role="alert" className="note-bad">
              {taskActionError}
            </p>
          )}

          {activeTab === 'tasks' && (
            <>
              <PartnerBatchPanel batch={activeBatch} />
              <DeliveryDashboard
                rider={rider}
                tasks={tasks}
                earnings={earningsSummary}
                isOnline={isOnline}
                busyTaskId={busyTaskId}
                onGoOnline={handleToggleOnline}
                onUpdateTaskStatus={handleUpdateTaskStatus}
                onVerifyOtp={handleVerifyOtp}
                onVerifyPodPayment={handleVerifyPodPayment}
                onSelectForMap={handleSelectForMap}
              />
            </>
          )}
          {activeTab === 'map' && mapPanel}
          {activeTab === 'earnings' && (
            <>
              <PartnerEarningsPanel onLoaded={setEarningsSummary} />
              <DeliveryHistory tasks={tasks} />
            </>
          )}
          {activeTab === 'help' && <PartnerSafetyPanel activeTask={activeTasks[0] || null} getLocation={getFreshLocation} />}
          {activeTab === 'profile' && (
            <>
              <RiderProfile rider={rider} onboarding={onboardingState} onSwitchRider={handleSwitchRider} onLogout={handleSignOut} />
              <button type="button" onClick={() => setActiveTab('help')} className="btn-plain w-full">
                Get help
              </button>
            </>
          )}
        </div>

        {isDesktop && activeTab === 'tasks' && <aside className="sticky top-20 min-w-0">{mapPanel}</aside>}
      </main>

      <NotificationsDrawer
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={notifications}
        demoMode={demoMode}
        onMarkAllRead={async () => {
          const previous = notifications;
          setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
          try {
            await deliveryApi.markNotificationsRead();
          } catch {
            setNotifications(previous);
          }
        }}
      />
    </div>
  );
}

export default App;
