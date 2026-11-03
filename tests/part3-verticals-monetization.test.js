// =========================================================================
// ONE KEEP — Part 3: Verticals, Bookings, Rentals, Subscriptions & Monetization
// Comprehensive offline unit/mock test suite verifying domain logic & invariants
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const RestaurantRepository = require('../src/repositories/RestaurantRepository');
const ServiceBookingRepository = require('../src/repositories/ServiceBookingRepository');
const RentalRepository = require('../src/repositories/RentalRepository');
const SubscriptionRepository = require('../src/repositories/SubscriptionRepository');
const MonetizationRepository = require('../src/repositories/MonetizationRepository');

describe('ONE KEEP — Part 3: Verticals & Monetization Domain Tests', () => {
  // Test UUIDs
  const vendorA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const vendorB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

  const branchA = '11111111-1111-1111-1111-111111111111';
  const branchB = '22222222-2222-2222-2222-222222222222';

  const userCustomer = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const userOther = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

  const addressCustomer = 'ea000000-0000-0000-0000-000000000001';
  const addressOther = 'ea000000-0000-0000-0000-000000000002';

  // -----------------------------------------------------------------------
  // 1. RESTAURANTS & MENUS
  // -----------------------------------------------------------------------
  describe('1. Restaurants & Menus', () => {
    it('creates menu item and prevents cross-tenant listing association', async () => {
      const mockPrisma = {
        restaurantMenu: {
          findUnique: async () => ({
            id: 'menu-1',
            branchId: branchA,
            branch: { id: branchA, vendorId: vendorA },
          }),
        },
        vendorListing: {
          findUnique: async () => ({
            id: 'listing-b',
            vendorId: vendorB, // Belonging to Vendor B
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new RestaurantRepository(mockPrisma);

      let errorThrown = false;
      try {
        await repo.addMenuItem({
          menuId: 'menu-1',
          listingId: 'listing-b',
          dietaryType: 'VEG',
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /Cross-tenant violation/i);
      }
      assert.ok(errorThrown, 'Must block menu item linking across different vendors');
    });

    it('rejects invalid dietary types not permitted by schema', async () => {
      const repo = new RestaurantRepository({});
      let errorThrown = false;
      try {
        await repo.addMenuItem({
          menuId: 'menu-1',
          listingId: 'listing-1',
          dietaryType: 'KETO_ORGANIC', // Invalid
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /Invalid dietary type/i);
      }
      assert.ok(errorThrown, 'Must reject dietary types outside allowlist');
    });

    it('accurately snapshots item price including base variant, modifiers and packaging fee', async () => {
      const mockPrisma = {
        restaurantMenuItem: {
          findUnique: async () => ({
            id: 'item-pizza',
            listingId: 'listing-pizza',
            packagingFee: '15.00',
            listing: {
              variants: [
                { id: 'var-medium', sellingPrice: '250.00' },
              ],
            },
            modifierGroups: [
              {
                id: 'mod-crust',
                options: [
                  { id: 'opt-cheese', optionName: 'Cheese Burst', priceAdjustment: '60.00' },
                  { id: 'opt-thin', optionName: 'Thin Crust', priceAdjustment: '0.00' },
                ],
              },
            ],
          }),
        },
      };

      const repo = new RestaurantRepository(mockPrisma);
      const snapshot = await repo.snapshotRestaurantItemPrice({
        menuItemId: 'item-pizza',
        variantId: 'var-medium',
        selectedOptionIds: ['opt-cheese'],
      });

      // 250 (base) + 60 (modifier) = 310 (unitPrice)
      // 310 + 15 (packaging) = 325 (totalItemPrice)
      assert.equal(snapshot.baseSellingPrice, '250.00');
      assert.equal(snapshot.modifierTotal, '60.00');
      assert.equal(snapshot.packagingFee, '15.00');
      assert.equal(snapshot.unitPrice, '310.00');
      assert.equal(snapshot.totalItemPrice, '325.00');
    });
  });

  // -----------------------------------------------------------------------
  // 2. SERVICE OFFERINGS & BOOKINGS
  // -----------------------------------------------------------------------
  describe('2. Service Offerings & Bookings', () => {
    it('rejects service booking when scheduled end time <= start time', async () => {
      const repo = new ServiceBookingRepository({});
      let errorThrown = false;
      try {
        await repo.requestServiceBooking({
          bookingNumber: 'SB-001',
          serviceOfferingId: 'so-1',
          vendorId: vendorA,
          branchId: branchA,
          customerId: userCustomer,
          scheduledStartTime: new Date('2026-11-01T14:00:00Z'),
          scheduledEndTime: new Date('2026-11-01T13:30:00Z'), // earlier
          agreedPrice: '500.00',
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /Scheduled end time must be strictly after/i);
      }
      assert.ok(errorThrown, 'Must reject negative or zero duration bookings');
    });

    it('enforces customer address ownership: blocks booking with another user address', async () => {
      const mockPrisma = {
        vendorBranch: {
          findUnique: async () => ({ id: branchA, vendorId: vendorA }),
        },
        userAddress: {
          findUnique: async () => ({
            id: addressOther,
            userId: userOther, // Belongs to different user!
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new ServiceBookingRepository(mockPrisma);
      let errorThrown = false;
      try {
        await repo.requestServiceBooking({
          bookingNumber: 'SB-002',
          serviceOfferingId: 'so-1',
          vendorId: vendorA,
          branchId: branchA,
          customerId: userCustomer,
          customerAddressId: addressOther,
          scheduledStartTime: new Date('2026-11-01T10:00:00Z'),
          scheduledEndTime: new Date('2026-11-01T11:00:00Z'),
          agreedPrice: '300.00',
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /Ownership violation/i);
      }
      assert.ok(errorThrown, 'Must prevent customer from using unauthorized address');
    });

    it('enforces slot capacity limits preventing appointment overbooking', async () => {
      const mockPrisma = {
        vendorBranch: {
          findUnique: async () => ({ id: branchA, vendorId: vendorA }),
        },
        serviceAvailabilitySlot: {
          findUnique: async () => ({
            id: 'slot-1',
            isActive: true,
            slotCapacity: 2, // Max 2 parallel bookings
          }),
        },
        serviceBooking: {
          count: async () => 2, // Already 2 active bookings!
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new ServiceBookingRepository(mockPrisma);
      let errorThrown = false;
      try {
        await repo.requestServiceBooking({
          bookingNumber: 'SB-003',
          serviceOfferingId: 'so-1',
          vendorId: vendorA,
          branchId: branchA,
          customerId: userCustomer,
          slotId: 'slot-1',
          scheduledStartTime: new Date('2026-11-01T10:00:00Z'),
          scheduledEndTime: new Date('2026-11-01T11:00:00Z'),
          agreedPrice: '300.00',
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /Slot capacity exceeded/i);
      }
      assert.ok(errorThrown, 'Must enforce slot capacity limit under concurrency');
    });

    it('enforces cancellation window policy and annotates late cancellations', async () => {
      const mockPrisma = {
        serviceBooking: {
          findUnique: async () => ({
            id: 'sb-late',
            bookingStatus: 'CONFIRMED',
            scheduledStartTime: new Date('2026-11-01T14:00:00Z'),
            serviceOffering: {
              cancellationWindowHours: 24, // 24h window
            },
          }),
          update: async ({ data }) => data,
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new ServiceBookingRepository(mockPrisma);
      // Attempt cancellation only 2 hours before appointment
      const now = new Date('2026-11-01T12:00:00Z');
      const res = await repo.cancelServiceBooking({
        bookingId: 'sb-late',
        cancelledByUserId: userCustomer,
        cancellationReason: 'Emergency',
        now,
      });

      assert.equal(res.bookingStatus, 'CANCELLED');
      assert.match(res.cancellationReason, /LATE_CANCELLATION/i);
    });
  });

  // -----------------------------------------------------------------------
  // 3. RENTALS & ASSET MANAGEMENT
  // -----------------------------------------------------------------------
  describe('3. Rentals & Asset Management', () => {
    it('prevents overlapping bookings for the same exclusive rental unit', async () => {
      const mockPrisma = {
        vendorBranch: {
          findUnique: async () => ({ id: branchA, vendorId: vendorA }),
        },
        rentalAsset: {
          findUnique: async () => ({
            id: 'asset-car-1',
            branchId: branchA,
            isExclusive: true,
          }),
        },
        rentalBooking: {
          findFirst: async () => ({
            id: 'rb-existing',
            bookingNumber: 'RB-EXISTING',
            rentalStartTime: new Date('2026-11-01T09:00:00Z'),
            rentalEndTime: new Date('2026-11-05T18:00:00Z'),
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new RentalRepository(mockPrisma);
      let errorThrown = false;
      try {
        await repo.createRentalBooking({
          bookingNumber: 'RB-NEW',
          rentalOfferingId: 'ro-1',
          assetId: 'asset-car-1',
          vendorId: vendorA,
          branchId: branchA,
          customerId: userCustomer,
          rentalStartTime: new Date('2026-11-03T10:00:00Z'), // overlaps existing booking!
          rentalEndTime: new Date('2026-11-07T12:00:00Z'),
          rentalChargeAmount: '2000.00',
          depositRequiredAmount: '5000.00',
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /already booked/i);
      }
      assert.ok(errorThrown, 'Must prevent concurrent overlapping rental booking');
    });

    it('atomically creates escrow deposit record in HELD status upon booking', async () => {
      let createdDeposit = null;
      const mockPrisma = {
        vendorBranch: {
          findUnique: async () => ({ id: branchA, vendorId: vendorA }),
        },
        rentalAsset: {
          findUnique: async () => ({ id: 'asset-camera', branchId: branchA, isExclusive: true }),
        },
        rentalBooking: {
          findFirst: async () => null, // No overlap
          create: async ({ data }) => ({ id: 'rb-cam-101', ...data }),
          findUnique: async () => ({ id: 'rb-cam-101', deposit: createdDeposit }),
        },
        rentalDeposit: {
          create: async ({ data }) => {
            createdDeposit = { id: 'dep-101', ...data };
            return createdDeposit;
          },
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new RentalRepository(mockPrisma);
      const res = await repo.createRentalBooking({
        bookingNumber: 'RB-CAM-101',
        rentalOfferingId: 'ro-cam',
        assetId: 'asset-camera',
        vendorId: vendorA,
        branchId: branchA,
        customerId: userCustomer,
        rentalStartTime: new Date('2026-11-10T10:00:00Z'),
        rentalEndTime: new Date('2026-11-12T10:00:00Z'),
        rentalChargeAmount: '800.00',
        depositRequiredAmount: '2500.00',
      });

      assert.ok(res.deposit, 'Rental deposit must be created');
      assert.equal(res.deposit.depositStatus, 'HELD');
      assert.equal(res.deposit.heldAmount, '2500.00');
    });

    it('strictly prevents deposit deduction + refund exceeding held deposit balance', async () => {
      const mockPrisma = {
        rentalDeposit: {
          findUnique: async () => ({
            id: 'dep-test',
            vendorId: vendorA,
            heldAmount: '2000.00',
            depositStatus: 'HELD',
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new RentalRepository(mockPrisma);
      let errorThrown = false;
      try {
        await repo.settleRentalDeposit({
          depositId: 'dep-test',
          vendorId: vendorA,
          deductedAmount: '1500.00',
          refundedAmount: '1000.00', // 1500 + 1000 = 2500 > 2000 held!
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /exceeds held deposit/i);
      }
      assert.ok(errorThrown, 'Must reject over-settlement of escrow deposit');
    });
  });

  // -----------------------------------------------------------------------
  // 4. VENDOR SUBSCRIPTIONS & ENTITLEMENTS
  // -----------------------------------------------------------------------
  describe('4. Vendor Subscriptions & Entitlements', () => {
    it('validates plan parameters and commission discount rate range [0, 1]', async () => {
      const repo = new SubscriptionRepository({});
      let errorThrown = false;
      try {
        await repo.createSubscriptionPlan({
          planCode: 'TIER_INVALID',
          name: 'Invalid Plan',
          billingInterval: 'MONTHLY',
          price: '999.00',
          commissionDiscountRate: '1.5000', // > 1.0 (invalid 150% discount)
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /Commission discount rate must be between 0/i);
      }
      assert.ok(errorThrown, 'Must reject invalid discount rates');
    });

    it('falls back to default free tier entitlements when vendor has no active subscription', async () => {
      const mockPrisma = {
        vendorSubscription: {
          findFirst: async () => null, // No subscription found
        },
      };

      const repo = new SubscriptionRepository(mockPrisma);
      const entitlements = await repo.verifyVendorEntitlements(vendorA);

      assert.equal(entitlements.isSubscribed, false);
      assert.equal(entitlements.planCode, 'FREE_TIER');
      assert.equal(entitlements.maxBranches, 1);
      assert.equal(entitlements.maxListings, 20);
      assert.equal(entitlements.commissionDiscountRate, '0.0000');
    });
  });

  // -----------------------------------------------------------------------
  // 5. VERIFIED LEADS & ADVERTISING
  // -----------------------------------------------------------------------
  describe('5. Verified Leads & Advertising', () => {
    it('enforces lead charge idempotency: lead cannot be charged twice', async () => {
      const mockPrisma = {
        verifiedLead: {
          findUnique: async () => ({
            id: 'lead-1',
            vendorId: vendorA,
            isCharged: true, // Already charged!
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new MonetizationRepository(mockPrisma);
      let errorThrown = false;
      try {
        await repo.chargeVerifiedLead({
          leadId: 'lead-1',
          vendorId: vendorA,
          chargeAmount: '150.00',
        });
      } catch (err) {
        errorThrown = true;
        assert.match(err.message, /already been charged/i);
      }
      assert.ok(errorThrown, 'Must prevent double-charging a verified lead');
    });

    it('rejects ad campaigns where total budget < daily budget or end date < start date', async () => {
      const repo = new MonetizationRepository({});
      let dateError = false;
      try {
        await repo.createAdCampaign({
          campaignNumber: 'AC-001',
          vendorId: vendorA,
          campaignName: 'Winter Sale',
          dailyBudget: '500.00',
          totalBudget: '5000.00',
          startDate: new Date('2026-11-10'),
          endDate: new Date('2026-11-05'), // Earlier than start
        });
      } catch (err) {
        dateError = true;
        assert.match(err.message, /end date cannot be earlier/i);
      }
      assert.ok(dateError, 'Must reject inverted campaign date range');

      let budgetError = false;
      try {
        await repo.createAdCampaign({
          campaignNumber: 'AC-002',
          vendorId: vendorA,
          campaignName: 'Winter Sale',
          dailyBudget: '500.00',
          totalBudget: '300.00', // Less than daily budget
          startDate: new Date('2026-11-01'),
          endDate: new Date('2026-11-10'),
        });
      } catch (err) {
        budgetError = true;
        assert.match(err.message, /total budget must be at least daily budget/i);
      }
      assert.ok(budgetError, 'Must reject total budget smaller than daily budget');
    });

    it('ingests daily ad spend idempotently without duplicate debiting', async () => {
      const mockPrisma = {
        adCampaign: {
          findUnique: async () => ({
            id: 'camp-1',
            spentAmount: '100.00',
            totalBudget: '1000.00',
            status: 'ACTIVE',
          }),
        },
        adSpendLedger: {
          findUnique: async () => ({
            id: 'asl-existing',
            campaignId: 'camp-1',
            eventDate: new Date('2026-11-01'),
            spendAmount: '50.00',
          }),
        },
        $transaction: async (fn) => fn(mockPrisma),
      };

      const repo = new MonetizationRepository(mockPrisma);
      const res = await repo.recordDailyAdSpend({
        campaignId: 'camp-1',
        eventDate: '2026-11-01',
        impressionsCount: 1200,
        clicksCount: 45,
        spendAmount: '50.00',
      });

      assert.equal(res.alreadyProcessed, true, 'Second ingestion on same date must be idempotent');
      assert.equal(res.entry.id, 'asl-existing');
    });
  });
});

