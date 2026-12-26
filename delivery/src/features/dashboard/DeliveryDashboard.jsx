import React, { useState } from 'react';
import { TaskCard } from '../tasks/TaskCard';
import { DigitalPodQrModal } from '../tasks/DigitalPodQrModal';
import { OtpModal } from '../tasks/OtpModal';
import { ExceptionModal } from '../tasks/ExceptionModal';
import { PROBLEM_STATUSES, isActive, rupees, stepIndex } from '../../lib/task';

const isToday = (value) => Boolean(value) && new Date(value).toDateString() === new Date().toDateString();

export function DeliveryDashboard({
  rider,
  tasks,
  earnings = null,
  isOnline = true,
  busyTaskId = null,
  onGoOnline,
  onUpdateTaskStatus,
  onVerifyOtp,
  onVerifyPodPayment,
  onSelectForMap,
}) {
  const [filter, setFilter] = useState('NOW');
  const [sheet, setSheet] = useState(null); // { type: 'QR' | 'CODE' | 'PROBLEM', task }

  // Furthest along first: what the rider is already carrying comes before new orders
  const active = tasks.filter(isActive).sort((a, b) => stepIndex(b.taskStatus) - stepIndex(a.taskStatus));
  const done = tasks.filter((t) => t.taskStatus === 'DELIVERED');
  const problems = tasks.filter((t) => PROBLEM_STATUSES.includes(t.taskStatus));
  const doneToday = done.filter((t) => isToday(t.deliveredAt || t.completedAt)).length;
  const earnedToday = Number(earnings?.todayEarnings ?? rider?.todayEarnings ?? 0);

  const tabs = [
    { id: 'NOW', label: 'Now', list: active },
    { id: 'DONE', label: 'Delivered', list: done },
    ...(problems.length > 0 ? [{ id: 'PROBLEM', label: 'Problems', list: problems }] : []),
  ];
  const current = tabs.find((tab) => tab.id === filter) || tabs[0];

  return (
    <div className="space-y-4">
      <dl className="card grid grid-cols-3 divide-x divide-[var(--border-line)] py-4 text-center">
        {[
          ['Earned today', rupees(earnedToday)],
          ['To deliver', active.length],
          ['Done today', doneToday],
        ].map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse px-2">
            <dt className="text-sm text-[var(--text-muted)]">{label}</dt>
            <dd className="font-display text-2xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex gap-2" role="group" aria-label="Show orders">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={tab.id === current.id}
            onClick={() => setFilter(tab.id)}
            className={`min-h-[44px] rounded-full px-4 text-[15px] font-bold ${
              tab.id === current.id
                ? 'bg-[var(--text-main)] text-[var(--bg-main)]'
                : 'border border-[var(--border-line)] bg-[var(--bg-card)]'
            }`}
          >
            {tab.label} ({tab.list.length})
          </button>
        ))}
      </div>

      {current.list.length === 0 ? (
        <div className="card px-6 py-10 text-center">
          <h2 className="font-display text-xl font-bold">
            {current.id !== 'NOW' ? 'Nothing here yet' : isOnline ? 'Waiting for orders' : 'You are offline'}
          </h2>
          <p className="mx-auto mt-1 max-w-xs text-[15px] text-[var(--text-muted)]">
            {current.id !== 'NOW'
              ? 'Orders you deliver will show here.'
              : isOnline
                ? 'New orders come here by themselves. Keep this page open and your sound on.'
                : 'Go online to get new orders.'}
          </p>
          {current.id === 'NOW' && !isOnline && onGoOnline && (
            <button type="button" onClick={onGoOnline} className="btn-go mt-5 w-full max-w-xs text-base">
              Go online
            </button>
          )}
        </div>
      ) : (
        current.list.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            busy={busyTaskId === task.id}
            onAccept={() => onUpdateTaskStatus(task.id, 'ACCEPTED')}
            onArrivedAtVendor={() => onUpdateTaskStatus(task.id, 'AT_PICKUP')}
            onConfirmPickup={() => onUpdateTaskStatus(task.id, 'PICKED_UP')}
            onStartOutForDelivery={() => onUpdateTaskStatus(task.id, 'OUT_FOR_DELIVERY')}
            onOpenPodQr={() => setSheet({ type: 'QR', task })}
            onOpenOtpModal={() => setSheet({ type: 'CODE', task })}
            onOpenExceptionModal={() => setSheet({ type: 'PROBLEM', task })}
            onSelectForMap={() => onSelectForMap(task)}
          />
        ))
      )}

      {sheet?.type === 'QR' && (
        <DigitalPodQrModal task={sheet.task} onClose={() => setSheet(null)} onVerifyPodPayment={onVerifyPodPayment} />
      )}
      {sheet?.type === 'CODE' && (
        <OtpModal
          task={sheet.task}
          onVerifyOtp={onVerifyOtp}
          // Unpaid order: go straight from the code to the payment QR
          onClose={(result) => setSheet(result?.pendingPayment ? { type: 'QR', task: sheet.task } : null)}
        />
      )}
      {sheet?.type === 'PROBLEM' && (
        <ExceptionModal
          task={sheet.task}
          onClose={() => setSheet(null)}
          onConfirmException={(taskId, failureReason, notes) =>
            onUpdateTaskStatus(taskId, 'FAILED', { failureReason, notes }, { throwOnError: true })
          }
        />
      )}
    </div>
  );
}
