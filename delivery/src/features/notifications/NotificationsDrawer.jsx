import React from 'react';
import { Bell, X, CheckCircle2, Clock, QrCode, AlertTriangle, ShieldCheck } from 'lucide-react';

const DEMO_NOTIFICATIONS = [
  {
    id: 'notif-1',
    title: 'New Task Assigned: TASK-DEL-8921',
    description: 'Sharma Electronics Indirapuram (1 item, payout ₹120)',
    time: '5 mins ago',
    type: 'ASSIGNMENT',
    icon: Bell,
    color: 'text-[#FF5722] bg-[#FF5722]/10',
  },
  {
    id: 'notif-2',
    title: 'Merchant Packaging Completed',
    description: 'Theobroma Sector 62 marked order VO-2026-9042 READY_FOR_PICKUP.',
    time: '18 mins ago',
    type: 'READINESS',
    icon: CheckCircle2,
    color: 'text-emerald-600 bg-emerald-500/10',
  },
  {
    id: 'notif-3',
    title: 'Cashfree Dynamic UPI Payment Confirmed',
    description: 'Webhook confirmed ₹890.00 settled via UPI. Task TASK-DEL-6520 fulfilled.',
    time: '1 hour ago',
    type: 'PAYMENT',
    icon: QrCode,
    color: 'text-blue-600 bg-blue-500/10',
  },
  {
    id: 'notif-4',
    title: 'Shift Safety Briefing',
    description: 'Helpline SOS active. Maintain safe riding gear across Indirapuram zones.',
    time: '4 hours ago',
    type: 'SYSTEM',
    icon: ShieldCheck,
    color: 'text-purple-600 bg-purple-500/10',
  },
];

export function NotificationsDrawer({ isOpen, onClose, notifications = [], demoMode = false, onMarkAllRead }) {
  if (!isOpen) return null;

  const list = demoMode
    ? DEMO_NOTIFICATIONS
    : (Array.isArray(notifications) ? notifications : []).map((n) => ({
        id: n.id,
        title: n.title || 'Delivery Alert',
        description: n.body || n.description || '',
        time: n.createdAt ? new Date(n.createdAt).toLocaleString() : n.time || 'Just now',
        isRead: Boolean(n.isRead),
        icon: n.notificationType === 'DELIVERY_ASSIGNMENT' ? Bell : CheckCircle2,
        color: n.notificationType === 'DELIVERY_ASSIGNMENT'
          ? 'text-[#FF5722] bg-[#FF5722]/10'
          : 'text-emerald-600 bg-emerald-500/10',
      }));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-sm h-full bg-[var(--bg-card)] border-l border-[var(--border-line)] shadow-2xl flex flex-col p-4 text-[var(--text-main)]">
        {/* Drawer Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-[#FF5722]" />
            <h3 className="font-extrabold text-sm">Operational Alerts</h3>
          </div>
          <div className="flex items-center gap-2">
            {!demoMode && typeof onMarkAllRead === 'function' && list.some((i) => !i.isRead) && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="text-[11px] font-bold text-[#FF5722] hover:underline"
              >
                Mark all read
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
          {list.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--text-muted)]">
              No delivery alerts yet. Stay ONLINE to automatically receive new pickup &amp; delivery assignments.
            </div>
          ) : (
            list.map((n) => {
              const Icon = n.icon;
              return (
                <div
                  key={n.id}
                  className={`p-3 rounded-2xl border space-y-1 text-xs ${
                    n.isRead === false
                      ? 'bg-[#FF5722]/5 border-[#FF5722]/30'
                      : 'bg-[var(--bg-secondary)] border-[var(--border-line)]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className={`w-7 h-7 rounded-lg ${n.color} flex items-center justify-center shrink-0 mt-0.5`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1">
                      <p className="font-extrabold text-[var(--text-main)] text-xs leading-tight">
                        {n.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                        {n.description}
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)] mt-1 font-mono">
                        {n.time}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-[var(--border-line)]">
          <button
            onClick={onClose}
            className="w-full py-2 px-4 rounded-xl bg-[var(--bg-secondary)] text-[var(--text-main)] font-bold text-xs"
          >
            Dismiss All
          </button>
        </div>
      </div>
    </div>
  );
}

