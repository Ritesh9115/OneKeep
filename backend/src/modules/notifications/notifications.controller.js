// =========================================================================
// ONE KEEP — User Notifications & Preferences Controller (MOD-13)
// =========================================================================

const NotificationService = require('../../services/NotificationService');
const {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  updatePreferencesSchema,
} = require('./notifications.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class NotificationsController {
  constructor(notificationService = null) {
    this.notificationService = notificationService || new NotificationService();

    this.listNotifications = this.listNotifications.bind(this);
    this.getUnreadCount = this.getUnreadCount.bind(this);
    this.markRead = this.markRead.bind(this);
    this.markAllRead = this.markAllRead.bind(this);
    this.dismissNotification = this.dismissNotification.bind(this);
    this.getPreferences = this.getPreferences.bind(this);
    this.updatePreferences = this.updatePreferences.bind(this);
  }

  /**
   * GET /api/v1/notifications (API-NOT-01)
   */
  async listNotifications(req, res, next) {
    try {
      const parsed = listNotificationsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.notificationService.listNotifications(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Notifications retrieved successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/notifications/unread-count (API-NOT-02)
   */
  async getUnreadCount(req, res, next) {
    try {
      const result = await this.notificationService.getUnreadCount(req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Unread notification count retrieved', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/notifications/:id/read (API-NOT-03)
   */
  async markRead(req, res, next) {
    try {
      const params = notificationIdParamSchema.safeParse(req.params);
      if (!params.success) {
        throw new AppError('Invalid notification ID', 400, ErrorCodes.VALIDATION_ERROR, params.error.issues);
      }

      const result = await this.notificationService.markRead(params.data.id, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Notification marked as read', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/notifications/read-all (API-NOT-04)
   */
  async markAllRead(req, res, next) {
    try {
      const result = await this.notificationService.markAllRead(req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'All notifications marked as read', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/v1/notifications/:id (API-NOT-05)
   */
  async dismissNotification(req, res, next) {
    try {
      const params = notificationIdParamSchema.safeParse(req.params);
      if (!params.success) {
        throw new AppError('Invalid notification ID', 400, ErrorCodes.VALIDATION_ERROR, params.error.issues);
      }

      const result = await this.notificationService.dismissNotification(params.data.id, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Notification dismissed successfully', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/notifications/preferences (API-NOT-06)
   */
  async getPreferences(req, res, next) {
    try {
      const includeExtended = req.query?.includeExtended === 'true';
      const result = await this.notificationService.getPreferences(req.user || {}, { includeExtended });
      return res.status(200).json(formatSuccessResponse(result, 'Notification preferences retrieved', req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PUT /api/v1/notifications/preferences (API-NOT-07)
   */
  async updatePreferences(req, res, next) {
    try {
      const parsed = updatePreferencesSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.notificationService.updatePreferences(parsed.data, req.user || {});
      return res.status(200).json(formatSuccessResponse(result, 'Notification preferences updated successfully', req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = NotificationsController;

