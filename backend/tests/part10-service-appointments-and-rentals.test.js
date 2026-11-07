// =========================================================================
// WYNKIE — Part 10 Test Suite: Service Appointments & Rentals (MOD-10)
// Comprehensive verification of:
// 1. Service offerings (pricing models, duration, buffer, location types)
// 2. Weekly availability slots & branch timezone calculation
// 3. Service appointments with atomic slot-capacity checks & 100-request concurrency test (0 overbooking)
// 4. Customer address ownership guard (locationType = 'AT_CUSTOMER_HOME')
// 5. Booking state machine & cancellation policy windows
// 6. Custom service quotations, line items, expiration, and acceptance conversion
// 7. Rental offerings (billing cycles, rate calculations)
// 8. Serialized rental assets registration & branch ownership
// 9. Concurrency-safe overlap prevention (PostgreSQL btree_gist [) exclusion constraint)
// 10. Adjacent non-overlapping rental reservations [T1, T2) and [T2, T3)
// 11. Pre-handover (CHECK_OUT) and post-return (CHECK_IN) inspections with damage tracking
// 12. Rental security deposit escrow invariant: deducted_amount + refunded_amount <= held_amount
// 13. Express Controllers & Route RBAC / Tenant Isolation
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const ServiceBookingRepository = require('../src/repositories/ServiceBookingRepository');
const RentalRepository = require('../src/repositories/RentalRepository');
const ServiceBookingService = require('../src/services/ServiceBookingService');
const RentalService = require('../src/services/RentalService');
const ServiceController = require('../src/modules/services/service.controller');
const RentalController = require('../src/modules/rentals/rental.controller');
const AppError = require('../src/shared/errors/AppError');

/**
 * Creates high-fidelity in-memory harness for Services & Rentals
 */
function createPart10Harness() {
  const state = {
    users: new Map(),
    userAddresses: new Map(),
    vendors: new Map(),
    branches: new Map(),
    listings: new Map(),
    serviceOfferings: new Map(),
    serviceAvailabilitySlots: new Map(),
    serviceBookings: new Map(),
    serviceQuotations: new Map(),
    quotationLineItems: new Map(),
    rentalOfferings: new Map(),
    rentalAssets: new Map(),
    rentalBookings: new Map(),
    rentalInspections: new Map(),
    rentalDeposits: new Map(),
    vendorOrders: new Map(),
    ledgerEntries: [],
  };

  // Mutex for simulating row-level slot locking under concurrency
  const slotLocks = new Map();

  let txLock = Promise.resolve();

  const client = {
    state,
    user: {
      findUnique: async ({ where }) => state.users.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data };
        state.users.set(id, record);
        return record;
      },
    },
    userAddress: {
      findUnique: async ({ where }) => state.userAddresses.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data };
        state.userAddresses.set(id, record);
        return record;
      },
    },
    vendor: {
      findUnique: async ({ where }) => state.vendors.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data };
        state.vendors.set(id, record);
        return record;
      },
    },
    vendorBranch: {
      findUnique: async ({ where }) => state.branches.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data };
        state.branches.set(id, record);
        return record;
      },
    },
    vendorListing: {
      findUnique: async ({ where }) => state.listings.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = { id, ...data };
        state.listings.set(id, record);
        return record;
      },
    },
    serviceOffering: {
      findUnique: async ({ where, include }) => {
        const o = state.serviceOfferings.get(where.id || where.listingId);
        if (!o) return null;
        const res = { ...o };
        if (include?.listing) res.listing = state.listings.get(o.listingId) || null;
        if (include?.availabilitySlots) {
          res.availabilitySlots = Array.from(state.serviceAvailabilitySlots.values()).filter(
            (s) => s.serviceOfferingId === o.id && s.isActive
          );
        }
        return res;
      },
      findMany: async ({ where, skip = 0, take = 20 }) => {
        let list = Array.from(state.serviceOfferings.values());
        if (where?.locationType) list = list.filter((o) => o.locationType === where.locationType);
        if (where?.pricingModel) list = list.filter((o) => o.pricingModel === where.pricingModel);
        return list.slice(skip, skip + take);
      },
      count: async () => state.serviceOfferings.size,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.serviceOfferings.set(id, record);
        return record;
      },
    },
    serviceAvailabilitySlot: {
      findUnique: async ({ where }) => state.serviceAvailabilitySlots.get(where.id) || null,
      findMany: async ({ where }) => {
        let list = Array.from(state.serviceAvailabilitySlots.values());
        if (where?.serviceOfferingId) list = list.filter((s) => s.serviceOfferingId === where.serviceOfferingId);
        if (where?.branchId) list = list.filter((s) => s.branchId === where.branchId);
        if (where?.dayOfWeek?.in) list = list.filter((s) => where.dayOfWeek.in.includes(s.dayOfWeek));
        if (where?.isActive !== undefined) list = list.filter((s) => s.isActive === where.isActive);
        return list;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          slotCapacity: data.slotCapacity || 1,
          isActive: data.isActive !== false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.serviceAvailabilitySlots.set(id, record);
        return record;
      },
    },
    serviceBooking: {
      findUnique: async ({ where, include }) => {
        const b = state.serviceBookings.get(where.id);
        if (!b) return null;
        const res = { ...b };
        if (include?.serviceOffering) res.serviceOffering = state.serviceOfferings.get(b.serviceOfferingId) || null;
        if (include?.customer) res.customer = state.users.get(b.customerId) || null;
        if (include?.branch) res.branch = state.branches.get(b.branchId) || null;
        if (include?.slot) res.slot = state.serviceAvailabilitySlots.get(b.slotId) || null;
        if (include?.customerAddress) res.customerAddress = state.userAddresses.get(b.customerAddressId) || null;
        return res;
      },
      findMany: async ({ where, skip = 0, take = 20 }) => {
        let list = Array.from(state.serviceBookings.values());
        if (where?.serviceOfferingId) list = list.filter((b) => b.serviceOfferingId === where.serviceOfferingId);
        if (where?.branchId) list = list.filter((b) => b.branchId === where.branchId);
        if (where?.customerId) list = list.filter((b) => b.customerId === where.customerId);
        if (where?.vendorId) list = list.filter((b) => b.vendorId === where.vendorId);
        if (where?.bookingStatus?.in) list = list.filter((b) => where.bookingStatus.in.includes(b.bookingStatus));
        else if (where?.bookingStatus) list = list.filter((b) => b.bookingStatus === where.bookingStatus);
        if (where?.scheduledStartTime?.gte) list = list.filter((b) => b.scheduledStartTime >= where.scheduledStartTime.gte);
        if (where?.scheduledStartTime?.lte) list = list.filter((b) => b.scheduledStartTime <= where.scheduledStartTime.lte);
        if (where?.scheduledStartTime?.lt) list = list.filter((b) => b.scheduledStartTime < where.scheduledStartTime.lt);
        return list.slice(skip, skip + take);
      },
      count: async ({ where }) => {
        let list = Array.from(state.serviceBookings.values());
        if (where?.slotId) list = list.filter((b) => b.slotId === where.slotId);
        if (where?.bookingStatus?.in) list = list.filter((b) => where.bookingStatus.in.includes(b.bookingStatus));
        if (where?.scheduledStartTime?.gte) {
          const gte = new Date(where.scheduledStartTime.gte).getTime();
          list = list.filter((b) => new Date(b.scheduledStartTime).getTime() >= gte);
        }
        if (where?.scheduledStartTime?.lte) {
          const lte = new Date(where.scheduledStartTime.lte).getTime();
          list = list.filter((b) => new Date(b.scheduledStartTime).getTime() <= lte);
        }
        if (where?.scheduledStartTime?.lt) {
          const lt = new Date(where.scheduledStartTime.lt).getTime();
          list = list.filter((b) => new Date(b.scheduledStartTime).getTime() < lt);
        }
        if (where?.scheduledStartTime && !where.scheduledStartTime.gte && !where.scheduledStartTime.lte) {
          const t = new Date(where.scheduledStartTime).getTime();
          list = list.filter((b) => new Date(b.scheduledStartTime).getTime() === t);
        }
        return list.length;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          agreedPrice: new Prisma.Decimal(data.agreedPrice),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.serviceBookings.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const b = state.serviceBookings.get(where.id);
        if (!b) throw new Error('ServiceBooking not found');
        Object.assign(b, data);
        return { ...b };
      },
    },
    serviceQuotation: {
      findUnique: async ({ where, include }) => {
        const q = state.serviceQuotations.get(where.id);
        if (!q) return null;
        const res = { ...q };
        if (include?.lineItems) {
          res.lineItems = Array.from(state.quotationLineItems.values()).filter((li) => li.quotationId === q.id);
        }
        return res;
      },
      findMany: async ({ where, skip = 0, take = 20 }) => {
        let list = Array.from(state.serviceQuotations.values());
        if (where?.customerId) list = list.filter((q) => q.customerId === where.customerId);
        if (where?.vendorId) list = list.filter((q) => q.vendorId === where.vendorId);
        return list.slice(skip, skip + take);
      },
      count: async () => state.serviceQuotations.size,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          totalEstimatedAmount: new Prisma.Decimal(data.totalEstimatedAmount),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.serviceQuotations.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const q = state.serviceQuotations.get(where.id);
        if (!q) throw new Error('ServiceQuotation not found');
        Object.assign(q, data);
        return { ...q };
      },
    },
    quotationLineItem: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          quantity: new Prisma.Decimal(data.quantity || 1),
          unitPrice: new Prisma.Decimal(data.unitPrice),
          totalAmount: new Prisma.Decimal(data.totalAmount),
          createdAt: new Date(),
        };
        state.quotationLineItems.set(id, record);
        return record;
      },
    },
    rentalOffering: {
      findUnique: async ({ where, include }) => {
        const ro = state.rentalOfferings.get(where.id || where.listingId);
        if (!ro) return null;
        const res = { ...ro };
        if (include?.listing) res.listing = state.listings.get(ro.listingId) || null;
        if (include?.assets) {
          res.assets = Array.from(state.rentalAssets.values()).filter((a) => a.rentalOfferingId === ro.id);
        }
        return res;
      },
      findMany: async ({ where, skip = 0, take = 20 }) => {
        let list = Array.from(state.rentalOfferings.values());
        if (where?.billingCycle) list = list.filter((ro) => ro.billingCycle === where.billingCycle);
        return list.slice(skip, skip + take);
      },
      count: async () => state.rentalOfferings.size,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          ratePerCycle: new Prisma.Decimal(data.ratePerCycle),
          securityDepositAmount: new Prisma.Decimal(data.securityDepositAmount || '0.00'),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.rentalOfferings.set(id, record);
        return record;
      },
    },
    rentalAsset: {
      findUnique: async ({ where }) => state.rentalAssets.get(where.id) || null,
      findMany: async ({ where }) => {
        let list = Array.from(state.rentalAssets.values());
        if (where?.rentalOfferingId) list = list.filter((a) => a.rentalOfferingId === where.rentalOfferingId);
        if (where?.branchId) list = list.filter((a) => a.branchId === where.branchId);
        return list;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.rentalAssets.set(id, record);
        return record;
      },
    },
    rentalBooking: {
      findUnique: async ({ where, include }) => {
        const rb = state.rentalBookings.get(where.id);
        if (!rb) return null;
        const res = { ...rb };
        if (include?.deposit) {
          for (const d of state.rentalDeposits.values()) {
            if (d.rentalBookingId === rb.id) {
              res.deposit = d;
              break;
            }
          }
        }
        if (include?.inspections) {
          res.inspections = Array.from(state.rentalInspections.values()).filter((i) => i.rentalBookingId === rb.id);
        }
        return res;
      },
      findMany: async ({ where, skip = 0, take = 20 }) => {
        let list = Array.from(state.rentalBookings.values());
        if (where?.assetId?.in) list = list.filter((b) => where.assetId.in.includes(b.assetId));
        if (where?.bookingStatus?.in) list = list.filter((b) => where.bookingStatus.in.includes(b.bookingStatus));
        if (where?.bookingStatus && typeof where.bookingStatus === 'string') list = list.filter((b) => b.bookingStatus === where.bookingStatus);
        if (where?.createdAt?.lt) list = list.filter((b) => b.createdAt < where.createdAt.lt);
        if (where?.AND) {
          for (const cond of where.AND) {
            if (cond.rentalStartTime?.lt) list = list.filter((b) => b.rentalStartTime < cond.rentalStartTime.lt);
            if (cond.rentalEndTime?.gt) list = list.filter((b) => b.rentalEndTime > cond.rentalEndTime.gt);
          }
        }
        return list.slice(skip, skip + take);
      },
      findFirst: async ({ where }) => {
        const results = await client.rentalBooking.findMany({ where, take: 1 });
        return results[0] || null;
      },
      count: async () => state.rentalBookings.size,
      create: async ({ data }) => {
        // Enforce exclusion constraint ex_rental_bookings_no_overlap:
        // [rentalStartTime, rentalEndTime) overlap check for exclusive assets
        if (data.assetId) {
          const asset = state.rentalAssets.get(data.assetId);
          if (asset && asset.isExclusive) {
            for (const existing of state.rentalBookings.values()) {
              if (
                existing.assetId === data.assetId &&
                ['RESERVED', 'HANDED_OVER'].includes(existing.bookingStatus)
              ) {
                const s1 = new Date(data.rentalStartTime).getTime();
                const e1 = new Date(data.rentalEndTime).getTime();
                const s2 = new Date(existing.rentalStartTime).getTime();
                const e2 = new Date(existing.rentalEndTime).getTime();

                // Half-open interval overlap [s1, e1) && [s2, e2)
                if (s1 < e2 && e1 > s2) {
                  const dbErr = new Error('conflicting key value violates exclusion constraint "ex_rental_bookings_no_overlap"');
                  dbErr.code = '23P01';
                  throw dbErr;
                }
              }
            }
          }
        }

        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          rentalChargeAmount: new Prisma.Decimal(data.rentalChargeAmount),
          depositRequiredAmount: new Prisma.Decimal(data.depositRequiredAmount || '0.00'),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.rentalBookings.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const b = state.rentalBookings.get(where.id);
        if (!b) throw new Error('RentalBooking not found');
        Object.assign(b, data);
        return { ...b };
      },
    },
    rentalInspection: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          createdAt: new Date(),
        };
        state.rentalInspections.set(id, record);
        return record;
      },
    },
    rentalDeposit: {
      findUnique: async ({ where }) => state.rentalDeposits.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          depositStatus: data.depositStatus || 'HELD',
          ...data,
          heldAmount: new Prisma.Decimal(data.heldAmount),
          deductedAmount: new Prisma.Decimal(data.deductedAmount || '0.00'),
          refundedAmount: new Prisma.Decimal(data.refundedAmount || '0.00'),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.rentalDeposits.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const d = state.rentalDeposits.get(where.id);
        if (!d) throw new Error('RentalDeposit not found');
        Object.assign(d, data);
        return { ...d };
      },
    },
    $transaction: async (fn) => {
      // Transaction runner supporting sequential serialization like PostgreSQL FOR UPDATE
      const run = txLock.then(async () => {
        return fn(client);
      });
      txLock = run.catch(() => {});
      return run;
    },
    $queryRaw: async (strings, ...values) => {
      // Mock raw query support for SELECT ... FOR UPDATE on slot
      const str = strings.join('?');
      if (str.includes('FROM service_availability_slots') && str.includes('FOR UPDATE')) {
        const slotId = values[0];
        const slot = state.serviceAvailabilitySlots.get(slotId);
        if (slot) {
          return [{
            id: slot.id,
            isActive: slot.isActive,
            slotCapacity: slot.slotCapacity,
            serviceOfferingId: slot.serviceOfferingId,
            branchId: slot.branchId,
          }];
        }
      }
      return [];
    },
  };

  return { state, client };
}

describe('WYNKIE — Part 10: Service Appointments & Rentals Test Suite (MOD-10)', () => {
  let harness;
  let serviceRepo;
  let rentalRepo;
  let serviceService;
  let rentalService;
  let serviceController;
  let rentalController;

  // UUID Fixtures
  const vendorId1 = '11111111-1111-4000-a000-000000000001';
  const vendorId2 = '11111111-1111-4000-a000-000000000002';
  const branchId1 = '22222222-2222-4000-a000-000000000001';
  const branchId2 = '22222222-2222-4000-a000-000000000002';
  const customerId1 = '33333333-3333-4000-a000-000000000001';
  const customerId2 = '33333333-3333-4000-a000-000000000002';
  const addressId1 = '44444444-4444-4000-a000-000000000001';
  const addressId2 = '44444444-4444-4000-a000-000000000002';
  const listingId1 = '55555555-5555-4000-a000-000000000001';
  const listingId2 = '55555555-5555-4000-a000-000000000002';

  beforeEach(() => {
    harness = createPart10Harness();
    serviceRepo = new ServiceBookingRepository(harness.client);
    rentalRepo = new RentalRepository(harness.client);

    // Mock cache service
    const mockCache = {
      get: async () => null,
      set: async () => true,
      delByPattern: async () => true,
    };

    serviceService = new ServiceBookingService({
      serviceBookingRepo: serviceRepo,
      cacheService: mockCache,
      prisma: harness.client,
    });

    rentalService = new RentalService({
      rentalRepo,
      cacheService: mockCache,
      prisma: harness.client,
    });

    serviceController = new ServiceController(serviceService);
    rentalController = new RentalController(rentalService);

    // Seed master vendors, branches, users, and addresses
    harness.state.vendors.set(vendorId1, { id: vendorId1, name: 'Apex Salon & Spa' });
    harness.state.vendors.set(vendorId2, { id: vendorId2, name: 'Rent-A-Ride Mobility' });

    harness.state.branches.set(branchId1, {
      id: branchId1,
      vendorId: vendorId1,
      name: 'Apex Indiranagar Branch',
      timezone: 'Asia/Kolkata',
    });
    harness.state.branches.set(branchId2, {
      id: branchId2,
      vendorId: vendorId2,
      name: 'Rent-A-Ride Koramangala',
      timezone: 'Asia/Kolkata',
    });

    harness.state.users.set(customerId1, { id: customerId1, phoneNumber: '+919800000001', role: 'CUSTOMER' });
    harness.state.users.set(customerId2, { id: customerId2, phoneNumber: '+919800000002', role: 'CUSTOMER' });

    harness.state.userAddresses.set(addressId1, {
      id: addressId1,
      userId: customerId1,
      streetAddress: '100 Feet Rd, Indiranagar',
    });
    harness.state.userAddresses.set(addressId2, {
      id: addressId2,
      userId: customerId2,
      streetAddress: '80 Feet Rd, Koramangala',
    });

    harness.state.listings.set(listingId1, {
      id: listingId1,
      vendorId: vendorId1,
      title: 'Deep Tissue Massage (60 min)',
      sellingPrice: new Prisma.Decimal('1499.00'),
    });
    harness.state.listings.set(listingId2, {
      id: listingId2,
      vendorId: vendorId2,
      title: 'Royal Enfield Hunter 350',
      sellingPrice: new Prisma.Decimal('999.00'),
    });
  });

  // =========================================================================
  // SECTION 1: SERVICE OFFERINGS & AVAILABILITY SLOTS (API-SRV-01 to API-SRV-03)
  // =========================================================================
  describe('Section 1: Service Offerings & Weekly Availability Slots', () => {
    it('creates service offering extension on listing with valid pricing model and location type', async () => {
      const offering = await serviceService.createServiceOffering({
        listingId: listingId1,
        pricingModel: 'FIXED',
        durationMinutes: 60,
        bufferMinutes: 15,
        locationType: 'AT_BRANCH',
        cancellationWindowHours: 12,
      }, { vendorId: vendorId1 });

      assert.ok(offering.id);
      assert.strictEqual(offering.listingId, listingId1);
      assert.strictEqual(offering.durationMinutes, 60);
      assert.strictEqual(offering.locationType, 'AT_BRANCH');
    });

    it('rejects cross-tenant offering creation where listing belongs to another vendor', async () => {
      await assert.rejects(
        () => serviceService.createServiceOffering({
          listingId: listingId1, // belongs to vendorId1
          pricingModel: 'FIXED',
        }, { vendorId: vendorId2 }), // Vendor 2 attempting to claim
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          return true;
        }
      );
    });

    it('creates weekly recurring availability slot with cross-tenant parity check', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
        pricingModel: 'FIXED',
      });

      const slot = await serviceService.createAvailabilitySlot(offering.id, {
        branchId: branchId1,
        dayOfWeek: 1, // Monday
        startTime: '2026-11-03T10:00:00.000Z',
        endTime: '2026-11-03T11:00:00.000Z',
        slotCapacity: 2,
      }, { vendorId: vendorId1 });

      assert.ok(slot.id);
      assert.strictEqual(slot.slotCapacity, 2);
      assert.strictEqual(slot.isActive, true);
    });

    it('rejects slot configuration when offering vendor does not match branch vendor', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1, // vendorId1
      });

      await assert.rejects(
        () => serviceRepo.createAvailabilitySlot({
          serviceOfferingId: offering.id,
          branchId: branchId2, // vendorId2
          dayOfWeek: 2,
          startTime: new Date('2026-11-03T10:00:00.000Z'),
          endTime: new Date('2026-11-03T11:00:00.000Z'),
        }),
        /Cross-tenant violation/
      );
    });

    it('computes live slot availability and remaining capacity for a date', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
      });

      const slot = await serviceRepo.createAvailabilitySlot({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        dayOfWeek: 3, // Wednesday
        startTime: new Date('2026-11-04T09:00:00.000Z'),
        endTime: new Date('2026-11-04T10:00:00.000Z'),
        slotCapacity: 2,
      });

      // Query availability for Wednesday 2026-11-04
      const result = await serviceService.getServiceAvailability(offering.id, {
        branchId: branchId1,
        date: '2026-11-04',
      });

      assert.strictEqual(result.slots.length, 1);
      assert.strictEqual(result.slots[0].id, slot.id);
      assert.strictEqual(result.slots[0].slotCapacity, 2);
      assert.strictEqual(result.slots[0].bookedCount, 0);
      assert.strictEqual(result.slots[0].remainingCapacity, 2);
      assert.strictEqual(result.slots[0].isBookable, true);
    });
  });

  // =========================================================================
  // SECTION 2: SERVICE BOOKINGS & 100-REQUEST CONCURRENCY ACCEPTANCE (API-SRV-04)
  // =========================================================================
  describe('Section 2: Capacity-Safe Service Appointments & Concurrency Test', () => {
    it('creates appointment booking and verifies address ownership guard for home service', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
        locationType: 'AT_CUSTOMER_HOME',
      });

      // Customer 1 books with Customer 1's saved address -> succeeds
      const booking = await serviceService.createServiceBooking({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        customerId: customerId1,
        customerAddressId: addressId1,
        scheduledStartTime: '2026-11-04T14:00:00.000Z',
        scheduledEndTime: '2026-11-04T15:00:00.000Z',
      }, { userId: customerId1 });

      assert.ok(booking.id);
      assert.strictEqual(booking.bookingStatus, 'REQUESTED');
      assert.ok(booking.bookingNumber.startsWith('SRV-'));

      // Customer 1 attempts to book using Customer 2's address -> rejected 403
      await assert.rejects(
        () => serviceService.createServiceBooking({
          serviceOfferingId: offering.id,
          branchId: branchId1,
          customerId: customerId1,
          customerAddressId: addressId2, // Belongs to customer 2
          scheduledStartTime: '2026-11-04T16:00:00.000Z',
          scheduledEndTime: '2026-11-04T17:00:00.000Z',
        }, { userId: customerId1 }),
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          return true;
        }
      );
    });

    it('100-request concurrency stress test: exactly 10 succeed for slot capacity 10 and 90 are safely rejected', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
      });

      // Create a slot with capacity 10
      const slot = await serviceRepo.createAvailabilitySlot({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        dayOfWeek: 4, // Thursday
        startTime: new Date('2026-11-05T10:00:00.000Z'),
        endTime: new Date('2026-11-05T11:00:00.000Z'),
        slotCapacity: 10,
      });

      const startTime = new Date('2026-11-05T10:00:00.000Z');
      const endTime = new Date('2026-11-05T11:00:00.000Z');

      // Fire 100 simultaneous booking attempts
      const attempts = Array.from({ length: 100 }, (_, i) => ({
        bookingNumber: `SRV-CONCUR-${i}`,
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        slotId: slot.id,
        scheduledStartTime: startTime,
        scheduledEndTime: endTime,
        agreedPrice: 1499.00,
      }));

      const results = await Promise.allSettled(
        attempts.map((params) => serviceRepo.requestServiceBooking(params))
      );

      const successful = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      assert.strictEqual(successful.length, 10, 'Exactly 10 bookings must succeed for slot capacity 10');
      assert.strictEqual(rejected.length, 90, 'Exactly 90 bookings must be rejected safely');

      // Verify all rejected attempts failed with capacity exceeded message
      for (const rej of rejected) {
        assert.ok(rej.reason.message.includes('Slot capacity exceeded'));
      }

      // Verify persisted state count in database
      const persistedCount = await harness.client.serviceBooking.count({
        where: {
          slotId: slot.id,
          bookingStatus: { in: ['REQUESTED', 'CONFIRMED'] },
        },
      });
      assert.strictEqual(persistedCount, 10);
    });

    it('enforces booking cancellation policy window and distinguishes early vs late cancellation', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
        cancellationWindowHours: 24, // 24-hour cancellation notice
      });

      const futureDate = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48h in future
      const booking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        scheduledStartTime: futureDate,
        scheduledEndTime: new Date(futureDate.getTime() + 60 * 60 * 1000),
        agreedPrice: 1499.00,
      });

      // 1. Timely cancellation by customer (48h > 24h window)
      const cancelledTimely = await serviceService.updateServiceBookingStatus(
        booking.id,
        { newStatus: 'CANCELLED', reason: 'Rescheduled trip' },
        { userId: customerId1 }
      );
      assert.strictEqual(cancelledTimely.bookingStatus, 'CANCELLED');
      assert.ok(!cancelledTimely.cancellationReason.includes('LATE_CANCELLATION'));

      // 2. Late cancellation (< 24h window)
      const shortNoticeDate = new Date(Date.now() + 2 * 60 * 60 * 1000); // 2h in future
      const lateBooking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        scheduledStartTime: shortNoticeDate,
        scheduledEndTime: new Date(shortNoticeDate.getTime() + 60 * 60 * 1000),
        agreedPrice: 1499.00,
      });

      const cancelledLate = await serviceRepo.cancelServiceBooking({
        bookingId: lateBooking.id,
        cancelledByUserId: customerId1,
        cancellationReason: 'Emergency conflict',
        now: new Date(),
      });
      assert.strictEqual(cancelledLate.bookingStatus, 'CANCELLED');
      assert.ok(cancelledLate.cancellationReason.includes('LATE_CANCELLATION'));
    });
  });

  // =========================================================================
  // SECTION 3: CUSTOM SERVICE QUOTATIONS (API-SRV-07 & API-SRV-08)
  // =========================================================================
  describe('Section 3: Custom Quotations & Quotation Line Items', () => {
    it('creates itemized quotation with server-calculated totals and expiry date', async () => {
      const validUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const quotation = await serviceService.createServiceQuotation({
        customerId: customerId1,
        validUntil,
        notes: 'Includes premium deep conditioning and organic herbal scrub',
        lineItems: [
          { description: 'Aromatherapy Session', quantity: 1, unitPrice: 1200.00 },
          { description: 'Organic Herbal Scrub', quantity: 2, unitPrice: 350.00 },
        ],
      }, { vendorId: vendorId1 });

      assert.ok(quotation.id);
      assert.strictEqual(quotation.status, 'SENT');
      assert.strictEqual(Number(quotation.totalEstimatedAmount).toFixed(2), '1900.00'); // 1200 + 700
      assert.strictEqual(quotation.lineItems.length, 2);
    });

    it('customer accepts quotation and confirms associated booking atomically', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
        pricingModel: 'QUOTE_REQUIRED',
      });

      const booking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        scheduledStartTime: new Date('2026-11-10T10:00:00.000Z'),
        scheduledEndTime: new Date('2026-11-10T11:30:00.000Z'),
        agreedPrice: 0.00,
      });

      const quotation = await serviceRepo.createServiceQuotation({
        bookingId: booking.id,
        vendorId: vendorId1,
        customerId: customerId1,
        validUntil: new Date(Date.now() + 48 * 60 * 60 * 1000),
        lineItems: [
          { description: 'Bridal Spa Package', quantity: 1, unitPrice: 4500.00 },
        ],
      });

      const accepted = await serviceService.acceptServiceQuotation(quotation.id, {
        userId: customerId1,
      });

      assert.strictEqual(accepted.status, 'ACCEPTED');

      // Verify associated booking is atomically updated to CONFIRMED with quote price
      const updatedBooking = await serviceRepo.getServiceBookingById(booking.id);
      assert.strictEqual(updatedBooking.bookingStatus, 'CONFIRMED');
      assert.strictEqual(Number(updatedBooking.agreedPrice).toFixed(2), '4500.00');
    });

    it('rejects acceptance of an expired quotation', async () => {
      const expiredDate = new Date(Date.now() - 1000); // 1 sec in past
      const quotation = await serviceRepo.createServiceQuotation({
        vendorId: vendorId1,
        customerId: customerId1,
        validUntil: expiredDate,
        lineItems: [{ description: 'Quick Service', unitPrice: 500.00 }],
      });

      await assert.rejects(
        () => serviceRepo.acceptServiceQuotation({
          quotationId: quotation.id,
          customerId: customerId1,
          now: new Date(),
        }),
        /has expired/
      );
    });
  });

  // =========================================================================
  // SECTION 4: RENTAL OFFERINGS & SERIALIZED ASSETS (API-RNT-01 & API-RNT-02)
  // =========================================================================
  describe('Section 4: Rental Offerings & Serialized Assets', () => {
    it('creates rental offering with billing cycle and security deposit', async () => {
      const offering = await rentalService.createRentalOffering({
        listingId: listingId2,
        billingCycle: 'DAILY',
        ratePerCycle: 999.00,
        securityDepositAmount: 3000.00,
        minRentalCycles: 1,
        maxRentalCycles: 14,
        lateReturnPenaltyPerCycle: 1500.00,
      }, { vendorId: vendorId2 });

      assert.ok(offering.id);
      assert.strictEqual(offering.billingCycle, 'DAILY');
      assert.strictEqual(offering.ratePerCycle.toString(), '999');
      assert.strictEqual(offering.securityDepositAmount.toString(), '3000');
    });

    it('registers serialized rental asset unit under branch with condition rating', async () => {
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        ratePerCycle: 999.00,
      });

      const asset = await rentalService.registerRentalAsset(offering.id, {
        branchId: branchId2,
        assetTag: 'RE-HUNTER-001',
        serialNumber: 'ME4HUNTER350KA01',
        assetName: 'Royal Enfield Hunter 350 Dapper Ash',
        assetCondition: 'EXCELLENT',
        isExclusive: true,
      }, { vendorId: vendorId2 });

      assert.ok(asset.id);
      assert.strictEqual(asset.assetTag, 'RE-HUNTER-001');
      assert.strictEqual(asset.isExclusive, true);
      assert.strictEqual(asset.status, 'AVAILABLE');
    });
  });

  // =========================================================================
  // SECTION 5: CONCURRENCY-SAFE RENTAL OVERLAP PREVENT (btree_gist) (API-RNT-03 & 04)
  // =========================================================================
  describe('Section 5: Concurrency-Safe Overlap Prevention (btree_gist Exclusion)', () => {
    it('prevents overlapping bookings for the same exclusive rental asset and holds escrow deposit', async () => {
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        billingCycle: 'DAILY',
        ratePerCycle: 1000.00,
        securityDepositAmount: 2500.00,
      });

      const asset = await rentalRepo.registerRentalAsset({
        rentalOfferingId: offering.id,
        branchId: branchId2,
        assetTag: 'VEH-001',
        isExclusive: true,
        assetName: 'Vehicle 1',
      });

      const t1 = new Date('2026-11-10T10:00:00.000Z');
      const t3 = new Date('2026-11-15T10:00:00.000Z');

      // 1. Initial booking from Nov 10 to Nov 15
      const booking1 = await rentalRepo.createRentalBooking({
        bookingNumber: 'RNT-BOOK-1',
        rentalOfferingId: offering.id,
        assetId: asset.id,
        vendorId: vendorId2,
        branchId: branchId2,
        customerId: customerId1,
        rentalStartTime: t1,
        rentalEndTime: t3,
        rentalChargeAmount: 5000.00,
        depositRequiredAmount: 2500.00,
      });

      assert.ok(booking1.id);
      assert.ok(booking1.deposit);
      assert.strictEqual(booking1.deposit.depositStatus, 'HELD');
      assert.strictEqual(booking1.deposit.heldAmount.toString(), '2500');

      // 2. Overlapping booking from Nov 12 to Nov 17 -> must be rejected
      const t2 = new Date('2026-11-12T10:00:00.000Z');
      const t4 = new Date('2026-11-17T10:00:00.000Z');

      await assert.rejects(
        () => rentalRepo.createRentalBooking({
          bookingNumber: 'RNT-BOOK-2',
          rentalOfferingId: offering.id,
          assetId: asset.id,
          vendorId: vendorId2,
          branchId: branchId2,
          customerId: customerId2,
          rentalStartTime: t2,
          rentalEndTime: t4,
          rentalChargeAmount: 5000.00,
          depositRequiredAmount: 2500.00,
        }),
        (err) => {
          assert.strictEqual(err.code, 'RENTAL_ASSET_ALREADY_BOOKED');
          assert.strictEqual(err.statusCode, 409);
          return true;
        }
      );
    });

    it('adjacent non-overlapping bookings succeed: [T1, T2) and [T2, T3) are both valid', async () => {
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        ratePerCycle: 1000.00,
        securityDepositAmount: 2000.00,
      });

      const asset = await rentalRepo.registerRentalAsset({
        rentalOfferingId: offering.id,
        branchId: branchId2,
        assetTag: 'VEH-ADJACENT',
        isExclusive: true,
        assetName: 'Adjacent Vehicle',
      });

      const t1 = new Date('2026-11-20T10:00:00.000Z');
      const t2 = new Date('2026-11-22T10:00:00.000Z');
      const t3 = new Date('2026-11-25T10:00:00.000Z');

      // Booking 1: [T1, T2)
      const b1 = await rentalRepo.createRentalBooking({
        rentalOfferingId: offering.id,
        assetId: asset.id,
        vendorId: vendorId2,
        branchId: branchId2,
        customerId: customerId1,
        rentalStartTime: t1,
        rentalEndTime: t2,
        rentalChargeAmount: 2000.00,
        depositRequiredAmount: 2000.00,
      });

      // Booking 2: starts exactly at T2 [T2, T3) -> under [) half-open semantics, zero overlap exists
      const b2 = await rentalRepo.createRentalBooking({
        rentalOfferingId: offering.id,
        assetId: asset.id,
        vendorId: vendorId2,
        branchId: branchId2,
        customerId: customerId2,
        rentalStartTime: t2,
        rentalEndTime: t3,
        rentalChargeAmount: 3000.00,
        depositRequiredAmount: 2000.00,
      });

      assert.ok(b1.id);
      assert.ok(b2.id);
      assert.notStrictEqual(b1.id, b2.id);
    });
  });

  // =========================================================================
  // SECTION 6: INSPECTIONS & ESCROW DEPOSIT SETTLEMENT (API-RNT-05 & API-RNT-06)
  // =========================================================================
  describe('Section 6: Rental Inspections & Escrow Security Deposit Settlement', () => {
    it('records pre-handover and post-return inspections updating booking lifecycle', async () => {
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        ratePerCycle: 1000.00,
        securityDepositAmount: 2000.00,
      });

      const asset = await rentalRepo.registerRentalAsset({
        rentalOfferingId: offering.id,
        branchId: branchId2,
        assetTag: 'VEH-INSPECT',
        isExclusive: true,
        assetName: 'Inspection Test Vehicle',
      });

      const booking = await rentalRepo.createRentalBooking({
        rentalOfferingId: offering.id,
        assetId: asset.id,
        vendorId: vendorId2,
        branchId: branchId2,
        customerId: customerId1,
        rentalStartTime: new Date('2026-11-10T10:00:00.000Z'),
        rentalEndTime: new Date('2026-11-12T10:00:00.000Z'),
        rentalChargeAmount: 2000.00,
        depositRequiredAmount: 2000.00,
      });

      // 1. Pre-handover inspection (CHECK_OUT)
      const preInspection = await rentalService.recordRentalInspection(booking.id, {
        inspectionType: 'PRE_HANDOVER',
        inspectorUserId: vendorId2,
        checklistJson: { fuelLevel: '100%', odometer: 15400, scratches: 'None' },
        fuelOrBatteryLevel: '100.00',
        hasDamageReported: false,
      }, { vendorId: vendorId2, role: 'VENDOR_OWNER' });

      assert.strictEqual(preInspection.inspectionType, 'PRE_HANDOVER');
      let currentBooking = await rentalRepo.getRentalBookingById(booking.id);
      assert.strictEqual(currentBooking.bookingStatus, 'HANDED_OVER');

      // 2. Post-return inspection (CHECK_IN) with damage reported
      const postInspection = await rentalService.recordRentalInspection(booking.id, {
        inspectionType: 'POST_RETURN',
        inspectorUserId: vendorId2,
        checklistJson: { fuelLevel: '90%', odometer: 15650, scratches: 'Rear bumper dent' },
        hasDamageReported: true,
        damageDescription: 'Dented rear bumper and broken tail reflector',
      }, { vendorId: vendorId2, role: 'VENDOR_OWNER' });

      assert.strictEqual(postInspection.inspectionType, 'POST_RETURN');
      currentBooking = await rentalRepo.getRentalBookingById(booking.id);
      assert.strictEqual(currentBooking.bookingStatus, 'DISPUTED');
    });

    it('settles escrow security deposit enforcing deducted + refunded <= heldAmount invariant', async () => {
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        ratePerCycle: 1000.00,
        securityDepositAmount: 5000.00,
      });

      const booking = await rentalRepo.createRentalBooking({
        rentalOfferingId: offering.id,
        vendorId: vendorId2,
        branchId: branchId2,
        customerId: customerId1,
        rentalStartTime: new Date('2026-11-10T10:00:00.000Z'),
        rentalEndTime: new Date('2026-11-12T10:00:00.000Z'),
        rentalChargeAmount: 2000.00,
        depositRequiredAmount: 5000.00,
      });

      const deposit = booking.deposit;
      assert.strictEqual(deposit.heldAmount.toString(), '5000');

      // 1. Attempting settlement where deducted + refunded > held -> must be rejected
      await assert.rejects(
        () => rentalService.settleRentalDeposit(deposit.id, {
          deductedAmount: 3000.00,
          refundedAmount: 2500.00, // Total 5500 > 5000 held
          deductionReason: 'Excess damage claims',
        }, { vendorId: vendorId2, role: 'VENDOR_OWNER' }),
        (err) => {
          assert.strictEqual(err.statusCode, 400);
          assert.ok(err.message.includes('exceeds held deposit balance'));
          return true;
        }
      );

      // 2. Legitimate partial deduction + partial refund: deducted 1500 (damages) + refund 3500
      const settled = await rentalService.settleRentalDeposit(deposit.id, {
        deductedAmount: 1500.00,
        refundedAmount: 3500.00,
        deductionReason: 'Damage repairs',
      }, { vendorId: vendorId2, role: 'VENDOR_OWNER' });

      assert.strictEqual(settled.depositStatus, 'PARTIALLY_REFUNDED');
      assert.strictEqual(settled.deductedAmount.toString(), '1500.00');
      assert.strictEqual(settled.refundedAmount.toString(), '3500.00');
    });
  });

  // =========================================================================
  // SECTION 7: HTTP CONTROLLERS & ROUTE INTEGRATION
  // =========================================================================
  describe('Section 7: HTTP Controllers & Route Integration', () => {
    it('POST /api/v1/services/offerings creates offering via controller', async () => {
      let status = null;
      let body = null;
      const req = {
        id: 'trace-srv-1',
        user: { id: 'usr-1', vendorId: vendorId1, role: 'VENDOR_OWNER' },
        body: {
          listingId: listingId1,
          pricingModel: 'FIXED',
          durationMinutes: 45,
          locationType: 'AT_BRANCH',
        },
      };
      const res = {
        status: (s) => { status = s; return res; },
        json: (b) => { body = b; },
      };

      await serviceController.createOffering(req, res, () => {});
      assert.strictEqual(status, 201);
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.durationMinutes, 45);
    });

    it('POST /api/v1/services/bookings creates booking via controller', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
      });

      let status = null;
      let body = null;
      const req = {
        id: 'trace-srv-2',
        user: { id: customerId1, role: 'CUSTOMER' },
        body: {
          serviceOfferingId: offering.id,
          branchId: branchId1,
          scheduledStartTime: '2026-11-20T10:00:00.000Z',
          scheduledEndTime: '2026-11-20T11:00:00.000Z',
        },
      };
      const res = {
        status: (s) => { status = s; return res; },
        json: (b) => { body = b; },
      };

      await serviceController.createBooking(req, res, () => {});
      assert.strictEqual(status, 201);
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.customerId, customerId1);
    });

    it('POST /api/v1/rentals/offerings & POST /rentals/offerings/:id/assets via controller', async () => {
      let status = null;
      let body = null;
      const reqOffering = {
        id: 'trace-rnt-1',
        user: { id: 'usr-2', vendorId: vendorId2, role: 'VENDOR_OWNER' },
        body: {
          listingId: listingId2,
          billingCycle: 'DAILY',
          ratePerCycle: 1200.00,
          securityDepositAmount: 3500.00,
        },
      };
      const resOffering = {
        status: (s) => { status = s; return resOffering; },
        json: (b) => { body = b; },
      };

      await rentalController.createOffering(reqOffering, resOffering, () => {});
      assert.strictEqual(status, 201);
      const offeringId = body.data.id;

      // Register asset via controller
      const reqAsset = {
        id: 'trace-rnt-2',
        params: { id: offeringId },
        user: { id: 'usr-2', vendorId: vendorId2, role: 'VENDOR_OWNER' },
        body: {
          branchId: branchId2,
          assetTag: 'VEH-CONTROLLER-1',
          assetName: 'Controller Scooter',
        },
      };
      const resAsset = {
        status: (s) => { status = s; return resAsset; },
        json: (b) => { body = b; },
      };

      await rentalController.registerAsset(reqAsset, resAsset, () => {});
      assert.strictEqual(status, 201);
      assert.strictEqual(body.data.assetTag, 'VEH-CONTROLLER-1');
    });

    it('GET /api/v1/services/offerings/:id and GET /availability via controller', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
        durationMinutes: 60,
      });

      let status = null;
      let body = null;
      const res = {
        status: (s) => { status = s; return res; },
        json: (b) => { body = b; },
      };

      // 1. Get offering details
      await serviceController.getOffering({
        id: 'trace-srv-get',
        params: { id: offering.id },
        query: {},
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(body.data.id, offering.id);

      // 2. Query availability
      await serviceController.getAvailability({
        id: 'trace-srv-avail',
        params: { id: offering.id },
        query: { date: '2026-11-20', branchId: branchId1 },
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(body.data.serviceOfferingId, offering.id);
      assert.ok(Array.isArray(body.data.slots));
    });

    it('GET /api/v1/services/bookings and PATCH /status via controller', async () => {
      const offering = await serviceRepo.createServiceOffering({ listingId: listingId1 });
      const booking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        scheduledStartTime: new Date('2026-11-21T10:00:00.000Z'),
        scheduledEndTime: new Date('2026-11-21T11:00:00.000Z'),
        agreedPrice: 1200.00,
      });

      let status = null;
      let body = null;
      const res = {
        status: (s) => { status = s; return res; },
        json: (b) => { body = b; },
      };

      // 1. List bookings
      await serviceController.listBookings({
        id: 'trace-srv-list',
        user: { id: customerId1, role: 'CUSTOMER' },
        query: { customerId: customerId1 },
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.ok(Array.isArray(body.data.bookings));

      // 2. Update status
      await serviceController.updateBookingStatus({
        id: 'trace-srv-patch',
        params: { id: booking.id },
        user: { id: 'usr-1', vendorId: vendorId1, role: 'VENDOR_OWNER' },
        body: { newStatus: 'CONFIRMED' },
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(body.data.bookingStatus, 'CONFIRMED');
    });

    it('POST /api/v1/services/quotations and POST /quotations/:id/accept via controller', async () => {
      let status = null;
      let body = null;
      const res = {
        status: (s) => { status = s; return res; },
        json: (b) => { body = b; },
      };

      // 1. Create quotation
      await serviceController.createQuotation({
        id: 'trace-srv-quote',
        user: { id: 'usr-1', vendorId: vendorId1, role: 'VENDOR_OWNER' },
        body: {
          customerId: customerId1,
          validUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
          lineItems: [
            { description: 'Consultation', quantity: 1, unitPrice: 800.00 },
          ],
        },
      }, res, () => {});
      assert.strictEqual(status, 201);
      const quoteId = body.data.id;

      // 2. Accept quotation
      await serviceController.acceptQuotation({
        id: 'trace-srv-accept',
        params: { id: quoteId },
        user: { id: customerId1, role: 'CUSTOMER' },
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(body.data.status, 'ACCEPTED');
    });

    it('GET /api/v1/rentals/offerings/:id, GET /availability and POST /bookings via controller', async () => {
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        billingCycle: 'DAILY',
        ratePerCycle: 1500.00,
        securityDepositAmount: 3000.00,
      });

      const asset = await rentalRepo.registerRentalAsset({
        rentalOfferingId: offering.id,
        branchId: branchId2,
        assetTag: 'TAG-CONTROLLER-TEST',
        assetName: 'Test Vehicle',
      });

      let status = null;
      let body = null;
      const res = {
        status: (s) => { status = s; return res; },
        json: (b) => { body = b; },
      };

      // 1. Get offering
      await rentalController.getOffering({
        id: 'trace-rnt-get',
        params: { id: offering.id },
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(body.data.id, offering.id);

      // 2. Get availability
      await rentalController.getAvailability({
        id: 'trace-rnt-avail',
        params: { id: offering.id },
        query: {
          startTime: '2026-11-25T00:00:00.000Z',
          endTime: '2026-11-27T00:00:00.000Z',
        },
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(body.data.isAvailable, true);
      assert.strictEqual(body.data.availableAssetCount, 1);

      // 3. Create booking
      await rentalController.createBooking({
        id: 'trace-rnt-book',
        user: { id: customerId1, role: 'CUSTOMER' },
        body: {
          rentalOfferingId: offering.id,
          branchId: branchId2,
          assetId: asset.id,
          rentalStartTime: '2026-11-25T10:00:00.000Z',
          rentalEndTime: '2026-11-27T10:00:00.000Z',
        },
      }, res, () => {});
      assert.strictEqual(status, 201);
      assert.strictEqual(body.data.assetId, asset.id);
      const bookingId = body.data.id;

      // 4. Record inspection (PRE_HANDOVER)
      await rentalController.recordInspection({
        id: 'trace-rnt-insp',
        params: { id: bookingId },
        user: { id: 'usr-2', vendorId: vendorId2, role: 'VENDOR_STAFF' },
        body: {
          inspectionType: 'PRE_HANDOVER',
          fuelOrBatteryLevel: 100,
          notes: 'Flawless condition at checkout',
        },
      }, res, () => {});
      assert.strictEqual(status, 201);
      assert.strictEqual(body.data.inspectionType, 'PRE_HANDOVER');

      // 5. Post-return inspection (POST_RETURN)
      await rentalController.recordInspection({
        id: 'trace-rnt-insp2',
        params: { id: bookingId },
        user: { id: 'usr-2', vendorId: vendorId2, role: 'VENDOR_STAFF' },
        body: {
          inspectionType: 'POST_RETURN',
          fuelOrBatteryLevel: 90,
          hasDamageReported: true,
          damageDescription: 'Minor scratch on left fender',
        },
      }, res, () => {});
      assert.strictEqual(status, 201);

      // 6. Settle deposit
      const deposit = await harness.client.rentalDeposit.create({
        data: {
          rentalBookingId: bookingId,
          vendorId: vendorId2,
          customerId: customerId1,
          heldAmount: 3000.00,
        },
      });

      await rentalController.settleDeposit({
        id: 'trace-rnt-settle',
        params: { id: deposit.id },
        user: { id: 'usr-2', vendorId: vendorId2, role: 'VENDOR_OWNER' },
        body: {
          deductedAmount: 500.00,
          refundedAmount: 2500.00,
          deductionReason: 'Minor paint repair',
        },
      }, res, () => {});
      assert.strictEqual(status, 200);
      assert.strictEqual(body.data.depositStatus, 'PARTIALLY_REFUNDED');
      assert.strictEqual(Number(body.data.deductedAmount).toFixed(2), '500.00');
      assert.strictEqual(Number(body.data.refundedAmount).toFixed(2), '2500.00');
    });
  });

  // =========================================================================
  // SECTION 8: CRITICAL ACCEPTANCE AUDIT TESTS (MOD-10)
  // =========================================================================
  describe('Section 8: Critical Acceptance Audit & Financial Correctness', () => {
    it('Audit A.1: verifies exact refund-state matrix with precision decimal amounts', async () => {
      // Setup base offering and booking for deposit tests
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        ratePerCycle: 500.00,
        securityDepositAmount: 1000.00,
      });

      // Helper to generate a fresh deposit with held = 1000.00
      const createTestDeposit = async (num) => {
        const booking = await rentalRepo.createRentalBooking({
          bookingNumber: `RNT-AUDIT-DEP-${num}`,
          rentalOfferingId: offering.id,
          vendorId: vendorId2,
          branchId: branchId2,
          customerId: customerId1,
          rentalStartTime: new Date(`2026-11-${10 + num}T10:00:00.000Z`),
          rentalEndTime: new Date(`2026-11-${11 + num}T10:00:00.000Z`),
          rentalChargeAmount: 500.00,
          depositRequiredAmount: 1000.00,
        });
        return booking.deposit;
      };

      // Case 1: Held = 1,000, Deducted = 0, Refunded = 1,000 -> FULLY_REFUNDED (remaining: 0)
      const dep1 = await createTestDeposit(1);
      const res1 = await rentalRepo.settleRentalDeposit({
        depositId: dep1.id,
        vendorId: vendorId2,
        deductedAmount: 0.00,
        refundedAmount: 1000.00,
      });
      assert.strictEqual(res1.depositStatus, 'FULLY_REFUNDED');
      assert.strictEqual(res1.remainingHeldAmount, '0.00');

      // Case 2: Held = 1,000, Deducted = 200, Refunded = 800 -> PARTIALLY_REFUNDED (remaining: 0)
      const dep2 = await createTestDeposit(2);
      const res2 = await rentalRepo.settleRentalDeposit({
        depositId: dep2.id,
        vendorId: vendorId2,
        deductedAmount: 200.00,
        refundedAmount: 800.00,
      });
      assert.strictEqual(res2.depositStatus, 'PARTIALLY_REFUNDED');
      assert.strictEqual(res2.remainingHeldAmount, '0.00');

      // Case 3: Held = 1,000, Deducted = 1,000, Refunded = 0 -> FORFEITED (remaining: 0)
      const dep3 = await createTestDeposit(3);
      const res3 = await rentalRepo.settleRentalDeposit({
        depositId: dep3.id,
        vendorId: vendorId2,
        deductedAmount: 1000.00,
        refundedAmount: 0.00,
      });
      assert.strictEqual(res3.depositStatus, 'FORFEITED');
      assert.strictEqual(res3.remainingHeldAmount, '0.00');

      // Case 4: Held = 1,000, Deducted = 200, Refunded = 0 -> Still HELD (unsettled; remaining: 800 cannot disappear)
      const dep4 = await createTestDeposit(4);
      const res4 = await rentalRepo.settleRentalDeposit({
        depositId: dep4.id,
        vendorId: vendorId2,
        deductedAmount: 200.00,
        refundedAmount: 0.00,
      });
      assert.strictEqual(res4.depositStatus, 'HELD', 'Must remain HELD while funds are unsettled');
      assert.strictEqual(res4.remainingHeldAmount, '800.00', 'Remaining 800.00 must be explicitly preserved');

      // Case 5: Held = 1,000, Deducted = 0, Refunded = 0 -> HELD (zero deduction never implies full refund)
      const dep5 = await createTestDeposit(5);
      const res5 = await rentalRepo.settleRentalDeposit({
        depositId: dep5.id,
        vendorId: vendorId2,
        deductedAmount: 0.00,
        refundedAmount: 0.00,
      });
      assert.strictEqual(res5.depositStatus, 'HELD', 'A zero deduction must NEVER imply a full refund');
      assert.strictEqual(res5.remainingHeldAmount, '1000.00');

      // Case 6: Held = 1,000, Deducted = 200, Refunded = 300 -> HELD (partially settled; remaining 500 must remain accounted for)
      const dep6 = await createTestDeposit(6);
      const res6 = await rentalRepo.settleRentalDeposit({
        depositId: dep6.id,
        vendorId: vendorId2,
        deductedAmount: 200.00,
        refundedAmount: 300.00,
      });
      assert.strictEqual(res6.depositStatus, 'HELD', 'Must remain HELD when 500 remains unaccounted for');
      assert.strictEqual(res6.remainingHeldAmount, '500.00');

      // Case 6b (Incremental settlement continuation):
      // Now refund the remaining 500.00 incrementally -> total 200 deducted, 800 refunded -> PARTIALLY_REFUNDED with 0 remaining
      const res6b = await rentalRepo.settleRentalDeposit({
        depositId: dep6.id,
        vendorId: vendorId2,
        deductedAmount: 0.00,
        refundedAmount: 500.00,
        isIncremental: true,
      });
      assert.strictEqual(res6b.depositStatus, 'PARTIALLY_REFUNDED', 'Now 100% accounted for (200 deducted + 800 refunded)');
      assert.strictEqual(res6b.remainingHeldAmount, '0.00');
      assert.strictEqual(new Prisma.Decimal(res6b.deductedAmount).toFixed(2), '200.00');
      assert.strictEqual(new Prisma.Decimal(res6b.refundedAmount).toFixed(2), '800.00');

      // Case 6c (Explicit semantics: No silent inference on ambiguous cumulative reduction):
      // Attempting to send a smaller amount in cumulative mode throws instead of guessing incremental
      const dep6c = await createTestDeposit(66);
      await rentalRepo.settleRentalDeposit({
        depositId: dep6c.id,
        vendorId: vendorId2,
        deductedAmount: 300.00,
        refundedAmount: 200.00,
      });
      await assert.rejects(
        () => rentalRepo.settleRentalDeposit({
          depositId: dep6c.id,
          vendorId: vendorId2,
          deductedAmount: 100.00, // smaller than 300 in cumulative mode!
          refundedAmount: 200.00,
          isIncremental: false,
        }),
        (err) => {
          assert.ok(err.message.includes('Cannot decrease previously settled amounts in cumulative mode'));
          return true;
        }
      );

      // Case 7: Deduction without reason is rejected by service
      const dep7 = await createTestDeposit(7);
      await assert.rejects(
        () => rentalService.settleRentalDeposit(dep7.id, {
          deductedAmount: 250.00,
          refundedAmount: 0.00,
          // deductionReason missing!
        }, { vendorId: vendorId2, role: 'VENDOR_OWNER' }),
        (err) => {
          assert.strictEqual(err.statusCode, 400);
          assert.ok(err.message.includes('Deduction reason is mandatory'));
          return true;
        }
      );

      // Case 8: Duplicate settlement request returns idempotent replay safely
      const replay = await rentalRepo.settleRentalDeposit({
        depositId: dep1.id,
        vendorId: vendorId2,
        deductedAmount: 0.00,
        refundedAmount: 1000.00,
      });
      assert.strictEqual(replay.isIdempotentReplay, true);
      assert.strictEqual(replay.depositStatus, 'FULLY_REFUNDED');
    });

    it('Audit B: cross-date recurring slot capacity independence (different calendar dates do not block each other)', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
      });

      // Create a recurring weekly slot on Mondays (dayOfWeek = 1) with capacity = 1
      const slot = await serviceRepo.createAvailabilitySlot({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        dayOfWeek: 1, // Monday
        startTime: new Date('2026-11-09T10:00:00.000Z'),
        endTime: new Date('2026-11-09T11:00:00.000Z'),
        slotCapacity: 1,
      });

      // Week 1: Monday, Nov 9, 2026 (10:00 - 11:00)
      const week1Booking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        slotId: slot.id,
        scheduledStartTime: new Date('2026-11-09T10:00:00.000Z'),
        scheduledEndTime: new Date('2026-11-09T11:00:00.000Z'),
        agreedPrice: 1500.00,
      });
      assert.ok(week1Booking.id);

      // Attempting a second booking on Week 1 (Nov 9) must fail with capacity exceeded
      await assert.rejects(
        () => serviceRepo.requestServiceBooking({
          serviceOfferingId: offering.id,
          vendorId: vendorId1,
          branchId: branchId1,
          customerId: customerId2,
          slotId: slot.id,
          scheduledStartTime: new Date('2026-11-09T10:00:00.000Z'),
          scheduledEndTime: new Date('2026-11-09T11:00:00.000Z'),
          agreedPrice: 1500.00,
        }),
        (err) => {
          assert.ok(err.message.includes('Slot capacity exceeded'));
          return true;
        }
      );

      // Week 2: Monday, Nov 16, 2026 (10:00 - 11:00) using the SAME recurring weekly slot
      // MUST SUCCEED because it is an independent calendar date occurrence!
      const week2Booking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId2,
        slotId: slot.id,
        scheduledStartTime: new Date('2026-11-16T10:00:00.000Z'),
        scheduledEndTime: new Date('2026-11-16T11:00:00.000Z'),
        agreedPrice: 1500.00,
      });
      assert.ok(week2Booking.id);
      assert.notStrictEqual(week1Booking.id, week2Booking.id);
    });

    it('Audit B.1: customer identity spoofing defense and deleted address validation', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
        locationType: 'AT_CUSTOMER_HOME',
      });

      // 1. Customer attempting to supply another customerId (spoofing) must be rejected
      await assert.rejects(
        () => serviceService.createServiceBooking({
          serviceOfferingId: offering.id,
          branchId: branchId1,
          customerId: customerId2, // Spoofing target
          customerAddressId: addressId1,
          scheduledStartTime: new Date('2026-11-20T14:00:00.000Z'),
          scheduledEndTime: new Date('2026-11-20T15:00:00.000Z'),
        }, { userId: customerId1, role: 'CUSTOMER' }),
        (err) => {
          assert.strictEqual(err.statusCode, 403);
          assert.ok(err.message.includes('Customers cannot book services on behalf of another user'));
          return true;
        }
      );

      // 2. Customer booking with deleted/inactive address must be rejected
      const deletedAddress = await harness.client.userAddress.create({
        data: {
          userId: customerId1,
          isDeleted: true,
          line1: '99 Old House',
        },
      });

      await assert.rejects(
        () => serviceService.createServiceBooking({
          serviceOfferingId: offering.id,
          branchId: branchId1,
          customerAddressId: deletedAddress.id,
          scheduledStartTime: new Date('2026-11-20T14:00:00.000Z'),
          scheduledEndTime: new Date('2026-11-20T15:00:00.000Z'),
        }, { userId: customerId1, role: 'CUSTOMER' }),
        (err) => {
          assert.strictEqual(err.statusCode, 400);
          assert.ok(err.message.includes('inactive or deleted'));
          return true;
        }
      );

      // 3. Authorized vendor staff booking walk-in with explicit customerId succeeds
      const staffBooking = await serviceService.createServiceBooking({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        customerId: customerId1,
        customerAddressId: addressId1,
        scheduledStartTime: new Date('2026-11-20T14:00:00.000Z'),
        scheduledEndTime: new Date('2026-11-20T15:00:00.000Z'),
      }, { userId: 'staff-user-1', vendorId: vendorId1, role: 'VENDOR_STAFF' });
      assert.ok(staffBooking.id);
      assert.strictEqual(staffBooking.customerId, customerId1);
    });

    it('Audit C: confirms cancellation reason tag LATE_CANCELLATION does not debit ledger', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
        cancellationWindowHours: 24,
      });

      const booking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        scheduledStartTime: new Date(Date.now() + 2 * 60 * 60 * 1000), // 2h away (late)
        scheduledEndTime: new Date(Date.now() + 3 * 60 * 60 * 1000),
        agreedPrice: 1500.00,
      });

      const initialLedgerCount = harness.state.ledgerEntries.length;

      const cancelled = await serviceRepo.cancelServiceBooking({
        bookingId: booking.id,
        cancelledByUserId: customerId1,
        cancellationReason: 'Doctor appointment',
        now: new Date(),
      });

      assert.strictEqual(cancelled.bookingStatus, 'CANCELLED');
      assert.ok(cancelled.cancellationReason.includes('LATE_CANCELLATION'));
      // Zero unauthorized financial ledger entries created
      assert.strictEqual(harness.state.ledgerEntries.length, initialLedgerCount);
    });

    it('Audit D: branch-timezone calendar boundaries (Asia/Kolkata midnight offset handling)', async () => {
      const offering = await serviceRepo.createServiceOffering({
        listingId: listingId1,
      });

      // Monday slot at branch 1 (Asia/Kolkata timezone)
      const slot = await serviceRepo.createAvailabilitySlot({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        dayOfWeek: 1, // Monday
        startTime: new Date('2026-11-09T00:00:00.000Z'),
        endTime: new Date('2026-11-09T01:00:00.000Z'),
        slotCapacity: 1,
      });

      // Appointment at 2026-11-09 00:30:00 IST = 2026-11-08 19:00:00 UTC
      // This instant has UTC date 2026-11-08, but in Asia/Kolkata branch timezone it is 2026-11-09 (Monday).
      const istStart = new Date('2026-11-08T19:00:00.000Z');
      const istEnd = new Date('2026-11-08T19:30:00.000Z');

      const booking = await serviceRepo.requestServiceBooking({
        serviceOfferingId: offering.id,
        vendorId: vendorId1,
        branchId: branchId1,
        customerId: customerId1,
        slotId: slot.id,
        scheduledStartTime: istStart,
        scheduledEndTime: istEnd,
        agreedPrice: 500.00,
      });
      assert.ok(booking.id);

      // Query availability for 2026-11-09: must identify the booking on this local date and reflect bookedCount = 1
      const nov9Avail = await serviceRepo.calculateSlotAvailability({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        date: '2026-11-09',
      });
      assert.strictEqual(nov9Avail.slots[0].bookedCount, 1, 'Nov 9 availability in Asia/Kolkata must count 00:30 IST booking');
      assert.strictEqual(nov9Avail.slots[0].remainingCapacity, 0);

      // Query availability for 2026-11-08: must NOT count this appointment
      const nov8Avail = await serviceRepo.calculateSlotAvailability({
        serviceOfferingId: offering.id,
        branchId: branchId1,
        date: '2026-11-08',
      });
      // 2026-11-08 is Sunday, slot is on Monday, or if active it must not count the Nov 9 booking
      const matchingSlot = nov8Avail.slots.find((s) => s.id === slot.id);
      if (matchingSlot) {
        assert.strictEqual(matchingSlot.bookedCount, 0, 'Nov 8 must not count booking that belongs to Nov 9 in branch timezone');
      }
    });

    it('Audit E: rental reservation TTL expiration releases GiST exclusion lock', async () => {
      const offering = await rentalRepo.createRentalOffering({
        listingId: listingId2,
        billingCycle: 'DAILY',
        ratePerCycle: 2000.00,
        securityDepositAmount: 5000.00,
      });

      const asset = await rentalRepo.registerRentalAsset({
        rentalOfferingId: offering.id,
        branchId: branchId2,
        assetTag: 'EXP-ASSET-01',
        assetName: 'Heavy Generator 5kVA',
        isExclusive: true,
      });

      // Create booking 30 minutes in the past
      const pastTime = new Date(Date.now() - 30 * 60 * 1000);
      const staleBooking = await rentalRepo.createRentalBooking({
        bookingNumber: 'RNT-STALE-001',
        rentalOfferingId: offering.id,
        assetId: asset.id,
        vendorId: vendorId2,
        branchId: branchId2,
        customerId: customerId2,
        rentalStartTime: new Date(Date.now() + 24 * 3600 * 1000),
        rentalEndTime: new Date(Date.now() + 48 * 3600 * 1000),
        rentalChargeAmount: 2000.00,
        depositRequiredAmount: 5000.00,
      });

      // Manually set createdAt to 30 mins ago in state
      const stateBooking = harness.state.rentalBookings.get(staleBooking.id);
      stateBooking.createdAt = pastTime;

      // Run reaper: reservations older than 15 minutes should be expired
      const reaperResult = await rentalRepo.expireStaleRentalReservations({ olderThanMinutes: 15 });
      assert.strictEqual(reaperResult.expiredCount, 1, 'Reaper must expire 1 stale rental reservation');

      const updated = harness.state.rentalBookings.get(staleBooking.id);
      assert.strictEqual(updated.bookingStatus, 'CANCELLED');
      assert.strictEqual(updated.cancellationReason, 'RESERVATION_EXPIRED');
    });
  });
});
