// =========================================================================
// WYNKIE — POS & Advanced Store Operations Controller (Phase 4)
// =========================================================================

const PosService = require('./pos.service');
const {
  uuidSchema,
  createRegisterSchema,
  updateRegisterStatusSchema,
  openShiftSchema,
  drawerMovementSchema,
  closeShiftSchema,
  createPosSaleSchema,
  createPosReturnSchema,
  createPosExchangeSchema,
} = require('./pos.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class PosController {
  constructor(service = null) {
    this.service = service || new PosService();

    this.lookupProducts = this.lookupProducts.bind(this);
    this.createRegister = this.createRegister.bind(this);
    this.listRegisters = this.listRegisters.bind(this);
    this.updateRegisterStatus = this.updateRegisterStatus.bind(this);
    this.openShift = this.openShift.bind(this);
    this.recordDrawerMovement = this.recordDrawerMovement.bind(this);
    this.getShiftSummary = this.getShiftSummary.bind(this);
    this.closeShift = this.closeShift.bind(this);
    this.createSale = this.createSale.bind(this);
    this.findSale = this.findSale.bind(this);
    this.handleUpiWebhook = this.handleUpiWebhook.bind(this);
    this.handleRefundWebhook = this.handleRefundWebhook.bind(this);
    this.processReturn = this.processReturn.bind(this);
    this.reconcileReturnRefund = this.reconcileReturnRefund.bind(this);
    this.retryReturnRefund = this.retryReturnRefund.bind(this);
    this.processExchange = this.processExchange.bind(this);
    this.getReports = this.getReports.bind(this);
  }

  _actorContext(req) {
    return {
      vendorId: req.vendorScopeId,
      branchId: req.branchScopeId || req.body?.branchId || req.query?.branchId || null,
      userId: req.auth?.userId,
      role: req.vendorScope?.vendorRole || req.auth?.role || 'CASHIER_POS',
      isCoreAdmin: Boolean(req.auth?.isCoreAdmin),
      aal: req.auth?.aal || 'aal1',
    };
  }

  async lookupProducts(req, res, next) {
    try {
      const result = await this.service.lookupProducts({
        vendorId: req.vendorScopeId,
        branchId: req.query.branchId || req.branchScopeId,
        query: req.query.q || '',
        barcode: req.query.barcode || '',
      });
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async createRegister(req, res, next) {
    try {
      const parsed = createRegisterSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const reg = await this.service.createRegister(req.vendorScopeId, parsed.data);
      return res.status(201).json(formatSuccessResponse(reg, req.id));
    } catch (err) {
      next(err);
    }
  }

  async listRegisters(req, res, next) {
    try {
      const registers = await this.service.listRegisters(
        req.vendorScopeId,
        req.branchScopeId || req.query.branchId || null
      );
      return res.status(200).json(formatSuccessResponse({ registers }, req.id));
    } catch (err) {
      next(err);
    }
  }

  async updateRegisterStatus(req, res, next) {
    try {
      if (!uuidSchema.safeParse(req.params.registerId).success) {
        throw new AppError('Invalid registerId', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const parsed = updateRegisterStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const register = await this.service.updateRegisterStatus(
        req.vendorScopeId,
        req.params.registerId,
        parsed.data
      );
      return res.status(200).json(formatSuccessResponse(register, req.id));
    } catch (err) {
      next(err);
    }
  }

  async openShift(req, res, next) {
    try {
      const parsed = openShiftSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const shift = await this.service.openShift({
        vendorId: req.vendorScopeId,
        branchId: parsed.data.branchId,
        registerId: parsed.data.registerId,
        cashierUserId: req.auth?.userId,
        role: req.vendorScope?.vendorRole || req.auth?.role,
        openingFloat: parsed.data.openingFloat,
      });
      return res.status(201).json(formatSuccessResponse(shift, req.id));
    } catch (err) {
      next(err);
    }
  }

  async recordDrawerMovement(req, res, next) {
    try {
      if (!uuidSchema.safeParse(req.params.shiftId).success) {
        throw new AppError('Invalid shiftId', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const parsed = drawerMovementSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const movement = await this.service.recordDrawerMovement({
        vendorId: req.vendorScopeId,
        branchId: req.branchScopeId || req.body.branchId,
        shiftId: req.params.shiftId,
        ...parsed.data,
        performedByUserId: req.auth?.userId,
        actorRole: req.vendorScope?.vendorRole || req.auth?.role,
      });
      return res.status(201).json(formatSuccessResponse(movement, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getShiftSummary(req, res, next) {
    try {
      if (!uuidSchema.safeParse(req.params.shiftId).success) {
        throw new AppError('Invalid shiftId', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const summary = await this.service.getShiftSummary(
        req.params.shiftId,
        req.vendorScopeId,
        req.branchScopeId || req.query.branchId || null
      );
      return res.status(200).json(formatSuccessResponse(summary, req.id));
    } catch (err) {
      next(err);
    }
  }

  async closeShift(req, res, next) {
    try {
      if (!uuidSchema.safeParse(req.params.shiftId).success) {
        throw new AppError('Invalid shiftId', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const parsed = closeShiftSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.closeShift({
        vendorId: req.vendorScopeId,
        branchId: req.branchScopeId || req.body.branchId,
        shiftId: req.params.shiftId,
        actualCountedCash: parsed.data.actualCountedCash,
        actorUserId: req.auth?.userId,
        actorRole: req.vendorScope?.vendorRole || req.auth?.role,
        approvalNotes: parsed.data.approvalNotes,
      });
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async createSale(req, res, next) {
    try {
      const parsed = createPosSaleSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.createSale(parsed.data, this._actorContext(req));
      return res.status(result.isDuplicate ? 200 : 201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async findSale(req, res, next) {
    try {
      const { vendorId, branchId } = this._actorContext(req);
      const sale = await this.service.findSaleByNumber({ vendorId, branchId, saleNumber: req.params.saleNumber });
      return res.status(200).json(formatSuccessResponse(sale, req.id));
    } catch (err) {
      next(err);
    }
  }

  async handleUpiWebhook(req, res, next) {
    try {
      const signature = req.headers['x-webhook-signature'] || req.headers['X-Webhook-Signature'] || null;
      const timestamp = req.headers['x-webhook-timestamp'] || req.headers['X-Webhook-Timestamp'] || null;
      if (!req.rawBody || !signature || !timestamp) {
        throw new AppError('Missing Cashfree webhook signature, timestamp, or raw body', 401, ErrorCodes.UNAUTHORIZED);
      }
      const orderId = req.body?.data?.order?.order_id || req.body?.order_id || req.body?.gatewayOrderId;
      const paymentId = req.body?.data?.payment?.cf_payment_id || req.body?.payment_id || null;
      const status = String(req.body?.data?.payment?.payment_status || req.body?.status || 'SUCCESS').toUpperCase();
      const amount = req.body?.data?.payment?.payment_amount ?? req.body?.data?.order?.order_amount ?? req.body?.amount ?? null;
      const currency = req.body?.data?.payment?.payment_currency || req.body?.data?.order?.order_currency || req.body?.currency || 'INR';

      const result = await this.service.verifyPosUpiWebhook({
        gatewayOrderId: orderId,
        gatewayPaymentId: paymentId ? String(paymentId) : null,
        amount,
        currency,
        rawBody: req.rawBody,
        signature,
        timestamp,
        headers: req.headers,
        status,
      });
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async processReturn(req, res, next) {
    try {
      const parsed = createPosReturnSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.processPosReturn(parsed.data, this._actorContext(req));
      return res.status(result.isDuplicate ? 200 : 201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async handleRefundWebhook(req, res, next) {
    try {
      const signature = req.headers['x-webhook-signature'] || req.headers['X-Webhook-Signature'] || null;
      const timestamp = req.headers['x-webhook-timestamp'] || req.headers['X-Webhook-Timestamp'] || null;
      if (!req.rawBody || !signature || !timestamp) {
        throw new AppError('Missing Cashfree refund webhook signature, timestamp, or raw body', 401, ErrorCodes.UNAUTHORIZED);
      }
      const refundObj = req.body?.data?.refund || req.body?.refund || req.body || {};
      const refundId = refundObj.refund_id || req.body?.refundId;
      const cfRefundId = refundObj.cf_refund_id || req.body?.cfRefundId || null;
      const orderId = refundObj.order_id || req.body?.data?.order?.order_id || req.body?.orderId || null;
      const amount = refundObj.refund_amount ?? req.body?.amount ?? null;
      const currency = refundObj.refund_currency || req.body?.currency || 'INR';
      const status = String(refundObj.refund_status || req.body?.status || 'SUCCESS').toUpperCase();
      const failureReason = refundObj.status_description || refundObj.refund_note || req.body?.failureReason || null;

      const result = await this.service.verifyPosRefundWebhook({
        refundId,
        cfRefundId: cfRefundId ? String(cfRefundId) : null,
        orderId,
        amount,
        currency,
        status,
        failureReason,
        rawBody: req.rawBody,
        signature,
        timestamp,
        headers: req.headers,
      });
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async reconcileReturnRefund(req, res, next) {
    try {
      if (!uuidSchema.safeParse(req.params.returnId).success) {
        throw new AppError('Invalid returnId', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const result = await this.service.reconcilePosRefundStatus(req.params.returnId, this._actorContext(req));
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async retryReturnRefund(req, res, next) {
    try {
      if (!uuidSchema.safeParse(req.params.returnId).success) {
        throw new AppError('Invalid returnId', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const result = await this.service.retryPosReturnRefund(req.params.returnId, this._actorContext(req));
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async processExchange(req, res, next) {
    try {
      const parsed = createPosExchangeSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.processPosExchange(parsed.data, this._actorContext(req));
      return res.status(201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getReports(req, res, next) {
    try {
      const reports = await this.service.getOperationalReports({
        vendorId: req.vendorScopeId,
        branchId: req.branchScopeId || req.query.branchId || null,
        startDate: req.query.startDate || null,
        endDate: req.query.endDate || null,
      });
      return res.status(200).json(formatSuccessResponse(reports, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = PosController;
