// =========================================================================
// WYNKIE — Service Appointments Express Controller (MOD-10)
// =========================================================================

const ServiceBookingService = require('../../services/ServiceBookingService');
const {
  uuidSchema,
  createServiceOfferingSchema,
  createAvailabilitySlotSchema,
  serviceAvailabilityQuerySchema,
  createServiceBookingSchema,
  updateServiceBookingStatusSchema,
  createServiceQuotationSchema,
  listServiceBookingsQuerySchema,
} = require('./service.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class ServiceController {
  constructor(serviceBookingService = null) {
    this.serviceBookingService = serviceBookingService || new ServiceBookingService();

    this.createOffering = this.createOffering.bind(this);
    this.listOfferings = this.listOfferings.bind(this);
    this.updateOffering = this.updateOffering.bind(this);
    this.getOffering = this.getOffering.bind(this);
    this.createSlot = this.createSlot.bind(this);
    this.getAvailability = this.getAvailability.bind(this);
    this.createBooking = this.createBooking.bind(this);
    this.listBookings = this.listBookings.bind(this);
    this.updateBookingStatus = this.updateBookingStatus.bind(this);
    this.createQuotation = this.createQuotation.bind(this);
    this.acceptQuotation = this.acceptQuotation.bind(this);
  }

  _buildUserContext(req) {
    const isCoreAdmin = Boolean(req.auth?.isCoreAdmin || req.user?.isCoreAdmin);
    const scopes = Array.isArray(req.auth?.vendorScopes) ? req.auth.vendorScopes : [];
    const requestedVendorId = req.vendorScopeId || req.headers?.['x-vendor-id'] || req.query?.vendorId || req.body?.vendorId || null;

    let vendorId = null;
    let role = req.user?.role || null;
    if (isCoreAdmin) {
      vendorId = requestedVendorId || null;
      role = 'CORE_ADMIN';
    } else if (req.vendorScope && !req.vendorScope.isCoreAdminOverride) {
      vendorId = req.vendorScope.vendorId;
      role = req.vendorScope.vendorRole;
    } else if (requestedVendorId && scopes.length > 0) {
      const matched = scopes.find((vs) => vs.vendorId === requestedVendorId);
      if (!matched) {
        throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
      }
      vendorId = matched.vendorId;
      role = matched.vendorRole;
    } else if (scopes.length === 1) {
      vendorId = scopes[0].vendorId;
      role = scopes[0].vendorRole;
    } else if (req.user?.vendorId) {
      vendorId = req.user.vendorId;
    }

    if (!role && req.auth?.userId) {
      role = (req.auth.roles || [])[0] || 'CUSTOMER';
    }

    return {
      userId: req.auth?.userId || req.user?.id || null,
      vendorId,
      branchId: req.vendorScope?.isAllBranches ? null : (req.vendorScope?.branchIds?.[0] || req.user?.branchId || null),
      role,
      isCoreAdmin,
    };
  }

  /**
   * POST /api/v1/services/offerings (API-SRV-01)
   * Create or extend listing with a service offering
   */
  async createOffering(req, res, next) {
    try {
      const parsed = createServiceOfferingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const offering = await this.serviceBookingService.createServiceOffering(
        parsed.data,
        this._buildUserContext(req)
      );

      return res.status(201).json(formatSuccessResponse(offering, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/services/offerings/:id (API-SRV-02)
   * Retrieve offering with slots and optional date availability calculation (?date=YYYY-MM-DD&branchId=uuid)
   */
  async getOffering(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid service offering ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const { date, branchId } = req.query;
      const offering = await this.serviceBookingService.getServiceOffering(req.params.id, { date, branchId });
      return res.status(200).json(formatSuccessResponse(offering, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/services/offerings/:id/slots (API-SRV-03)
   * Configure weekly recurring availability slots for offering
   */
  async createSlot(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid service offering ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = createAvailabilitySlotSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const slot = await this.serviceBookingService.createAvailabilitySlot(
        req.params.id,
        parsed.data,
        this._buildUserContext(req)
      );

      return res.status(201).json(formatSuccessResponse(slot, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/services/offerings/:id/availability
   * Query slot availability & live remaining capacity
   */
  async getAvailability(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid service offering ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const queryCheck = serviceAvailabilityQuerySchema.safeParse(req.query);
      if (!queryCheck.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, queryCheck.error.issues);
      }

      const availability = await this.serviceBookingService.getServiceAvailability(req.params.id, queryCheck.data);
      return res.status(200).json(formatSuccessResponse(availability, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/services/bookings (API-SRV-04)
   * Request / create service appointment with capacity locking
   */
  async createBooking(req, res, next) {
    try {
      const parsed = createServiceBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const booking = await this.serviceBookingService.createServiceBooking(
        parsed.data,
        this._buildUserContext(req)
      );

      return res.status(201).json(formatSuccessResponse(booking, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/services/bookings (API-SRV-05)
   * List service bookings with role/tenant isolation
   */
  async listBookings(req, res, next) {
    try {
      const parsed = listServiceBookingsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.serviceBookingService.listServiceBookings(
        parsed.data,
        this._buildUserContext(req)
      );

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/services/bookings/:id/status (API-SRV-06)
   * Update service booking status (CONFIRMED, IN_PROGRESS, COMPLETED, CANCELLED)
   */
  async updateBookingStatus(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid booking ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateServiceBookingStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const updated = await this.serviceBookingService.updateServiceBookingStatus(
        req.params.id,
        parsed.data,
        this._buildUserContext(req)
      );

      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/services/quotations (API-SRV-07)
   * Create customized service quotation with itemized line items
   */
  async createQuotation(req, res, next) {
    try {
      const parsed = createServiceQuotationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const quotation = await this.serviceBookingService.createServiceQuotation(
        parsed.data,
        this._buildUserContext(req)
      );

      return res.status(201).json(formatSuccessResponse(quotation, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/services/quotations/:id/accept (API-SRV-08)
   * Customer accepts quotation and automatically confirms associated booking
   */
  async acceptQuotation(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid quotation ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const accepted = await this.serviceBookingService.acceptServiceQuotation(
        req.params.id,
        this._buildUserContext(req)
      );

      return res.status(200).json(formatSuccessResponse(accepted, req.id));
    } catch (err) {
      next(err);
    }
  }

  async listOfferings(req, res, next) {
    try {
      const result = await this.serviceBookingService.listServiceOfferings({
        vendorId: req.query.vendorId || null,
        branchId: req.query.branchId || null,
        categoryId: req.query.categoryId || null,
        limit: req.query.limit || 30,
        offset: req.query.offset || 0,
      });
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async updateOffering(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid offering ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const updated = await this.serviceBookingService.updateServiceOffering(
        req.params.id,
        req.body || {},
        this._buildUserContext(req)
      );
      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ServiceController;

