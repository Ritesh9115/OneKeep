// =========================================================================
// WYNKIE — Order Controller (Part 6)
// HTTP endpoints for customer orders, vendor suborders, status transitions,
// grocery item substitutions, and cancellations
// =========================================================================

const OrderService = require('./order.service');
const PaymentService = require('../payments/payment.service');
const {
  cancelOrderSchema,
  vendorStatusTransitionSchema,
  vendorRejectionSchema,
  grocerySubstitutionSchema,
} = require('./order.validation');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidUuid(id, label = 'ID') {
  if (!UUID_REGEX.test(String(id || ''))) {
    throw new AppError(`Invalid ${label} format`, 400, ErrorCodes.VALIDATION_ERROR);
  }
}

class OrderController {
  /**
   * @param {OrderService} [service]
   * @param {PaymentService} [paymentService]
   */
  constructor(service = null, paymentService = null) {
    this.service = service || new OrderService();
    this.paymentService = paymentService || new PaymentService();

    this.listCustomerOrders = this.listCustomerOrders.bind(this);
    this.getCustomerOrder = this.getCustomerOrder.bind(this);
    this.getCustomerOrderReceipt = this.getCustomerOrderReceipt.bind(this);
    this.regenerateDeliveryHandoverOtp = this.regenerateDeliveryHandoverOtp.bind(this);
    this.cancelCustomerOrder = this.cancelCustomerOrder.bind(this);

    this.listVendorOrders = this.listVendorOrders.bind(this);
    this.getVendorSuborder = this.getVendorSuborder.bind(this);
    this.acceptSuborder = this.acceptSuborder.bind(this);
    this.rejectSuborder = this.rejectSuborder.bind(this);
    this.updateSuborderStatus = this.updateSuborderStatus.bind(this);
    this.proposeSubstitution = this.proposeSubstitution.bind(this);

    this.generatePodQr = this.generatePodQr.bind(this);
    this.verifyPodPayment = this.verifyPodPayment.bind(this);
    this.invalidatePodQr = this.invalidatePodQr.bind(this);
  }

  // ==========================================
  // CUSTOMER ORDER HANDLERS
  // ==========================================

  /**
   * GET /api/v1/orders
   * Lists customer's orders.
   */
  async listCustomerOrders(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const { status, limit, offset } = req.query;
      const result = await this.service.getCustomerOrders({
        userId,
        status,
        limit,
        offset,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/orders/:id
   * Retrieves full details for a customer order.
   */
  async getCustomerOrder(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
      }

      assertValidUuid(req.params.id, 'order ID');

      const order = await this.service.getCustomerOrderById({
        userId,
        orderId: req.params.id,
      });

      return res.status(200).json({
        success: true,
        data: order,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/orders/:id/receipt
   * Retrieves itemized customer order receipt payload.
   */
  async getCustomerOrderReceipt(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
      }

      assertValidUuid(req.params.id, 'order ID');

      const receipt = await this.service.getCustomerOrderReceipt({
        userId,
        orderId: req.params.id,
      });

      return res.status(200).json({
        success: true,
        data: receipt,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/:id/delivery-tasks/:taskId/handover-otp
   * Generates/refreshes the customer's 6-digit handover OTP for an active delivery task.
   */
  async regenerateDeliveryHandoverOtp(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
      }

      assertValidUuid(req.params.id, 'order ID');
      assertValidUuid(req.params.taskId, 'delivery task ID');

      const data = await this.service.regenerateDeliveryHandoverOtp({
        userId,
        orderId: req.params.id,
        taskId: req.params.taskId,
      });

      return res.status(200).json({
        success: true,
        data,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/:id/cancel
   * Cancels customer order.
   */
  async cancelCustomerOrder(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
      }

      assertValidUuid(req.params.id, 'order ID');

      const parsed = cancelOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.service.cancelCustomerOrder({
        userId,
        orderId: req.params.id,
        reason: parsed.data.reason,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  // ==========================================
  // VENDOR SUBORDER HANDLERS
  // ==========================================

  /**
   * Resolve and validate the caller's active vendor scope (never returns an unverified vendorId or scope object).
   *
   * @private
   */
  _resolveVendorScope(req) {
    if (req.auth?.isCoreAdmin) {
      const explicitAdminVendor =
        req.params.vendorId || req.headers?.['x-vendor-id'] || req.query.vendorId || req.body?.vendorId || null;
      return {
        vendorId: explicitAdminVendor,
        isAllBranches: true,
        branchIds: [],
        isCoreAdminOverride: true,
      };
    }

    const scopes = Array.isArray(req.auth?.vendorScopes) ? req.auth.vendorScopes : [];
    const requestedVendorId =
      req.params.vendorId || req.headers?.['x-vendor-id'] || req.query.vendorId || req.body?.vendorId || null;

    if (req.vendorScope && !req.vendorScope.isCoreAdminOverride) {
      if (requestedVendorId && req.vendorScope.vendorId !== requestedVendorId) {
        throw new AppError('Unauthorized: vendorId mismatch with authorized scope', 403, ErrorCodes.FORBIDDEN);
      }
      return req.vendorScope;
    }

    if (requestedVendorId) {
      const matched = scopes.find((vs) => vs.vendorId === requestedVendorId);
      if (!matched) {
        throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
      }
      return matched;
    }

    if (scopes.length === 1) {
      return scopes[0];
    }

    if (scopes.length > 1) {
      throw new AppError(
        'Multiple vendor memberships found: explicitly specify vendorId or x-vendor-id header',
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
  }

  /**
   * Helper to extract verified vendorId string from authenticated scopes.
   *
   * @private
   */
  _resolveVendorId(req) {
    const scope = this._resolveVendorScope(req);
    return scope?.vendorId || null;
  }

  _assertSuborderBranchAccess(vendorScope, branchId) {
    if (!vendorScope || vendorScope.isCoreAdminOverride || vendorScope.isAllBranches) return;
    if (!branchId || !Array.isArray(vendorScope.branchIds) || !vendorScope.branchIds.includes(branchId)) {
      throw new AppError('Unauthorized: suborder branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN);
    }
  }

  async _assertPodAccess(req, suborderId, { allowCustomer = false, vendorRequiresSelfDelivery = false } = {}) {
    if (req.auth?.isCoreAdmin) return;
    const userId = req.auth?.userId;
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const prisma = this.service?.prisma;
    if (!prisma || typeof prisma.vendorOrder?.findUnique !== 'function') return;

    const suborder = await prisma.vendorOrder.findUnique({
      where: { id: suborderId },
      include: {
        customerOrder: { select: { userId: true } },
        deliveryTasks: { select: { assignedRiderId: true } },
      },
    });

    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    const scopes = Array.isArray(req.auth?.vendorScopes) ? req.auth.vendorScopes : [];
    const matchingVendorScope = scopes.find(
      (vs) =>
        vs.vendorId === suborder.vendorId &&
        (vs.isAllBranches || (Array.isArray(vs.branchIds) && vs.branchIds.includes(suborder.branchId)))
    );
    const isAssignedRider = (suborder.deliveryTasks || []).some((t) => t.assignedRiderId === userId);
    const isCustomerOwner = allowCustomer && suborder.customerOrder?.userId === userId;

    if (!matchingVendorScope && !isAssignedRider && !isCustomerOwner) {
      throw new AppError(
        'Unauthorized: not permitted to manage Digital POD for this suborder',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    if (
      vendorRequiresSelfDelivery &&
      matchingVendorScope &&
      !isAssignedRider &&
      (suborder.deliveryTasks || []).length > 0
    ) {
      throw new AppError(
        '3PL Delivery Boundary: Doorstep Digital POD QR for rider-dispatched orders is owned by the Delivery Partner app.',
        403,
        ErrorCodes.FORBIDDEN
      );
    }
  }

  /**
   * GET /api/v1/orders/vendor/suborders
   * Lists vendor suborders.
   */
  async listVendorOrders(req, res, next) {
    try {
      const scope = this._resolveVendorScope(req);
      const vendorId = scope.vendorId;
      if (!vendorId) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const { branchId, status, limit, offset } = req.query;
      let allowedBranchIds = null;
      if (!scope.isCoreAdminOverride && !scope.isAllBranches) {
        allowedBranchIds = Array.isArray(scope.branchIds) ? scope.branchIds : [];
        if (branchId && !allowedBranchIds.includes(branchId)) {
          throw new AppError('Unauthorized: requested branchId outside authorized scope', 403, ErrorCodes.FORBIDDEN);
        }
      }

      const result = await this.service.listVendorOrders({
        vendorId,
        branchId,
        allowedBranchIds,
        status,
        limit,
        offset,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/orders/suborders/:id
   * Retrieves single vendor suborder with privacy minimization.
   */
  async getVendorSuborder(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      const scope = this._resolveVendorScope(req);
      const vendorId = scope.vendorId;
      if (!vendorId && !scope.isCoreAdminOverride) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const suborder = await this.service.getVendorOrder({
        vendorId,
        vendorOrderId: req.params.id,
        allowedBranchIds: !scope.isCoreAdminOverride && !scope.isAllBranches ? scope.branchIds : null,
      });

      return res.status(200).json({
        success: true,
        data: suborder,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/suborders/:id/accept
   * Vendor accepts incoming suborder.
   */
  async acceptSuborder(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      const scope = this._resolveVendorScope(req);
      const vendorId = scope.vendorId;
      if (!vendorId && !scope.isCoreAdminOverride) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const result = await this.service.acceptVendorOrder({
        vendorId,
        vendorOrderId: req.params.id,
        changedByUserId: req.auth?.userId,
        allowedBranchIds: !scope.isCoreAdminOverride && !scope.isAllBranches ? scope.branchIds : null,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/suborders/:id/reject
   * Vendor rejects incoming suborder with automatic refund.
   */
  async rejectSuborder(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      const scope = this._resolveVendorScope(req);
      const vendorId = scope.vendorId;
      if (!vendorId && !scope.isCoreAdminOverride) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const parsed = vendorRejectionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.service.rejectVendorOrder({
        vendorId,
        vendorOrderId: req.params.id,
        reason: parsed.data.reason,
        changedByUserId: req.auth?.userId,
        allowedBranchIds: !scope.isCoreAdminOverride && !scope.isAllBranches ? scope.branchIds : null,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/suborders/:id/status
   * Updates fulfillment status (PREPARING, READY_FOR_PICKUP, IN_TRANSIT, DELIVERED).
   */
  async updateSuborderStatus(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      const scope = this._resolveVendorScope(req);
      const vendorId = scope.vendorId;
      if (!vendorId && !scope.isCoreAdminOverride) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const parsed = vendorStatusTransitionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.service.updateFulfillmentStatus({
        vendorId,
        vendorOrderId: req.params.id,
        newStatus: parsed.data.newStatus,
        reason: parsed.data.reason,
        changedByUserId: req.auth?.userId,
        metadata: parsed.data.metadata,
        allowedBranchIds: !scope.isCoreAdminOverride && !scope.isAllBranches ? scope.branchIds : null,
        isCoreAdminOverride: Boolean(scope.isCoreAdminOverride || req.auth?.isCoreAdmin),
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/suborders/:id/substitute
   * Proposes a grocery / variable-weight item substitution.
   */
  async proposeSubstitution(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      const scope = this._resolveVendorScope(req);
      const vendorId = scope.vendorId;
      if (!vendorId && !scope.isCoreAdminOverride) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const parsed = grocerySubstitutionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.service.proposeGrocerySubstitution({
        vendorId,
        vendorOrderId: req.params.id,
        orderItemId: parsed.data.orderItemId,
        proposedVariantId: parsed.data.proposedVariantId,
        reason: parsed.data.reason,
        changedByUserId: req.auth?.userId,
        allowedBranchIds: !scope.isCoreAdminOverride && !scope.isAllBranches ? scope.branchIds : null,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  // ==========================================
  // DIGITAL POD DOORSTEP QR HANDLERS
  // ==========================================

  /**
   * POST /api/v1/orders/suborders/:id/pod-qr
   * Generates a unique, fixed-amount, single-use dynamic UPI QR code
   * for the vendor suborder at the customer doorstep.
   */
  async generatePodQr(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      await this._assertPodAccess(req, req.params.id, { allowCustomer: false, vendorRequiresSelfDelivery: true });
      const { forceRefresh } = req.body || {};
      const result = await this.paymentService.generatePodQrForSuborder({
        suborderId: req.params.id,
        userId: req.auth?.userId,
        forceRefresh: Boolean(forceRefresh),
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/suborders/:id/verify-pod-payment
   * Verifies doorstep QR payment status with payment provider.
   * Never accepts client-supplied confirmation assertions.
   */
  async verifyPodPayment(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      await this._assertPodAccess(req, req.params.id, { allowCustomer: true, vendorRequiresSelfDelivery: true });
      const { qrCodeId } = req.body || {};
      const result = await this.paymentService.verifyPodPayment({
        suborderId: req.params.id,
        qrCodeId,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/orders/suborders/:id/invalidate-pod-qr
   * Safely invalidates/closes an active QR code.
   */
  async invalidatePodQr(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      await this._assertPodAccess(req, req.params.id, { allowCustomer: false });
      const { reason } = req.body || {};
      const result = await this.paymentService.invalidatePodQrForSuborder({
        suborderId: req.params.id,
        reason,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = OrderController;

