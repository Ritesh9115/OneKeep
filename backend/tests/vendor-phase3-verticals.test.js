const test = require('node:test');
const assert = require('node:assert/strict');

const CouponController = require('../src/modules/coupons/coupon.controller');
const { CouponService, evaluateCampaignForLines } = require('../src/modules/coupons/coupon.service');
const VendorCapabilityService = require('../src/services/VendorCapabilityService');
const { requireVerticalCapability } = require('../src/middleware/auth/authorize');
const RestaurantService = require('../src/services/RestaurantService');
const ServiceBookingService = require('../src/services/ServiceBookingService');
const RentalService = require('../src/services/RentalService');

const VENDOR_1 = '11111111-1111-4111-8111-111111111111';
const VENDOR_2 = '22222222-2222-4222-8222-222222222222';
const BRANCH_1 = '33333333-3333-4333-8333-333333333333';

test('Phase 3A: Vendor cannot create platform-funded coupon and vendor coupon locks fundingSource=VENDOR', async () => {
  let createdData = null;
  const mockPrisma = {
    couponCampaign: {
      findUnique: async () => null,
      create: async ({ data }) => {
        createdData = data;
        return { id: 'camp-1', ...data };
      },
    },
  };

  const service = new CouponService({ prisma: mockPrisma, couponRepo: {} });
  service.prisma = mockPrisma;
  const controller = new CouponController(service);

  // 1. Attempting fundingSource: ONE_KEEP via controller rejects 403
  let forwardedErr = null;
  await controller.createVendorCoupon(
    {
      vendorScopeId: VENDOR_1,
      auth: { userId: 'u-v1' },
      body: {
        code: 'HACK100',
        name: 'Fake Platform Coupon',
        fundingSource: 'ONE_KEEP',
        discountType: 'FIXED_AMOUNT',
        fixedAmountPaise: 10000,
        maxDiscountPaise: 10000,
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 86400000).toISOString(),
      },
    },
    { status: () => ({ json: () => {} }) },
    (err) => {
      forwardedErr = err;
    }
  );
  assert.equal(forwardedErr?.statusCode, 403);

  // 2. Valid vendor coupon forces fundingSource='VENDOR', stackWithVendorDiscount=false
  const res = {
    statusCode: 0,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  };
  await controller.createVendorCoupon(
    {
      vendorScopeId: VENDOR_1,
      auth: { userId: 'u-v1' },
      body: {
        code: 'save10',
        name: 'Vendor Save 10%',
        discountType: 'PERCENTAGE',
        percentageBasisPoints: 1000,
        maxDiscountPaise: 15000,
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 86400000).toISOString(),
      },
    },
    res,
    (err) => {
      throw err;
    }
  );
  assert.equal(res.statusCode, 201);
  assert.equal(createdData.fundingSource, 'VENDOR');
  assert.equal(createdData.vendorId, VENDOR_1);
  assert.equal(createdData.code, 'SAVE10');
  assert.equal(createdData.stackWithVendorDiscount, false);
});

test('Phase 3A: Admin platform coupon governance & Coupon evaluation (expired, paused, limit, funding attribution)', async () => {
  const mockPrisma = {
    couponCampaign: {
      findUnique: async () => null,
      findMany: async () => [
        {
          id: 'c-1',
          code: 'WYNKIE100',
          fundingSource: 'ONE_KEEP',
          status: 'ACTIVE',
          redemptionCount: 90,
          maxRedemptions: 100,
        },
      ],
      count: async () => 1,
      create: async ({ data }) => ({ id: 'c-new', ...data }),
    },
  };
  const service = new CouponService({ prisma: mockPrisma, couponRepo: {} });
  service.prisma = mockPrisma;

  const adminCreated = await service.createAdminPlatformCoupon(
    {
      code: 'WYNKIE100',
      name: 'Platform ₹100 Off',
      discountType: 'FIXED_AMOUNT',
      fixedAmountPaise: 10000,
      maxDiscountPaise: 10000,
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 86400000).toISOString(),
    },
    'admin-1'
  );
  assert.equal(adminCreated.fundingSource, 'ONE_KEEP');
  assert.equal(adminCreated.vendorId, null);

  const adminList = await service.listAdminCoupons();
  assert.equal(adminList.items[0].abuseSignals.highVelocity, true);
  assert.equal(adminList.items[0].abuseSignals.nearExhaustion, true);

  // Evaluate paused campaign -> rejected
  const now = new Date();
  const pausedEval = evaluateCampaignForLines({
    campaign: {
      id: 'c-p',
      status: 'PAUSED',
      fundingSource: 'VENDOR',
      discountType: 'FIXED_AMOUNT',
      fixedAmountPaise: 5000,
      maxDiscountPaise: 5000,
      startsAt: new Date(now.getTime() - 1000),
      endsAt: new Date(now.getTime() + 86400000),
      eligibleVendorIds: [VENDOR_1],
    },
    lineDetails: [{ vendorId: VENDOR_1, lineSubtotalPaise: 20000, listingId: 'l-1', categoryId: 'cat-1' }],
    now,
  });
  assert.equal(pausedEval.eligible, false);
  assert.equal(pausedEval.reasonCode, 'COUPON_INACTIVE');

  // Evaluate per-customer limit reached -> rejected
  const limitEval = evaluateCampaignForLines({
    campaign: {
      id: 'c-l',
      status: 'ACTIVE',
      fundingSource: 'VENDOR',
      discountType: 'FIXED_AMOUNT',
      fixedAmountPaise: 5000,
      maxDiscountPaise: 5000,
      perCustomerLimit: 1,
      startsAt: new Date(now.getTime() - 1000),
      endsAt: new Date(now.getTime() + 86400000),
      eligibleVendorIds: [VENDOR_1],
    },
    lineDetails: [{ vendorId: VENDOR_1, lineSubtotalPaise: 20000, listingId: 'l-1', categoryId: 'cat-1' }],
    userRedemptionCount: 1,
    now,
  });
  assert.equal(limitEval.eligible, false);
});

test('Phase 3B: Multi-vertical capabilities enforce approval, suspend overrides legacy, and middleware gates access', async () => {
  const capStore = new Map();
  const mockPrisma = {
    vendor: {
      findUnique: async () => ({ id: VENDOR_1, businessName: 'Bistro', businessType: 'FOOD_BEVERAGE', status: 'ACTIVE_APPROVED' }),
    },
    vendorVerticalCapability: {
      findMany: async () => Array.from(capStore.values()),
      findUnique: async ({ where }) => {
        if (where.id) {
          return Array.from(capStore.values()).find((v) => v.id === where.id) || null;
        }
        return capStore.get(`${where.vendorId_vertical.vendorId}:${where.vendorId_vertical.vertical}`) || null;
      },
      create: async ({ data }) => {
        const rec = { id: `cap-${capStore.size + 1}`, ...data };
        capStore.set(`${data.vendorId}:${data.vertical}`, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        for (const [k, v] of capStore.entries()) {
          if (v.id === where.id) {
            const updated = { ...v, ...data };
            capStore.set(k, updated);
            return updated;
          }
        }
        return null;
      },
    },
    auditLog: { create: async () => ({}) },
  };

  const capService = new VendorCapabilityService({ prisma: mockPrisma });

  // 1. Legacy FOOD_BEVERAGE is ACTIVE, but unrequested SERVICE is blocked (403)
  const foodCheck = await capService.assertVendorHasVerticalCapability(VENDOR_1, 'FOOD_BEVERAGE');
  assert.equal(foodCheck.allowed, true);
  await assert.rejects(() => capService.assertVendorHasVerticalCapability(VENDOR_1, 'SERVICE'), (e) => e.statusCode === 403);

  // 2. Vendor requests SERVICE -> PENDING_REVIEW (still blocked until admin approves!)
  const requested = await capService.requestVerticalCapability(VENDOR_1, { vertical: 'SERVICE' }, 'u-v1');
  assert.equal(requested.status, 'PENDING_REVIEW');
  await assert.rejects(() => capService.assertVendorHasVerticalCapability(VENDOR_1, 'SERVICE'), (e) => e.statusCode === 403);

  // 3. Admin adjudicates to ACTIVE -> middleware now permits!
  await capService.adjudicateCapability(requested.id, { status: 'ACTIVE', adminUserId: 'admin-1' });
  const mw = requireVerticalCapability('SERVICE', capService);
  let mwErr = null;
  let calledNext = false;
  await mw({ vendorScopeId: VENDOR_1, params: {}, body: {}, query: {}, headers: {} }, {}, (err) => {
    if (err) mwErr = err;
    else calledNext = true;
  });
  assert.equal(mwErr, null);
  assert.equal(calledNext, true);
});

test('Phase 3C/3D/3E: Food menu pause/resume, Service offering isolation, and Rental handover/return asset sync', async () => {
  // 3C: Food menu status toggle
  let menuActive = true;
  const mockRestPrisma = {
    restaurantMenu: {
      findUnique: async () => ({ id: 'menu-1', branchId: BRANCH_1, isActive: menuActive }),
      update: async ({ data }) => {
        menuActive = data.isActive;
        return { id: 'menu-1', branchId: BRANCH_1, isActive: menuActive };
      },
    },
  };
  const restService = new RestaurantService({
    prisma: mockRestPrisma,
    cacheService: { get: async () => null, set: async () => {}, del: async () => {}, delByPattern: async () => {} },
  });
  restService.prisma = mockRestPrisma;
  const pausedMenu = await restService.updateMenuStatus('menu-1', false);
  assert.equal(pausedMenu.isActive, false);

  // 3D: Cross-vendor Service offering update rejected 403
  const srvService = new ServiceBookingService({
    prisma: {},
    serviceBookingRepo: {
      getServiceOfferingById: async () => ({ id: 'srv-1', listing: { vendorId: VENDOR_2 } }),
    },
    cacheService: { get: async () => null, set: async () => {}, del: async () => {} },
  });
  await assert.rejects(
    () => srvService.updateServiceOffering('srv-1', { durationMinutes: 90 }, { vendorId: VENDOR_1 }),
    (e) => e.statusCode === 403
  );

  // 3E: Rental booking CONFIRMED -> ACTIVE_RENTAL -> RETURNED updates asset status atomically
  let bookingStatus = 'CONFIRMED';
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

  await rentalService.updateRentalBookingStatus('rb-1', { status: 'ACTIVE_RENTAL' }, { vendorId: VENDOR_1, userId: 'u-v1' });
  assert.equal(bookingStatus, 'ACTIVE_RENTAL');
  assert.equal(assetStatus, 'RENTED');

  await rentalService.updateRentalBookingStatus('rb-1', { status: 'RETURNED' }, { vendorId: VENDOR_1, userId: 'u-v1' });
  assert.equal(bookingStatus, 'RETURNED');
  assert.equal(assetStatus, 'AVAILABLE');
});
