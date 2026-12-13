// =========================================================================
// ONE KEEP — Notification Events & Delivery Channels (MOD-13)
// Canonical channel definitions, product categories, approved event types,
// and server-controlled statutory/security criticality classification.
// =========================================================================

const NOTIFICATION_CHANNELS = {
  IN_APP: 'IN_APP',
  EMAIL: 'EMAIL',
  SMS: 'SMS',
  PUSH: 'PUSH',
};

const NOTIFICATION_CATEGORIES = {
  ORDERS: 'ORDERS',
  DELIVERIES: 'DELIVERIES',
  BOOKINGS: 'BOOKINGS',
  PAYMENTS: 'PAYMENTS',
  MARKETING: 'MARKETING',
  ACCOUNT: 'ACCOUNT',
};

const EXTENDED_NOTIFICATION_CATEGORIES = {
  ...NOTIFICATION_CATEGORIES,
  MESSAGES: 'MESSAGES',
  SOCIAL: 'SOCIAL',
};

/**
 * Statutory and critical security events that CANNOT be disabled by ordinary preferences.
 * Mandated by architectural invariant in Section 7.5.
 */
const CRITICAL_EVENT_TYPES = new Set([
  'AUTH_OTP_GENERATED',
  'ACCOUNT_PASSWORD_CHANGED',
  'ACCOUNT_SECURITY_ALERT',
  'ACCOUNT_MFA_ENABLED',
  'ACCOUNT_SESSION_REVOKED',
  'PAYMENT_DISPUTE_FILED',
  'STATUTORY_COMPLIANCE_NOTICE',
  'DELIVERY_SOS_ALERT',
]);

/**
 * Registry mapping event types to categories and default channels.
 */
const EVENT_REGISTRY = {
  // Account & Security (Critical)
  AUTH_OTP_GENERATED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },
  ACCOUNT_PASSWORD_CHANGED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },
  ACCOUNT_SECURITY_ALERT: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },
  ACCOUNT_MFA_ENABLED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },
  ACCOUNT_SESSION_REVOKED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },
  USER_WELCOME_EMAIL: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },

  // Orders
  ORDER_PLACED: { category: NOTIFICATION_CATEGORIES.ORDERS, isCritical: false },
  ORDER_CONFIRMED: { category: NOTIFICATION_CATEGORIES.ORDERS, isCritical: false },
  ORDER_CANCELLED: { category: NOTIFICATION_CATEGORIES.ORDERS, isCritical: false },
  ORDER_READY_FOR_PICKUP: { category: NOTIFICATION_CATEGORIES.ORDERS, isCritical: false },

  // Payments & Financial
  PAYMENT_CAPTURED: { category: NOTIFICATION_CATEGORIES.PAYMENTS, isCritical: false },
  PAYMENT_REFUNDED: { category: NOTIFICATION_CATEGORIES.PAYMENTS, isCritical: false },
  PAYMENT_DISPUTE_FILED: { category: NOTIFICATION_CATEGORIES.PAYMENTS, isCritical: true },

  // Deliveries
  DELIVERY_ASSIGNED: { category: NOTIFICATION_CATEGORIES.DELIVERIES, isCritical: false },
  DELIVERY_PICKED_UP: { category: NOTIFICATION_CATEGORIES.DELIVERIES, isCritical: false },
  DELIVERY_OUT_FOR_DELIVERY: { category: NOTIFICATION_CATEGORIES.DELIVERIES, isCritical: false },
  DELIVERY_DELIVERED: { category: NOTIFICATION_CATEGORIES.DELIVERIES, isCritical: false },
  DELIVERY_SOS_ALERT: { category: NOTIFICATION_CATEGORIES.DELIVERIES, isCritical: true },
  DELIVERY_SUPPORT_TICKET_CREATED: { category: NOTIFICATION_CATEGORIES.DELIVERIES, isCritical: false },
  DELIVERY_SUPPORT_TICKET_UPDATED: { category: NOTIFICATION_CATEGORIES.DELIVERIES, isCritical: false },

  // Delivery Partner Onboarding, KYC & Activation (Phase 2)
  DELIVERY_PARTNER_APPLICATION_SUBMITTED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: false },
  DELIVERY_PARTNER_CHANGES_REQUESTED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: false },
  DELIVERY_PARTNER_DOCUMENT_REVIEWED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: false },
  DELIVERY_PARTNER_APPLICATION_APPROVED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: false },
  DELIVERY_PARTNER_APPLICATION_REJECTED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: false },
  DELIVERY_PARTNER_ACTIVATED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },
  DELIVERY_PARTNER_PAUSED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },
  DELIVERY_PARTNER_SUSPENDED: { category: NOTIFICATION_CATEGORIES.ACCOUNT, isCritical: true },

  // Bookings (Services & Rentals)
  SERVICE_BOOKING_CONFIRMED: { category: NOTIFICATION_CATEGORIES.BOOKINGS, isCritical: false },
  SERVICE_BOOKING_CANCELLED: { category: NOTIFICATION_CATEGORIES.BOOKINGS, isCritical: false },
  RENTAL_BOOKING_CONFIRMED: { category: NOTIFICATION_CATEGORIES.BOOKINGS, isCritical: false },
  RENTAL_BOOKING_RETURNED: { category: NOTIFICATION_CATEGORIES.BOOKINGS, isCritical: false },

  // Community & Marketing
  REVIEW_RESPONSE_PUBLISHED: { category: NOTIFICATION_CATEGORIES.MARKETING, isCritical: false },
  PROMOTIONAL_ANNOUNCEMENT: { category: NOTIFICATION_CATEGORIES.MARKETING, isCritical: false },
};

/**
 * Returns true if the given event type is a non-overridable critical security alert.
 */
function isCriticalEvent(eventType) {
  if (!eventType) return false;
  return CRITICAL_EVENT_TYPES.has(eventType) || (EVENT_REGISTRY[eventType]?.isCritical === true);
}

/**
 * Returns category for an event type.
 */
function getEventCategory(eventType) {
  return EVENT_REGISTRY[eventType]?.category || NOTIFICATION_CATEGORIES.ACCOUNT;
}

module.exports = {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_CATEGORIES,
  EXTENDED_NOTIFICATION_CATEGORIES,
  CRITICAL_EVENT_TYPES,
  EVENT_REGISTRY,
  isCriticalEvent,
  getEventCategory,
};

