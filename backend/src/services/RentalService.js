// =========================================================================
// WYNKIE — Rental Application Service (Part 10 / MOD-10)
// Orchestrates equipment & vehicle rentals, serialized assets, overlap-free
// reservations (PostgreSQL btree_gist exclusion), inspections, and escrow deposits
// =========================================================================

const { Prisma } = require('@prisma/client');
const RentalRepository = require('../repositories/RentalRepository');
const LedgerRepository = require('../repositories/LedgerRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { assertNotDemoVendor, DEMO_SLUG_PREFIX } = require('../shared/utils/demoGuard');
const { getPrismaClient } = require('../infrastructure/prisma/client');

const PUBLIC_LISTING_WHERE = {
  listingStatus: 'PUBLISHED',
  vendor: { status: 'ACTIVE', NOT: { slug: { startsWith: DEMO_SLUG_PREFIX } } },
};

class RentalService {
  /**
   * @param {Object} [deps]
   * @param {RentalRepository} [deps.rentalRepo]
   * @param {LedgerRepository} [deps.ledgerRepo]
   * @param {CacheService} [deps.cacheService]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor({
    rentalRepo = null,
    ledgerRepo = null,
    cacheService = null,
    prisma = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.rentalRepo = rentalRepo || new RentalRepository(this.prisma);
    this.ledgerRepo = ledgerRepo || new LedgerRepository(this.prisma);
    this.cacheService = cacheService || new CacheService();
  }

  // =========================================================================
  // 1. RENTAL OFFERINGS
  // =========================================================================

  /**
   * List rental offerings for discovery or vendor hub (Phase 3E).
   */
  async listRentalOfferings({ vendorId = null, branchId = null, limit = 30, offset = 0 } = {}) {
    const where = {};
    if (vendorId) {
      where.listing = { vendorId };
    }
    if (branchId) {
      where.assets = { some: { branchId } };
    }
    if (!vendorId) {
      // Public browsing: only live products from real shops.
      where.listing = PUBLIC_LISTING_WHERE;
    }

    const [items, total] = await Promise.all([
      this.prisma.rentalOffering.findMany({
        where,
        take: Number(limit) || 30,
        skip: Number(offset) || 0,
        orderBy: { createdAt: 'desc' },
        include: {
          listing: {
            select: {
              id: true,
              vendorId: true,
              title: true,
              description: true,
              listingStatus: true,
              categoryId: true,
              vendor: { select: { id: true, tradeName: true, slug: true } },
            },
          },
          assets: {
            select: {
              id: true,
              branchId: true,
              assetTag: true,
              assetName: true,
              assetCondition: true,
              status: true,
            },
          },
        },
      }),
      this.prisma.rentalOffering.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Transition rental booking lifecycle: CONFIRMED -> ACTIVE_RENTAL (dispatch/handover) -> RETURNED / CANCELLED.
   * Updates RentalAsset status atomically and records audit event.
   */
  async updateRentalBookingStatus(bookingId, { status, notes = null }, userContext = {}) {
    const allowedTransitions = {
      RESERVED: ['HANDED_OVER', 'CANCELLED'],
      HANDED_OVER: ['RETURNED', 'DISPUTED'],
      DISPUTED: ['RETURNED'],
    };

    const nextStatus = String(status || '').toUpperCase();
    const booking = await this.prisma.rentalBooking.findUnique({
      where: { id: bookingId },
      include: { asset: true },
    });
    if (!booking) {
      throw new AppError(`Rental booking ${bookingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    if (userContext.vendorId && booking.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: rental booking belongs to another vendor', 403, ErrorCodes.FORBIDDEN);
    }

    const allowedNext = allowedTransitions[String(booking.bookingStatus || '').toUpperCase()] || [];
    if (!allowedNext.includes(nextStatus)) {
      throw new AppError(
        `Invalid rental booking transition from ${booking.bookingStatus} to ${nextStatus}`,
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const b = await tx.rentalBooking.update({
        where: { id: bookingId },
        data: { bookingStatus: nextStatus },
      });

      if (booking.assetId) {
        const assetStatus =
          nextStatus === 'HANDED_OVER'
            ? 'RENTED'
            : nextStatus === 'RETURNED' || nextStatus === 'CANCELLED'
            ? 'AVAILABLE'
            : null;
        if (assetStatus) {
          await tx.rentalAsset.update({
            where: { id: booking.assetId },
            data: { status: assetStatus },
          });
        }
      }

      if (typeof tx.auditLog?.create === 'function') {
        await tx.auditLog
          .create({
            data: {
              actorUserId: userContext.userId || null,
              action: `RENTAL_BOOKING_${nextStatus}`,
              entityType: 'RentalBooking',
              entityId: bookingId,
              oldValuesJson: { bookingStatus: booking.bookingStatus },
              newValuesJson: { bookingStatus: nextStatus, notes },
            },
          })
          .catch(() => {});
      }

      return b;
    });

    await this._invalidateOfferingCache(booking.rentalOfferingId);
    return updated;
  }

  /**
   * Create or extend an existing vendor listing with a rental offering.
   */
  async createRentalOffering(data, userContext = {}) {
    const { listingId } = data;
    if (!listingId) {
      throw new AppError('listingId is required to create a rental offering', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const listing = await this.prisma.vendorListing.findUnique({
      where: { id: listingId },
    });
    if (!listing) {
      throw new AppError(`Vendor listing ${listingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (userContext.vendorId && listing.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: You cannot attach a rental to another vendor listing', 403, ErrorCodes.FORBIDDEN);
    }

    const offering = await this.rentalRepo.createRentalOffering(data);
    await this._invalidateOfferingCache(offering.id);
    return offering;
  }

  /**
   * Retrieve rental offering with listing, vendor, and serialized assets.
   */
  async getRentalOffering(offeringId) {
    const cacheKey = `rentals:offering:${offeringId}`;
    const cached = await this.cacheService.get(cacheKey);
    if (cached) return cached;

    const offering = await this.rentalRepo.getRentalOfferingById(offeringId);
    if (!offering) {
      throw new AppError(`Rental offering ${offeringId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    await this.cacheService.set(cacheKey, offering, 60);
    return offering;
  }

  // =========================================================================
  // 2. SERIALIZED RENTAL ASSETS
  // =========================================================================

  /**
   * Register a serialized rentable asset unit under a branch.
   */
  async registerRentalAsset(offeringId, data, userContext = {}) {
    const offering = await this.rentalRepo.getRentalOfferingById(offeringId);
    if (!offering) {
      throw new AppError(`Rental offering ${offeringId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (userContext.vendorId && offering.listing?.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: You cannot register assets for another vendor offering', 403, ErrorCodes.FORBIDDEN);
    }

    const asset = await this.rentalRepo.registerRentalAsset({
      rentalOfferingId: offeringId,
      branchId: data.branchId,
      assetTag: data.assetTag,
      serialNumber: data.serialNumber || null,
      assetName: data.assetName,
      assetCondition: data.assetCondition || 'EXCELLENT',
      isExclusive: data.isExclusive !== false,
      status: data.status || 'AVAILABLE',
    });

    await this._invalidateOfferingCache(offeringId);
    return asset;
  }

  // =========================================================================
  // 3. RENTAL AVAILABILITY & CONFLICT CHECKING
  // =========================================================================

  /**
   * Query asset availability and overlapping bookings for date range [startTime, endTime).
   */
  async getRentalAvailability(offeringId, { assetId = null, startTime, endTime }) {
    if (!startTime || !endTime) {
      throw new AppError('startTime and endTime are required to query rental availability', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const start = new Date(startTime);
    const end = new Date(endTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError('Invalid timestamp format for startTime or endTime', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (end <= start) {
      throw new AppError('endTime must be strictly after startTime', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.rentalRepo.calculateRentalAvailability({
      rentalOfferingId: offeringId,
      assetId,
      startTime: start,
      endTime: end,
    });
  }

  // =========================================================================
  // 4. RENTAL RESERVATIONS & BOOKINGS
  // =========================================================================

  /**
   * Create a rental reservation with concurrency overlap protection and escrow deposit hold.
   */
  async createRentalBooking(data, userContext = {}) {
    const customerId = userContext.userId || data.customerId;
    if (!customerId) {
      throw new AppError('customerId is required to make a rental reservation', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const offering = await this.rentalRepo.getRentalOfferingById(data.rentalOfferingId);
    if (!offering) {
      throw new AppError(`Rental offering ${data.rentalOfferingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    await assertNotDemoVendor(
      this.rentalRepo?.prisma || this.prisma,
      offering?.listing?.vendorId || data.vendorId,
      'rental reservation'
    );

    const start = new Date(data.rentalStartTime);
    const end = new Date(data.rentalEndTime);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError('Invalid rental start or end time format', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (end <= start) {
      throw new AppError('Rental end time must be strictly after rental start time', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Server-side rental duration and charge calculation
    const durationMs = end.getTime() - start.getTime();
    let calculatedCycles = 1;

    switch (offering.billingCycle) {
      case 'HOURLY':
        calculatedCycles = Math.ceil(durationMs / (1000 * 60 * 60));
        break;
      case 'DAILY':
        calculatedCycles = Math.ceil(durationMs / (1000 * 60 * 60 * 24));
        break;
      case 'WEEKLY':
        calculatedCycles = Math.ceil(durationMs / (1000 * 60 * 60 * 24 * 7));
        break;
      case 'MONTHLY':
        calculatedCycles = Math.ceil(durationMs / (1000 * 60 * 60 * 24 * 30));
        break;
      default:
        calculatedCycles = 1;
    }

    if (calculatedCycles < (offering.minRentalCycles || 1)) {
      throw new AppError(
        `Reservation duration is too short: Minimum rental requirement is ${offering.minRentalCycles} ${offering.billingCycle.toLowerCase()} cycle(s)`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    if (offering.maxRentalCycles && calculatedCycles > offering.maxRentalCycles) {
      throw new AppError(
        `Reservation duration exceeds maximum allowable cycles of ${offering.maxRentalCycles}`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const rentalChargeAmount = (calculatedCycles * Number(offering.ratePerCycle)).toFixed(2);
    const depositRequiredAmount = Number(offering.securityDepositAmount || 0).toFixed(2);

    const booking = await this.rentalRepo.createRentalBooking({
      ...data,
      customerId,
      vendorId: offering.listing.vendorId,
      rentalStartTime: start,
      rentalEndTime: end,
      rentalChargeAmount,
      depositRequiredAmount,
      currency: offering.currency || 'INR',
    });

    await this._invalidateOfferingCache(data.rentalOfferingId);
    return booking;
  }

  /**
   * List rental bookings with role/tenant isolation.
   */
  async listRentalBookings({ mine = false, ...filters } = {}, userContext = {}) {
    if (mine) {
      return this.rentalRepo.getRentalBookings({
        skip: filters.skip, take: filters.take, customerId: userContext.userId, newestFirst: true,
      });
    }
    const query = { ...filters };

    if (userContext.role === 'CUSTOMER' || (!userContext.role && userContext.userId)) {
      query.customerId = userContext.userId;
    } else if (userContext.vendorId) {
      query.vendorId = userContext.vendorId;
      if (userContext.branchId) {
        query.branchId = userContext.branchId;
      }
    }

    return this.rentalRepo.getRentalBookings(query);
  }

  /**
   * Retrieve a single rental booking by ID with inspections and escrow deposit details.
   */
  async getRentalBooking(bookingId, userContext = {}) {
    const booking = await this.rentalRepo.getRentalBookingById(bookingId);
    if (!booking) {
      throw new AppError(`Rental booking ${bookingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const isCustomer = userContext.userId === booking.customerId;
    const isVendorStaff = Boolean(userContext.vendorId && userContext.vendorId === booking.vendorId);
    const isAdmin = Boolean(userContext.isCoreAdmin) || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);

    if (!isCustomer && !isVendorStaff && !isAdmin) {
      throw new AppError('Unauthorized: You do not have permission to view this booking', 403, ErrorCodes.FORBIDDEN);
    }

    return booking;
  }

  // =========================================================================
  // 5. RENTAL INSPECTIONS
  // =========================================================================

  /**
   * Record pre-handover (CHECK_OUT) or post-return (CHECK_IN) condition inspection.
   */
  async recordRentalInspection(bookingId, data, userContext = {}) {
    const booking = await this.rentalRepo.getRentalBookingById(bookingId);
    if (!booking) {
      throw new AppError(`Rental booking ${bookingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const isVendorStaff = Boolean(userContext.vendorId && userContext.vendorId === booking.vendorId);
    const isAdmin = Boolean(userContext.isCoreAdmin) || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);
    if (!isVendorStaff && !isAdmin) {
      throw new AppError('Unauthorized: Only authorized vendor or platform staff can record inspections', 403, ErrorCodes.FORBIDDEN);
    }

    const validTypes = ['PRE_HANDOVER', 'POST_RETURN'];
    if (!validTypes.includes(data.inspectionType)) {
      throw new AppError('inspectionType must be either PRE_HANDOVER or POST_RETURN', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Sequence verification
    if (data.inspectionType === 'POST_RETURN' && booking.bookingStatus !== 'HANDED_OVER') {
      throw new AppError(`Cannot record POST_RETURN inspection for booking in status ${booking.bookingStatus}`, 400, ErrorCodes.BAD_REQUEST);
    }

    const inspectorUserId = userContext.userId || data.inspectorUserId;
    if (!inspectorUserId) {
      throw new AppError('inspectorUserId is required to record an inspection', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const inspection = await this.rentalRepo.conductInspection({
      rentalBookingId: bookingId,
      assetId: data.assetId || booking.assetId,
      inspectionType: data.inspectionType,
      inspectorUserId,
      checklistJson: data.checklistJson || {},
      fuelOrBatteryLevel: data.fuelOrBatteryLevel,
      hasDamageReported: Boolean(data.hasDamageReported),
      damageDescription: data.damageDescription || null,
      photoMediaIds: data.photoMediaIds || [],
      notes: data.notes || null,
    });

    await this._invalidateOfferingCache(booking.rentalOfferingId);
    return inspection;
  }

  // =========================================================================
  // 6. SECURITY DEPOSIT SETTLEMENT & ESCROW INTEGRATION
  // =========================================================================

  /**
   * Settle security deposit held in escrow post-return.
   *
   * ARCHITECTURAL NOTE:
   * Cashfree Easy Split is a multi-vendor checkout split/routing mechanism; it does NOT
   * act as a third-party fiduciary escrow trustee holding cash in trust.
   * The `rental_deposits` record in `HELD` status is an internal platform double-entry liability
   * ledger entry representing ONE KEEP's fiduciary accounting liability to the customer.
   *
   * Enforces exact Prisma.Decimal arithmetic and supports cumulative vs incremental settlements:
   * targetDeducted + targetRefunded <= heldAmount.
   */
  async settleRentalDeposit(depositId, data, userContext = {}) {
    const deposit = await this.rentalRepo.getRentalDepositById(depositId);
    if (!deposit) {
      throw new AppError(`Rental deposit ${depositId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const isVendorStaff = Boolean(userContext.vendorId && userContext.vendorId === deposit.vendorId);
    const isAdmin = Boolean(userContext.isCoreAdmin) || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);
    if (!isVendorStaff && !isAdmin) {
      throw new AppError('Unauthorized: Only authorized vendor or platform staff can settle deposits', 403, ErrorCodes.FORBIDDEN);
    }

    const held = new Prisma.Decimal(deposit.heldAmount || '0.00');
    const prevDeducted = new Prisma.Decimal(deposit.deductedAmount || '0.00');
    const prevRefunded = new Prisma.Decimal(deposit.refundedAmount || '0.00');

    const inputDeducted = new Prisma.Decimal(data.deductedAmount || '0.00');
    const inputRefunded = new Prisma.Decimal(data.refundedAmount || '0.00');

    if (inputDeducted.isNegative() || inputRefunded.isNegative()) {
      throw new AppError('Deducted and refunded amounts cannot be negative', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Determine target amounts with explicit semantics - NO silent guessing
    const isInc = data.isIncremental === true || data.operation === 'INCREMENTAL';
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
        throw new AppError(
          `Settlement amounts cannot decrease previously settled amounts in cumulative mode (deducted: ${prevDeducted.toFixed(2)} -> ${targetDeducted.toFixed(2)}, refunded: ${prevRefunded.toFixed(2)} -> ${targetRefunded.toFixed(2)}). Set isIncremental: true or operation: 'INCREMENTAL' to disburse incremental deltas.`,
          400,
          ErrorCodes.VALIDATION_ERROR
        );
      }
    }

    const deltaDeducted = targetDeducted.minus(prevDeducted);
    if (deltaDeducted.greaterThan(0) && !data.deductionReason) {
      throw new AppError('Deduction reason is mandatory when deducting damages or fees from security deposit', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const totalSettled = targetDeducted.plus(targetRefunded);
    if (totalSettled.greaterThan(held)) {
      throw new AppError(
        `Settlement total (${totalSettled.toFixed(2)}) exceeds held deposit balance (${held.toFixed(2)})`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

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
      throw new AppError(`Deposit is already in status: ${deposit.depositStatus}`, 400, ErrorCodes.BAD_REQUEST);
    }

    // Execute deposit settlement in repository
    const settled = await this.rentalRepo.settleRentalDeposit({
      depositId,
      vendorId: deposit.vendorId,
      deductedAmount: inputDeducted.toFixed(2),
      refundedAmount: inputRefunded.toFixed(2),
      isIncremental: data.isIncremental,
    });

    return settled;
  }

  /**
   * Expiration reaper: Cancels stale unpaid reservations older than specified minutes (default 15).
   */
  async expireStaleRentalReservations({ olderThanMinutes = 15 } = {}) {
    return this.rentalRepo.expireStaleRentalReservations({ olderThanMinutes });
  }

  // =========================================================================
  // HELPER METHODS
  // =========================================================================

  async _invalidateOfferingCache(offeringId) {
    try {
      await this.cacheService.delByPattern(`rentals:offering:${offeringId}*`);
    } catch (_) {
      // Non-blocking cache failure
    }
  }
}

module.exports = RentalService;

