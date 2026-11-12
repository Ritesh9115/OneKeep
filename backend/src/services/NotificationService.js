// =========================================================================
// ONE KEEP — User Notifications & Preferences Service (MOD-13)
// Enforces user recipient isolation, cursor pagination, authoritative unread counts,
// preference upserts, and critical security alert non-overridability.
// =========================================================================

const NotificationOutboxRepository = require('../repositories/NotificationOutboxRepository');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_CATEGORIES,
  EXTENDED_NOTIFICATION_CATEGORIES,
} = require('../shared/constants/notificationEvents');

class NotificationService {
  /**
   * @param {Object} [options]
   * @param {NotificationOutboxRepository} [options.repo]
   * @param {import('@prisma/client').PrismaClient} [options.prisma]
   */
  constructor({ repo = null, prisma = null } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.repo = repo || new NotificationOutboxRepository(this.prisma);
  }

  // =========================================================================
  // 1. IN-APP NOTIFICATIONS
  // =========================================================================

  /**
   * Retrieve paginated in-app notifications for the authenticated user (API-NOT-01).
   */
  async listNotifications(query = {}, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to access notifications', 401, ErrorCodes.UNAUTHORIZED);
    }

    const result = await this.repo.getUserNotifications({
      userId: userContext.id,
      unreadOnly: Boolean(query.unreadOnly),
      notificationType: query.notificationType || null,
      cursor: query.cursor || null,
      limit: query.limit || 20,
    });

    return result;
  }

  /**
   * Retrieve authoritative unread notification count badge (API-NOT-02).
   */
  async getUnreadCount(userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to access unread count', 401, ErrorCodes.UNAUTHORIZED);
    }

    const unreadCount = await this.repo.getUnreadNotificationCount({
      userId: userContext.id,
    });

    return { unreadCount };
  }

  /**
   * Mark a single notification as read (API-NOT-03).
   */
  async markRead(notificationId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to update notification', 401, ErrorCodes.UNAUTHORIZED);
    }

    try {
      return await this.repo.markNotificationRead({
        notificationId,
        userId: userContext.id,
      });
    } catch (err) {
      if (err.statusCode === 404) {
        throw new AppError(err.message, 404, ErrorCodes.NOT_FOUND);
      }
      if (err.statusCode === 403) {
        throw new AppError(err.message, 403, ErrorCodes.FORBIDDEN);
      }
      throw err;
    }
  }

  /**
   * Mark all unread notifications for the user as read (API-NOT-04).
   */
  async markAllRead(userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to update notifications', 401, ErrorCodes.UNAUTHORIZED);
    }

    return this.repo.markAllNotificationsRead({
      userId: userContext.id,
    });
  }

  /**
   * Dismiss/delete a notification for the user (API-NOT-05).
   */
  async dismissNotification(notificationId, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to dismiss notification', 401, ErrorCodes.UNAUTHORIZED);
    }

    try {
      return await this.repo.dismissNotification({
        notificationId,
        userId: userContext.id,
      });
    } catch (err) {
      if (err.statusCode === 404) {
        throw new AppError(err.message, 404, ErrorCodes.NOT_FOUND);
      }
      if (err.statusCode === 403) {
        throw new AppError(err.message, 403, ErrorCodes.FORBIDDEN);
      }
      throw err;
    }
  }

  // =========================================================================
  // 2. NOTIFICATION PREFERENCES
  // =========================================================================

  /**
   * Retrieve notification preferences across all channels and categories (API-NOT-06).
   */
  async getPreferences(userContext = {}, options = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to access preferences', 401, ErrorCodes.UNAUTHORIZED);
    }

    const saved = await this.repo.getUserPreferences({ userId: userContext.id });
    const savedMap = new Map();
    for (const p of saved) {
      savedMap.set(`${p.channel}:${p.category}`, p.isEnabled);
    }

    // Default matrix across all valid channels and categories
    const includeExtended = Boolean(options?.includeExtended);
    const channels = Object.values(NOTIFICATION_CHANNELS);
    const categoryPool = includeExtended
      ? (EXTENDED_NOTIFICATION_CATEGORIES || NOTIFICATION_CATEGORIES)
      : NOTIFICATION_CATEGORIES;
    const categories = Object.values(categoryPool);

    const preferences = [];
    for (const channel of channels) {
      for (const category of categories) {
        const key = `${channel}:${category}`;
        const isEnabled = savedMap.has(key) ? savedMap.get(key) : true;
        preferences.push({
          channel,
          category,
          isEnabled,
        });
      }
    }

    return { preferences };
  }

  /**
   * Update notification channel and category opt-in preferences (API-NOT-07).
   */
  async updatePreferences(data, userContext = {}) {
    if (!userContext.id) {
      throw new AppError('Authentication required to update preferences', 401, ErrorCodes.UNAUTHORIZED);
    }

    // Normalize input to array of preferences
    let items = [];
    if (Array.isArray(data)) {
      items = data;
    } else if (Array.isArray(data.preferences)) {
      items = data.preferences;
    } else if (data.channel && data.category) {
      items = [data];
    }

    if (items.length === 0) {
      throw new AppError('No preferences provided for update', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // CRITICAL SECURITY ALERT PROTECTION (Section 7.5):
    // Statutory and account security notifications cannot be disabled on essential channels (EMAIL, IN_APP)
    for (const item of items) {
      if (
        item.category === NOTIFICATION_CATEGORIES.ACCOUNT &&
        item.isEnabled === false &&
        (item.channel === NOTIFICATION_CHANNELS.EMAIL || item.channel === NOTIFICATION_CHANNELS.IN_APP)
      ) {
        throw new AppError(
          'Critical statutory and account security notifications cannot be disabled on essential channels (EMAIL, IN_APP)',
          400,
          ErrorCodes.BAD_REQUEST
        );
      }
    }

    const updated = await this.repo.bulkUpsertPreferences({
      userId: userContext.id,
      preferences: items,
    });

    return {
      updatedCount: updated.length,
      preferences: updated,
    };
  }
}

module.exports = NotificationService;

