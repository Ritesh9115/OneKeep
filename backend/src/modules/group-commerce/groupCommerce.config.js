// =========================================================================
// WYNKIE — Phase 5: Group Commerce Configuration & State Machines
// Centralized configuration defaults (never hardcoded across modules).
// =========================================================================

const GROUP_COMMERCE_CONFIG = {
  SPLIT_PAYMENT_DEADLINE_MINUTES: Number(process.env.GROUP_SPLIT_PAYMENT_DEADLINE_MINUTES || 15),
  UPI_PENDING_GRACE_MINUTES: Number(process.env.GROUP_UPI_PENDING_GRACE_MINUTES || 5),
  RECONCILIATION_ESCALATION_MINUTES: Number(process.env.GROUP_RECONCILIATION_ESCALATION_MINUTES || 30),
  INVENTORY_RESERVATION_TTL_MINUTES: Number(process.env.GROUP_RESERVATION_TTL_MINUTES || 5),
  MAX_CHECKOUT_REVISIONS: Number(process.env.GROUP_MAX_CHECKOUT_REVISIONS || 2),
  REVISION_WINDOW_MINUTES: Number(process.env.GROUP_REVISION_WINDOW_MINUTES || 15),
  INVITE_EXPIRY_HOURS: Number(process.env.GROUP_INVITE_EXPIRY_HOURS || 24),
  CART_EXPIRY_DAYS: Number(process.env.GROUP_CART_EXPIRY_DAYS || 7),

  // Fraud & Abuse Guardrails (triggers restriction / Ops review, never confiscates funds)
  MAX_ACTIVE_GROUPS_PER_OWNER: Number(process.env.GROUP_MAX_ACTIVE_PER_OWNER || 10),
  MAX_INVITES_PER_GROUP_HOUR: Number(process.env.GROUP_MAX_INVITES_PER_HOUR || 25),
  MAX_CHURN_EVENTS_PER_USER_HOUR: Number(process.env.GROUP_MAX_CHURN_PER_HOUR || 10),
  MAX_FAILED_PAYMENTS_PER_CONTRIBUTION: Number(process.env.GROUP_MAX_FAILED_PAYMENTS || 3),
  MAX_MESSAGES_PER_MINUTE: Number(process.env.GROUP_MAX_MESSAGES_PER_MIN || 30),
};

const GROUP_CART_TRANSITIONS = {
  ACTIVE: new Set(['CHECKOUT_IN_PROGRESS', 'EXPIRED', 'CANCELLED']),
  CHECKOUT_IN_PROGRESS: new Set(['REVISION_REQUIRED', 'COMPLETED', 'ACTIVE', 'EXPIRED', 'CANCELLED']),
  REVISION_REQUIRED: new Set(['CHECKOUT_IN_PROGRESS', 'ACTIVE', 'EXPIRED', 'CANCELLED']),
  COMPLETED: new Set([]),
  EXPIRED: new Set([]),
  CANCELLED: new Set([]),
};

const CHECKOUT_ATTEMPT_TRANSITIONS = {
  PENDING_CONTRIBUTIONS: new Set([
    'COMPLETED',
    'RESERVATION_EXPIRED',
    'REVISION_REQUIRED',
    'FAILED_REFUNDING',
    'CANCELLED',
  ]),
  RESERVATION_EXPIRED: new Set(['REVISION_REQUIRED', 'FAILED_REFUNDING', 'CANCELLED']),
  REVISION_REQUIRED: new Set(['FAILED_REFUNDING', 'CANCELLED']),
  FAILED_REFUNDING: new Set(['CANCELLED']),
  COMPLETED: new Set([]),
  CANCELLED: new Set([]),
};

module.exports = {
  GROUP_COMMERCE_CONFIG,
  GROUP_CART_TRANSITIONS,
  CHECKOUT_ATTEMPT_TRANSITIONS,
};
