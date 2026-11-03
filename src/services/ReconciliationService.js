// =========================================================================
// WYNKIE — Three-Way Financial Reconciliation & Ledger Statements (MOD-07)
// Mathematical equilibrium verification and vendor financial statements
// =========================================================================

const { Prisma } = require('@prisma/client');
const { prisma: defaultPrisma } = require('../infrastructure/prisma/client');
const LedgerRepository = require('../repositories/LedgerRepository');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class ReconciliationService {
  /**
   * @param {Object} [params]
   * @param {import('@prisma/client').PrismaClient} [params.prisma]
   * @param {LedgerRepository} [params.ledgerRepo]
   */
  constructor({ prisma = null, ledgerRepo = null } = {}) {
    this.prisma = prisma || defaultPrisma;
    this.ledgerRepo = ledgerRepo || new LedgerRepository(this.prisma);
  }

  /**
   * Run three-way financial reconciliation across double-entry ledger accounts.
   * Confirms math invariant: Total Debits == Total Credits.
   */
  async runPlatformReconciliation({ vendorId = null } = {}) {
    const where = {};
    if (vendorId) where.vendorId = vendorId;

    const entries = await this.prisma.vendorLedgerEntry.findMany({
      where,
      select: {
        journalBatchId: true,
        accountType: true,
        entryType: true,
        amount: true,
        currency: true,
      },
    });

    let grandTotalDebits = new Prisma.Decimal(0);
    let grandTotalCredits = new Prisma.Decimal(0);

    const accountBalances = {
      ASSET_GATEWAY_CLEARING: new Prisma.Decimal(0),
      LIABILITY_VENDOR_PAYABLE: new Prisma.Decimal(0),
      REVENUE_PLATFORM_COMMISSION: new Prisma.Decimal(0),
      LIABILITY_DELIVERY_PAYABLE: new Prisma.Decimal(0),
      LIABILITY_DISPUTE_HOLD: new Prisma.Decimal(0),
      EXPENSE_COMMISSION_CLAWBACK: new Prisma.Decimal(0),
    };

    const batchesMap = new Map(); // batchId -> { debits: Decimal, credits: Decimal }

    for (const e of entries) {
      const amt = new Prisma.Decimal(e.amount);

      if (!batchesMap.has(e.journalBatchId)) {
        batchesMap.set(e.journalBatchId, {
          debits: new Prisma.Decimal(0),
          credits: new Prisma.Decimal(0),
        });
      }
      const b = batchesMap.get(e.journalBatchId);

      if (e.entryType === 'DEBIT') {
        grandTotalDebits = grandTotalDebits.add(amt);
        b.debits = b.debits.add(amt);
      } else if (e.entryType === 'CREDIT') {
        grandTotalCredits = grandTotalCredits.add(amt);
        b.credits = b.credits.add(amt);
      }

      // Track individual account net balances
      if (!accountBalances[e.accountType]) {
        accountBalances[e.accountType] = new Prisma.Decimal(0);
      }
      if (e.accountType.startsWith('ASSET_')) {
        accountBalances[e.accountType] =
          e.entryType === 'DEBIT' ? accountBalances[e.accountType].add(amt) : accountBalances[e.accountType].sub(amt);
      } else {
        accountBalances[e.accountType] =
          e.entryType === 'CREDIT' ? accountBalances[e.accountType].add(amt) : accountBalances[e.accountType].sub(amt);
      }
    }

    // Verify batch-by-batch equilibrium
    let unbalancedBatchesCount = 0;
    const unbalancedBatchIds = [];
    for (const [bId, totals] of batchesMap.entries()) {
      if (!totals.debits.equals(totals.credits)) {
        unbalancedBatchesCount++;
        unbalancedBatchIds.push(bId);
      }
    }

    const isEquilibriumValid = grandTotalDebits.equals(grandTotalCredits) && unbalancedBatchesCount === 0;

    return {
      isEquilibriumValid,
      grandTotalDebits: grandTotalDebits.toString(),
      grandTotalCredits: grandTotalCredits.toString(),
      totalJournalBatches: batchesMap.size,
      unbalancedBatchesCount,
      unbalancedBatchIds,
      accountSummaries: Object.fromEntries(
        Object.entries(accountBalances).map(([acc, bal]) => [acc, bal.toString()])
      ),
      reconciledAt: new Date().toISOString(),
    };
  }

  /**
   * Get an itemized financial statement and ledger entries for a vendor.
   */
  async getVendorFinancialStatement(vendorId, { startDate = null, endDate = null, limit = 50, offset = 0 } = {}) {
    const where = { vendorId };
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) where.createdAt.lte = new Date(endDate);
    }

    const [entries, totalCount, balanceData] = await Promise.all([
      this.prisma.vendorLedgerEntry.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          vendorOrder: {
            select: {
              vendorOrderNumber: true,
              fulfillmentStatus: true,
            },
          },
        },
      }),
      this.prisma.vendorLedgerEntry.count({ where }),
      this.ledgerRepo.getVendorNetPayableBalance(vendorId),
    ]);

    return {
      vendorId,
      netPayableBalance: balanceData.netPayableBalance.toString(),
      currency: balanceData.currency,
      totalEntries: totalCount,
      entries: entries.map((e) => ({
        id: e.id,
        journalBatchId: e.journalBatchId,
        accountType: e.accountType,
        entryType: e.entryType,
        amount: e.amount.toString(),
        currency: e.currency,
        description: e.description,
        referenceType: e.referenceType,
        referenceId: e.referenceId,
        vendorOrderNumber: e.vendorOrder?.vendorOrderNumber || null,
        createdAt: e.createdAt,
      })),
    };
  }
}

module.exports = ReconciliationService;
