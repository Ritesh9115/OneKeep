// =========================================================================
// ONE KEEP — Notifications & Outbox Validation Schemas (MOD-13)
// =========================================================================

const { z } = require('zod');
const { NOTIFICATION_CHANNELS, NOTIFICATION_CATEGORIES } = require('../../shared/constants/notificationEvents');

const uuidSchema = z.string().uuid({ message: 'Invalid UUID format' });

const channelEnum = z.enum([
  NOTIFICATION_CHANNELS.IN_APP,
  NOTIFICATION_CHANNELS.EMAIL,
  NOTIFICATION_CHANNELS.SMS,
  NOTIFICATION_CHANNELS.PUSH,
]);

const categoryEnum = z.enum([
  NOTIFICATION_CATEGORIES.ORDERS,
  NOTIFICATION_CATEGORIES.DELIVERIES,
  NOTIFICATION_CATEGORIES.BOOKINGS,
  NOTIFICATION_CATEGORIES.PAYMENTS,
  NOTIFICATION_CATEGORIES.MARKETING,
  NOTIFICATION_CATEGORIES.ACCOUNT,
]);

const listNotificationsQuerySchema = z.object({
  cursor: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: z.preprocess((val) => val === 'true' || val === true, z.boolean()).optional().default(false),
  notificationType: z.string().max(50).optional(),
});

const notificationIdParamSchema = z.object({
  id: uuidSchema,
});

const singlePreferenceSchema = z.object({
  channel: channelEnum,
  category: categoryEnum,
  isEnabled: z.boolean(),
});

const updatePreferencesSchema = z.union([
  // Array of preferences
  z.array(singlePreferenceSchema).min(1, { message: 'At least one preference must be specified' }),
  // Object with preferences array
  z.object({
    preferences: z.array(singlePreferenceSchema).min(1),
  }),
  // Single preference object
  singlePreferenceSchema,
]);

// Outbox schemas
const claimOutboxEventsSchema = z.object({
  batchSize: z.coerce.number().int().min(1).max(50).default(10),
  claimedBy: z.string().min(1).max(100).default('worker-1'),
});

const completeOutboxEventSchema = z.object({
  claimedBy: z.string().max(100).optional().nullable(),
});

const failOutboxEventSchema = z.object({
  errorMessage: z.string().min(1).max(1000),
  retryDelaySeconds: z.coerce.number().int().min(1).max(3600).default(10),
  claimedBy: z.string().max(100).optional().nullable(),
});

const replayDeadLetterSchema = z.object({
  eventIds: z.array(uuidSchema).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

module.exports = {
  uuidSchema,
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  updatePreferencesSchema,
  claimOutboxEventsSchema,
  completeOutboxEventSchema,
  failOutboxEventSchema,
  replayDeadLetterSchema,
};

