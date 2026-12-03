// =========================================================================
// WYNKIE — Delivery Express Controller (MOD-08)
// Handles delivery task lifecycle, rider assignment, OTP verification,
// public tracking, carrier webhooks, fee rules, and quote calculation
// =========================================================================

const DeliveryService = require('../../services/DeliveryService');
const {
  uuidSchema,
  dispatchDeliveryTaskSchema,
  updateTaskStatusSchema,
  verifyOtpSchema,
  assignRiderSchema,
  createFeeRuleSchema,
  deliveryQuoteSchema,
} = require('./delivery.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class DeliveryController {
  constructor(deliveryService = null) {
    this.deliveryService = deliveryService || new DeliveryService();

    this.dispatchTask = this.dispatchTask.bind(this);
    this.listTasks = this.listTasks.bind(this);
    this.getTask = this.getTask.bind(this);
    this.assignRider = this.assignRider.bind(this);
    this.updateTaskStatus = this.updateTaskStatus.bind(this);
    this.verifyOtp = this.verifyOtp.bind(this);
    this.generatePodQr = this.generatePodQr.bind(this);
    this.updateRiderAvailability = this.updateRiderAvailability.bind(this);
    this.getRiderAvailability = this.getRiderAvailability.bind(this);
    this.getPublicTracking = this.getPublicTracking.bind(this);
    this.handleCarrierWebhook = this.handleCarrierWebhook.bind(this);
    this.listFeeRules = this.listFeeRules.bind(this);
    this.createFeeRule = this.createFeeRule.bind(this);
    this.getDeliveryQuote = this.getDeliveryQuote.bind(this);
  }

  _isPlatformDispatcher(req) {
    const roles = Array.isArray(req.auth?.roles) ? req.auth.roles : [];
    return Boolean(
      req.auth?.isCoreAdmin ||
      req.auth?.isDistrictAdmin ||
      roles.includes('CORE_ADMIN') ||
      roles.includes('DISTRICT_ADMIN')
    );
  }

  _isRiderActor(req) {
    const roles = Array.isArray(req.auth?.roles) ? req.auth.roles : [];
    const userRole = req.user?.role;
    return (
      roles.includes('DELIVERY_AGENT') ||
      roles.includes('RIDER') ||
      ['DELIVERY_AGENT', 'RIDER'].includes(userRole)
    );
  }

  _resolveActorContext(req) {
    const userId = req.auth?.userId || req.user?.id || null;
    const isDispatcher = this._isPlatformDispatcher(req);
    const isRider = !isDispatcher && this._isRiderActor(req);
    const riderId = isRider ? userId : null;
    const vendorId = isDispatcher || isRider
      ? null
      : (req.vendorScopeId || req.vendorScope?.vendorId || req.user?.vendorId || null);
    return { userId, isDispatcher, isRider, riderId, vendorId };
  }

  /**
   * GET /api/v1/delivery/tasks
   * List delivery tasks scoped to assigned rider or filtered by status
   */
  async listTasks(req, res, next) {
    try {
      const { status, riderId: queryRiderId, limit, offset } = req.query;
      const actor = this._resolveActorContext(req);
      const tasks = await this.deliveryService.listDeliveryTasks({
        status: status || null,
        riderId: actor.isRider ? actor.riderId : (queryRiderId || null),
        vendorId: actor.vendorId,
        user: { ...(req.user || {}), id: actor.userId, role: actor.isRider ? 'DELIVERY_AGENT' : req.user?.role },
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json(formatSuccessResponse(tasks, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/tasks/:id/pod-qr
   * Generate dynamic UPI QR for cash-free doorstep payment
   */
  async generatePodQr(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const actor = this._resolveActorContext(req);
      const result = await this.deliveryService.generateTaskPodQr({
        taskId: req.params.id,
        user: { ...(req.user || {}), id: actor.userId, role: actor.isRider ? 'DELIVERY_AGENT' : req.user?.role },
        vendorId: actor.vendorId,
        riderId: actor.riderId,
        forceRefresh: req.body?.forceRefresh === true,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/rider/availability
   * Update rider online/offline availability
   */
  async updateRiderAvailability(req, res, next) {
    try {
      const riderId = ['DELIVERY_AGENT', 'RIDER'].includes(req.user?.role) ? req.user.id : req.body?.riderId || req.user?.id;
      const { isOnline, latitude, longitude } = req.body;

      const result = await this.deliveryService.updateRiderAvailability({
        riderId,
        isOnline,
        latitude,
        longitude,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/delivery/rider/availability
   * Query rider online/offline availability
   */
  async getRiderAvailability(req, res, next) {
    try {
      const riderId = ['DELIVERY_AGENT', 'RIDER'].includes(req.user?.role) ? req.user.id : req.query?.riderId || req.user?.id;
      const result = await this.deliveryService.getRiderAvailability({ riderId });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/tasks/dispatch
   * Dispatch a delivery task for a prepared vendor order
   */
  async dispatchTask(req, res, next) {
    try {
      const parsed = dispatchDeliveryTaskSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const actor = this._resolveActorContext(req);
      const result = await this.deliveryService.dispatchDeliveryTask({
        ...parsed.data,
        user: req.user,
        vendorId: actor.vendorId,
      });

      return res.status(201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/delivery/tasks/:id
   * Get delivery task details with events and rider info
   */
  async getTask(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const actor = this._resolveActorContext(req);

      const result = await this.deliveryService.getDeliveryTaskById({
        taskId: req.params.id,
        user: req.user,
        vendorId: actor.vendorId,
        riderId: actor.riderId,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/tasks/:id/assign
   * Assign or reassign a rider to a delivery task
   */
  async assignRider(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = assignRiderSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const vendorId = req.auth?.isCoreAdmin || req.auth?.isDistrictAdmin
        ? null
        : (req.vendorScopeId || req.user?.vendorId || null);

      const result = await this.deliveryService.assignRiderToTask({
        taskId: req.params.id,
        riderId: parsed.data.riderId,
        assignedByUserId: req.auth?.userId || req.user?.id,
        vendorId,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/delivery/tasks/:id/status
   * Update delivery task status with optional GPS coordinates
   */
  async updateTaskStatus(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateTaskStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const actor = this._resolveActorContext(req);
      const result = await this.deliveryService.updateDeliveryTaskStatus({
        taskId: req.params.id,
        newStatus: parsed.data.status,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        accuracyMeters: parsed.data.accuracyMeters,
        description: parsed.data.description,
        failureReason: parsed.data.failureReason,
        exceptionDetails: parsed.data.exceptionDetails,
        changedByUserId: actor.userId,
        vendorId: actor.vendorId,
        riderId: actor.riderId,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/tasks/:id/verify-otp
   * Verify 6-digit delivery OTP to confirm physical handover
   */
  async verifyOtp(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = verifyOtpSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const actor = this._resolveActorContext(req);
      const result = await this.deliveryService.verifyDeliveryOtp({
        taskId: req.params.id,
        otp: parsed.data.otp,
        verifiedByUserId: actor.userId,
        vendorId: actor.vendorId,
        riderId: actor.riderId,
      });

      if (!result.success) {
        return res.status(400).json({
          status: 'error',
          code: ErrorCodes.VALIDATION_ERROR,
          message: result.reason || 'Invalid OTP',
          attemptsRemaining: result.attemptsRemaining,
        });
      }

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/delivery/tracking/:trackingNumber
   * Public-facing safe tracking query (no private customer address/phone exposed)
   */
  async getPublicTracking(req, res, next) {
    try {
      const trackingNumber = req.params.trackingNumber;
      if (!trackingNumber) {
        throw new AppError('Tracking number is required', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.deliveryService.getPublicTracking({ trackingNumber });
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/webhooks/:carrier
   * Ingest 3PL carrier tracking webhooks with signature verification
   */
  async handleCarrierWebhook(req, res, next) {
    try {
      const carrier = req.params.carrier;
      const rawBody = req.rawBody || JSON.stringify(req.body);

      const result = await this.deliveryService.handleCarrierWebhook({
        carrier,
        headers: req.headers,
        rawBody,
        payload: req.body,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/delivery/fee-rules
   * Query active delivery fee rules
   */
  async listFeeRules(req, res, next) {
    try {
      const { vendorId, branchId, deliveryType, activeOnly } = req.query;
      const result = await this.deliveryService.listDeliveryFeeRules({
        vendorId: vendorId || null,
        branchId: branchId || null,
        deliveryType: deliveryType || null,
        activeOnly: activeOnly !== 'false',
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/fee-rules
   * Create a delivery fee rule (Admin / Manager)
   */
  async createFeeRule(req, res, next) {
    try {
      const parsed = createFeeRuleSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.deliveryService.createDeliveryFeeRule(parsed.data, {
        createdByUserId: req.user?.id,
      });

      return res.status(201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/quote
   * Calculate real-time delivery fee quote using PostGIS distance
   */
  async getDeliveryQuote(req, res, next) {
    try {
      const parsed = deliveryQuoteSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.deliveryService.calculateDeliveryQuote(parsed.data);

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = DeliveryController;

