import React, { useState } from 'react';
import {
  Bell,
  X,
  Package,
  Heart,
  UserPlus,
  MessageCircle,
  Store,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { Link } from 'react-router-dom';

export const NotificationDrawer = ({ isOpen, onClose }) => {
  const [filter, setFilter] = useState('ALL');
  const [notifications, setNotifications] = useState([
    {
      id: 'notif-1',
      type: 'ORDER',
      title: 'Order Out for Delivery',
      message: 'Rider Sunil is on the way with your Sharma Electronics order (#WYN-101). ETA: 12 mins.',
      time: '5m ago',
      read: false,
      link: '/orders',
      icon: Package,
      color: 'text-orange-500 bg-orange-500/10',
    },
    {
      id: 'notif-2',
      type: 'SOCIAL',
      title: 'New Reel Reaction',
      message: 'Pooja Verma liked your Indirapuram Artisan Bakery reel.',
      time: '25m ago',
      read: false,
      link: '/reels',
      icon: Heart,
      color: 'text-rose-500 bg-rose-500/10',
    },
    {
      id: 'notif-3',
      type: 'SOCIAL',
      title: 'New Follower',
      message: 'Chef Aarav (@aarav_kitchen) started following your profile.',
      time: '2h ago',
      read: false,
      link: '/profile',
      icon: UserPlus,
      color: 'text-blue-500 bg-blue-500/10',
    },
    {
      id: 'notif-4',
      type: 'MESSAGE',
      title: 'Direct Message Preview',
      message: 'Sharma Electronics: Yes, we have 3 units of the MagSafe cable ready!',
      time: '3h ago',
      read: true,
      link: '/messages',
      icon: MessageCircle,
      color: 'text-emerald-500 bg-emerald-500/10',
    },
    {
      id: 'notif-5',
      type: 'VENDOR',
      title: 'Fresh Inventory Nearby',
      message: 'Organic Greens Farm just uploaded fresh Malai Paneer & Greek Yogurt.',
      time: '5h ago',
      read: true,
      link: '/search?category=groceries',
      icon: Store,
      color: 'text-amber-500 bg-amber-500/10',
    },
  ]);

  if (!isOpen) return null;

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const filtered = notifications.filter((n) => {
    if (filter === 'ORDERS') return n.type === 'ORDER';
    if (filter === 'SOCIAL') return n.type === 'SOCIAL' || n.type === 'MESSAGE';
    return true;
  });

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
        <div className="w-screen max-w-md bg-[var(--bg-card)] border-l border-[var(--border-line)] shadow-2xl flex flex-col">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-[var(--border-line)] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-base text-[var(--text-main)]">
                  Notifications
                </h3>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {unreadCount > 0 ? `${unreadCount} unread updates` : 'All caught up'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  onClick={handleMarkAllRead}
                  className="text-xs font-semibold text-[var(--brand-primary)] hover:underline px-2 py-1"
                >
                  Mark read
                </button>
              )}
              <button
                onClick={onClose}
                className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                aria-label="Close notifications"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="px-4 py-2 border-b border-[var(--border-line)] bg-[var(--bg-secondary)] flex gap-2">
            {['ALL', 'ORDERS', 'SOCIAL'].map((tab) => (
              <button
                key={tab}
                onClick={() => setFilter(tab)}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                  filter === tab
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-card)]'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab === 'ORDERS' ? 'Orders' : 'Social & DMs'}
              </button>
            ))}
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-[var(--text-muted)] space-y-2">
                <Bell className="w-8 h-8 mx-auto opacity-40" />
                <p className="text-xs font-medium">No notifications in this tab</p>
              </div>
            ) : (
              filtered.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.id}
                    to={item.link}
                    onClick={onClose}
                    className={`block p-3.5 rounded-2xl border transition-all ${
                      item.read
                        ? 'bg-[var(--bg-card)] border-[var(--border-line)] hover:border-[var(--brand-primary)]/40'
                        : 'bg-[var(--brand-primary)]/5 border-[var(--brand-primary)]/30 hover:border-[var(--brand-primary)] shadow-sm'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}>
                        <Icon className="w-4 h-4" />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-[var(--text-main)] truncate">
                            {item.title}
                          </h4>
                          <span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" />
                            {item.time}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                          {item.message}
                        </p>
                      </div>

                      {!item.read && (
                        <span className="w-2 h-2 rounded-full bg-[var(--brand-primary)] shrink-0 mt-1" />
                      )}
                    </div>
                  </Link>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

