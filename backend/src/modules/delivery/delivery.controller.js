// =========================================================================
// WYNKIE — Delivery Express Controller (MOD-08)
// Handles delivery task lifecycle, rider assignment, OTP verification,
// public tracking, carrier webhooks, fee rules, and quote calculation
// =========================================================================

const DeliveryService = require('../../services/DeliveryService');
const SmartDispatchService = require('../../services/SmartDispatchService');
const PartnerEarningsRepository = require('../../repositories/PartnerEarningsRepository');
const DeliverySafetyRepository = require('../../repositories/DeliverySafetyRepository');
const {
  uuidSchema,
  dispatchDeliveryTaskSchema,
  updateTaskStatusSchema,
  verifyOtpSchema,
  updateAvailabilitySchema,
  updateLocationSchema,
  podVerifySchema,
  assignRiderSchema,
  completeTaskSchema,
  createFeeRuleSchema,
  deliveryQuoteSchema,
  previewBatchesSchema,
  confirmBatchSchema,
  cancelBatchSchema,
  requestPayoutSchema,
} = require('./delivery.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class DeliveryController {
  constructor(deliveryService = null, smartDispatchService = null, partnerEarningsRepo = null, deliverySafetyRepo = null) {
    this.deliveryService = deliveryService || new DeliveryService();
    this.smartDispatchService = smartDispatchService || new SmartDispatchService();
    this.partnerEarningsRepo = partnerEarningsRepo || new PartnerEarningsRepository();
    this.deliverySafetyRepo = deliverySafetyRepo || new DeliverySafetyRepository();

    this.dispatchTask = this.dispatchTask.bind(this);
    this.listTasks = this.listTasks.bind(this);
    this.getTask = this.getTask.bind(this);
    this.assignRider = this.assignRider.bind(this);
    this.updateTaskStatus = this.updateTaskStatus.bind(this);
    this.verifyOtp = this.verifyOtp.bind(this);
    this.generatePodQr = this.generatePodQr.bind(this);
    this.verifyTaskPodPayment = this.verifyTaskPodPayment.bind(this);
    this.completeTaskDelivery = this.completeTaskDelivery.bind(this);
    this.updateRiderAvailability = this.updateRiderAvailability.bind(this);
    this.getRiderAvailability = this.getRiderAvailability.bind(this);
    this.updateRiderLocation = this.updateRiderLocation.bind(this);
    this.getTaskRoute = this.getTaskRoute.bind(this);
    this.getPublicTracking = this.getPublicTracking.bind(this);
    this.handleCarrierWebhook = this.handleCarrierWebhook.bind(this);
    this.listFeeRules = this.listFeeRules.bind(this);
    this.createFeeRule = this.createFeeRule.bind(this);
    this.getDeliveryQuote = this.getDeliveryQuote.bind(this);
    this.previewSmartBatches = this.previewSmartBatches.bind(this);
    this.confirmSmartBatch = this.confirmSmartBatch.bind(this);
    this.getSmartBatch = this.getSmartBatch.bind(this);
    this.cancelSmartBatch = this.cancelSmartBatch.bind(this);
    this.getPartnerActiveBatch = this.getPartnerActiveBatch.bind(this);
    this.getPartnerEarnings = this.getPartnerEarnings.bind(this);
    this.requestPartnerPayout = this.requestPartnerPayout.bind(this);
    this.submitRating = this.submitRating.bind(this);
    this.getPartnerRatings = this.getPartnerRatings.bind(this);
    this.createSupportTicket = this.createSupportTicket.bind(this);
    this.getSupportTicket = this.getSupportTicket.bind(this);
    this.addSupportMessage = this.addSupportMessage.bind(this);
    this.updateSupportStatus = this.updateSupportStatus.bind(this);
    this.triggerSos = this.triggerSos.bind(this);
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
      roles.includes('DELIVERY_PARTNER') ||
      roles.includes('DELIVERY_AGENT') ||
      roles.includes('RIDER') ||
      ['DELIVERY_PARTNER', 'DELIVERY_AGENT', 'RIDER'].includes(userRole)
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

  _assertSelfRiderAvailabilityAccess(req) {
    const actorUserId = req.auth?.userId || req.user?.id || null;
    if (!actorUserId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (!this._isRiderActor(req)) {
      throw new AppError('Forbidden: delivery partner role required for availability operations', 403, ErrorCodes.FORBIDDEN);
    }
    const requestedBodyId = req.body?.riderId;
    const requestedQueryId = req.query?.riderId;
    if (requestedBodyId !== undefined && requestedBodyId !== null) {
      throw new AppError('Forbidden: client-supplied riderId is not allowed on partner availability updates', 403, ErrorCodes.FORBIDDEN);
    }
    if (requestedQueryId !== undefined && requestedQueryId !== null && String(requestedQueryId) !== String(actorUserId)) {
      throw new AppError('Forbidden: cannot access another partner availability', 403, ErrorCodes.FORBIDDEN);
    }
    return actorUserId;
  }

  _assertAssignedPartnerActor(req) {
    const userId = req.auth?.userId || req.user?.id || null;
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (this._isPlatformDispatcher(req) || req.vendorScopeId || req.vendorScope?.vendorId) {
      throw new AppError(
        'Forbidden: Vendors and dispatchers cannot perform partner OTP, POD, or delivery completion',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    if (!this._isRiderActor(req)) {
      throw new AppError(
        'Forbidden: assigned delivery partner role required',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    return userId;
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

      const partnerUserId = this._assertAssignedPartnerActor(req);
      const result = await this.deliveryService.generateTaskPodQr({
        taskId: req.params.id,
        user: { ...(req.user || {}), id: partnerUserId, role: 'DELIVERY_PARTNER' },
        vendorId: null,
        riderId: partnerUserId,
        forceRefresh: req.body?.forceRefresh === true,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/tasks/:id/pod-verify
   * Server-authoritative check of Cashfree POD QR payment status (assigned partner only).
   */
  async verifyTaskPodPayment(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = podVerifySchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const partnerUserId = this._assertAssignedPartnerActor(req);
      const result = await this.deliveryService.verifyTaskPodPayment({
        taskId: req.params.id,
        qrCodeId: parsed.data.qrCodeId || null,
        user: { ...(req.user || {}), id: partnerUserId, role: 'DELIVERY_PARTNER' },
        vendorId: null,
        riderId: partnerUserId,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/tasks/:id/complete
   * Authoritative delivery completion endpoint requiring OTP + payment verification (assigned partner only).
   */
  async completeTaskDelivery(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const bodyParsed = completeTaskSchema.safeParse(req.body || {});
      if (!bodyParsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, bodyParsed.error.issues);
      }

      if (
        req.query &&
        ('allowVerifiedDelivered' in req.query ||
          '_internalVerifiedTransition' in req.query ||
          'isOtpVerified' in req.query)
      ) {
        throw new AppError('Forbidden internal override parameter', 403, ErrorCodes.FORBIDDEN);
      }

      const partnerUserId = this._assertAssignedPartnerActor(req);
      const result = await this.deliveryService.completeTaskDelivery({
        taskId: req.params.id,
        user: { ...(req.user || {}), id: partnerUserId, role: 'DELIVERY_PARTNER' },
        vendorId: null,
        riderId: partnerUserId,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/rider/availability
   * Update authenticated delivery partner's own online/offline availability
   */
  async updateRiderAvailability(req, res, next) {
    try {
      const riderId = this._assertSelfRiderAvailabilityAccess(req);
      const parsed = updateAvailabilitySchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.deliveryService.updateRiderAvailability({
        riderId,
        isOnline: parsed.data.isOnline,
        latitude: parsed.data.latitude ?? null,
        longitude: parsed.data.longitude ?? null,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/delivery/rider/availability
   * Query authenticated delivery partner's own online/offline availability
   */
  async getRiderAvailability(req, res, next) {
    try {
      const riderId = this._assertSelfRiderAvailabilityAccess(req);
      const result = await this.deliveryService.getRiderAvailability({ riderId });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/delivery/rider/location
   * Record authenticated delivery partner's own live foreground GPS ping.
   */
  async updateRiderLocation(req, res, next) {
    try {
      const riderId = this._assertSelfRiderAvailabilityAccess(req);
      const parsed = updateLocationSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.deliveryService.updateRiderLocation({
        riderId,
        latitude: parsed.data.latitude,
        longitude: parsed.data.longitude,
        accuracyMeters: parsed.data.accuracyMeters ?? null,
        heading: parsed.data.heading ?? null,
        speedKmh: parsed.data.speedKmh ?? null,
        capturedAt: parsed.data.capturedAt ?? null,
        user: req.user,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/delivery/tasks/:id/route
   * Operational OSRM route & ETA for assigned partner or authorized dispatcher.
   */
  async getTaskRoute(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery task ID', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const actor = this._resolveActorContext(req);
      const route = await this.deliveryService.getTaskRoute({
        taskId: req.params.id,
        user: { ...(req.user || {}), id: actor.userId, role: actor.isRider ? 'DELIVERY_PARTNER' : req.user?.role },
        vendorId: actor.vendorId,
        riderId: actor.isRider ? actor.riderId : null,
      });
      return res.status(200).json(formatSuccessResponse(route, req.id));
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

  _assertAssignedPartnerActor(req) {
    const userId = req.auth?.userId || req.user?.id || null;
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (this._isPlatformDispatcher(req) || req.vendorScopeId || req.vendorScope?.vendorId) {
      throw new AppError(
        'Forbidden: Vendors and dispatchers cannot perform partner OTP, POD, or delivery completion',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    if (!this._isRiderActor(req)) {
      throw new AppError(
        'Forbidden: assigned delivery partner role required',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
    return userId;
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

      if (
        req.query &&
        ('allowVerifiedDelivered' in req.query ||
          '_internalVerifiedTransition' in req.query ||
          'isOtpVerified' in req.query)
      ) {
        throw new AppError('Forbidden internal override parameter', 403, ErrorCodes.FORBIDDEN);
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

      const partnerUserId = this._assertAssignedPartnerActor(req);
      const result = await this.deliveryService.verifyDeliveryOtp({
        taskId: req.params.id,
        otp: parsed.data.otp,
        verifiedByUserId: partnerUserId,
        user: { ...(req.user || {}), id: partnerUserId, role: 'DELIVERY_PARTNER' },
        vendorId: null,
        riderId: partnerUserId,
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

  _buildDispatchActorContext(req) {
    const roles = Array.isArray(req.auth?.roles) ? req.auth.roles : [];
    const activeRole = req.auth?.isCoreAdmin || roles.includes('CORE_ADMIN')
      ? 'CORE_ADMIN'
      : req.auth?.isRegionalAdmin || roles.includes('REGIONAL_ADMIN')
        ? 'REGIONAL_ADMIN'
        : req.auth?.isDistrictAdmin || roles.includes('DISTRICT_ADMIN')
          ? 'DISTRICT_ADMIN'
          : (req.auth?.activeRole || req.user?.role || '');
    return {
      userId: req.auth?.userId || req.user?.id || null,
      activeRole,
      roles,
      isCoreAdmin: Boolean(req.auth?.isCoreAdmin || roles.includes('CORE_ADMIN')),
      isRegionalAdmin: Boolean(req.auth?.isRegionalAdmin || roles.includes('REGIONAL_ADMIN')),
      isDistrictAdmin: Boolean(req.auth?.isDistrictAdmin || roles.includes('DISTRICT_ADMIN')),
      districtId: req.auth?.districtId || req.employeeWorkspace?.districtId || null,
      regionId: req.auth?.regionId || req.employeeWorkspace?.regionId || null,
      vendorId: req.vendorScopeId || req.vendorScope?.vendorId || null,
    };
  }

  async previewSmartBatches(req, res, next) {
    try {
      const parsed = previewBatchesSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const actorContext = this._buildDispatchActorContext(req);
      const result = await this.smartDispatchService.previewSmartBatches({
        actorContext,
        branchId: parsed.data.branchId || null,
        districtId: parsed.data.districtId || null,
      });
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async confirmSmartBatch(req, res, next) {
    try {
      const parsed = confirmBatchSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const actorContext = this._buildDispatchActorContext(req);
      const result = await this.smartDispatchService.confirmBatch({
        actorContext,
        idempotencyKey: parsed.data.idempotencyKey,
        partnerId: parsed.data.partnerId,
        plan: parsed.data.plan,
      });
      return res.status(result.idempotentReplay ? 200 : 201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getSmartBatch(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery batch ID', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const actorContext = this._buildDispatchActorContext(req);
      const batch = await this.smartDispatchService.getBatchById({
        actorContext,
        batchId: req.params.id,
      });
      return res.status(200).json(formatSuccessResponse(batch, req.id));
    } catch (err) {
      next(err);
    }
  }

  async cancelSmartBatch(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid delivery batch ID', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const parsed = cancelBatchSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const actorContext = this._buildDispatchActorContext(req);
      const cancelled = await this.smartDispatchService.cancelBatch({
        actorContext,
        batchId: req.params.id,
        reason: parsed.data.reason,
      });
      return res.status(200).json(formatSuccessResponse(cancelled, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getPartnerActiveBatch(req, res, next) {
    try {
      const partnerId = req.auth?.userId || req.user?.id || null;
      const batch = await this.smartDispatchService.getActiveBatchForPartner({ partnerId });
      return res.status(200).json(formatSuccessResponse({ batch }, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getPartnerEarnings(req, res, next) {
    try {
      const partnerId = req.auth?.userId || req.user?.id || null;
      const summary = await this.partnerEarningsRepo.getPartnerEarningsSummary({
        partnerId,
        limit: req.query?.limit,
        offset: req.query?.offset,
      });
      return res.status(200).json(formatSuccessResponse(summary, req.id));
    } catch (err) {
      next(err);
    }
  }

  async requestPartnerPayout(req, res, next) {
    try {
      const partnerId = req.auth?.userId || req.user?.id || null;
      const parsed = requestPayoutSchema.safeParse(req.body || {});
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.partnerEarningsRepo.requestPayout({
        partnerId,
        amount: parsed.data.amount,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return res.status(result.idempotentReplay ? 200 : 201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async submitRating(req, res, next) {
    try {
      const raterUserId = req.auth?.userId || req.user?.id || null;
      const rating = await this.deliverySafetyRepo.submitRating({
        raterUserId,
        deliveryTaskId: req.body?.deliveryTaskId,
        ratingDirection: req.body?.ratingDirection,
        score: req.body?.score,
        categories: req.body?.categories || null,
        feedback: req.body?.feedback || null,
        vendorId: req.vendorScopeId || req.vendorScope?.vendorId || null,
      });
      return res.status(201).json(formatSuccessResponse(rating, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getPartnerRatings(req, res, next) {
    try {
      const agg = await this.deliverySafetyRepo.getPartnerRatingAggregate({ partnerId: req.params.partnerId });
      return res.status(200).json(formatSuccessResponse(agg, req.id));
    } catch (err) {
      next(err);
    }
  }

  async createSupportTicket(req, res, next) {
    try {
      const actor = this._buildDispatchActorContext(req);
      const role = this._isRiderActor(req) ? 'DELIVERY_PARTNER' : actor.vendorId ? 'VENDOR' : 'CUSTOMER';
      const ticket = await this.deliverySafetyRepo.createTicket({
        reporterUserId: actor.userId,
        reporterRole: role,
        vendorId: actor.vendorId,
        deliveryTaskId: req.body?.deliveryTaskId || null,
        batchId: req.body?.batchId || null,
        category: req.body?.category || 'OTHER',
        priority: req.body?.priority || 'MEDIUM',
        subject: req.body?.subject,
        description: req.body?.description,
        attachmentMediaIds: req.body?.attachmentMediaIds || [],
      });
      return res.status(201).json(formatSuccessResponse(ticket, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getSupportTicket(req, res, next) {
    try {
      const actorContext = this._buildDispatchActorContext(req);
      const ticket = await this.deliverySafetyRepo.getTicket({ actorContext, ticketId: req.params.ticketId });
      return res.status(200).json(formatSuccessResponse(ticket, req.id));
    } catch (err) {
      next(err);
    }
  }

  async addSupportMessage(req, res, next) {
    try {
      const actorContext = this._buildDispatchActorContext(req);
      const msg = await this.deliverySafetyRepo.addTicketMessage({
        actorContext,
        ticketId: req.params.ticketId,
        body: req.body?.body,
        isInternalNote: req.body?.isInternalNote === true,
        attachmentMediaId: req.body?.attachmentMediaId || null,
      });
      return res.status(201).json(formatSuccessResponse(msg, req.id));
    } catch (err) {
      next(err);
    }
  }

  async updateSupportStatus(req, res, next) {
    try {
      const actorContext = this._buildDispatchActorContext(req);
      const updated = await this.deliverySafetyRepo.updateTicketStatus({
        actorContext,
        ticketId: req.params.ticketId,
        status: req.body?.status,
        assignedToUserId: req.body?.assignedToUserId || null,
        resolutionSummary: req.body?.resolutionSummary || null,
      });
      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }

  async triggerSos(req, res, next) {
    try {
      const actor = this._buildDispatchActorContext(req);
      const role = this._isRiderActor(req) ? 'DELIVERY_PARTNER' : actor.vendorId ? 'VENDOR' : 'CUSTOMER';
      const result = await this.deliverySafetyRepo.triggerSosIncident({
        reporterUserId: actor.userId,
        reporterRole: role,
        incidentType: req.body?.incidentType || 'PARTNER_SOS',
        severity: req.body?.severity || 'CRITICAL',
        deliveryTaskId: req.body?.deliveryTaskId || null,
        batchId: req.body?.batchId || null,
        latitude: req.body?.latitude ?? null,
        longitude: req.body?.longitude ?? null,
        description: req.body?.description || 'Emergency SOS triggered',
        idempotencyKey: req.body?.idempotencyKey,
      });
      return res.status(result.duplicateSuppressed ? 200 : 201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = DeliveryController;

