import React, { useState, useEffect } from 'react';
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
import { DeliveryDashboard } from './features/dashboard/DeliveryDashboard';
import { RouteMapPanel } from './features/routes/RouteMapPanel';
import { DeliveryHistory } from './features/history/DeliveryHistory';
import { RiderProfile } from './features/profile/RiderProfile';
import { NotificationsDrawer } from './features/notifications/NotificationsDrawer';
import { DEMO_RIDERS, INITIAL_DELIVERY_TASKS, deliveryApi } from './services/api/deliveryApi';

export function App() {
  const [rider, setRider] = useState(() => {
    try {
      const saved = localStorage.getItem('wynkie-delivery-rider');
      return saved ? JSON.parse(saved) : DEMO_RIDERS[0];
    } catch {
      return DEMO_RIDERS[0];
    }
  });

  const [tasks, setTasks] = useState(INITIAL_DELIVERY_TASKS);
  const [activeTab, setActiveTab] = useState('tasks'); // 'tasks' | 'map' | 'history' | 'profile'
  const [selectedTaskForMap, setSelectedTaskForMap] = useState(null);
  const [isOnline, setIsOnline] = useState(true);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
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

  // Initial load from backend / fallback
  useEffect(() => {
    async function loadTasks() {
      const liveTasks = await deliveryApi.getTasks();
      if (liveTasks && liveTasks.length > 0) {
        setTasks(liveTasks);
      }
    }
    loadTasks();
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const handleToggleOnline = async () => {
    const nextState = !isOnline;
    setIsOnline(nextState);
    await deliveryApi.updateAvailability(nextState);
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

  // State machine transition handler
  const handleUpdateTaskStatus = async (taskId, newStatus, metadata = {}) => {
    // Optimistically update local task state
    setTasks((prevTasks) =>
      prevTasks.map((t) => {
        if (t.id !== taskId) return t;

        // Invariant: Handover verified + payment confirmed
        if (newStatus === 'PAYMENT_CONFIRMED') {
          // If task already has OTP verified, mark DELIVERED!
          // Else if OTP not yet verified, mark HANDOVER_VERIFIED_PAYMENT_PENDING
          const isDelivered = t.isOtpVerified || t.taskStatus === 'HANDOVER_VERIFIED_PAYMENT_PENDING';
          return {
            ...t,
            paymentStatus: 'PAID',
            taskStatus: isDelivered ? 'DELIVERED' : 'OUT_FOR_DELIVERY',
            completedAt: isDelivered ? new Date().toISOString() : t.completedAt,
          };
        }

        if (newStatus === 'OTP_VERIFIED') {
          // For Digital POD: if not yet paid, hold in HANDOVER_VERIFIED_PAYMENT_PENDING
          if (t.paymentMethod === 'DIGITAL_POD' && t.paymentStatus !== 'PAID') {
            return {
              ...t,
              isOtpVerified: true,
              taskStatus: 'HANDOVER_VERIFIED_PAYMENT_PENDING',
            };
          }
          // Prepaid order or already paid: move directly to DELIVERED
          return {
            ...t,
            isOtpVerified: true,
            taskStatus: 'DELIVERED',
            completedAt: new Date().toISOString(),
          };
        }

        return {
          ...t,
          taskStatus: newStatus,
          failureReason: metadata.failureReason || t.failureReason,
          exceptionDetails: metadata.exceptionDetails || t.exceptionDetails,
          completedAt: newStatus === 'DELIVERED' ? new Date().toISOString() : t.completedAt,
        };
      })
    );

    // Call backend API
    await deliveryApi.updateStatus(taskId, newStatus, metadata);
  };

  // Active tasks count for tab badge
  const activeTasksCount = tasks.filter((t) =>
    ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING'].includes(
      t.taskStatus
    )
  ).length;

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
        unreadCount={2}
        onSwitchRider={() => setActiveTab('profile')}
      />

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 py-4 sm:py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Main Tab Content (Full width on mobile, 7 cols on desktop) */}
          <div className="lg:col-span-7 space-y-4">
            {activeTab === 'tasks' && (
              <DeliveryDashboard
                rider={rider}
                tasks={tasks}
                onUpdateTaskStatus={handleUpdateTaskStatus}
                onSelectForMap={handleSelectForMap}
              />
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
            {activeTab === 'history' && <DeliveryHistory tasks={tasks} rider={rider} />}
            {activeTab === 'profile' && (
              <RiderProfile
                rider={rider}
                onSwitchRider={handleSwitchRider}
                onLogout={() => {
                  alert('Session signed out. Restoring default demo rider.');
                  handleSwitchRider(DEMO_RIDERS[0]);
                }}
              />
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
      </main>

      {/* Notifications Drawer */}
      <NotificationsDrawer
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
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
