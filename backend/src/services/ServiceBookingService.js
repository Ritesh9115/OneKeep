// =========================================================================
// WYNKIE — Service Booking Application Service (Part 10 / MOD-10)
// Orchestrates service offerings, availability slots, slot capacity locks,
// appointments, policy-based cancellations, and custom quotations
// =========================================================================

const ServiceBookingRepository = require('../repositories/ServiceBookingRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { assertNotDemoVendor, DEMO_SLUG_PREFIX } = require('../shared/utils/demoGuard');
const { getPrismaClient } = require('../infrastructure/prisma/client');

const PUBLIC_LISTING_WHERE = {
  listingStatus: 'PUBLISHED',
  vendor: { status: 'ACTIVE', NOT: { slug: { startsWith: DEMO_SLUG_PREFIX } } },
};

class ServiceBookingService {
  /**
   * @param {Object} [deps]
   * @param {ServiceBookingRepository} [deps.serviceBookingRepo]
   * @param {CacheService} [deps.cacheService]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor({
    serviceBookingRepo = null,
    cacheService = null,
    prisma = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.serviceBookingRepo = serviceBookingRepo || new ServiceBookingRepository(this.prisma);
    this.cacheService = cacheService || new CacheService();
  }

  // =========================================================================
  // 1. SERVICE OFFERINGS
  // =========================================================================

  /**
   * List service offerings for discovery or vendor hub (Phase 3D).
   */
  async listServiceOfferings({ vendorId = null, branchId = null, categoryId = null, limit = 30, offset = 0 } = {}) {
    const where = {};
    if (vendorId || categoryId) {
      where.listing = {};
      if (vendorId) where.listing.vendorId = vendorId;
      if (categoryId) where.listing.categoryId = categoryId;
    }
    if (branchId) {
      where.availabilitySlots = { some: { branchId, isActive: true } };
    }
    if (!vendorId) {
      // Public browsing: only live products from real shops.
      where.listing = { ...where.listing, ...PUBLIC_LISTING_WHERE };
    }

    const [items, total] = await Promise.all([
      this.prisma.serviceOffering.findMany({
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
              variants: {
                where: { isActive: true },
                take: 3,
                select: { id: true, variantTitle: true, sellingPrice: true, mrp: true },
              },
            },
          },
          availabilitySlots: {
            where: { isActive: true },
            select: { id: true, branchId: true, dayOfWeek: true, startTime: true, endTime: true, slotCapacity: true },
          },
        },
      }),
      this.prisma.serviceOffering.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Update service offering metadata/duration/pricing (Phase 3D).
   */
  async updateServiceOffering(offeringId, data, userContext = {}) {
    const offering = await this.serviceBookingRepo.getServiceOfferingById(offeringId);
    if (!offering) {
      throw new AppError(`Service offering ${offeringId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    if (userContext.vendorId && offering.listing?.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: cannot update another vendor service offering', 403, ErrorCodes.FORBIDDEN);
    }
    const updateData = {};
    if (data.durationMinutes !== undefined) updateData.durationMinutes = Number(data.durationMinutes);
    if (data.pricingModel !== undefined) updateData.pricingModel = data.pricingModel;
    if (data.bufferMinutes !== undefined) updateData.bufferMinutes = Number(data.bufferMinutes);
    if (data.locationType !== undefined) updateData.locationType = data.locationType;
    else if (data.isHomeService !== undefined) updateData.locationType = data.isHomeService ? 'AT_CUSTOMER_HOME' : 'AT_BRANCH';

    const updated = await this.prisma.serviceOffering.update({
      where: { id: offeringId },
      data: updateData,
    });
    await this._invalidateOfferingCache(offeringId);
    return updated;
  }

  /**
   * Create or extend an existing vendor listing with a service offering.
   */
  async createServiceOffering(data, userContext = {}) {
    const { listingId } = data;
    if (!listingId) {
      throw new AppError('listingId is required to create a service offering', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Verify underlying listing
    const listing = await this.prisma.vendorListing.findUnique({
      where: { id: listingId },
    });
    if (!listing) {
      throw new AppError(`Vendor listing ${listingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Tenant authorization check
    if (userContext.vendorId && listing.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: You cannot attach a service to another vendor listing', 403, ErrorCodes.FORBIDDEN);
    }

    const offering = await this.serviceBookingRepo.createServiceOffering(data);

    // Invalidate caches
    await this._invalidateOfferingCache(offering.id);

    return offering;
  }

  /**
   * Retrieve service offering with its listing, branches, and availability slots.
   */
  async getServiceOffering(offeringId, { date = null, branchId = null } = {}) {
    const cacheKey = `services:offering:${offeringId}:${date || 'all'}:${branchId || 'all'}`;
    const cached = await this.cacheService.get(cacheKey);
    if (cached) {
      return cached;
    }

    // If date and branchId are provided, compute live slot capacity alongside the offering itself
    const availabilityPromise = date && branchId
      ? this.serviceBookingRepo.calculateSlotAvailability({ serviceOfferingId: offeringId, branchId, date })
      : null;
    availabilityPromise?.catch?.(() => {}); // awaited below, after the offering is known to exist

    const offering = await this.serviceBookingRepo.getServiceOfferingById(offeringId);
    if (!offering) {
      throw new AppError(`Service offering ${offeringId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    let result = offering;

    if (availabilityPromise) {
      const availability = await availabilityPromise;
      result = {
        ...offering,
        availability,
      };
    }

    await this.cacheService.set(cacheKey, result, 60); // 60s TTL
    return result;
  }

  // =========================================================================
  // 2. AVAILABILITY SLOTS
  // =========================================================================

  /**
   * Configure a recurring weekly availability slot for a service offering at a branch.
   */
  async createAvailabilitySlot(offeringId, slotData, userContext = {}) {
    const offering = await this.serviceBookingRepo.getServiceOfferingById(offeringId);
    if (!offering) {
      throw new AppError(`Service offering ${offeringId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (userContext.vendorId && offering.listing?.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: You cannot configure slots for another vendor offering', 403, ErrorCodes.FORBIDDEN);
    }

    // Start/end times validation
    const startTime = new Date(slotData.startTime);
    const endTime = new Date(slotData.endTime);
    if (isNaN(startTime.getTime()) || isNaN(endTime.getTime())) {
      throw new AppError('Invalid startTime or endTime format', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (endTime <= startTime) {
      throw new AppError('Slot endTime must be strictly after startTime', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const slot = await this.serviceBookingRepo.createAvailabilitySlot({
      serviceOfferingId: offeringId,
      branchId: slotData.branchId,
      staffMemberId: slotData.staffMemberId || null,
      dayOfWeek: slotData.dayOfWeek,
      startTime,
      endTime,
      slotCapacity: slotData.slotCapacity || 1,
      isActive: slotData.isActive !== false,
    });

    await this._invalidateOfferingCache(offeringId);
    return slot;
  }

  /**
   * Query slot availability & live remaining capacity for a branch on a calendar date.
   */
  async getServiceAvailability(offeringId, { branchId, date }) {
    if (!branchId || !date) {
      throw new AppError('branchId and date (YYYY-MM-DD) are required to query service availability', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Verify branch exists and has IANA timezone
    const branch = await this.prisma.vendorBranch.findUnique({
      where: { id: branchId },
      select: { id: true, name: true, timezone: true, vendorId: true },
    });
    if (!branch) {
      throw new AppError(`Vendor branch ${branchId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.serviceBookingRepo.calculateSlotAvailability({
      serviceOfferingId: offeringId,
      branchId,
      date,
    });
  }

  // =========================================================================
  // 3. SERVICE APPOINTMENTS & BOOKINGS
  // =========================================================================

  /**
   * Request / Create a service appointment with atomic slot capacity checking.
   */
  async createServiceBooking(data, userContext = {}) {
    let customerId;
    if (userContext.role === 'CUSTOMER') {
      if (data.customerId && data.customerId !== userContext.userId) {
        throw new AppError('Forbidden: Customers cannot book services on behalf of another user', 403, ErrorCodes.FORBIDDEN);
      }
      customerId = userContext.userId;
    } else if (['VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF', 'ADMIN', 'SUPER_ADMIN'].includes(userContext.role)) {
      if (!data.customerId) {
        throw new AppError('customerId is required when booking on behalf of a customer', 400, ErrorCodes.VALIDATION_ERROR);
      }
      customerId = data.customerId;
    } else {
      customerId = userContext.userId || data.customerId;
    }

    if (!customerId) {
      throw new AppError('customerId is required to book a service', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const offering = await this.serviceBookingRepo.getServiceOfferingById(data.serviceOfferingId);
    if (!offering) {
      throw new AppError(`Service offering ${data.serviceOfferingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    await assertNotDemoVendor(
      this.serviceBookingRepo?.prisma || this.prisma,
      offering?.listing?.vendorId || data.vendorId,
      'service booking'
    );

    // Address ownership validation if customer home service
    if (offering.locationType === 'AT_CUSTOMER_HOME' || data.customerAddressId) {
      if (!data.customerAddressId) {
        throw new AppError('customerAddressId is required for home services', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const address = await this.prisma.userAddress.findUnique({
        where: { id: data.customerAddressId },
      });
      if (!address || address.userId !== customerId) {
        throw new AppError('Invalid address: Specified address does not belong to the booking customer', 403, ErrorCodes.FORBIDDEN);
      }
      if (address.isDeleted || (address.isActive !== undefined && !address.isActive)) {
        throw new AppError('Invalid address: Specified customer address is inactive or deleted', 400, ErrorCodes.BAD_REQUEST);
      }
    }

    // Verify branch belongs to offering vendor when vendorBranch model is available
    if (typeof this.prisma?.vendorBranch?.findFirst === 'function' && data.branchId) {
      const branch = await this.prisma.vendorBranch
        .findFirst({
          where: { id: data.branchId, vendorId: offering.listing.vendorId },
          select: { id: true, vendorId: true },
        })
        .catch(() => null);
      if (branch === null) {
        throw new AppError(
          'Invalid branch: specified branch does not belong to the service vendor',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
    }

    // Validate scheduled time window
    const startDt = new Date(data.scheduledStartTime);
    const endDt = new Date(data.scheduledEndTime);
    if (isNaN(startDt.getTime()) || isNaN(endDt.getTime()) || endDt <= startDt) {
      throw new AppError('Invalid service booking time window: scheduledEndTime must be after scheduledStartTime', 422, ErrorCodes.VALIDATION_ERROR);
    }

    // Strictly server-authoritative price calculation: NEVER trust client-supplied agreedPrice
    if (offering.pricingModel === 'QUOTE_REQUIRED' || offering.isQuoteRequired) {
      throw new AppError('This service requires a custom quotation before booking', 400, ErrorCodes.BAD_REQUEST);
    }

    const activeVariantPrice = offering.listing?.variants?.[0]?.sellingPrice;
    const rawUnitPrice = activeVariantPrice ?? offering.listing?.sellingPrice;
    const unitPrice = rawUnitPrice != null ? Number(rawUnitPrice) : NaN;
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      throw new AppError(
        'Service offering does not have a valid authoritative price configured',
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    let authoritativePrice = unitPrice;
    if (offering.pricingModel === 'HOURLY') {
      const hours = Math.max(1, Math.ceil((endDt.getTime() - startDt.getTime()) / (60 * 60 * 1000)));
      authoritativePrice = Number((unitPrice * hours).toFixed(2));
    }

    const { agreedPrice: _ignoredClientPrice, ...safeData } = data;
    const booking = await this.serviceBookingRepo.requestServiceBooking({
      ...safeData,
      customerId,
      vendorId: offering.listing.vendorId,
      agreedPrice: authoritativePrice,
    });

    await this._invalidateOfferingCache(data.serviceOfferingId);
    return booking;
  }

  /**
   * List service bookings with role/tenant isolation.
   */
  async listServiceBookings({ mine = false, ...filters } = {}, userContext = {}) {
    if (mine) {
      return this.serviceBookingRepo.getServiceBookings({
        skip: filters.skip, take: filters.take, customerId: userContext.userId, newestFirst: true,
      });
    }
    const query = { ...filters };

    // Strict role-based scoping
    if (userContext.role === 'CUSTOMER' || (!userContext.role && userContext.userId)) {
      query.customerId = userContext.userId;
    } else if (userContext.vendorId) {
      query.vendorId = userContext.vendorId;
      if (userContext.branchId) {
        query.branchId = userContext.branchId;
      }
    }

    return this.serviceBookingRepo.getServiceBookings(query);
  }

  /**
   * Update service booking status (Confirm, In Progress, Complete, Cancel).
   */
  async updateServiceBookingStatus(bookingId, { newStatus, reason = null, providerNotes = null }, userContext = {}) {
    const booking = await this.serviceBookingRepo.getServiceBookingById(bookingId);
    if (!booking) {
      throw new AppError(`Service booking ${bookingId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // Role and tenant authorization
    const isCustomer = userContext.userId === booking.customerId;
    const isVendorStaff = Boolean(userContext.vendorId && userContext.vendorId === booking.vendorId);
    const isAdmin = Boolean(userContext.isCoreAdmin) || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);

    if (!isCustomer && !isVendorStaff && !isAdmin) {
      throw new AppError('Unauthorized: You do not have permission to modify this booking', 403, ErrorCodes.FORBIDDEN);
    }

    // Customers can only cancel their own bookings
    if (isCustomer && !isVendorStaff && !isAdmin) {
      if (newStatus !== 'CANCELLED') {
        throw new AppError('Customers may only transition bookings to CANCELLED', 403, ErrorCodes.FORBIDDEN);
      }
      return this.serviceBookingRepo.cancelServiceBooking({
        bookingId,
        cancelledByUserId: userContext.userId,
        cancellationReason: reason || 'Customer requested cancellation',
      });
    }

    if (newStatus === 'CANCELLED') {
      return this.serviceBookingRepo.cancelServiceBooking({
        bookingId,
        cancelledByUserId: userContext.userId,
        cancellationReason: reason || 'Merchant requested cancellation',
      });
    }

    const updated = await this.serviceBookingRepo.updateServiceBookingStatus({
      bookingId,
      newStatus,
      reason,
      providerNotes,
      cancelledByUserId: userContext.userId,
    });

    await this._invalidateOfferingCache(booking.serviceOfferingId);
    return updated;
  }

  // =========================================================================
  // 4. CUSTOM SERVICE QUOTATIONS
  // =========================================================================

  /**
   * Create an itemized service quotation for non-standard or quote-required services.
   */
  async createServiceQuotation(data, userContext = {}) {
    const vendorId = userContext.vendorId || data.vendorId;
    if (!vendorId) {
      throw new AppError('vendorId is required to issue a service quotation', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!data.customerId) {
      throw new AppError('customerId is required for quotation recipient', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!data.validUntil) {
      throw new AppError('validUntil expiration timestamp is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!Array.isArray(data.lineItems) || data.lineItems.length === 0) {
      throw new AppError('Quotation must contain at least one line item', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Validate line items
    for (const item of data.lineItems) {
      if (!item.description || Number(item.unitPrice) <= 0) {
        throw new AppError('Each line item must have a valid description and positive unitPrice', 400, ErrorCodes.VALIDATION_ERROR);
      }
    }

    return this.serviceBookingRepo.createServiceQuotation({
      ...data,
      vendorId,
    });
  }

  /**
   * Customer accepts a service quotation and automatically confirms the associated booking.
   */
  async acceptServiceQuotation(quotationId, userContext = {}) {
    const customerId = userContext.userId;
    if (!customerId) {
      throw new AppError('Authentication required to accept a quotation', 401, ErrorCodes.UNAUTHORIZED);
    }

    const quotation = await this.serviceBookingRepo.getServiceQuotationById(quotationId);
    if (!quotation) {
      throw new AppError(`Quotation ${quotationId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (quotation.customerId !== customerId) {
      throw new AppError('Unauthorized: Quotation belongs to a different customer', 403, ErrorCodes.FORBIDDEN);
    }

    return this.serviceBookingRepo.acceptServiceQuotation({
      quotationId,
      customerId,
    });
  }

  // =========================================================================
  // HELPER METHODS
  // =========================================================================

  async _invalidateOfferingCache(offeringId) {
    try {
      await this.cacheService.delByPattern(`services:offering:${offeringId}:*`);
    } catch (_) {
      // Non-blocking cache failure
    }
  }
}

module.exports = ServiceBookingService;

