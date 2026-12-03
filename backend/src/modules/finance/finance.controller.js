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
  constructor({ settlementService = null, reconciliationService = null } = {}) {
    const ledgerRepo = new LedgerRepository();
    const cashfreeAdapter = new CashfreeAdapter();

    this.payoutAccountService = new PayoutAccountService({ cashfreeAdapter });
    this.settlementService = settlementService || new SettlementService({ ledgerRepo, cashfreeAdapter });
    this.reconciliationService = reconciliationService || new ReconciliationService({ ledgerRepo });

    this.registerPayoutAccount = this.registerPayoutAccount.bind(this);
    this.listPayoutAccounts = this.listPayoutAccounts.bind(this);
    this.setPrimaryPayoutAccount = this.setPrimaryPayoutAccount.bind(this);
    this.calculateSettlements = this.calculateSettlements.bind(this);
    this.listSettlementBatches = this.listSettlementBatches.bind(this);
    this.getSettlementBatch = this.getSettlementBatch.bind(this);
    this.executePayout = this.executePayout.bind(this);
    this.listPayoutRequests = this.listPayoutRequests.bind(this);
    this.getLedgerStatement = this.getLedgerStatement.bind(this);
    this.getVendorSummary = this.getVendorSummary.bind(this);
    this.getReconciliationReport = this.getReconciliationReport.bind(this);
  }

  _resolveVerifiedVendorId(req, explicitOverride = null) {
    if (req.auth?.isCoreAdmin) {
      return explicitOverride || req.vendorScopeId || req.query.vendorId || req.body?.vendorId || req.headers['x-vendor-id'] || null;
    }
    if (!req.auth?.userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    const scopes = Array.isArray(req.auth.vendorScopes) ? req.auth.vendorScopes : [];
    const candidate = req.vendorScopeId || explicitOverride || req.query.vendorId || req.body?.vendorId || req.headers['x-vendor-id'] || null;
    if (candidate) {
      const matched = scopes.find((vs) => vs.vendorId === candidate);
      if (!matched) {
        throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
      }
      return matched.vendorId;
    }
    if (scopes.length === 1) {
      return scopes[0].vendorId;
    }
    throw new AppError('Verified vendorId context is required', 400, ErrorCodes.VALIDATION_ERROR);
  }

  _assertCoreAdminMfa(req) {
    if (!req.auth?.isCoreAdmin) {
      throw new AppError('Access denied: requires CORE_ADMIN role', 403, ErrorCodes.FORBIDDEN);
    }
    if (req.auth?.aal !== 'aal2') {
      throw new AppError('Privileged operation requires multi-factor authentication (AAL2 assurance)', 403, ErrorCodes.MFA_REQUIRED);
    }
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

      const verifiedVendorId = this._resolveVerifiedVendorId(req, parsed.data.vendorId);
      if (!req.auth?.isCoreAdmin && parsed.data.vendorId !== verifiedVendorId) {
        throw new AppError('Unauthorized: cannot register payout account for another vendor', 403, ErrorCodes.FORBIDDEN);
      }

      const account = await this.payoutAccountService.registerPayoutAccount({
        ...parsed.data,
        vendorId: verifiedVendorId,
      });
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
      const vendorId = this._resolveVerifiedVendorId(req);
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
      const vendorId = this._resolveVerifiedVendorId(req);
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
   * API-FIN-10: Trigger settlement batch calculation (CORE_ADMIN + MFA)
   */
  async calculateSettlements(req, res, next) {
    try {
      this._assertCoreAdminMfa(req);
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
      const vendorId = req.auth?.isCoreAdmin ? (req.query.vendorId || null) : this._resolveVerifiedVendorId(req);

      const result = await this.settlementService.listSettlementBatches({ vendorId, limit, offset });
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
      const vendorId = req.auth?.isCoreAdmin ? null : this._resolveVerifiedVendorId(req);
      const batch = await this.settlementService.getSettlementBatchById(id, { vendorId });
      return res.status(200).json(formatSuccessResponse(batch, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * API-FIN-12: Execute payout request to vendor bank account (CORE_ADMIN + MFA)
   */
  async executePayout(req, res, next) {
    try {
      this._assertCoreAdminMfa(req);
      const { id } = req.params;
      const result = await this.settlementService.executePayoutRequest({
        payoutRequestId: id,
        adminUserId: req.auth?.userId || req.user?.id,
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
      const vendorId = req.auth?.isCoreAdmin
        ? (req.query.vendorId || req.headers['x-vendor-id'] || null)
        : this._resolveVerifiedVendorId(req);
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
      const vendorId = this._resolveVerifiedVendorId(req);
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
   * Vendor-scoped earnings, commission & payout summary.
   * Never exposes platform-level settlement calculations or hardcoded commission rates.
   */
  async getVendorSummary(req, res, next) {
    try {
      const vendorId = this._resolveVerifiedVendorId(req);
      if (!vendorId) {
        throw new AppError('vendorId is required via query parameter or x-vendor-id header', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const prisma =
        this.settlementService?.prisma ||
        this.reconciliationService?.prisma ||
        require('../../infrastructure/prisma/client').getPrismaClient();

      const PAGE_SIZE = 200;

      // Helper: fetch all payout requests across all pages
      const fetchAllPayouts = async () => {
        const all = [];
        let offset = 0;
        while (true) {
          const page = await this.settlementService
            .listPayoutRequests({ vendorId, limit: PAGE_SIZE, offset })
            .catch(() => ({ items: [] }));
          const items = Array.isArray(page?.items)
            ? page.items
            : Array.isArray(page?.payouts)
            ? page.payouts
            : [];
          all.push(...items);
          if (items.length < PAGE_SIZE) break;
          if (page?.total != null && all.length >= Number(page.total)) break;
          if (page?.totalCount != null && all.length >= Number(page.totalCount)) break;
          offset += PAGE_SIZE;
        }
        return all;
      };

      // Helper: aggregate platformFees & adjustments across ALL ledger rows (DB groupBy first, full pagination fallback)
      const fetchLedgerTotalsAndBalance = async () => {
        const firstStatement = await this.reconciliationService
          .getVendorFinancialStatement(vendorId, { limit: PAGE_SIZE, offset: 0 })
          .catch(() => ({
            netPayableBalance: '0',
            currency: 'INR',
            totalEntries: 0,
            entries: [],
          }));

        let platformFees = 0;
        let adjustments = 0;

        if (typeof prisma?.vendorLedgerEntry?.groupBy === 'function') {
          const grouped = await prisma.vendorLedgerEntry
            .groupBy({
              by: ['accountType', 'entryType'],
              where: { vendorId },
              _sum: { amount: true },
            })
            .catch(() => null);

          if (Array.isArray(grouped)) {
            for (const row of grouped) {
              const acct = String(row.accountType || '').toUpperCase();
              const amt = Number(row._sum?.amount ?? 0);
              if (acct.includes('GATEWAY_FEE') || acct.includes('PLATFORM_FEE')) {
                platformFees += amt;
              } else if (acct.includes('ADJUSTMENT')) {
                adjustments += row.entryType === 'DEBIT' ? -amt : amt;
              }
            }
            return { statement: firstStatement, platformFees, adjustments };
          }
        }

        // Complete pagination fallback across all ledger entries
        const allEntries = [...(Array.isArray(firstStatement?.entries) ? firstStatement.entries : [])];
        const totalEntries = Number(firstStatement?.totalEntries ?? allEntries.length);
        let offset = allEntries.length;

        while (allEntries.length < totalEntries || (firstStatement?.totalEntries == null && allEntries.length > 0 && allEntries.length % PAGE_SIZE === 0)) {
          const nextPage = await this.reconciliationService
            .getVendorFinancialStatement(vendorId, { limit: PAGE_SIZE, offset })
            .catch(() => ({ entries: [] }));
          const nextEntries = Array.isArray(nextPage?.entries) ? nextPage.entries : [];
          if (nextEntries.length === 0) break;
          allEntries.push(...nextEntries);
          offset += nextEntries.length;
          if (nextEntries.length < PAGE_SIZE) break;
        }

        for (const entry of allEntries) {
          const acct = String(entry.accountType || '').toUpperCase();
          const amt = Number(entry.amount ?? 0);
          if (acct.includes('GATEWAY_FEE') || acct.includes('PLATFORM_FEE')) {
            platformFees += amt;
          } else if (acct.includes('ADJUSTMENT')) {
            adjustments += entry.entryType === 'DEBIT' ? -amt : amt;
          }
        }

        return { statement: firstStatement, platformFees, adjustments };
      };

      const [payouts, ledgerSummary, paidOrders, refundsAgg] = await Promise.all([
        fetchAllPayouts(),
        fetchLedgerTotalsAndBalance(),
        typeof prisma?.vendorOrder?.findMany === 'function'
          ? prisma.vendorOrder
              .findMany({
                where: { vendorId, paymentStatus: 'PAID' },
                select: {
                  subtotalAmount: true,
                  deliveryFeeAmount: true,
                  packagingFeeAmount: true,
                  taxAmount: true,
                  vendorDiscountAmount: true,
                  platformCouponDiscount: true,
                  commissionRate: true,
                  commissionAmount: true,
                  vendorPayoutAmount: true,
                },
              })
              .catch(() => [])
          : Promise.resolve([]),
        typeof prisma?.refund?.aggregate === 'function'
          ? prisma.refund
              .aggregate({
                where: { vendorOrder: { vendorId }, status: { in: ['SUCCEEDED', 'COMPLETED'] } },
                _sum: { amount: true },
              })
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const { statement, platformFees, adjustments } = ledgerSummary;

      let grossSales = 0;
      let vendorFundedDiscounts = 0;
      let platformFundedDiscounts = 0;
      let platformCommission = 0;
      let latestCommissionRate = null;

      for (const order of paidOrders) {
        const sub = Number(order.subtotalAmount ?? 0);
        const delFee = Number(order.deliveryFeeAmount ?? 0);
        const packFee = Number(order.packagingFeeAmount ?? 0);
        const tax = Number(order.taxAmount ?? 0);
        grossSales += sub + delFee + packFee + tax;
        vendorFundedDiscounts += Number(order.vendorDiscountAmount ?? 0);
        platformFundedDiscounts += Number(order.platformCouponDiscount ?? 0);
        platformCommission += Number(order.commissionAmount ?? 0);
        if (order.commissionRate != null) {
          latestCommissionRate = Number((Number(order.commissionRate) * 100).toFixed(2));
        }
      }

      const refunds = Number(refundsAgg?._sum?.amount ?? 0);
      const netPayable = Number(statement?.netPayableBalance ?? 0);

      let pendingPayoutsTotal = 0;
      let completedPayoutsTotal = 0;
      for (const p of payouts) {
        const amt = Number(p.amount ?? 0);
        const st = String(p.status || '').toUpperCase();
        if (['SUCCEEDED', 'COMPLETED', 'PAID', 'SETTLED'].includes(st)) {
          completedPayoutsTotal += amt;
        } else if (!['FAILED', 'CANCELLED', 'REJECTED'].includes(st)) {
          pendingPayoutsTotal += amt;
        }
      }

      // Never hardcode 6% or 10% commission: report snapshot rate if orders exist, else unconfigured
      const effectiveCommissionRate = latestCommissionRate;

      return res.status(200).json(
        formatSuccessResponse(
          {
            vendorId,
            currency: statement?.currency || 'INR',
            effectiveCommissionRate,
            commissionConfigured: effectiveCommissionRate !== null,
            commissionSource: effectiveCommissionRate !== null ? 'ORDER_COMMISSION_SNAPSHOT' : null,
            breakdown: {
              grossSales: Number(grossSales.toFixed(2)),
              vendorFundedDiscounts: Number(vendorFundedDiscounts.toFixed(2)),
              platformFundedDiscounts: Number(platformFundedDiscounts.toFixed(2)),
              platformCommission: Number(platformCommission.toFixed(2)),
              platformFees: Number(platformFees.toFixed(2)),
              refunds: Number(refunds.toFixed(2)),
              adjustments: Number(adjustments.toFixed(2)),
              netPayable: Number(netPayable.toFixed(2)),
            },
            payoutTotals: {
              pending: Number(pendingPayoutsTotal.toFixed(2)),
              completed: Number(completedPayoutsTotal.toFixed(2)),
            },
            ledgerNetPayableBalance: statement?.netPayableBalance || '0',
          },
          req.id
        )
      );
    } catch (err) {
      next(err);
    }
  }

  /**
   * Platform financial reconciliation audit report (CORE_ADMIN + MFA)
   */
  async getReconciliationReport(req, res, next) {
    try {
      this._assertCoreAdminMfa(req);
      const report = await this.reconciliationService.runPlatformReconciliation();
      return res.status(200).json(formatSuccessResponse(report, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = FinanceController;

