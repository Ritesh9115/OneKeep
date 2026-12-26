import React from 'react';
import { Sheet } from '../../components/ui/Sheet';

const DEMO_NOTIFICATIONS = [
  {
    id: 'notif-1',
    title: 'New order: TASK-DEL-8921',
    description: 'Pick up from Sharma Electronics, Indirapuram.',
    time: '5 minutes ago',
  },
  {
    id: 'notif-2',
    title: 'Order is packed',
    description: 'Theobroma Sector 62 has packed order VO-2026-9042.',
    time: '18 minutes ago',
    isRead: true,
  },
];

export function NotificationsDrawer({ isOpen, onClose, notifications = [], demoMode = false, onMarkAllRead }) {
  if (!isOpen) return null;

  const list = demoMode
    ? DEMO_NOTIFICATIONS
    : (Array.isArray(notifications) ? notifications : []).map((n) => ({
        id: n.id,
        title: n.title || 'Update',
        description: n.body || n.description || '',
        time: n.createdAt
          ? new Date(n.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
          : '',
        isRead: Boolean(n.isRead),
      }));

  return (
    <Sheet title="Alerts" onClose={onClose}>
      {list.length === 0 ? (
        <p className="py-8 text-center text-[15px] text-[var(--text-muted)]">No alerts yet.</p>
      ) : (
        <ul className="divide-y divide-[var(--border-line)]">
          {list.map((n) => (
            <li key={n.id} className="flex gap-3 py-3">
              <span
                className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${n.isRead ? 'bg-transparent' : 'bg-[#FF5722]'}`}
                aria-label={n.isRead ? undefined : 'New'}
              />
              <div>
                <p className={`text-[15px] ${n.isRead ? 'font-medium' : 'font-bold'}`}>{n.title}</p>
                {n.description && <p className="text-[15px] text-[var(--text-muted)]">{n.description}</p>}
                {n.time && <p className="mt-0.5 text-sm text-[var(--text-muted)]">{n.time}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!demoMode && onMarkAllRead && list.some((n) => !n.isRead) && (
        <button type="button" onClick={onMarkAllRead} className="btn-plain mt-3 w-full">
          Mark all as read
        </button>
      )}
    </Sheet>
  );
}
