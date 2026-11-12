// =========================================================================
// WYNKIE — Notifications & Preferences API Service
// Connects NotificationDrawer, navigation badges, and Notification Preferences
// directly to /api/v1/notifications.
// =========================================================================

import { apiRequest } from './apiClient';

function emitNotificationsUpdated() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('wynkie:notifications-updated'));
  }
}

export const notificationService = {
  /**
   * Fetch paginated user notifications
   */
  async list({ limit = 50, cursor = null, unreadOnly = false, notificationType = null } = {}, signal) {
    const res = await apiRequest('/notifications', {
      method: 'GET',
      params: {
        limit,
        cursor: cursor || undefined,
        unreadOnly: unreadOnly ? 'true' : undefined,
        notificationType: notificationType || undefined,
      },
      signal,
    });
    return {
      items: res.data?.items || [],
      nextCursor: res.data?.nextCursor || null,
      hasMore: Boolean(res.data?.hasMore),
    };
  },

  /**
   * Fetch authoritative unread notifications count
   */
  async getUnreadCount(signal) {
    const res = await apiRequest('/notifications/unread-count', {
      method: 'GET',
      signal,
    });
    return Number(res.data?.unreadCount ?? 0);
  },

  /**
   * Mark a single notification as read
   */
  async markRead(notificationId) {
    const res = await apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
    emitNotificationsUpdated();
    return res.data;
  },

  /**
   * Mark all notifications for the current user as read
   */
  async markAllRead() {
    const res = await apiRequest('/notifications/read-all', {
      method: 'POST',
    });
    emitNotificationsUpdated();
    return res.data;
  },

  /**
   * Dismiss (delete) a single notification
   */
  async dismiss(notificationId) {
    const res = await apiRequest(`/notifications/${encodeURIComponent(notificationId)}`, {
      method: 'DELETE',
    });
    emitNotificationsUpdated();
    return res.data;
  },

  /**
   * Get notification preferences for the authenticated user
   */
  async getPreferences(signal, { includeExtended = true } = {}) {
    const res = await apiRequest('/notifications/preferences', {
      method: 'GET',
      params: includeExtended ? { includeExtended: 'true' } : undefined,
      signal,
    });
    return res.data;
  },

  /**
   * Update notification preferences for the authenticated user
   */
  async updatePreferences(preferences) {
    const res = await apiRequest('/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify(preferences),
    });
    return res.data;
  },
};

export default notificationService;
