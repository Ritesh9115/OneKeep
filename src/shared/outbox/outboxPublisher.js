// =========================================================================
// ONE KEEP — Reusable Outbox Publisher Helper (MOD-13)
// Guarantees atomic event persistence in the same PostgreSQL transaction
// as the primary business operation (Orders, Payments, Bookings, Deliveries).
// =========================================================================

const NotificationOutboxRepository = require('../../repositories/NotificationOutboxRepository');
const { getPrismaClient } = require('../../infrastructure/prisma/client');

let defaultRepo = null;

function getRepository() {
  if (!defaultRepo) {
    defaultRepo = new NotificationOutboxRepository(getPrismaClient());
  }
  return defaultRepo;
}

/**
 * Persists an outbox event within the provided Prisma transaction client.
 *
 * @param {import('@prisma/client').PrismaClient} tx - Active transaction client
 * @param {Object} eventData
 * @param {string} eventData.aggregateType - E.g. 'ORDER', 'PAYMENT', 'BOOKING'
 * @param {string} eventData.aggregateId - UUID of the aggregate
 * @param {string} eventData.eventType - Approved event type string
 * @param {string} eventData.idempotencyKey - Stable unique key
 * @param {Object} [eventData.payload={}] - JSON-serializable event payload
 * @returns {Promise<{ isDuplicate: boolean, event: Object }>}
 */
async function publishOutboxEvent(tx, {
  aggregateType,
  aggregateId,
  eventType,
  idempotencyKey,
  payload = {},
}) {
  if (!tx) {
    throw new Error('A valid Prisma transaction client (tx) is required for atomic outbox publishing');
  }

  const repo = getRepository();
  return repo.enqueueOutboxEvent({
    aggregateType,
    aggregateId,
    eventType,
    idempotencyKey,
    payload,
    tx,
  });
}

module.exports = {
  publishOutboxEvent,
};

