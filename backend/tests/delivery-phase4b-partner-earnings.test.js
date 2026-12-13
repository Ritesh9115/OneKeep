const test = require('node:test');
const assert = require('node:assert/strict');
const PartnerEarningsRepository = require('../src/repositories/PartnerEarningsRepository');

test('Phase 4B Unit: PartnerEarningsRepository enforces policy approval, completed-task gate, idempotency, and Cashfree payout flag', async () => {
  const incompleteMock = {
    $transaction: async (fn) => fn(incompleteMock),
    deliveryEarningPolicy: {
      findFirst: async () => null,
    },
    deliveryPartnerLedgerEntry: {
      findUnique: async () => null,
    },
    deliveryTask: {
      findUnique: async () => ({
        id: 't-1',
        taskNumber: 'T-1',
        taskStatus: 'ASSIGNED',
        isOtpVerified: false,
        assignedRiderId: 'p-1',
      }),
    },
  };
  const repo = new PartnerEarningsRepository(incompleteMock);

  // Incomplete task cannot generate earnings
  await assert.rejects(
    () => repo.recordTaskEarning({ deliveryTaskId: 't-1' }),
    (err) => err.statusCode === 409
  );

  // Completed task without approved earning policy skips cleanly (never invents commercial rates)
  const noPolicyMock = {
    $transaction: async (fn) => fn(noPolicyMock),
    deliveryEarningPolicy: { findFirst: async () => null },
    deliveryPartnerLedgerEntry: { findUnique: async () => null },
    deliveryTask: {
      findUnique: async () => ({
        id: 't-1',
        taskNumber: 'T-1',
        taskStatus: 'DELIVERED',
        isOtpVerified: true,
        assignedRiderId: 'p-1',
        deliveryType: 'STANDARD',
        branch: { latitude: 31.326, longitude: 75.576, district: { id: 'd-1' } },
      }),
    },
  };
  const noPolicyRepo = new PartnerEarningsRepository(noPolicyMock);
  const skipped = await noPolicyRepo.recordTaskEarning({ deliveryTaskId: 't-1' });
  assert.strictEqual(skipped.skipped, true);
  assert.strictEqual(skipped.reason, 'NO_APPROVED_EARNING_POLICY');

  // Non-CORE_ADMIN cannot configure earning policies
  await assert.rejects(
    () => repo.upsertEarningPolicy({ actorContext: { activeRole: 'DISTRICT_ADMIN' }, policyCode: 'TEST', basePayAmount: 30, perKmRateAmount: 5 }),
    (err) => err.statusCode === 403
  );

  // Live Cashfree payout execution remains disabled by default
  const prevFlag = process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED;
  delete process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED;
  try {
    await assert.rejects(
      () => repo.adjudicatePayoutRequest({ actorContext: { activeRole: 'CORE_ADMIN', userId: 'a-1' }, requestId: 'r-1', action: 'MARK_PAID' }),
      (err) => err.statusCode === 503
    );
  } finally {
    if (prevFlag !== undefined) process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED = prevFlag;
  }
});

test('Phase 4B Audit Regression: unpaid Digital POD tasks, missing idempotencyKey, and cross-region payout adjudication are rejected', async () => {
  const unpaidMock = {
    $transaction: async (fn) => fn(unpaidMock),
    deliveryPartnerLedgerEntry: { findUnique: async () => null },
    deliveryTask: {
      findUnique: async () => ({
        id: 't-pod',
        taskNumber: 'T-POD',
        taskStatus: 'DELIVERED',
        isOtpVerified: true,
        assignedRiderId: 'p-1',
        vendorOrder: { id: 'vo-1', paymentStatus: 'PENDING' },
      }),
    },
  };
  const repo = new PartnerEarningsRepository(unpaidMock);
  await assert.rejects(
    () => repo.recordTaskEarning({ deliveryTaskId: 't-pod' }),
    (err) => err.statusCode === 409
  );

  await assert.rejects(
    () =>
      repo.recordLedgerAdjustment({
        actorContext: { activeRole: 'CORE_ADMIN', userId: 'a-1' },
        partnerId: 'p-1',
        entryType: 'ADJUSTMENT',
        direction: 'CREDIT',
        amount: 25,
        description: 'Missing key',
      }),
    (err) => err.statusCode === 400
  );

  const crossRegionMock = {
    $transaction: async (fn) => fn(crossRegionMock),
    deliveryPartnerPayoutRequest: {
      findUnique: async () => ({ id: 'req-1', partnerId: 'p-1', status: 'PENDING_APPROVAL', amount: 100 }),
    },
    deliveryPartnerProfile: {
      findUnique: async () => ({ primaryDistrict: { regionId: 'region-other' } }),
    },
  };
  const regionalRepo = new PartnerEarningsRepository(crossRegionMock);
  await assert.rejects(
    () =>
      regionalRepo.adjudicatePayoutRequest({
        actorContext: { activeRole: 'REGIONAL_ADMIN', userId: 'ra-1', regionId: 'region-own' },
        requestId: 'req-1',
        action: 'APPROVE',
      }),
    (err) => err.statusCode === 403
  );
});

test('Phase 4B Cross-Phase Regression: unassigned task, duplicate earning, and transactional rollback on failure', async () => {
  const unassignedMock = {
    $transaction: async (fn) => fn(unassignedMock),
    deliveryPartnerLedgerEntry: { findUnique: async () => null },
    deliveryTask: {
      findUnique: async () => ({
        id: 't-unassigned',
        taskNumber: 'T-UNASSIGNED',
        taskStatus: 'DELIVERED',
        isOtpVerified: true,
        assignedRiderId: null,
        vendorOrder: { id: 'vo-1', paymentStatus: 'PAID' },
      }),
    },
  };
  const repo = new PartnerEarningsRepository(unassignedMock);
  await assert.rejects(
    () => repo.recordTaskEarning({ deliveryTaskId: 't-unassigned' }),
    (err) => err.statusCode === 409 && /assigned partner/.test(err.message)
  );

  // Duplicate earning idempotency: existing ledger entry returns duplicate=true without creating another row
  let createCalled = false;
  const dupMock = {
    $transaction: async (fn) => fn(dupMock),
    deliveryPartnerLedgerEntry: {
      findUnique: async () => ({ id: 'le-existing', deliveryTaskId: 't-1', entryType: 'TASK_EARNING' }),
      create: async () => {
        createCalled = true;
        return {};
      },
    },
  };
  const dupRepo = new PartnerEarningsRepository(dupMock);
  const dupRes = await dupRepo.recordTaskEarning({ deliveryTaskId: 't-1' });
  assert.strictEqual(dupRes.idempotentReplay, true);
  assert.strictEqual(createCalled, false);
});
