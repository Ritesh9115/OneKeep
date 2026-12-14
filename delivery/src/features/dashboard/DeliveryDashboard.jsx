import React, { useState } from 'react';
import { 
  Bike, 
  Package, 
  CheckCircle2, 
  Clock, 
  IndianRupee, 
  AlertCircle, 
  TrendingUp, 
  Filter 
} from 'lucide-react';
import { TaskCard } from '../tasks/TaskCard';
import { DigitalPodQrModal } from '../tasks/DigitalPodQrModal';
import { OtpModal } from '../tasks/OtpModal';
import { ExceptionModal } from '../tasks/ExceptionModal';

export function DeliveryDashboard({
  rider,
  tasks,
  earnings = null,
  onUpdateTaskStatus,
  onVerifyOtp,
  onVerifyPodPayment,
  onSelectForMap,
}) {
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [selectedPodTask, setSelectedPodTask] = useState(null);
  const [selectedOtpTask, setSelectedOtpTask] = useState(null);
  const [selectedExceptionTask, setSelectedExceptionTask] = useState(null);

  // Compute live dashboard metrics
  const activeCount = tasks.filter((t) =>
    ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING'].includes(t.taskStatus)
  ).length;

  const pendingPickupCount = tasks.filter((t) =>
    ['ASSIGNED', 'ACCEPTED', 'AT_PICKUP'].includes(t.taskStatus)
  ).length;

  const completedCount =
    earnings?.completedDeliveryCount ?? tasks.filter((t) => t.taskStatus === 'DELIVERED').length;

  const taskDerivedEarnings = tasks
    .filter((t) => t.taskStatus === 'DELIVERED')
    .reduce((acc, t) => acc + (Number(t.payoutAmount ?? t.deliveryFeeCharged ?? 0) || 0), rider?.todayEarnings || 0);
  const totalEarnings =
    earnings?.todayEarnings != null ? Number(earnings.todayEarnings) : taskDerivedEarnings;

  // Filter tasks according to selected tab
  const filteredTasks = tasks.filter((t) => {
    if (activeFilter === 'ALL') return true;
    if (activeFilter === 'ASSIGNED') return t.taskStatus === 'ASSIGNED';
    if (activeFilter === 'IN_PROGRESS') {
      return ['ACCEPTED', 'AT_PICKUP', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING'].includes(
        t.taskStatus
      );
    }
    if (activeFilter === 'DELIVERED') return t.taskStatus === 'DELIVERED';
    if (activeFilter === 'EXCEPTIONS') return ['FAILED', 'RETURNED_TO_BRANCH'].includes(t.taskStatus);
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Metric Cards Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Today's Earnings */}
        <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-xs mb-1">
            <span className="font-bold">Today's Payout</span>
            <div className="w-6 h-6 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
              <IndianRupee className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-xl font-black text-[var(--text-main)]">₹{totalEarnings.toFixed(0)}</p>
          <p className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1 mt-0.5">
            <TrendingUp className="w-3 h-3" /> Paid Daily to UPI
          </p>
        </div>

        {/* Active Tasks */}
        <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-xs mb-1">
            <span className="font-bold">Active Runs</span>
            <div className="w-6 h-6 rounded-lg bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center">
              <Bike className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-xl font-black text-[var(--text-main)]">{activeCount}</p>
          <p className="text-[10px] text-[var(--text-muted)] mt-0.5">Max capacity 5 tasks</p>
        </div>

        {/* Pending Pickup */}
        <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-xs mb-1">
            <span className="font-bold">Pending Pickup</span>
            <div className="w-6 h-6 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center">
              <Clock className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-xl font-black text-[var(--text-main)]">{pendingPickupCount}</p>
          <p className="text-[10px] text-[var(--text-muted)] mt-0.5">At local merchant hubs</p>
        </div>

        {/* Fulfilled Today */}
        <div className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm">
          <div className="flex items-center justify-between text-[var(--text-muted)] text-xs mb-1">
            <span className="font-bold">Completed Trips</span>
            <div className="w-6 h-6 rounded-lg bg-purple-500/10 text-purple-600 flex items-center justify-center">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </div>
          <p className="text-xl font-black text-[var(--text-main)]">
            {(rider?.todayTrips || 0) + completedCount}
          </p>
          <p className="text-[10px] text-purple-600 font-semibold mt-0.5">100% on-time rating</p>
        </div>
      </div>

      {/* Task Filters Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {[
          { id: 'ALL', label: 'All Tasks', count: tasks.length },
          { id: 'ASSIGNED', label: 'New / Assigned', count: tasks.filter((t) => t.taskStatus === 'ASSIGNED').length },
          { id: 'IN_PROGRESS', label: 'In Transit', count: activeCount - tasks.filter((t) => t.taskStatus === 'ASSIGNED').length },
          { id: 'DELIVERED', label: 'Completed', count: completedCount },
          { id: 'EXCEPTIONS', label: 'Exceptions', count: tasks.filter((t) => ['FAILED', 'RETURNED_TO_BRANCH'].includes(t.taskStatus)).length },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveFilter(tab.id)}
            className={`whitespace-nowrap px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
              activeFilter === tab.id
                ? 'bg-[#FF5722] text-white shadow-sm shadow-[#FF5722]/20'
                : 'bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-line)]'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                activeFilter === tab.id ? 'bg-white/20 text-white' : 'bg-[var(--bg-secondary)]'
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Tasks Feed */}
      <div className="space-y-3">
        {filteredTasks.length === 0 ? (
          <div className="text-center py-12 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6">
            <Package className="w-10 h-10 mx-auto text-[var(--text-muted)] mb-2 opacity-50" />
            <h4 className="font-extrabold text-sm text-[var(--text-main)]">No delivery tasks in this category</h4>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              New delivery orders will automatically appear when assigned by local hub dispatchers.
            </p>
          </div>
        ) : (
          filteredTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onAccept={() => onUpdateTaskStatus(task.id, 'ACCEPTED')}
              onArrivedAtVendor={() => onUpdateTaskStatus(task.id, 'AT_PICKUP')}
              onConfirmPickup={() => onUpdateTaskStatus(task.id, 'PICKED_UP')}
              onStartOutForDelivery={() => onUpdateTaskStatus(task.id, 'OUT_FOR_DELIVERY')}
              onOpenPodQr={() => setSelectedPodTask(task)}
              onOpenOtpModal={() => setSelectedOtpTask(task)}
              onOpenExceptionModal={() => setSelectedExceptionTask(task)}
              onSelectForMap={() => onSelectForMap(task)}
            />
          ))
        )}
      </div>

      {/* Digital POD QR Modal */}
      {selectedPodTask && (
        <DigitalPodQrModal
          task={selectedPodTask}
          onClose={() => setSelectedPodTask(null)}
          onVerifyPodPayment={onVerifyPodPayment}
        />
      )}

      {/* Customer Handover OTP Modal */}
      {selectedOtpTask && (
        <OtpModal
          task={selectedOtpTask}
          onClose={() => setSelectedOtpTask(null)}
          onVerifyOtp={onVerifyOtp}
        />
      )}

      {/* Delivery Exception / Refusal Modal */}
      {selectedExceptionTask && (
        <ExceptionModal
          task={selectedExceptionTask}
          onClose={() => setSelectedExceptionTask(null)}
          onConfirmException={(taskId, reason, notes) => {
            onUpdateTaskStatus(taskId, 'FAILED', { failureReason: reason, exceptionDetails: notes });
          }}
        />
      )}
    </div>
  );
}

