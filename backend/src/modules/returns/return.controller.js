// =========================================================================
// WYNKIE — Return Request Express Controller (MOD-07)
// =========================================================================

const ReturnService = require('../../services/ReturnService');
const RefundService = require('../../services/RefundService');
const InvoiceService = require('../../services/InvoiceService');
const FulfilmentRepository = require('../../repositories/FulfilmentRepository');
const LedgerRepository = require('../../repositories/LedgerRepository');
const OrderRepository = require('../../repositories/OrderRepository');
const { submitReturnSchema, adjudicateReturnSchema } = require('./return.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class ReturnController {
  constructor() {
    const fulfilmentRepo = new FulfilmentRepository();
    const ledgerRepo = new LedgerRepository();
    const orderRepo = new OrderRepository();
    const refundService = new RefundService({ fulfilmentRepo, ledgerRepo, orderRepo });
    const invoiceService = new InvoiceService();

    this.returnService = new ReturnService({ refundService, invoiceService });

    this.submitReturn = this.submitReturn.bind(this);
    this.listUserReturns = this.listUserReturns.bind(this);
    this.listVendorReturns = this.listVendorReturns.bind(this);
    this.adjudicateReturn = this.adjudicateReturn.bind(this);
  }

  /**
   * API-FIN-01: Customer submits return request
   */
  async submitReturn(req, res, next) {
    try {
      const parsed = submitReturnSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.returnService.submitReturnRequest({
        userId: req.user.id,
        vendorOrderId: parsed.data.vendorOrderId,
        customerReason: parsed.data.customerReason,
        items: parsed.data.items,
      });

      return res.status(201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-02: Customer lists own returns
   */
  async listUserReturns(req, res, next) {
    try {
      const status = req.query.status || null;
      const limit = parseInt(req.query.limit || '20', 10);
      const offset = parseInt(req.query.offset || '0', 10);

      const result = await this.returnService.listUserReturns({
        userId: req.user.id,
        status,
        limit,
        offset,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-03: Vendor lists return requests
   */
  async listVendorReturns(req, res, next) {
    try {
      const vendorId = req.query.vendorId || req.headers['x-vendor-id'];
      if (!vendorId) {
        throw new AppError('vendorId is required via query parameter or x-vendor-id header', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const status = req.query.status || null;
      const limit = parseInt(req.query.limit || '20', 10);
      const offset = parseInt(req.query.offset || '0', 10);

      const result = await this.returnService.listVendorReturns({
        vendorId,
        status,
        limit,
        offset,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-04: Vendor adjudicates return request (ACCEPT or REJECT)
   */
  async adjudicateReturn(req, res, next) {
    try {
      const { id } = req.params;
      const parsed = adjudicateReturnSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const vendorId = req.body.vendorId || req.headers['x-vendor-id'];
      if (!vendorId) {
        throw new AppError('vendorId is required via request body or x-vendor-id header', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const result = await this.returnService.adjudicateReturn({
        vendorId,
        returnRequestId: id,
        decision: parsed.data.decision,
        vendorResponse: parsed.data.vendorResponse,
        changedByUserId: req.user?.id,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ReturnController;

