// =========================================================================
// WYNKIE — Slide-over Notification Drawer
// Connected directly to /api/v1/notifications with category filtering,
// mark-as-read, mark-all-read, dismiss, and strict body scroll lock.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  Bell,
  X,
  Package,
  Heart,
  UserPlus,
  MessageCircle,
  Store,
  Clock,
  Loader2,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { notificationService } from '../../../services/api/notificationService';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { formatRelativeTime } from '../../../utils/formatRelativeTime';

function resolveNotificationCategory(notificationType = '') {
  const t = String(notificationType).toUpperCase();
  if (
    t.startsWith('ORDER') ||
    t.startsWith('PAYMENT') ||
    t.startsWith('DISPATCH') ||
    t.startsWith('DELIVERY')
  ) {
    return 'ORDER';
  }
  if (t.includes('MESSAGE') || t.includes('INBOX')) {
    return 'MESSAGE';
  }
  return 'SOCIAL';
}

function getNotificationMeta(notificationType = '') {
  const t = String(notificationType).toUpperCase();
  if (t.startsWith('ORDER') || t.startsWith('PAYMENT') || t.startsWith('DISPATCH') || t.startsWith('DELIVERY')) {
    return { icon: Package, color: 'text-orange-500 bg-orange-500/10' };
  }
  if (t === 'POST_LIKE' || t.includes('LIKE') || t.includes('REACTION')) {
    return { icon: Heart, color: 'text-rose-500 bg-rose-500/10' };
  }
  if (t.includes('FOLLOW')) {
    return { icon: UserPlus, color: 'text-blue-500 bg-blue-500/10' };
  }
  if (t.includes('COMMENT') || t.includes('REPLY') || t.includes('MESSAGE')) {
    return { icon: MessageCircle, color: 'text-emerald-500 bg-emerald-500/10' };
  }
  if (t.includes('VENDOR') || t.includes('STORE')) {
    return { icon: Store, color: 'text-amber-500 bg-amber-500/10' };
  }
  return { icon: Bell, color: 'text-[var(--brand-primary)] bg-[var(--brand-primary)]/10' };
}

function resolveNotificationLink(item) {
  if (item?.actionUrl && typeof item.actionUrl === 'string') {
    if (item.actionUrl.startsWith('/posts/')) {
      return item.actionUrl.replace('/posts/', '/post/');
    }
    return item.actionUrl.startsWith('/') ? item.actionUrl : `/${item.actionUrl}`;
  }
  const refType = String(item?.referenceType || '').toUpperCase();
  const refId = item?.referenceId;
  if (refType === 'ORDER' && refId) return `/orders/${refId}`;
  if (refType === 'SOCIAL_POST' && refId) return `/post/${refId}`;
  if (refType === 'CONVERSATION' && refId) return `/messages/${refId}`;
  if (refType === 'USER' && refId) return `/profile/${refId}`;
  if (refType === 'VENDOR' && refId) return `/v/${refId}`;
  const cat = resolveNotificationCategory(item?.notificationType);
  if (cat === 'ORDER') return '/orders';
  if (cat === 'MESSAGE') return '/messages';
  return '/profile';
}

export const NotificationDrawer = ({ isOpen, onClose }) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [filter, setFilter] = useState('ALL');
  const [notifications, setNotifications] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const { zIndex } = useBodyScrollLock(isOpen, onClose);

  const loadNotifications = useCallback(async (signal) => {
    if (!isAuthenticated) {
      setNotifications([]);
      setError('');
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError('');
    try {
      const res = await notificationService.list({ limit: 50 }, signal);
      setNotifications(Array.isArray(res?.items) ? res.items : []);
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setError(err?.message || 'Unable to load notifications.');
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    loadNotifications(controller.signal);

    const handleUpdated = () => loadNotifications();
    window.addEventListener('wynkie:notifications-updated', handleUpdated);

    return () => {
      controller.abort();
      window.removeEventListener('wynkie:notifications-updated', handleUpdated);
    };
  }, [isOpen, loadNotifications]);

  if (!isOpen) return null;

  const handleMarkAllRead = async () => {
    if (!isAuthenticated || isMarkingAll) return;
    setIsMarkingAll(true);
    const prev = notifications;
    setNotifications((cur) => cur.map((n) => ({ ...n, isRead: true })));
    try {
      await notificationService.markAllRead();
    } catch (err) {
      setNotifications(prev);
      setError(err?.message || 'Failed to mark notifications as read.');
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleMarkSingleRead = (item) => {
    if (!item.isRead) {
      setNotifications((cur) =>
        cur.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
      notificationService.markRead(item.id).catch(() => {});
    }
    onClose?.();
  };

  const handleDismiss = async (e, itemId) => {
    e.preventDefault();
    e.stopPropagation();
    const prev = notifications;
    setNotifications((cur) => cur.filter((n) => n.id !== itemId));
    try {
      await notificationService.dismiss(itemId);
    } catch {
      setNotifications(prev);
    }
  };

  const filtered = notifications.filter((n) => {
    const category = resolveNotificationCategory(n.notificationType);
    if (filter === 'ORDERS') return category === 'ORDER';
    if (filter === 'SOCIAL') return category === 'SOCIAL' || category === 'MESSAGE';
    return true;
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 overflow-hidden"
        style={{ zIndex }}
        data-lenis-prevent
      >
        {/* Backdrop */}
        <div
          className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />

        <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
          <div
            className="w-screen max-w-md bg-[var(--bg-card)] border-l border-[var(--border-line)] shadow-2xl flex flex-col"
            role="dialog"
            aria-modal="true"
            aria-label="Notifications"
          >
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
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={isMarkingAll}
                  className="text-xs font-semibold text-[var(--brand-primary)] hover:underline px-2 py-1 disabled:opacity-50"
                >
                  {isMarkingAll ? 'Updating...' : 'Mark read'}
                </button>
              )}
              <button
                type="button"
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
                type="button"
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
          <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-2.5">
            {!isAuthenticated ? (
              <div className="text-center py-12 space-y-3">
                <Bell className="w-8 h-8 mx-auto text-[var(--text-muted)] opacity-40" />
                <p className="text-xs text-[var(--text-muted)]">Sign in to view your live activity and order alerts.</p>
                <button
                  type="button"
                  onClick={() => { onClose?.(); openAuthModal(); }}
                  className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold"
                >
                  Sign In
                </button>
              </div>
            ) : isLoading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
                <span className="text-xs">Loading notifications...</span>
              </div>
            ) : error ? (
              <div className="text-center py-10 space-y-3">
                <AlertCircle className="w-7 h-7 mx-auto text-rose-500" />
                <p className="text-xs text-rose-500 font-medium">{error}</p>
                <button
                  type="button"
                  onClick={() => loadNotifications()}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)]"
                >
                  Retry
                </button>
              </div>
            ) : filtered.length === 0 ? (
              <div className="text-center py-12 text-[var(--text-muted)] space-y-2">
                <Bell className="w-8 h-8 mx-auto opacity-40" />
                <p className="text-xs font-medium">No notifications in this tab</p>
              </div>
            ) : (
              filtered.map((item) => {
                const { icon: Icon, color } = getNotificationMeta(item.notificationType);
                const destLink = resolveNotificationLink(item);
                const timestamp = formatRelativeTime(item.createdAt, 'Recently');

                return (
                  <Link
                    key={item.id}
                    to={destLink}
                    onClick={() => handleMarkSingleRead(item)}
                    className={`group block p-3.5 rounded-2xl border transition-all ${
                      item.isRead
                        ? 'bg-[var(--bg-card)] border-[var(--border-line)] hover:border-[var(--brand-primary)]/40'
                        : 'bg-[var(--brand-primary)]/5 border-[var(--brand-primary)]/30 hover:border-[var(--brand-primary)] shadow-sm'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${color}`}>
                        <Icon className="w-4 h-4" />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-bold text-[var(--text-main)] truncate">
                            {item.title}
                          </h4>
                          <span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" />
                            {timestamp}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                          {item.body || item.message}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                        {!item.isRead && (
                          <span
                            className="w-2 h-2 rounded-full bg-[var(--brand-primary)]"
                            aria-label="Unread"
                          />
                        )}
                        <button
                          type="button"
                          onClick={(e) => handleDismiss(e, item.id)}
                          className="p-1 rounded-full opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 transition-all"
                          aria-label="Dismiss notification"
                          title="Dismiss"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </Link>
                );
              })
            )}
          </div>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};

export default NotificationDrawer;
