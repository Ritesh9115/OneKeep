// =========================================================================
// WYNKIE — Finance, Payouts & Settlements Controller (MOD-07)
// =========================================================================

const PayoutAccountService = require('../../services/PayoutAccountService');
const SettlementService = require('../../services/SettlementService');
const ReconciliationService = require('../../services/ReconciliationService');
const LedgerRepository = require('../../repositories/LedgerRepository');
const CashfreeAdapter = require('../../infrastructure/payments/cashfree.adapter');
const { registerPayoutAccountSchema, calculateSettlementSchema } = require('./finance.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class FinanceController {
  constructor() {
    const ledgerRepo = new LedgerRepository();
    const cashfreeAdapter = new CashfreeAdapter();

    this.payoutAccountService = new PayoutAccountService({ cashfreeAdapter });
    this.settlementService = new SettlementService({ ledgerRepo, cashfreeAdapter });
    this.reconciliationService = new ReconciliationService({ ledgerRepo });

    this.registerPayoutAccount = this.registerPayoutAccount.bind(this);
    this.listPayoutAccounts = this.listPayoutAccounts.bind(this);
    this.setPrimaryPayoutAccount = this.setPrimaryPayoutAccount.bind(this);
    this.calculateSettlements = this.calculateSettlements.bind(this);
    this.listSettlementBatches = this.listSettlementBatches.bind(this);
    this.getSettlementBatch = this.getSettlementBatch.bind(this);
    this.executePayout = this.executePayout.bind(this);
    this.listPayoutRequests = this.listPayoutRequests.bind(this);
    this.getLedgerStatement = this.getLedgerStatement.bind(this);
    this.getReconciliationReport = this.getReconciliationReport.bind(this);
  }

  /**
   * API-FIN-08: Register vendor payout account
   */
  async registerPayoutAccount(req, res, next) {
    try {
      const parsed = registerPayoutAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const account = await this.payoutAccountService.registerPayoutAccount(parsed.data);
      return res.status(201).json(formatSuccessResponse(account, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-09: List vendor payout accounts (masked)
   */
  async listPayoutAccounts(req, res, next) {
    try {
      const vendorId = req.query.vendorId || req.headers['x-vendor-id'];
      if (!vendorId) {
        throw new AppError('vendorId is required via query parameter or x-vendor-id header', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const accounts = await this.payoutAccountService.listPayoutAccounts(vendorId);
      return res.status(200).json(formatSuccessResponse(accounts, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * Set primary payout account for vendor
   */
  async setPrimaryPayoutAccount(req, res, next) {
    try {
      const { id } = req.params;
      const vendorId = req.body.vendorId || req.headers['x-vendor-id'];
      if (!vendorId) {
        throw new AppError('vendorId is required via body or x-vendor-id header', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const updated = await this.payoutAccountService.setPrimaryPayoutAccount(vendorId, id);
      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-10: Trigger settlement batch calculation
   */
  async calculateSettlements(req, res, next) {
    try {
      const parsed = calculateSettlementSchema.safeParse(req.body);
      const customEndDate = parsed.success ? parsed.data.customEndDate : null;

      const result = await this.settlementService.calculateSettlementBatch({ customEndDate });
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-11: List settlement batches
   */
  async listSettlementBatches(req, res, next) {
    try {
      const limit = parseInt(req.query.limit || '20', 10);
      const offset = parseInt(req.query.offset || '0', 10);

      const result = await this.settlementService.listSettlementBatches({ limit, offset });
      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * Get settlement batch by ID
   */
  async getSettlementBatch(req, res, next) {
    try {
      const { id } = req.params;
      const batch = await this.settlementService.getSettlementBatchById(id);
      return res.status(200).json(formatSuccessResponse(batch, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-12: Execute payout request to vendor bank account
   */
  async executePayout(req, res, next) {
    try {
      const { id } = req.params;
      const result = await this.settlementService.executePayoutRequest({
        payoutRequestId: id,
        adminUserId: req.user?.id,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * List payout requests
   */
  async listPayoutRequests(req, res, next) {
    try {
      const vendorId = req.query.vendorId || req.headers['x-vendor-id'] || null;
      const status = req.query.status || null;
      const limit = parseInt(req.query.limit || '20', 10);
      const offset = parseInt(req.query.offset || '0', 10);

      const result = await this.settlementService.listPayoutRequests({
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
   * API-FIN-14: Get vendor financial ledger statement
   */
  async getLedgerStatement(req, res, next) {
    try {
      const vendorId = req.query.vendorId || req.headers['x-vendor-id'];
      if (!vendorId) {
        throw new AppError('vendorId is required via query parameter or x-vendor-id header', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const startDate = req.query.startDate || null;
      const endDate = req.query.endDate || null;
      const limit = parseInt(req.query.limit || '50', 10);
      const offset = parseInt(req.query.offset || '0', 10);

      const statement = await this.reconciliationService.getVendorFinancialStatement(vendorId, {
        startDate,
        endDate,
        limit,
        offset,
      });

      return res.status(200).json(formatSuccessResponse(statement, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * Platform financial reconciliation audit report
   */
  async getReconciliationReport(req, res, next) {
    try {
      const report = await this.reconciliationService.runPlatformReconciliation();
      return res.status(200).json(formatSuccessResponse(report, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = FinanceController;

