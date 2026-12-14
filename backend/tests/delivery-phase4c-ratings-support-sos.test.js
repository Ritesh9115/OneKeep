const test = require('node:test');
const assert = require('node:assert/strict');
const DeliverySafetyRepository = require('../src/repositories/DeliverySafetyRepository');

test('Phase 4C Unit: Three-way ratings enforce DELIVERED status and party ownership', async () => {
  const mock = {
    $transaction: async (fn) => fn(mock),
    deliveryTask: {
      findUnique: async () => ({
        id: 't-1',
        taskStatus: 'OUT_FOR_DELIVERY',
        assignedRiderId: 'p-1',
        vendorOrder: { id: 'vo-1', vendorId: 'v-1', customerOrder: { userId: 'c-1' } },
      }),
    },
  };
  const repo = new DeliverySafetyRepository(mock);

  // Incomplete task cannot be rated
  await assert.rejects(
    () => repo.submitRating({ raterUserId: 'c-1', deliveryTaskId: 't-1', ratingDirection: 'CUSTOMER_TO_PARTNER', score: 5 }),
    (err) => err.statusCode === 409
  );

  // Wrong customer cannot rate
  mock.deliveryTask.findUnique = async () => ({
    id: 't-1',
    taskStatus: 'DELIVERED',
    assignedRiderId: 'p-1',
    vendorOrder: { id: 'vo-1', vendorId: 'v-1', customerOrder: { userId: 'c-1' } },
  });
  await assert.rejects(
    () => repo.submitRating({ raterUserId: 'c-other', deliveryTaskId: 't-1', ratingDirection: 'CUSTOMER_TO_PARTNER', score: 5 }),
    (err) => err.statusCode === 403
  );

  // Wrong vendor cannot rate
  await assert.rejects(
    () => repo.submitRating({ raterUserId: 'u-v', vendorId: 'v-other', deliveryTaskId: 't-1', ratingDirection: 'VENDOR_TO_PARTNER', score: 4 }),
    (err) => err.statusCode === 403
  );

  // Invalid score rejected
  await assert.rejects(
    () => repo.submitRating({ raterUserId: 'c-1', deliveryTaskId: 't-1', ratingDirection: 'CUSTOMER_TO_PARTNER', score: 6 }),
    (err) => err.statusCode === 400
  );
});

test('Phase 4C Unit: Support tickets strip internal notes from non-staff and verify media ownership', async () => {
  const mock = {
    $transaction: async (fn) => fn(mock),
    mediaAsset: {
      findUnique: async ({ where }) => (where.id === 'm-other' ? { id: 'm-other', uploadedByUserId: 'u-other' } : { id: 'm-mine', uploadedByUserId: 'u-1' }),
    },
    deliverySupportTicket: {
      findUnique: async () => ({
        id: 'tk-1',
        reporterUserId: 'u-1',
        vendorId: null,
        districtId: 'd-1',
        messages: [
          { id: 'msg-1', body: 'Public reply', isInternalNote: false },
          { id: 'msg-2', body: 'Secret staff note', isInternalNote: true },
        ],
      }),
    },
  };
  const repo = new DeliverySafetyRepository(mock);

  // Non-owner media attachment rejected
  await assert.rejects(
    () =>
      repo.createTicket({
        reporterUserId: 'u-1',
        subject: 'Missing parcel',
        description: 'Need help',
        attachmentMediaIds: ['m-other'],
      }),
    (err) => err.statusCode === 403
  );

  // Non-staff gets public messages only; staff sees internal notes
  const customerView = await repo.getTicket({ actorContext: { userId: 'u-1', activeRole: 'CUSTOMER' }, ticketId: 'tk-1' });
  assert.strictEqual(customerView.messages.length, 1);
  assert.strictEqual(customerView.messages[0].id, 'msg-1');

  const staffView = await repo.getTicket({ actorContext: { userId: 'admin-1', activeRole: 'CORE_ADMIN' }, ticketId: 'tk-1' });
  assert.strictEqual(staffView.messages.length, 2);

  // Non-staff cannot post internal note
  await assert.rejects(
    () =>
      repo.addTicketMessage({
        actorContext: { userId: 'u-1', activeRole: 'CUSTOMER' },
        ticketId: 'tk-1',
        body: 'Trying to fake internal note',
        isInternalNote: true,
      }),
    (err) => err.statusCode === 403
  );
});

test('Phase 4C Unit: SOS incident idempotency, duplicate suppression, and geo-scoped admin responder control', async () => {
  const existingIncident = { id: 'inc-1', incidentNumber: 'SOS-1', status: 'OPEN' };
  const mock = {
    $transaction: async (fn) => fn(mock),
    deliverySafetyIncident: {
      findUnique: async () => null,
      findFirst: async () => existingIncident,
      findMany: async () => [existingIncident],
      create: async () => {
        throw new Error('Should not create duplicate active SOS');
      },
    },
  };
  const repo = new DeliverySafetyRepository(mock);

  // Short/missing idempotencyKey rejected
  await assert.rejects(
    () => repo.triggerSosIncident({ reporterUserId: 'p-1', idempotencyKey: 'short' }),
    (err) => err.statusCode === 400
  );

  // Active SOS within 5 minutes is deduplicated
  const dupRes = await repo.triggerSosIncident({
    reporterUserId: 'p-1',
    deliveryTaskId: 't-1',
    idempotencyKey: 'sos-unique-key-1234',
  });
  assert.strictEqual(dupRes.duplicateSuppressed, true);
  assert.strictEqual(dupRes.incident.id, 'inc-1');

  // Non-staff cannot list admin safety incidents
  await assert.rejects(
    () => repo.listIncidentsForAdmin({ actorContext: { userId: 'p-1', activeRole: 'DELIVERY_PARTNER' } }),
    (err) => err.statusCode === 403
  );
});

test('Production Hardening: Support ticket task ownership, cross-region/district fail-closed scope, and OutboxWorker SOS notification dispatch', async () => {
  const OutboxWorker = require('../src/workers/outboxWorker');
  const { isCriticalEvent } = require('../src/shared/constants/notificationEvents');
  assert.strictEqual(isCriticalEvent('DELIVERY_SOS_ALERT'), true);

  const mock = {
    $transaction: async (fn) => fn(mock),
    deliveryTask: {
      findUnique: async () => ({
        id: 't-1',
        assignedRiderId: 'p-1',
        branch: { district: { id: 'd-1', regionId: 'r-1' } },
        vendorOrder: { vendorId: 'v-1', customerOrder: { userId: 'c-1' } },
      }),
    },
    deliverySupportTicket: {
      findUnique: async () => ({
        id: 'tk-unscoped',
        reporterUserId: 'c-1',
        vendorId: 'v-1',
        districtId: null,
        district: null,
        messages: [],
      }),
    },
  };
  const repo = new DeliverySafetyRepository(mock);

  // Customer cannot attach someone else's task
  await assert.rejects(
    () =>
      repo.createTicket({
        reporterUserId: 'c-other',
        reporterRole: 'CUSTOMER',
        deliveryTaskId: 't-1',
        subject: 'Unauthorized task',
        description: 'Should fail',
      }),
    (err) => err.statusCode === 403
  );

  // District Admin and Regional Admin fail closed on unscoped/mismatched tickets
  await assert.rejects(
    () => repo.getTicket({ actorContext: { userId: 'da-1', activeRole: 'DISTRICT_ADMIN', districtId: 'd-1' }, ticketId: 'tk-unscoped' }),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () => repo.getTicket({ actorContext: { userId: 'ra-1', activeRole: 'REGIONAL_ADMIN', regionId: 'r-1' }, ticketId: 'tk-unscoped' }),
    (err) => err.statusCode === 403
  );

  // OutboxWorker dispatches DELIVERY_SOS_ALERT to resolved responders & fails into retry when 0 responders exist
  const enqueued = [];
  const failed = [];
  const worker = new OutboxWorker({
    prisma: {},
    repo: {
      prisma: {},
      enqueueNotification: async (n) => {
        enqueued.push(n);
      },
      completeOutboxEvent: async () => {},
      failOutboxEvent: async ({ eventId, errorMessage }) => {
        failed.push({ eventId, errorMessage });
      },
    },
  });

  await worker.processEvent({
    id: 'evt-1',
    eventType: 'DELIVERY_SOS_ALERT',
    aggregateType: 'DELIVERY_SAFETY_INCIDENT',
    aggregateId: 'inc-1',
    attemptCount: 0,
    maxAttempts: 5,
    payload: {
      incidentId: 'inc-1',
      incidentNumber: 'SOS-1',
      incidentType: 'SOS',
      recipientUserIds: ['admin-1', 'da-1'],
    },
  });
  assert.strictEqual(enqueued.length, 2);
  assert.strictEqual(enqueued[0].notificationType, 'DELIVERY_SOS_ALERT');

  await worker.processEvent({
    id: 'evt-2',
    eventType: 'DELIVERY_SOS_ALERT',
    aggregateType: 'DELIVERY_SAFETY_INCIDENT',
    aggregateId: 'inc-2',
    attemptCount: 0,
    maxAttempts: 5,
    payload: { incidentId: 'inc-2', recipientUserIds: [] },
  });
  assert.strictEqual(failed.length, 1);
});
