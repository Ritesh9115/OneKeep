// =========================================================================
// ONE KEEP — Equipment & Vehicle Rental Repository
// Manages rental offerings, asset serialization, overlap prevention, escrow deposits, and inspections
// =========================================================================

const { Prisma } = require('@prisma/client');

class RentalRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Create a rental offering extending an existing vendor listing.
   * 
   * @param {Object} params
   * @param {string} params.listingId - Vendor listing UUID (1-to-1)
   * @param {string} [params.billingCycle='DAILY'] - 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY'
   * @param {number|string} params.ratePerCycle
   * @param {number|string} [params.securityDepositAmount=0.00]
   * @param {number} [params.minRentalCycles=1]
   * @param {number} [params.maxRentalCycles]
   * @param {number|string} [params.lateReturnPenaltyPerCycle=0.00]
   * @param {boolean} [params.requiresInspection=true]
   * @param {number} [params.cancellationWindowHours=24]
   * @param {string} [params.currency='INR']
   */
  async createRentalOffering({
    listingId,
    billingCycle = 'DAILY',
    ratePerCycle,
    securityDepositAmount = '0.00',
    minRentalCycles = 1,
    maxRentalCycles = null,
    lateReturnPenaltyPerCycle = '0.00',
    requiresInspection = true,
    cancellationWindowHours = 24,
    currency = 'INR',
  }) {
    const validCycles = ['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY'];
    if (!validCycles.includes(billingCycle)) {
      throw new Error(`Invalid billing cycle: ${billingCycle}. Must be one of: ${validCycles.join(', ')}`);
    }

    if (Number(ratePerCycle) < 0 || Number(securityDepositAmount) < 0) {
      throw new Error('Rate and security deposit must be non-negative');
    }

    return this.prisma.rentalOffering.create({
      data: {
        listingId,
        billingCycle,
        ratePerCycle,
        securityDepositAmount,
        minRentalCycles,
        maxRentalCycles,
        lateReturnPenaltyPerCycle,
        requiresInspection,
        cancellationWindowHours,
        currency,
      },
    });
  }

  /**
   * Register a rentable asset unit under a branch.
   * Enforces cross-tenant check between rental offering vendor and branch vendor.
   */
  async registerRentalAsset({
    rentalOfferingId,
    branchId,
    assetTag,
    serialNumber = null,
    assetName,
    assetCondition = 'EXCELLENT',
    isExclusive = true,
    status = 'AVAILABLE',
  }) {
    return this.prisma.$transaction(async (tx) => {
      const offering = await tx.rentalOffering.findUnique({
        where: { id: rentalOfferingId },
        include: { listing: true },
      });
      if (!offering) {
        throw new Error(`Rental offering ${rentalOfferingId} not found`);
      }

      const branch = await tx.vendorBranch.findUnique({
        where: { id: branchId },
      });
      if (!branch) {
        throw new Error(`Vendor branch ${branchId} not found`);
      }

      if (offering.listing.vendorId !== branch.vendorId) {
        throw new Error(
          `Cross-tenant violation: Rental offering vendor (${offering.listing.vendorId}) does not match branch vendor (${branch.vendorId})`
        );
      }

      return tx.rentalAsset.create({
        data: {
          rentalOfferingId,
          branchId,
          assetTag,
          serialNumber,
          assetName,
          assetCondition,
          isExclusive,
          status,
        },
      });
    });
  }

  /**
   * Create a rental booking with date-range concurrency overlap prevention and escrow deposit reservation.
   * 
   * @param {Object} params
   * @param {string} params.bookingNumber
   * @param {string} params.rentalOfferingId
   * @param {string} [params.assetId] - Optional specific serialized asset
   * @param {string} params.vendorId
   * @param {string} params.branchId
   * @param {string} params.customerId
   * @param {Date} params.rentalStartTime
   * @param {Date} params.rentalEndTime
   * @param {number|string} params.rentalChargeAmount
   * @param {number|string} params.depositRequiredAmount
   * @param {string} [params.currency='INR']
   * @param {string} [params.vendorOrderId]
   */
  async createRentalBooking({
    bookingNumber,
    rentalOfferingId,
    assetId = null,
    vendorId,
    branchId,
    customerId,
    rentalStartTime,
    rentalEndTime,
    rentalChargeAmount,
    depositRequiredAmount,
    currency = 'INR',
    vendorOrderId = null,
  }) {
    const start = new Date(rentalStartTime);
    const end = new Date(rentalEndTime);
    if (end <= start) {
      throw new Error('Rental end time must be strictly after rental start time');
    }

    if (Number(rentalChargeAmount) < 0 || Number(depositRequiredAmount) < 0) {
      throw new Error('Rental charge and deposit amount must be non-negative');
    }

    const finalBookingNumber =
      bookingNumber ||
      `RNT-${branchId ? branchId.slice(0, 4).toUpperCase() : 'RENT'}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    return this.prisma.$transaction(async (tx) => {
      // 1. Cross-tenant validation
      const branch = await tx.vendorBranch.findUnique({
        where: { id: branchId },
      });
      if (!branch) {
        throw new Error(`Branch ${branchId} not found`);
      }
      if (branch.vendorId !== vendorId) {
        throw new Error(
          `Cross-tenant violation: Booking vendor (${vendorId}) does not match branch vendor (${branch.vendorId})`
        );
      }

      // 2. Concurrency-safe overlap check for exclusive assets
      if (assetId) {
        const asset = await tx.rentalAsset.findUnique({
          where: { id: assetId },
        });
        if (!asset) {
          throw new Error(`Rental asset ${assetId} not found`);
        }
        if (asset.branchId !== branchId) {
          throw new Error(`Asset ${assetId} does not belong to branch ${branchId}`);
        }

        if (asset.isExclusive) {
          // Check for overlapping active bookings
          const overlappingBookings = await tx.rentalBooking.findFirst({
            where: {
              assetId,
              bookingStatus: { in: ['RESERVED', 'HANDED_OVER'] },
              AND: [
                { rentalStartTime: { lt: end } },
                { rentalEndTime: { gt: start } },
              ],
            },
          });

          if (overlappingBookings) {
            const err = new Error(
              `Asset ${assetId} is already booked from ${overlappingBookings.rentalStartTime.toISOString()} to ${overlappingBookings.rentalEndTime.toISOString()} (Booking ${overlappingBookings.bookingNumber})`
            );
            err.code = 'RENTAL_ASSET_ALREADY_BOOKED';
            err.statusCode = 409;
            throw err;
          }
        }
      }

      // 3. Atomically create rental booking
      let booking;
      try {
        booking = await tx.rentalBooking.create({
          data: {
            bookingNumber: finalBookingNumber,
            rentalOfferingId,
            assetId,
            vendorId,
            branchId,
            customerId,
            rentalStartTime: start,
            rentalEndTime: end,
            bookingStatus: 'RESERVED',
            rentalChargeAmount,
            depositRequiredAmount,
            currency,
            vendorOrderId,
          },
        });
      } catch (dbErr) {
        if (
          dbErr.code === 'P2002' ||
          dbErr.code === '23P01' ||
          (dbErr.message && dbErr.message.includes('ex_rental_bookings_no_overlap'))
        ) {
          const err = new Error(`Asset ${assetId} has an overlapping reservation during requested period`);
          err.code = 'RENTAL_ASSET_ALREADY_BOOKED';
          err.statusCode = 409;
          throw err;
        }
        throw dbErr;
      }

      // 4. Atomically create escrow deposit record in HELD status
      if (new Prisma.Decimal(depositRequiredAmount || '0.00').greaterThan(0)) {
        await tx.rentalDeposit.create({
          data: {
            rentalBookingId: booking.id,
            vendorId,
            heldAmount: depositRequiredAmount,
            deductedAmount: '0.00',
            refundedAmount: '0.00',
            currency,
            depositStatus: 'HELD',
          },
        });
      }

      return tx.rentalBooking.findUnique({
        where: { id: booking.id },
        include: { deposit: true },
      });
    });
  }

  /**
   * Conduct pre-handover or post-return inspection.
   */
  async conductInspection({
    rentalBookingId,
    assetId = null,
    inspectionType,
    inspectorUserId,
    checklistJson = {},
    fuelOrBatteryLevel = null,
    hasDamageReported = false,
    damageDescription = null,
    photoMediaIds = [],
    notes = null,
  }) {
    const validTypes = ['PRE_HANDOVER', 'POST_RETURN'];
    if (!validTypes.includes(inspectionType)) {
      throw new Error(`Invalid inspection type: ${inspectionType}. Must be PRE_HANDOVER or POST_RETURN`);
    }

    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.rentalBooking.findUnique({
        where: { id: rentalBookingId },
      });
      if (!booking) {
        throw new Error(`Rental booking ${rentalBookingId} not found`);
      }

      const inspection = await tx.rentalInspection.create({
        data: {
          rentalBookingId,
          assetId: assetId || booking.assetId,
          inspectionType,
          inspectorUserId,
          checklistJson,
          fuelOrBatteryLevel,
          hasDamageReported,
          damageDescription,
          photoMediaIds,
          notes,
        },
      });

      // Update booking status depending on inspection type
      if (inspectionType === 'PRE_HANDOVER') {
        await tx.rentalBooking.update({
          where: { id: rentalBookingId },
          data: {
            bookingStatus: 'HANDED_OVER',
            actualHandoverAt: new Date(),
          },
        });
      } else if (inspectionType === 'POST_RETURN') {
        await tx.rentalBooking.update({
          where: { id: rentalBookingId },
          data: {
            bookingStatus: hasDamageReported ? 'DISPUTED' : 'RETURNED',
            actualReturnedAt: new Date(),
          },
        });
      }

      return inspection;
    });
  }

  /**
   * Settle rental security deposit from escrow post-return.
   * Differentiates cumulative vs incremental settlements using exact Prisma.Decimal arithmetic.
   * Ensures deducted + refunded <= heldAmount.
   */
  /**
   * Settle security deposit held in escrow post-return.
   * Explicit semantics:
   * - Cumulative mode (default, isIncremental === false):
   *   deductedAmount and refundedAmount represent cumulative target amounts.
   *   Settled amounts cannot decrease previously settled amounts.
   * - Incremental mode (isIncremental === true or operation === 'INCREMENTAL'):
   *   deductedAmount and refundedAmount represent incremental disbursements to add to previous totals.
   *
   * Exact Prisma.Decimal arithmetic is enforced; silent inference is strictly prohibited.
   */
  async settleRentalDeposit({
    depositId,
    vendorId,
    deductedAmount = '0.00',
    refundedAmount = '0.00',
    isIncremental = false,
    operation = null,
    ledgerEntryId = null,
    now = new Date(),
  }) {
    return this.prisma.$transaction(async (tx) => {
      const deposit = await tx.rentalDeposit.findUnique({
        where: { id: depositId },
        include: { rentalBooking: true },
      });

      if (!deposit) {
        throw new Error(`Rental deposit ${depositId} not found`);
      }

      if (deposit.vendorId !== vendorId) {
        throw new Error(`Deposit ${depositId} does not belong to vendor ${vendorId}`);
      }

      const held = new Prisma.Decimal(deposit.heldAmount || '0.00');
      const prevDeducted = new Prisma.Decimal(deposit.deductedAmount || '0.00');
      const prevRefunded = new Prisma.Decimal(deposit.refundedAmount || '0.00');

      const inputDeducted = new Prisma.Decimal(deductedAmount || '0.00');
      const inputRefunded = new Prisma.Decimal(refundedAmount || '0.00');

      if (inputDeducted.isNegative() || inputRefunded.isNegative()) {
        throw new Error('Deducted and refunded amounts cannot be negative');
      }

      // Explicit operation semantics - NO silent guessing
      const isInc = isIncremental === true || operation === 'INCREMENTAL';

      let targetDeducted;
      let targetRefunded;

      if (isInc) {
        targetDeducted = prevDeducted.plus(inputDeducted);
        targetRefunded = prevRefunded.plus(inputRefunded);
      } else {
        // Strict cumulative mode
        targetDeducted = inputDeducted;
        targetRefunded = inputRefunded;

        if (targetDeducted.lessThan(prevDeducted) || targetRefunded.lessThan(prevRefunded)) {
          throw new Error(
            `Cannot decrease previously settled amounts in cumulative mode (deducted: ${prevDeducted.toFixed(2)} -> ${targetDeducted.toFixed(2)}, refunded: ${prevRefunded.toFixed(2)} -> ${targetRefunded.toFixed(2)}). Set isIncremental: true or operation: 'INCREMENTAL' to disburse incremental deltas.`
          );
        }
      }

      const totalSettled = targetDeducted.plus(targetRefunded);
      const remainingHeld = held.minus(totalSettled);

      // Idempotency check: if already settled with the exact same amounts, return cleanly
      if (deposit.depositStatus !== 'HELD') {
        if (
          prevDeducted.equals(targetDeducted) &&
          prevRefunded.equals(targetRefunded)
        ) {
          return {
            ...deposit,
            remainingHeldAmount: '0.00',
            isIdempotentReplay: true,
          };
        }
        throw new Error(`Deposit ${depositId} is already in status: ${deposit.depositStatus}`);
      }

      if (totalSettled.greaterThan(held)) {
        throw new Error(
          `Settlement amount mismatch: Deducted (${targetDeducted.toFixed(2)}) + Refunded (${targetRefunded.toFixed(2)}) = ${totalSettled.toFixed(2)}, which exceeds held deposit (${held.toFixed(2)})`
        );
      }

      // Invariant: Settled amounts cannot decrease
      if (targetDeducted.lessThan(prevDeducted)) {
        throw new Error(
          `Cannot decrease previously deducted amount from ${prevDeducted.toFixed(2)} to ${targetDeducted.toFixed(2)}`
        );
      }
      if (targetRefunded.lessThan(prevRefunded)) {
        throw new Error(
          `Cannot decrease previously refunded amount from ${prevRefunded.toFixed(2)} to ${targetRefunded.toFixed(2)}`
        );
      }

      // Determine new status according to exact financial accounting invariants:
      // 1. If remainingHeld > 0: Funds remain unaccounted for, deposit MUST remain in HELD status
      // 2. If totalSettled === held (100% accounted for):
      //    - deducted === held (refunded === 0) -> FORFEITED
      //    - refunded === held (deducted === 0) -> FULLY_REFUNDED
      //    - deducted > 0 AND refunded > 0     -> PARTIALLY_REFUNDED
      let newStatus;
      if (remainingHeld.greaterThan(0)) {
        newStatus = 'HELD';
      } else if (targetDeducted.equals(held)) {
        newStatus = 'FORFEITED';
      } else if (targetRefunded.equals(held)) {
        newStatus = 'FULLY_REFUNDED';
      } else {
        newStatus = 'PARTIALLY_REFUNDED';
      }

      const updated = await tx.rentalDeposit.update({
        where: { id: depositId },
        data: {
          deductedAmount: targetDeducted.toFixed(2),
          refundedAmount: targetRefunded.toFixed(2),
          depositStatus: newStatus,
          refundedAt: remainingHeld.isZero() ? now : null,
          ledgerEntryId,
        },
      });

      return {
        ...updated,
        remainingHeldAmount: remainingHeld.toFixed(2),
      };
    });
  }

  /**
   * Background reaper / expiration: Release expired pending rental reservations.
   * Unfulfilled or unpaid reservations older than specified threshold transition
   * to CANCELLED with reason 'RESERVATION_EXPIRED', releasing the GiST exclusion lock.
   * Reconciles provider/payment state to avoid prematurely cancelling reservations
   * where payment has been captured, authorized, or is currently in flight awaiting webhook.
   */
  async expireStaleRentalReservations({ olderThanMinutes = 15, now = new Date() } = {}) {
    const cutoff = new Date(now.getTime() - olderThanMinutes * 60 * 1000);

    return this.prisma.$transaction(async (tx) => {
      const staleBookings = await tx.rentalBooking.findMany({
        where: {
          bookingStatus: 'RESERVED',
          createdAt: { lt: cutoff },
          // Unpaid reservations have no linked vendor order or unconfirmed order
          OR: [
            { vendorOrderId: null },
            { vendorOrder: { fulfillmentStatus: { in: ['PENDING_ACCEPTANCE', 'CANCELLED'] } } },
          ],
        },
        include: {
          deposit: true,
          vendorOrder: {
            include: {
              paymentIntents: true,
            },
          },
        },
      });

      if (staleBookings.length === 0) {
        return { expiredCount: 0 };
      }

      let expiredCount = 0;
      for (const booking of staleBookings) {
        // Provider/payment reconciliation:
        // Do NOT expire if:
        // 1. vendorOrder paymentStatus is 'PAID' or 'AUTHORIZED'
        // 2. vendorOrder has any paymentIntent with status in ['CAPTURED', 'AUTHORIZED', 'SUCCESS']
        // 3. vendorOrder has an in-flight payment intent updated within the last 5 minutes (awaiting webhook)
        if (booking.vendorOrder) {
          const vo = booking.vendorOrder;
          if (['PAID', 'AUTHORIZED'].includes(vo.paymentStatus)) {
            continue; // Paid or authorized - do not expire!
          }

          const hasSuccessfulPayment = vo.paymentIntents?.some((pi) =>
            ['CAPTURED', 'AUTHORIZED', 'SUCCESS'].includes(pi.status)
          );
          if (hasSuccessfulPayment) {
            continue; // Payment captured/authorized - do not cancel!
          }

          const fiveMinAgo = new Date(now.getTime() - 5 * 60 * 1000);
          const hasInFlightIntent = vo.paymentIntents?.some(
            (pi) =>
              ['PROCESSING', 'INITIATED', 'PENDING'].includes(pi.status) &&
              new Date(pi.updatedAt) > fiveMinAgo
          );
          if (hasInFlightIntent) {
            continue; // Active in-flight payment intent within grace window
          }
        }

        await tx.rentalBooking.update({
          where: { id: booking.id },
          data: {
            bookingStatus: 'CANCELLED',
            cancellationReason: 'RESERVATION_EXPIRED',
          },
        });
        expiredCount++;
      }

      return { expiredCount };
    });
  }

  /**
   * Retrieve rental offering by ID with listing and serialized assets.
   */
  async getRentalOfferingById(id) {
    return this.prisma.rentalOffering.findUnique({
      where: { id },
      include: {
        listing: {
          include: {
            vendor: { select: { id: true, tradeName: true, slug: true, status: true } },
          },
        },
        assets: true,
      },
    });
  }

  /**
   * List rental offerings with filters.
   */
  async getRentalOfferings({ vendorId = null, billingCycle = null, skip = 0, take = 20 } = {}) {
    const where = {};
    if (vendorId) {
      where.listing = { vendorId };
    }
    if (billingCycle) where.billingCycle = billingCycle;

    const [offerings, totalCount] = await Promise.all([
      this.prisma.rentalOffering.findMany({
        where,
        skip,
        take,
        include: {
          listing: {
            include: { vendor: { select: { id: true, tradeName: true, slug: true, status: true } } },
          },
          assets: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.rentalOffering.count({ where }),
    ]);

    return { offerings, totalCount };
  }

  /**
   * List assets belonging to a rental offering or branch.
   */
  async getRentalAssets({ rentalOfferingId = null, branchId = null, status = null, skip = 0, take = 50 } = {}) {
    const where = {};
    if (rentalOfferingId) where.rentalOfferingId = rentalOfferingId;
    if (branchId) where.branchId = branchId;
    if (status) where.status = status;

    const [assets, totalCount] = await Promise.all([
      this.prisma.rentalAsset.findMany({
        where,
        skip,
        take,
        include: {
          branch: { select: { id: true, name: true, vendorId: true } },
        },
        orderBy: { assetTag: 'asc' },
      }),
      this.prisma.rentalAsset.count({ where }),
    ]);

    return { assets, totalCount };
  }

  /**
   * Retrieve single rental asset by ID.
   */
  async getRentalAssetById(id) {
    return this.prisma.rentalAsset.findUnique({
      where: { id },
      include: {
        rentalOffering: {
          include: { listing: true },
        },
        branch: true,
      },
    });
  }

  /**
   * Check asset availability & detect interval conflicts for a date range [startTime, endTime).
   */
  async calculateRentalAvailability({ rentalOfferingId, assetId = null, startTime, endTime }) {
    const start = new Date(startTime);
    const end = new Date(endTime);
    if (end <= start) {
      throw new Error('End time must be strictly after start time');
    }

    const offering = await this.prisma.rentalOffering.findUnique({
      where: { id: rentalOfferingId },
      include: { assets: true },
    });
    if (!offering) {
      throw new Error(`Rental offering ${rentalOfferingId} not found`);
    }

    // Determine target assets to check
    let targetAssets = offering.assets.filter((a) => a.status === 'AVAILABLE');
    if (assetId) {
      targetAssets = targetAssets.filter((a) => a.id === assetId);
      if (targetAssets.length === 0) {
        return {
          isAvailable: false,
          availableAssetCount: 0,
          conflictingBookings: [],
          availableAssets: [],
          message: 'Requested asset is not available in catalog',
        };
      }
    }

    const assetIds = targetAssets.map((a) => a.id);

    // Find active overlapping bookings
    const overlappingBookings = await this.prisma.rentalBooking.findMany({
      where: {
        assetId: { in: assetIds },
        bookingStatus: { in: ['RESERVED', 'HANDED_OVER'] },
        AND: [
          { rentalStartTime: { lt: end } },
          { rentalEndTime: { gt: start } },
        ],
      },
      include: {
        asset: true,
      },
    });

    const bookedAssetIds = new Set(overlappingBookings.map((b) => b.assetId));
    const availableAssets = targetAssets.filter((a) => !bookedAssetIds.has(a.id));

    return {
      isAvailable: availableAssets.length > 0,
      availableAssetCount: availableAssets.length,
      conflictingBookings: overlappingBookings.map((b) => ({
        bookingNumber: b.bookingNumber,
        assetId: b.assetId,
        assetTag: b.asset?.assetTag,
        rentalStartTime: b.rentalStartTime,
        rentalEndTime: b.rentalEndTime,
      })),
      availableAssets,
    };
  }

  /**
   * List rental bookings with filters.
   */
  async getRentalBookings({
    customerId = null,
    vendorId = null,
    branchId = null,
    status = null,
    fromDate = null,
    toDate = null,
    skip = 0,
    take = 20,
    newestFirst = false,
  } = {}) {
    const where = {};
    if (customerId) where.customerId = customerId;
    if (vendorId) where.vendorId = vendorId;
    if (branchId) where.branchId = branchId;
    if (status) where.bookingStatus = status;

    if (fromDate || toDate) {
      where.rentalStartTime = {};
      if (fromDate) where.rentalStartTime.gte = new Date(fromDate);
      if (toDate) where.rentalStartTime.lte = new Date(toDate);
    }

    const [bookings, totalCount] = await Promise.all([
      this.prisma.rentalBooking.findMany({
        where,
        skip,
        take,
        include: {
          rentalOffering: {
            include: { listing: true },
          },
          asset: true,
          deposit: true,
          inspections: true,
          vendor: { select: { id: true, tradeName: true, slug: true } },
          customer: { select: { id: true, phoneNumber: true, email: true } },
          branch: { select: { id: true, name: true, vendorId: true } },
        },
        orderBy: { rentalStartTime: newestFirst ? 'desc' : 'asc' },
      }),
      this.prisma.rentalBooking.count({ where }),
    ]);

    return { bookings, totalCount };
  }

  /**
   * Retrieve single rental booking by ID with inspections and escrow deposit.
   */
  async getRentalBookingById(id) {
    return this.prisma.rentalBooking.findUnique({
      where: { id },
      include: {
        rentalOffering: {
          include: { listing: true },
        },
        asset: true,
        deposit: true,
        inspections: {
          orderBy: { createdAt: 'asc' },
        },
        customer: { select: { id: true, phoneNumber: true, email: true } },
        branch: { select: { id: true, name: true, vendorId: true } },
      },
    });
  }

  /**
   * Retrieve rental deposit record by ID.
   */
  async getRentalDepositById(id) {
    return this.prisma.rentalDeposit.findUnique({
      where: { id },
      include: {
        rentalBooking: {
          include: {
            customer: { select: { id: true, phoneNumber: true, email: true } },
            vendor: { select: { id: true, tradeName: true } },
            inspections: true,
          },
        },
      },
    });
  }
}

module.exports = RentalRepository;

