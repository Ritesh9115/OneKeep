// =========================================================================
// ONE KEEP — Double-Entry Financial Ledger Repository
// Strictly enforces balanced debits and credits, immutability, and reconciliations
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const { prisma: defaultPrisma } = require('../infrastructure/prisma/client');

class LedgerRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma = null) {
    this.prisma = prisma || defaultPrisma;
  }

  /**
   * Post a balanced double-entry journal batch to the financial ledger.
   * STRICT INVARIANT: Total debits must equal total credits in the exact same currency.
   * 
   * @param {Object} params
   * @param {string} [params.journalBatchId] - Unique batch UUID (generated if not provided)
   * @param {string} params.vendorId
   * @param {string} [params.vendorOrderId]
   * @param {string} params.referenceType - e.g. 'ORDER_PAYMENT', 'REFUND_DEDUCTION', 'PAYOUT_DISBURSEMENT'
   * @param {string} [params.referenceId]
   * @param {Array<Object>} params.entries - [{ accountType, entryType: 'DEBIT'|'CREDIT', amount, currency, description }]
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   * @returns {Promise<{journalBatchId: string, entryCount: number}>}
   */
  async postBalancedJournalBatch({
    journalBatchId = null,
    vendorId,
    vendorOrderId = null,
    referenceType,
    referenceId = null,
    entries,
    tx = null,
  }) {
    if (!entries || entries.length < 2) {
      throw new Error('A double-entry transaction must contain at least two entries');
    }

    const client = tx || this.prisma;
    const batchId = journalBatchId || crypto.randomUUID();

    let totalDebits = new Prisma.Decimal(0);
    let totalCredits = new Prisma.Decimal(0);
    let primaryCurrency = null;

    const insertData = [];

    for (const entry of entries) {
      const amountDecimal = new Prisma.Decimal(entry.amount);
      if (amountDecimal.lte(0)) {
        throw new Error('All ledger entry amounts must be strictly positive');
      }

      const currency = entry.currency || 'INR';
      if (!primaryCurrency) {
        primaryCurrency = currency;
      } else if (primaryCurrency !== currency) {
        throw new Error(`Multi-currency mismatch within journal batch: ${primaryCurrency} vs ${currency}`);
      }

      if (entry.entryType === 'DEBIT') {
        totalDebits = totalDebits.add(amountDecimal);
      } else if (entry.entryType === 'CREDIT') {
        totalCredits = totalCredits.add(amountDecimal);
      } else {
        throw new Error(`Invalid entryType: ${entry.entryType}. Must be DEBIT or CREDIT`);
      }

      insertData.push({
        journalBatchId: batchId,
        vendorId,
        vendorOrderId,
        accountType: entry.accountType,
        entryType: entry.entryType,
        amount: amountDecimal,
        currency,
        description: entry.description,
        referenceType,
        referenceId,
      });
    }

    // Mathematical balance invariant check: SUM(DEBITS) === SUM(CREDITS)
    if (!totalDebits.equals(totalCredits)) {
      throw new Error(
        `UNBALANCED_JOURNAL_BATCH: Total debits (${totalDebits.toString()}) do not equal total credits (${totalCredits.toString()})`
      );
    }

    // 2. Prevent duplicate posting if this reference was already posted under this referenceType
    if (referenceType && referenceId) {
      const existing = await client.vendorLedgerEntry.findFirst({
        where: {
          vendorId,
          referenceType,
          referenceId,
        },
      });
      if (existing) {
        return {
          journalBatchId: existing.journalBatchId,
          entryCount: 0,
          alreadyPosted: true,
        };
      }
    }

    // 3. Post immutable ledger entries
    await client.vendorLedgerEntry.createMany({
      data: insertData,
    });

    return {
      journalBatchId: batchId,
      entryCount: insertData.length,
      totalAmount: totalDebits,
    };
  }

  /**
   * Post double-entry journal for a fulfilled or captured vendor order.
   * 
   * Balanced accounting equation:
   *   Debit:  ASSET_GATEWAY_CLEARING          (order.totalAmount)
   *   Credit: LIABILITY_VENDOR_PAYABLE        (order.vendorPayoutAmount)
   *   Credit: REVENUE_PLATFORM_COMMISSION     (order.commissionAmount)
   *   Credit: LIABILITY_DELIVERY_PAYABLE      (order.deliveryFeeAmount)
   * 
   * @param {Object} params
   * @param {Object} params.vendorOrder
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async postOrderPaymentLedger({ vendorOrder, tx = null }) {
    const entries = [
      {
        accountType: 'ASSET_GATEWAY_CLEARING',
        entryType: 'DEBIT',
        amount: vendorOrder.totalAmount,
        currency: vendorOrder.currency,
        description: `Payment captured for order ${vendorOrder.vendorOrderNumber}`,
      },
      {
        accountType: 'LIABILITY_VENDOR_PAYABLE',
        entryType: 'CREDIT',
        amount: vendorOrder.vendorPayoutAmount,
        currency: vendorOrder.currency,
        description: `Net earnings allocated for order ${vendorOrder.vendorOrderNumber}`,
      },
    ];

    if (vendorOrder.platformCouponDiscount && new Prisma.Decimal(vendorOrder.platformCouponDiscount).gt(0)) {
      entries.push({
        accountType: 'EXPENSE_PROMOTIONAL_SUBSIDY',
        entryType: 'DEBIT',
        amount: vendorOrder.platformCouponDiscount,
        currency: vendorOrder.currency,
        description: `Platform promotional coupon subsidy for order ${vendorOrder.vendorOrderNumber}`,
      });
    }

    if (new Prisma.Decimal(vendorOrder.commissionAmount).gt(0)) {
      entries.push({
        accountType: 'REVENUE_PLATFORM_COMMISSION',
        entryType: 'CREDIT',
        amount: vendorOrder.commissionAmount,
        currency: vendorOrder.currency,
        description: `Platform commission on order ${vendorOrder.vendorOrderNumber}`,
      });
    }

    if (new Prisma.Decimal(vendorOrder.deliveryFeeAmount).gt(0)) {
      entries.push({
        accountType: 'LIABILITY_DELIVERY_PAYABLE',
        entryType: 'CREDIT',
        amount: vendorOrder.deliveryFeeAmount,
        currency: vendorOrder.currency,
        description: `Delivery fee clearing for order ${vendorOrder.vendorOrderNumber}`,
      });
    }

    return this.postBalancedJournalBatch({
      vendorId: vendorOrder.vendorId,
      vendorOrderId: vendorOrder.id,
      referenceType: 'ORDER_PAYMENT',
      referenceId: vendorOrder.id,
      entries,
      tx,
    });
  }

  /**
   * Post double-entry journal for a customer refund.
   * Separates merchandise and delivery fee components (Audit Priority 1.2):
   *   - Merchandise refund: reverses LIABILITY_VENDOR_PAYABLE and EXPENSE_COMMISSION_CLAWBACK
   *   - Delivery fee refund: reverses LIABILITY_DELIVERY_PAYABLE
   *   - Total disbursed: credited to ASSET_GATEWAY_CLEARING
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.refundId
   * @param {number|string} [params.refundAmount]
   * @param {number|string} [params.merchandiseAmount]
   * @param {number|string} [params.deliveryFeeAmount=0]
   * @param {number|string} [params.commissionRate=0.1000]
   * @param {string} [params.currency='INR']
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async postRefundLedger({
    vendorId,
    vendorOrderId,
    refundId,
    refundAmount = null,
    merchandiseAmount = null,
    deliveryFeeAmount = 0,
    commissionRate = 0.1000,
    currency = 'INR',
    tx = null,
  }) {
    const deliveryDecimal = new Prisma.Decimal(deliveryFeeAmount || 0);

    let merchDecimal;
    if (merchandiseAmount !== null && merchandiseAmount !== undefined) {
      merchDecimal = new Prisma.Decimal(merchandiseAmount);
    } else if (refundAmount !== null && refundAmount !== undefined) {
      merchDecimal = new Prisma.Decimal(refundAmount).sub(deliveryDecimal);
    } else {
      throw new Error('Either refundAmount or merchandiseAmount must be provided for refund posting');
    }

    if (merchDecimal.lt(0) || deliveryDecimal.lt(0)) {
      throw new Error('Merchandise and delivery fee refund components must not be negative');
    }

    const totalRefundDecimal = merchDecimal.add(deliveryDecimal);
    if (totalRefundDecimal.lte(0)) {
      throw new Error('Total refund amount must be strictly positive');
    }

    const rateDecimal = new Prisma.Decimal(commissionRate);
    const entries = [];

    // 1. Merchandise component accounting: debit vendor payable and clawback commission
    if (merchDecimal.gt(0)) {
      const commissionClawback = merchDecimal.mul(rateDecimal);
      const vendorPayableDeduction = merchDecimal.sub(commissionClawback);

      if (vendorPayableDeduction.gt(0)) {
        entries.push({
          accountType: 'LIABILITY_VENDOR_PAYABLE',
          entryType: 'DEBIT',
          amount: vendorPayableDeduction,
          currency,
          description: `Vendor deduction for refund ${refundId}`,
        });
      }

      if (commissionClawback.gt(0)) {
        entries.push({
          accountType: 'EXPENSE_COMMISSION_CLAWBACK',
          entryType: 'DEBIT',
          amount: commissionClawback,
          currency,
          description: `Commission clawback for refund ${refundId}`,
        });
      }
    }

    // 2. Delivery fee component accounting: debit delivery payable (never penalized to vendor)
    if (deliveryDecimal.gt(0)) {
      entries.push({
        accountType: 'LIABILITY_DELIVERY_PAYABLE',
        entryType: 'DEBIT',
        amount: deliveryDecimal,
        currency,
        description: `Delivery fee liability reversal for refund ${refundId}`,
      });
    }

    // 3. Gateway clearing disbursement: credit total refund disbursed to customer
    entries.push({
      accountType: 'ASSET_GATEWAY_CLEARING',
      entryType: 'CREDIT',
      amount: totalRefundDecimal,
      currency,
      description: `Customer refund disbursed for refund ${refundId}`,
    });

    return this.postBalancedJournalBatch({
      vendorId,
      vendorOrderId,
      referenceType: 'REFUND_DEDUCTION',
      referenceId: refundId,
      entries,
      tx,
    });
  }

  /**
   * Get vendor net payable balance from immutable ledger entries.
   * Calculates net liability owed: SUM(CREDITS) - SUM(DEBITS) for account 'LIABILITY_VENDOR_PAYABLE'.
   * 
   * @param {string} vendorId
   * @returns {Promise<{netPayableBalance: Decimal, currency: string}>}
   */
  async getVendorNetPayableBalance(vendorId) {
    const entries = await this.prisma.vendorLedgerEntry.findMany({
      where: {
        vendorId,
        accountType: 'LIABILITY_VENDOR_PAYABLE',
      },
      select: {
        entryType: true,
        amount: true,
        currency: true,
      },
    });

    let balance = new Prisma.Decimal(0);
    let currency = 'INR';

    for (const e of entries) {
      currency = e.currency;
      if (e.entryType === 'CREDIT') {
        balance = balance.add(e.amount);
      } else if (e.entryType === 'DEBIT') {
        balance = balance.sub(e.amount);
      }
    }

    return {
      netPayableBalance: balance,
      currency,
    };
  }

  /**
   * Post double-entry journal for a vendor payout disbursement.
   * Balanced accounting equation:
   *   Debit:  LIABILITY_VENDOR_PAYABLE   (decreases platform liability owed to vendor)
   *   Credit: ASSET_GATEWAY_CLEARING     (clearing balance disbursed to vendor bank account)
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.payoutRequestId
   * @param {number|string|Decimal} params.amount
   * @param {string} [params.currency='INR']
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async postPayoutLedger({ vendorId, payoutRequestId, amount, currency = 'INR', tx = null }) {
    const entries = [
      {
        accountType: 'LIABILITY_VENDOR_PAYABLE',
        entryType: 'DEBIT',
        amount,
        currency,
        description: `Disbursement transfer for payout request ${payoutRequestId}`,
      },
      {
        accountType: 'ASSET_GATEWAY_CLEARING',
        entryType: 'CREDIT',
        amount,
        currency,
        description: `Nodal bank transfer payout for request ${payoutRequestId}`,
      },
    ];

    return this.postBalancedJournalBatch({
      vendorId,
      referenceType: 'PAYOUT_DISBURSEMENT',
      referenceId: payoutRequestId,
      entries,
      tx,
    });
  }

  /**
   * Post double-entry journal to hold/freeze vendor payable on chargeback/dispute.
   */
  async postDisputeHoldLedger({ vendorId, disputeId, amount, currency = 'INR', tx = null }) {
    const entries = [
      {
        accountType: 'LIABILITY_VENDOR_PAYABLE',
        entryType: 'DEBIT',
        amount,
        currency,
        description: `Vendor balance hold for payment dispute ${disputeId}`,
      },
      {
        accountType: 'LIABILITY_DISPUTE_HOLD',
        entryType: 'CREDIT',
        amount,
        currency,
        description: `Escrow hold for payment dispute ${disputeId}`,
      },
    ];

    return this.postBalancedJournalBatch({
      vendorId,
      referenceType: 'DISPUTE_HOLD',
      referenceId: disputeId,
      entries,
      tx,
    });
  }

  /**
   * Release dispute hold back to vendor payable when merchant wins dispute.
   */
  async releaseDisputeHoldLedger({ vendorId, disputeId, amount, currency = 'INR', tx = null }) {
    const entries = [
      {
        accountType: 'LIABILITY_DISPUTE_HOLD',
        entryType: 'DEBIT',
        amount,
        currency,
        description: `Release escrow hold: dispute won for ${disputeId}`,
      },
      {
        accountType: 'LIABILITY_VENDOR_PAYABLE',
        entryType: 'CREDIT',
        amount,
        currency,
        description: `Reinstated vendor earnings: dispute won for ${disputeId}`,
      },
    ];

    return this.postBalancedJournalBatch({
      vendorId,
      referenceType: 'DISPUTE_RELEASE',
      referenceId: disputeId,
      entries,
      tx,
    });
  }

  /**
   * Confirm chargeback debit when merchant loses dispute.
   */
  async confirmDisputeChargebackLedger({ vendorId, disputeId, amount, currency = 'INR', tx = null }) {
    const entries = [
      {
        accountType: 'LIABILITY_DISPUTE_HOLD',
        entryType: 'DEBIT',
        amount,
        currency,
        description: `Dispute lost chargeback debit for ${disputeId}`,
      },
      {
        accountType: 'ASSET_GATEWAY_CLEARING',
        entryType: 'CREDIT',
        amount,
        currency,
        description: `Dispute lost gateway clearing deduction for ${disputeId}`,
      },
    ];

    return this.postBalancedJournalBatch({
      vendorId,
      referenceType: 'DISPUTE_CHARGEBACK',
      referenceId: disputeId,
      entries,
      tx,
    });
  }
}

module.exports = LedgerRepository;
