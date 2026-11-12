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
   * Helper to extract vendorId from request params, query, or auth scopes.
   * 
   * @private
   */
  _resolveVendorId(req) {
    const fromParam = req.params.vendorId || req.query.vendorId;
    if (fromParam) return fromParam;
    const vendorScopes = req.auth?.vendorScopes || [];
    if (vendorScopes.length > 0) return vendorScopes[0];
    return null;
  }

  /**
   * GET /api/v1/orders/vendor/suborders
   * Lists vendor suborders.
   */
  async listVendorOrders(req, res, next) {
    try {
      const vendorId = this._resolveVendorId(req);
      if (!vendorId) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const { branchId, status, limit, offset } = req.query;
      const result = await this.service.listVendorOrders({
        vendorId,
        branchId,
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
      const vendorId = this._resolveVendorId(req);
      if (!vendorId) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const suborder = await this.service.getVendorOrder({
        vendorId,
        vendorOrderId: req.params.id,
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
      const vendorId = this._resolveVendorId(req);
      if (!vendorId) {
        throw new AppError('Vendor context required', 403, ErrorCodes.FORBIDDEN);
      }

      const result = await this.service.acceptVendorOrder({
        vendorId,
        vendorOrderId: req.params.id,
        changedByUserId: req.auth?.userId,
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
      const vendorId = this._resolveVendorId(req);
      if (!vendorId) {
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
      const vendorId = this._resolveVendorId(req);
      if (!vendorId) {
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
      const vendorId = this._resolveVendorId(req);
      if (!vendorId) {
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
   * Never accepts screenshots or delivery-agent assertions.
   */
  async verifyPodPayment(req, res, next) {
    try {
      assertValidUuid(req.params.id, 'suborder ID');
      const { qrCodeId, mockProviderConfirmation } = req.body || {};
      const result = await this.paymentService.verifyPodPayment({
        suborderId: req.params.id,
        qrCodeId,
        mockProviderConfirmation,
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

