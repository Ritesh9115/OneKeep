const test = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');

const ServiceBookingService = require('../src/services/ServiceBookingService');
const CouponRepository = require('../src/repositories/CouponRepository');
const RefundService = require('../src/services/RefundService');
const RentalService = require('../src/services/RentalService');
const VendorCapabilityService = require('../src/services/VendorCapabilityService');
const { requireVerticalCapability } = require('../src/middleware/auth/authorize');

const {
  createServiceOfferingSchema,
  createAvailabilitySlotSchema,
  updateServiceBookingStatusSchema,
} = require('../src/modules/services/service.validation');
const {
  createRentalBookingSchema,
  updateRentalBookingStatusSchema,
} = require('../src/modules/rentals/rental.validation');

const VENDOR_1 = '11111111-1111-4111-8111-111111111111';
const BRANCH_1 = '22222222-2222-4222-8222-222222222222';
const OFFERING_1 = '33333333-3333-4333-8333-333333333333';
const USER_1 = '44444444-4444-4444-8444-444444444444';

// =========================================================================
// PRIORITY 1 — SERVICE BOOKING PRICE SECURITY
// =========================================================================

test('Priority 1: ServiceBookingService ignores forged client agreedPrice and computes authoritative price', async () => {
  const recordedBookings = [];
  const makeService = ({ pricingModel = 'FIXED', variantPrice = '1499.00', branchFound = true } = {}) => {
    const mockPrisma = {
      vendorBranch: {
        findFirst: async () => (branchFound ? { id: BRANCH_1, vendorId: VENDOR_1 } : null),
      },
    };
    return new ServiceBookingService({
      prisma: mockPrisma,
      serviceBookingRepo: {
        getServiceOfferingById: async () => ({
          id: OFFERING_1,
          pricingModel,
          isQuoteRequired: pricingModel === 'QUOTE_REQUIRED',
          locationType: 'AT_BRANCH',
          listing: {
            id: 'list-1',
            vendorId: VENDOR_1,
            sellingPrice: variantPrice,
            variants: [{ id: 'var-1', sellingPrice: variantPrice }],
          },
        }),
        requestServiceBooking: async (payload) => {
          recordedBookings.push(payload);
          return { id: 'bk-1', ...payload };
        },
      },
      cacheService: { get: async () => null, set: async () => {}, del: async () => {} },
    });
  };

  const basePayload = {
    serviceOfferingId: OFFERING_1,
    branchId: BRANCH_1,
    scheduledStartTime: '2026-12-10T10:00:00.000Z',
    scheduledEndTime: '2026-12-10T11:00:00.000Z',
  };
  const ctx = { userId: USER_1, role: 'CUSTOMER' };

  // 1. Customer submits agreedPrice: "0.01" -> server calculates 1499
  await makeService().createServiceBooking({ ...basePayload, agreedPrice: '0.01' }, ctx);
  assert.equal(recordedBookings.at(-1).agreedPrice, 1499);

  // 2. Customer submits negative or zero price -> server calculates 1499
  await makeService().createServiceBooking({ ...basePayload, agreedPrice: -50 }, ctx);
  assert.equal(recordedBookings.at(-1).agreedPrice, 1499);

  // 3. Customer submits inflated price -> server calculates 1499
  await makeService().createServiceBooking({ ...basePayload, agreedPrice: '99999.00' }, ctx);
  assert.equal(recordedBookings.at(-1).agreedPrice, 1499);

  // 4. QUOTE_REQUIRED rejects even if customer submits agreedPrice
  await assert.rejects(
    () => makeService({ pricingModel: 'QUOTE_REQUIRED' }).createServiceBooking({ ...basePayload, agreedPrice: '500.00' }, ctx),
    (e) => e.statusCode === 400
  );

  // 5. Cross-vendor branch rejected 403
  await assert.rejects(
    () => makeService({ branchFound: false }).createServiceBooking(basePayload, ctx),
    (e) => e.statusCode === 403
  );
});

// =========================================================================
// PRIORITY 2 — COUPON ATOMIC REDEMPTION LIMITS & REFUND REVERSAL
// =========================================================================

test('Priority 2: CouponRepository enforces atomic maxRedemptions, perCustomerLimit, expiry, and idempotency', async () => {
  const now = new Date();
  let redemptionCount = 0;
  const maxRedemptions = 1;
  const redemptionsByOrder = new Map();
  const grants = new Map([
    ['g-1', { id: 'g-1', status: 'ACTIVE', reservedAmountPaise: 5000, expiresAt: new Date(now.getTime() + 3600000) }],
    ['g-2', { id: 'g-2', status: 'ACTIVE', reservedAmountPaise: 5000, expiresAt: new Date(now.getTime() + 3600000) }],
  ]);

  let campaignState = {
    id: 'camp-1',
    code: 'FLASH1',
    status: 'ACTIVE',
    fundingSource: 'VENDOR',
    maxRedemptions,
    redemptionCount: 0,
    perCustomerLimit: 1,
    reservedBudgetPaise: 10000,
    spentBudgetPaise: 0,
    startsAt: new Date(now.getTime() - 60000),
    endsAt: new Date(now.getTime() + 3600000),
  };

  const mockTx = {
    couponRedemption: {
      findUnique: async ({ where }) => redemptionsByOrder.get(where.customerOrderId) || null,
      count: async ({ where }) =>
        Array.from(redemptionsByOrder.values()).filter(
          (r) => r.campaignId === where.campaignId && r.userId === where.userId && r.status !== 'REVERSED'
        ).length,
      create: async ({ data }) => {
        const rec = { id: `red-${redemptionsByOrder.size + 1}`, ...data };
        redemptionsByOrder.set(data.customerOrderId, rec);
        return rec;
      },
    },
    couponCampaign: {
      findUnique: async () => ({ ...campaignState, redemptionCount }),
      updateMany: async ({ where }) => {
        if (where.status && campaignState.status !== where.status) return { count: 0 };
        if (where.redemptionCount?.lt != null && redemptionCount >= where.redemptionCount.lt) return { count: 0 };
        redemptionCount += 1;
        campaignState.redemptionCount = redemptionCount;
        return { count: 1 };
      },
    },
    couponGrant: {
      findUnique: async ({ where }) => grants.get(where.id) || null,
      update: async ({ where, data }) => {
        const g = grants.get(where.id);
        if (g) grants.set(where.id, { ...g, ...data });
        return grants.get(where.id);
      },
    },
  };

  const repo = new CouponRepository(mockTx);

  // 1. Two concurrent captures competing for final maxRedemptions=1 -> only 1 succeeds
  const [r1, r2] = await Promise.allSettled([
    repo.recordRedemptionOnPaymentSuccess({
      customerOrder: { id: 'ord-1', userId: 'u-1', appliedCouponCampaignId: 'camp-1', appliedCouponGrantId: 'g-1', vendorDiscountAmount: '50.00' },
      tx: mockTx,
    }),
    repo.recordRedemptionOnPaymentSuccess({
      customerOrder: { id: 'ord-2', userId: 'u-2', appliedCouponCampaignId: 'camp-1', appliedCouponGrantId: 'g-2', vendorDiscountAmount: '50.00' },
      tx: mockTx,
    }),
  ]);
  assert.equal([r1, r2].filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal([r1, r2].filter((r) => r.status === 'rejected').length, 1);
  assert.equal(redemptionCount, 1);

  // 2. Duplicate payment webhook for ord-1 is idempotent (redemptionCount stays 1)
  const dup = await repo.recordRedemptionOnPaymentSuccess({
    customerOrder: { id: 'ord-1', userId: 'u-1', appliedCouponCampaignId: 'camp-1', appliedCouponGrantId: 'g-1', vendorDiscountAmount: '50.00' },
    tx: mockTx,
  });
  assert.equal(dup.id, 'red-1');
  assert.equal(redemptionCount, 1);

  // 3. Per-customer limit blocks second order by u-1 when maxRedemptions raised
  campaignState.maxRedemptions = 10;
  await assert.rejects(
    () =>
      repo.recordRedemptionOnPaymentSuccess({
        customerOrder: { id: 'ord-3', userId: 'u-1', appliedCouponCampaignId: 'camp-1', appliedCouponGrantId: 'g-2', vendorDiscountAmount: '50.00' },
        tx: mockTx,
      }),
    /Per-customer coupon redemption limit/
  );

  // 4. Expired campaign during payment capture rejects 409
  campaignState.endsAt = new Date(now.getTime() - 1000);
  await assert.rejects(
    () =>
      repo.recordRedemptionOnPaymentSuccess({
        customerOrder: { id: 'ord-4', userId: 'u-3', appliedCouponCampaignId: 'camp-1', appliedCouponGrantId: 'g-2', vendorDiscountAmount: '50.00' },
        tx: mockTx,
      }),
    /expired/
  );
});

test('Priority 2: RefundService reverses coupon redemption on full refund ONLY (not partial, duplicate, or failed)', async () => {
  let reversedCalls = 0;
  let totalRefundedSoFar = new Prisma.Decimal('0.00');
  let shouldFailRefund = false;
  let duplicateNext = false;

  const mockPrisma = {
    vendorOrder: {
      findUnique: async () => ({
        id: 'vo-1',
        vendorId: VENDOR_1,
        customerOrderId: 'co-1',
        commissionRate: '0.10',
        currency: 'INR',
      }),
    },
    customerOrder: {
      findUnique: async () => ({
        id: 'co-1',
        totalAmount: new Prisma.Decimal('200.00'),
        appliedCouponCampaignId: 'camp-1',
      }),
    },
    refund: {
      update: async ({ where, data }) => {
        if (shouldFailRefund) throw new Error('DB write failed before SUCCEEDED');
        return { id: where.id, status: data.status, items: [] };
      },
      aggregate: async () => ({ _sum: { amount: totalRefundedSoFar } }),
    },
    $transaction: async (fn) => fn(mockPrisma),
  };

  const refundService = new RefundService({
    prisma: mockPrisma,
    fulfilmentRepo: {
      createRefund: async ({ amount }) => {
        if (duplicateNext) return { isDuplicate: true, refund: { id: 'ref-dup', amount } };
        totalRefundedSoFar = totalRefundedSoFar.add(new Prisma.Decimal(amount));
        return { isDuplicate: false, refund: { id: `ref-${totalRefundedSoFar}`, amount } };
      },
    },
    ledgerRepo: { postRefundLedger: async () => ({ journalBatchId: 'jb-1' }) },
    orderRepo: {},
    couponRepo: {
      reverseRedemptionOnFullRefund: async () => {
        reversedCalls += 1;
        return { reversed: true };
      },
    },
  });

  // 1. Partial refund (₹50 of ₹200) -> does NOT reverse coupon
  await refundService.processRefund({
    vendorOrderId: 'vo-1',
    paymentIntentId: 'pi-1',
    amount: '50.00',
    reason: 'Partial damage',
    idempotencyKey: 'ref-partial',
  });
  assert.equal(reversedCalls, 0);

  // 2. Failed refund -> does NOT reverse coupon
  shouldFailRefund = true;
  await assert.rejects(
    () =>
      refundService.processRefund({
        vendorOrderId: 'vo-1',
        paymentIntentId: 'pi-1',
        amount: '150.00',
        reason: 'Remaining refund',
        idempotencyKey: 'ref-fail',
      }),
    /DB write failed/
  );
  assert.equal(reversedCalls, 0);
  shouldFailRefund = false;
  totalRefundedSoFar = new Prisma.Decimal('50.00'); // reset simulated aggregate after rollback

  // 3. Full refund completion (₹150 more -> ₹200 total) -> reverses coupon once
  await refundService.processRefund({
    vendorOrderId: 'vo-1',
    paymentIntentId: 'pi-1',
    amount: '150.00',
    reason: 'Full cancellation',
    idempotencyKey: 'ref-full',
  });
  assert.equal(reversedCalls, 1);

  // 4. Duplicate refund event -> does NOT reverse again
  duplicateNext = true;
  await refundService.processRefund({
    vendorOrderId: 'vo-1',
    paymentIntentId: 'pi-1',
    amount: '150.00',
    reason: 'Duplicate webhook',
    idempotencyKey: 'ref-full',
  });
  assert.equal(reversedCalls, 1);
});

// =========================================================================
// PRIORITY 3, 4 & 5 — FOOD CAPABILITY, SERVICE SCHEMAS, RENTAL STATE MACHINE
// =========================================================================

test('Priority 3/4/5: Vertical capability check on KDS, Service/Rental Zod contracts, and canonical Rental state machine', async () => {
  // Priority 3: requireVerticalCapability('FOOD_BEVERAGE') blocks non-Food vendor
  const capService = new VendorCapabilityService({
    prisma: {
      vendor: { findUnique: async () => ({ id: VENDOR_1, businessType: 'RETAIL', status: 'ACTIVE_APPROVED' }) },
      vendorVerticalCapability: { findUnique: async () => null },
    },
  });
  const foodMw = requireVerticalCapability('FOOD_BEVERAGE', capService);
  let foodErr = null;
  await foodMw({ vendorScopeId: VENDOR_1, params: { branchId: BRANCH_1 }, body: {}, query: {}, headers: {} }, {}, (e) => {
    foodErr = e;
  });
  assert.equal(foodErr?.statusCode, 403);

  // Priority 4: Real Zod schemas accept corrected Vendor UI payloads
  assert.equal(
    createServiceOfferingSchema.safeParse({ listingId: OFFERING_1, durationMinutes: 60, pricingModel: 'QUOTE_REQUIRED' }).success,
    true
  );
  assert.equal(
    createAvailabilitySlotSchema.safeParse({
      branchId: BRANCH_1,
      dayOfWeek: 1,
      startTime: '1970-01-01T09:00:00.000Z',
      endTime: '1970-01-01T18:00:00.000Z',
      slotCapacity: 2,
    }).success,
    true
  );
  assert.equal(updateServiceBookingStatusSchema.safeParse({ newStatus: 'CONFIRMED' }).success, true);

  // Priority 5: Real Rental Zod schemas + canonical RESERVED -> HANDED_OVER -> RETURNED state machine
  assert.equal(
    createRentalBookingSchema.safeParse({
      rentalOfferingId: OFFERING_1,
      branchId: BRANCH_1,
      rentalStartTime: '2026-12-10T10:00:00.000Z',
      rentalEndTime: '2026-12-11T10:00:00.000Z',
    }).success,
    true
  );
  assert.equal(updateRentalBookingStatusSchema.safeParse({ status: 'HANDED_OVER' }).success, true);

  let bookingStatus = 'RESERVED';
  let assetStatus = 'AVAILABLE';
  const mockRentalPrisma = {
    rentalBooking: {
      findUnique: async () => ({
        id: 'rb-1',
        vendorId: VENDOR_1,
        rentalOfferingId: 'ro-1',
        assetId: 'asset-1',
        bookingStatus,
      }),
      update: async ({ data }) => {
        bookingStatus = data.bookingStatus;
        return { id: 'rb-1', bookingStatus };
      },
    },
    rentalAsset: {
      update: async ({ data }) => {
        assetStatus = data.status;
        return { id: 'asset-1', status: assetStatus };
      },
    },
    auditLog: { create: async () => ({}) },
    $transaction: async (fn) => fn(mockRentalPrisma),
  };
  const rentalService = new RentalService({
    prisma: mockRentalPrisma,
    rentalRepo: {},
    ledgerRepo: {},
    cacheService: { get: async () => null, set: async () => {}, del: async () => {} },
  });
  rentalService.prisma = mockRentalPrisma;

  // Invalid jump RESERVED -> RETURNED rejects 422
  await assert.rejects(
    () => rentalService.updateRentalBookingStatus('rb-1', { status: 'RETURNED' }, { vendorId: VENDOR_1 }),
    (e) => e.statusCode === 422
  );

  // Canonical RESERVED -> HANDED_OVER -> RETURNED updates asset RENTED -> AVAILABLE
  await rentalService.updateRentalBookingStatus('rb-1', { status: 'HANDED_OVER' }, { vendorId: VENDOR_1, userId: USER_1 });
  assert.equal(bookingStatus, 'HANDED_OVER');
  assert.equal(assetStatus, 'RENTED');

  await rentalService.updateRentalBookingStatus('rb-1', { status: 'RETURNED' }, { vendorId: VENDOR_1, userId: USER_1 });
  assert.equal(bookingStatus, 'RETURNED');
  assert.equal(assetStatus, 'AVAILABLE');
});
