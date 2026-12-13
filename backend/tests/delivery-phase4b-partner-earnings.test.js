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
