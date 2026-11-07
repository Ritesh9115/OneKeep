// =========================================================================
// WYNKIE — Equipment & Vehicle Rentals Express Controller (MOD-10)
// =========================================================================

const RentalService = require('../../services/RentalService');
const {
  uuidSchema,
  createRentalOfferingSchema,
  registerRentalAssetSchema,
  rentalAvailabilityQuerySchema,
  createRentalBookingSchema,
  recordRentalInspectionSchema,
  settleRentalDepositSchema,
  listRentalBookingsQuerySchema,
} = require('./rental.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class RentalController {
  constructor(rentalService = null) {
    this.rentalService = rentalService || new RentalService();

    this.createOffering = this.createOffering.bind(this);
    this.getOffering = this.getOffering.bind(this);
    this.registerAsset = this.registerAsset.bind(this);
    this.getAvailability = this.getAvailability.bind(this);
    this.createBooking = this.createBooking.bind(this);
    this.listBookings = this.listBookings.bind(this);
    this.recordInspection = this.recordInspection.bind(this);
    this.settleDeposit = this.settleDeposit.bind(this);
  }

  /**
   * POST /api/v1/rentals/offerings (API-RNT-01)
   * Create or extend listing with a rental offering
   */
  async createOffering(req, res, next) {
    try {
      const parsed = createRentalOfferingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const offering = await this.rentalService.createRentalOffering(parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(201).json(formatSuccessResponse(offering, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/rentals/offerings/:id
   * Retrieve rental offering with assets
   */
  async getOffering(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid rental offering ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const offering = await this.rentalService.getRentalOffering(req.params.id);
      return res.status(200).json(formatSuccessResponse(offering, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/rentals/offerings/:id/assets (API-RNT-02)
   * Register serialized rental asset under a branch
   */
  async registerAsset(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid rental offering ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = registerRentalAssetSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const asset = await this.rentalService.registerRentalAsset(req.params.id, parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(201).json(formatSuccessResponse(asset, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/rentals/offerings/:id/availability (API-RNT-03)
   * Query asset availability and overlap conflicts for date range
   */
  async getAvailability(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid rental offering ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const queryCheck = rentalAvailabilityQuerySchema.safeParse(req.query);
      if (!queryCheck.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, queryCheck.error.issues);
      }

      const availability = await this.rentalService.getRentalAvailability(req.params.id, queryCheck.data);
      return res.status(200).json(formatSuccessResponse(availability, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/rentals/bookings (API-RNT-04)
   * Create rental booking with concurrency overlap lock & escrow deposit
   */
  async createBooking(req, res, next) {
    try {
      const parsed = createRentalBookingSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const booking = await this.rentalService.createRentalBooking(parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(201).json(formatSuccessResponse(booking, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/rentals/bookings
   * List rental bookings with filters
   */
  async listBookings(req, res, next) {
    try {
      const parsed = listRentalBookingsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.rentalService.listRentalBookings(parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        branchId: req.user?.branchId,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/rentals/bookings/:id/inspections (API-RNT-05)
   * Record pre-handover (CHECK_OUT) or post-return (CHECK_IN) condition inspection
   */
  async recordInspection(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid booking ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = recordRentalInspectionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const inspection = await this.rentalService.recordRentalInspection(req.params.id, parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(201).json(formatSuccessResponse(inspection, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/rentals/deposits/:id/settle (API-RNT-06)
   * Settle security deposit held in escrow post-return (enforces deducted + refunded <= held)
   */
  async settleDeposit(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid deposit ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = settleRentalDepositSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const settled = await this.rentalService.settleRentalDeposit(req.params.id, parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(settled, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = RentalController;

