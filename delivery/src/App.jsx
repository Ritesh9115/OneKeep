import React, { useState, useEffect, useRef } from 'react';
import { 
  Bike, 
  MapPin, 
  Clock, 
  CheckCircle2, 
  Navigation, 
  History, 
  User, 
  Bell, 
  ListOrdered 
} from 'lucide-react';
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
  const [activeTab, setActiveTab] = useState('tasks'); // 'tasks' | 'map' | 'history' | 'profile'
  const [selectedTaskForMap, setSelectedTaskForMap] = useState(null);
  const [taskActionError, setTaskActionError] = useState(null);
  const [isOnline, setIsOnline] = useState(true);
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
  const runAuthBootstrap = async () => {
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

    setAuthStatus('loading');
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
          setAuthError(onboardingErr?.message || 'Unable to verify delivery partner onboarding status.');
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
        const [liveTasks, batch, liveNotifs, liveEarnings] = await Promise.all([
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
        ]);
        const safeTasks = Array.isArray(liveTasks) ? liveTasks : [];
        seenTaskIdsRef.current = new Set(safeTasks.map((t) => t.id));
        setTasks(safeTasks);
        setActiveBatch(batch);
        setNotifications(Array.isArray(liveNotifs) ? liveNotifs : []);
        setEarningsSummary(liveEarnings || null);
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
        setTasks([]);
      }
    } catch (err) {
      setRider(null);
      setTasks([]);
      setAuthError(err?.message || 'Unable to verify delivery partner session.');
      setAuthStatus('error');
    }
  };

  useEffect(() => {
    runAuthBootstrap();
  }, []);

  // Periodic presence + GPS heartbeat while partner is authenticated and online (keeps 180s presence & 120s GPS fresh)
  useEffect(() => {
    if (demoMode || authStatus !== 'authenticated' || !isOnline) return undefined;
    const sendHeartbeat = () => {
      if (typeof navigator !== 'undefined' && navigator.geolocation && typeof navigator.geolocation.getCurrentPosition === 'function') {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            deliveryApi.updateAvailability(true, {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            }).catch(() => {});
          },
          () => {
            deliveryApi.updateAvailability(true).catch(() => {});
          },
          { maximumAge: 30000, timeout: 5000 }
        );
      } else {
        deliveryApi.updateAvailability(true).catch(() => {});
      }
    };
    sendHeartbeat();
    const timer = setInterval(sendHeartbeat, 60000);
    return () => clearInterval(timer);
  }, [demoMode, authStatus, isOnline]);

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
              taskNumber: latest.taskNumber || 'New Task',
              storeName: latest.vendor?.name || latest.pickupAddressSnapshot?.name || 'WYNKIE Store',
            });
            playTaskChime();
          }
        }
        seenTaskIdsRef.current = new Set(safeTasks.map((t) => t.id));
        setTasks(safeTasks);
        setActiveBatch(batch);
        if (Array.isArray(liveNotifs)) setNotifications(liveNotifs);
      } catch {}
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
    try {
      await deliveryApi.updateAvailability(nextState);
    } catch {
      // Handled by caller/banner in live mode
    }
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

  // State machine transition handler (lifecycle states only; handover/POD use server verification endpoints)
  const handleUpdateTaskStatus = async (taskId, newStatus, metadata = {}) => {
    setTaskActionError(null);
    const previousTasks = tasks;
    setTasks((prevTasks) =>
      prevTasks.map((t) => {
        if (t.id !== taskId) return t;
        return {
          ...t,
          taskStatus: newStatus,
          failureReason: metadata.failureReason || t.failureReason,
          exceptionDetails: metadata.exceptionDetails || t.exceptionDetails,
        };
      })
    );

    try {
      await deliveryApi.updateStatus(taskId, newStatus, metadata);
    } catch (err) {
      setTasks(previousTasks);
      setTaskActionError(err?.message || 'Unable to update task status.');
    }
  };

  const handleVerifyOtp = async (taskId, otp) => {
    setTaskActionError(null);
    const result = await deliveryApi.verifyOtp(taskId, otp);
    if (result?.success) {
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

  // Active tasks count for tab badge
  const activeTasksCount = tasks.filter((t) =>
    ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING'].includes(
      t.taskStatus
    )
  ).length;

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-6 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center mx-auto">
            <Bike className="w-5 h-5" />
          </div>
          <h1 className="text-base font-extrabold">Verifying Delivery Session</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Restoring your WYNKIE Rider Ops authentication...
          </p>
        </div>
      </div>
    );
  }

  if (authStatus === 'onboarding') {
    return (
      <PartnerOnboardingPortal
        onboardingState={onboardingState}
        onReload={runAuthBootstrap}
        onSignOut={() => {
          clearDeliveryAccessToken();
          setRider(null);
          setTasks([]);
          setOnboardingState(null);
          setAuthStatus('unauthenticated');
        }}
      />
    );
  }

  if (authStatus === 'unauthenticated') {
    return (
      <DeliveryAuthPanel
        onAuthenticated={runAuthBootstrap}
        onRetryBootstrap={runAuthBootstrap}
      />
    );
  }

  if (authStatus === 'error') {
    return (
      <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl border border-red-500/30 bg-[var(--bg-card)] p-6 text-center space-y-4">
          <h1 className="text-base font-extrabold text-red-600">Session Verification Failed</h1>
          <p className="text-xs text-[var(--text-muted)]">{authError}</p>
          <button
            type="button"
            onClick={runAuthBootstrap}
            className="w-full py-2.5 px-4 rounded-xl bg-[#FF5722] text-white text-xs font-bold hover:opacity-95 transition-opacity"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] transition-colors duration-200 pb-20 md:pb-6">
      {/* Top Operations Header */}
      <Navbar
        rider={rider}
        isOnline={isOnline}
        onToggleOnline={handleToggleOnline}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        unreadCount={
          demoMode
            ? 2
            : notifications.filter((n) => !n.isRead).length || tasks.filter((t) => t.taskStatus === 'ASSIGNED').length
        }
        onSwitchRider={() => setActiveTab('profile')}
      />

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 py-4 sm:py-6">
        {newTaskBanner && (
          <div
            role="status"
            className="mb-4 p-4 rounded-2xl bg-[#FF5722]/10 border border-[#FF5722]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3">
              <Bell className="w-5 h-5 text-[#FF5722] shrink-0 animate-bounce" />
              <div>
                <p className="text-xs font-extrabold text-[var(--text-main)]">
                  {newTaskBanner.count > 1
                    ? `${newTaskBanner.count} New Delivery Tasks Assigned!`
                    : `New Delivery Task Assigned: ${newTaskBanner.taskNumber}`}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Pickup: {newTaskBanner.storeName}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('tasks');
                  setNewTaskBanner(null);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold"
              >
                View Task
              </button>
              <button
                type="button"
                onClick={() => setNewTaskBanner(null)}
                className="text-xs font-bold text-[var(--text-muted)] px-2 py-1"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          {/* Desktop Side Navigation Tabs */}
          <aside
            aria-label="Partner Navigation"
            className="hidden lg:flex lg:flex-col w-52 shrink-0 sticky top-20 p-2 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-1"
          >
            {[
              { id: 'tasks', label: 'Tasks', icon: ListOrdered, badge: activeTasksCount },
              { id: 'map', label: 'Map', icon: Navigation },
              { id: 'history', label: 'History', icon: History },
              { id: 'profile', label: 'Profile', icon: User },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#FF5722]/10 text-[#FF5722]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#FF5722] text-white text-[10px] font-black">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </aside>

          <div className="flex-1 min-w-0 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Tab Content (Full width on mobile, 7 cols on desktop) */}
          <div className="lg:col-span-7 space-y-4">
            {taskActionError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 text-xs font-semibold">
                {taskActionError}
              </div>
            )}
            {activeTab === 'tasks' && (
              <>
                <PartnerBatchPanel batch={activeBatch} />
                <DeliveryDashboard
                  rider={rider}
                  tasks={tasks}
                  earnings={earningsSummary}
                  onUpdateTaskStatus={handleUpdateTaskStatus}
                  onVerifyOtp={handleVerifyOtp}
                  onVerifyPodPayment={handleVerifyPodPayment}
                  onSelectForMap={handleSelectForMap}
                />
              </>
            )}
            {activeTab === 'map' && (
              <RouteMapPanel
                tasks={tasks.filter((t) =>
                  ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING'].includes(
                    t.taskStatus
                  )
                )}
                selectedTask={selectedTaskForMap}
                isOnline={isOnline}
              />
            )}
            {activeTab === 'history' && (
              <div className="space-y-4">
                <PartnerEarningsPanel />
                <DeliveryHistory tasks={tasks} rider={rider} earnings={earningsSummary} />
              </div>
            )}
            {activeTab === 'profile' && (
              <div className="space-y-4">
                <PartnerSafetyPanel activeTask={selectedTaskForMap} />
                <RiderProfile
                  rider={rider}
                  onSwitchRider={handleSwitchRider}
                  onLogout={() => {
                    clearDeliveryAccessToken();
                    if (isDeliveryDemoMode()) {
                      handleSwitchRider(DEMO_RIDERS[0]);
                      return;
                    }
                    setRider(null);
                    setTasks([]);
                    setAuthStatus('unauthenticated');
                  }}
                />
              </div>
            )}
          </div>

          {/* Right Column (5 cols): Persistent Live Map Preview & GPS Radar on Desktop */}
          <div className="hidden lg:block lg:col-span-5 sticky top-20 space-y-4">
            <div className="flex items-center justify-between px-1">
              <h3 className="font-extrabold text-xs uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                <Navigation className="w-3.5 h-3.5 text-[#FF5722]" /> Live Field GPS Route
              </h3>
              <span className="text-[10px] text-emerald-600 font-bold bg-emerald-500/10 px-2 py-0.5 rounded-full">
                Active Telemetry
              </span>
            </div>
            <RouteMapPanel
              tasks={tasks.filter((t) =>
                ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING'].includes(
                  t.taskStatus
                )
              )}
              selectedTask={selectedTaskForMap}
              isOnline={isOnline}
            />
          </div>
          </div>
        </div>
      </main>

      {/* Notifications Drawer */}
      <NotificationsDrawer
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={notifications}
        demoMode={demoMode}
        onMarkAllRead={async () => {
          setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
          try {
            await deliveryApi.markNotificationsRead?.();
          } catch {}
        }}
      />

      {/* Mobile Sticky Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-[var(--bg-card)] border-t border-[var(--border-line)] px-3 py-2 shadow-lg lg:hidden">
        <div className="max-w-md mx-auto flex items-center justify-around">
          {/* Tasks Tab */}
          <button
            onClick={() => setActiveTab('tasks')}
            className={`relative flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-colors ${
              activeTab === 'tasks' ? 'text-[#FF5722]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <ListOrdered className="w-5 h-5" />
            <span className="text-[10px] font-bold">Tasks</span>
            {activeTasksCount > 0 && (
              <span className="absolute top-0 right-2 w-4 h-4 rounded-full bg-[#FF5722] text-white text-[9px] font-black flex items-center justify-center">
                {activeTasksCount}
              </span>
            )}
          </button>

          {/* Map Tab */}
          <button
            onClick={() => setActiveTab('map')}
            className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-colors ${
              activeTab === 'map' ? 'text-[#FF5722]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <Navigation className="w-5 h-5" />
            <span className="text-[10px] font-bold">Map</span>
          </button>

          {/* History Tab */}
          <button
            onClick={() => setActiveTab('history')}
            className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-colors ${
              activeTab === 'history' ? 'text-[#FF5722]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <History className="w-5 h-5" />
            <span className="text-[10px] font-bold">History</span>
          </button>

          {/* Profile Tab */}
          <button
            onClick={() => setActiveTab('profile')}
            className={`flex flex-col items-center gap-1 py-1 px-3 rounded-xl transition-colors ${
              activeTab === 'profile' ? 'text-[#FF5722]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] font-bold">Profile</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

export default App;
