// =========================================================================
// WYNKIE — Invoice & Credit Note Express Controller (MOD-07)
// =========================================================================

const InvoiceService = require('../../services/InvoiceService');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class InvoiceController {
  constructor() {
    this.invoiceService = new InvoiceService();
    this.getOrderInvoice = this.getOrderInvoice.bind(this);
    this.listVendorInvoices = this.listVendorInvoices.bind(this);
    this.getCreditNote = this.getCreditNote.bind(this);
  }

  _resolveAuthorizedVendorId(req) {
    if (req.auth?.isCoreAdmin) {
      return req.vendorScopeId || req.query.vendorId || req.headers['x-vendor-id'] || null;
    }
    const scopes = Array.isArray(req.auth?.vendorScopes) ? req.auth.vendorScopes : [];
    const requested = req.vendorScopeId || req.query.vendorId || req.headers['x-vendor-id'] || null;
    if (requested) {
      const match = scopes.find((vs) => vs.vendorId === requested);
      if (!match) {
        throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
      }
      return match.vendorId;
    }
    if (scopes.length === 1) return scopes[0].vendorId;
    return null;
  }

  /**
   * API-FIN-05: Customer or Vendor retrieves tax invoice for an order
   */
  async getOrderInvoice(req, res, next) {
    try {
      const { id } = req.params;
      if (!UUID_REGEX.test(String(id || ''))) {
        throw new AppError('Invalid order ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const isCoreAdmin = Boolean(
        req.auth?.isCoreAdmin ||
        req.user?.isCoreAdmin ||
        req.auth?.roles?.includes('CORE_ADMIN')
      );
      const verifiedVendorId = this._resolveAuthorizedVendorId(req);

      const invoice = await this.invoiceService.getInvoiceByVendorOrderId(id, {
        userId: req.auth?.userId || req.user?.id,
        vendorId: verifiedVendorId,
        isCoreAdmin,
      });

      return res.status(200).json(formatSuccessResponse(invoice, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-06: Vendor browses issued tax invoices
   */
  async listVendorInvoices(req, res, next) {
    try {
      const vendorId = this._resolveAuthorizedVendorId(req);
      if (!vendorId) {
        throw new AppError('vendorId is required via query parameter or x-vendor-id header', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const startDate = req.query.startDate || null;
      const endDate = req.query.endDate || null;
      const limit = parseInt(req.query.limit || '20', 10);
      const offset = parseInt(req.query.offset || '0', 10);

      const result = await this.invoiceService.listVendorInvoices(vendorId, {
        startDate,
        endDate,
        limit,
        offset,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-07: Get Credit Note details
   */
  async getCreditNote(req, res, next) {
    try {
      const { id } = req.params;
      if (!UUID_REGEX.test(String(id || ''))) {
        throw new AppError('Invalid credit note ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }
      const isCoreAdmin = Boolean(
        req.auth?.isCoreAdmin ||
        req.user?.isCoreAdmin ||
        req.auth?.roles?.includes('CORE_ADMIN')
      );
      const verifiedVendorId = this._resolveAuthorizedVendorId(req);

      const creditNote = await this.invoiceService.getCreditNoteById(id, {
        userId: req.auth?.userId || req.user?.id,
        vendorId: verifiedVendorId,
        isCoreAdmin,
      });

      return res.status(200).json(formatSuccessResponse(creditNote, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = InvoiceController;

