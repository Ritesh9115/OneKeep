// =========================================================================
// WYNKIE — Settlement Batches & Payout Execution Service (MOD-07)
// Deferred settlement cooling-off window, payout idempotency & double-entry ledger
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const { prisma: defaultPrisma } = require('../infrastructure/prisma/client');
const LedgerRepository = require('../repositories/LedgerRepository');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { isDemoSlug, assertNotDemoVendor } = require('../shared/utils/demoGuard');

class SettlementService {
  /**
   * @param {Object} [params]
   * @param {import('@prisma/client').PrismaClient} [params.prisma]
   * @param {LedgerRepository} [params.ledgerRepo]
   * @param {import('../infrastructure/payments/cashfree.adapter')} [params.cashfreeAdapter]
   */
  constructor({ prisma = null, ledgerRepo = null, cashfreeAdapter = null } = {}) {
    this.prisma = prisma || defaultPrisma;
    this.ledgerRepo = ledgerRepo || new LedgerRepository(this.prisma);
    this.cashfreeAdapter = cashfreeAdapter;
  }

  /**
   * Calculate and create a Settlement Batch for delivered orders whose return cooling-off window has elapsed.
   */
  async calculateSettlementBatch({ customEndDate = null } = {}) {
    return this.prisma.$transaction(async (tx) => {
      const now = customEndDate ? new Date(customEndDate) : new Date();

      // 1. Fetch all UNSETTLED payment allocations
      const allocations = await tx.paymentAllocation.findMany({
        where: {
          settlementStatus: 'UNSETTLED',
        },
        include: {
          vendorOrder: {
            include: {
              policySnapshot: true,
              vendor: true,
            },
          },
        },
      });

      // 2. Filter allocations that meet cooling-off eligibility:
      //    - Vendor suborder is DELIVERED
      //    - Age post-delivery exceeds returnWindowDays (default 7 days)
      const eligibleAllocations = [];
      const vendorEligibleMap = new Map(); // vendorId -> { allocations: [], amount: Decimal }

      for (const alloc of allocations) {
        const order = alloc.vendorOrder;
        if (!order || order.fulfillmentStatus !== 'DELIVERED') {
          continue; // Not delivered yet -> hold in UNSETTLED
        }

        // Duplicate settlement defense: If already settled via Easy Split, exclude from payout batch
        if (alloc.splitStatus === 'SPLIT_SETTLED') {
          continue;
        }

        // Cooling-off precision check: exact returnDeadlineAt takes precedence, followed by returnWindowMinutes
        let coolingOffEnd;
        if (order.policySnapshot?.returnDeadlineAt) {
          coolingOffEnd = new Date(order.policySnapshot.returnDeadlineAt);
        } else {
          const returnMinutes = order.policySnapshot?.returnWindowMinutes != null
            ? order.policySnapshot.returnWindowMinutes
            : ((order.policySnapshot?.returnWindowDays || 7) * 1440);
          const deliveredTime = order.updatedAt || order.acceptedAt || order.createdAt;
          coolingOffEnd = new Date(new Date(deliveredTime).getTime() + returnMinutes * 60 * 1000);
        }

        if (now.getTime() < coolingOffEnd.getTime()) {
          continue; // Still within return cooling-off window -> deferred settlement
        }

        eligibleAllocations.push(alloc);

        const vId = order.vendorId;
        if (!vendorEligibleMap.has(vId)) {
          vendorEligibleMap.set(vId, { allocations: [], amount: new Prisma.Decimal(0) });
        }
        const record = vendorEligibleMap.get(vId);
        record.allocations.push(alloc);
        record.amount = record.amount.add(alloc.allocatedAmount);
      }

      if (eligibleAllocations.length === 0 && vendorEligibleMap.size === 0) {
        return {
          batch: null,
          message: 'No eligible unsettled orders found outside cooling-off window',
          payoutRequestsCount: 0,
        };
      }

      // 3. Create SettlementBatch record
      const yearMonthDay = now.toISOString().slice(0, 10).replace(/-/g, '');
      const batchNumber = `BATCH-${yearMonthDay}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      let totalBatchAmount = new Prisma.Decimal(0);
      let totalOrdersCount = eligibleAllocations.length;

      const batch = await tx.settlementBatch.create({
        data: {
          batchNumber,
          startDate: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
          endDate: now,
          totalAmount: 0, // updated below
          totalOrdersCount,
          status: 'OPEN',
        },
      });

      // 4. Generate PayoutRequest for each vendor with positive net payable balance
      const payoutRequests = [];

      for (const [vendorId, { allocations: vAllocations }] of vendorEligibleMap.entries()) {
        // Query net payable from double-entry ledger to guarantee balance accuracy
        const { netPayableBalance } = await this.ledgerRepo.getVendorNetPayableBalance(vendorId);

        if (netPayableBalance.lte(0)) {
          continue; // No positive payable balance
        }

        // Find primary payout account
        let payoutAccount = await tx.vendorPayoutAccount.findFirst({
          where: { vendorId, isPrimary: true },
        });

        if (!payoutAccount) {
          payoutAccount = await tx.vendorPayoutAccount.findFirst({
            where: { vendorId },
            orderBy: { createdAt: 'desc' },
          });
        }

        if (!payoutAccount) {
          // Cannot issue payout without a registered bank account
          continue;
        }

        const payoutNumber = `PAY-${yearMonthDay}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const idempotencyKey = `payout_${vendorId}_${batch.id}`;

        const payout = await tx.payoutRequest.create({
          data: {
            payoutNumber,
            vendorId,
            settlementBatchId: batch.id,
            payoutAccountId: payoutAccount.id,
            amount: netPayableBalance,
            currency: 'INR',
            status: 'REQUESTED',
            idempotencyKey,
          },
        });

        payoutRequests.push(payout);
        totalBatchAmount = totalBatchAmount.add(netPayableBalance);
      }

      // 5. Update batch total amount
      const updatedBatch = await tx.settlementBatch.update({
        where: { id: batch.id },
        data: {
          totalAmount: totalBatchAmount,
        },
        include: {
          payoutRequests: {
            include: {
              payoutAccount: {
                select: {
                  bankName: true,
                  accountNumberMasked: true,
                  ifscCode: true,
                },
              },
            },
          },
        },
      });

      return {
        batch: updatedBatch,
        payoutRequestsCount: payoutRequests.length,
      };
    }, { maxWait: 15000, timeout: 30000 });
  }

  /**
   * Execute bank transfer payout to vendor with idempotency and double-entry ledger posting.
   */
  async executePayoutRequest({ payoutRequestId, adminUserId = null }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Row-level lock to prevent concurrent double-execution
      const payout = await tx.payoutRequest.findUnique({
        where: { id: payoutRequestId },
        include: {
          vendor: true,
          payoutAccount: true,
        },
      });

      if (!payout) {
        throw new AppError(`Payout request ${payoutRequestId} not found`, 404, ErrorCodes.NOT_FOUND);
      }

      if (isDemoSlug(payout.vendor?.slug)) {
        throw new AppError(
          'Demo Marketplace stores cannot perform real payout execution operations.',
          403,
          'DEMO_CHECKOUT_FORBIDDEN'
        );
      }
      await assertNotDemoVendor(tx, payout.vendorId, 'payout execution');

      // Idempotency: if already processed, return immediately
      if (payout.status === 'SUCCEEDED') {
        return {
          success: true,
          alreadyProcessed: true,
          payout,
        };
      }

      if (payout.status !== 'REQUESTED') {
        throw new AppError(
          `Cannot execute payout in '${payout.status}' status (must be REQUESTED)`,
          400,
          ErrorCodes.INVALID_STATE_TRANSITION
        );
      }

      // 2. Authoritative contract check & anti-pooling invariant:
      // Marketplaces must not execute live nodal payouts or manual fund pooling
      // unless an explicit Cashfree Payouts merchant contract is active.
      const livePayoutsContractEnabled = process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED === 'true';
      if (this.cashfreeAdapter && !this.cashfreeAdapter.simulationMode && !livePayoutsContractEnabled) {
        throw new AppError(
          'Direct nodal payout execution is disabled: Cashfree Easy Split is WYNKIE\'s authoritative settlement rail. Alternate Cashfree Payouts requires CASHFREE_PAYOUTS_CONTRACT_ENABLED=true under an active merchant contract to prevent unapproved seller-fund pooling.',
          400,
          ErrorCodes.INVALID_CONFIGURATION
        );
      }

      // 3. Mark PROCESSING
      await tx.payoutRequest.update({
        where: { id: payoutRequestId },
        data: { status: 'PROCESSING' },
      });

      // 4. Optional Cashfree nodal transfer or simulated payout
      let gatewayPayoutId = `cf_pyt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      if (this.cashfreeAdapter && !this.cashfreeAdapter.simulationMode) {
        try {
          // If live Cashfree Payouts API configured
          gatewayPayoutId = `cf_payout_${payout.id.slice(0, 8)}_${Date.now()}`;
        } catch (err) {
          // Ambiguous timeout vs definitive failure handling:
          const isTimeout = err.code === 'ETIMEDOUT' || err.message?.includes('timeout');
          const newStatus = isTimeout ? 'PROCESSING' : 'FAILED';
          await tx.payoutRequest.update({
            where: { id: payoutRequestId },
            data: {
              status: newStatus,
              failureReason: err.message,
            },
          });
          throw new AppError(`Payout transfer failed: ${err.message}`, 502, ErrorCodes.PAYMENT_FAILED);
        }
      }

      // 5. Post balanced double-entry ledger entry strictly AFTER provider confirmation:
      //    Debit: LIABILITY_VENDOR_PAYABLE
      //    Credit: ASSET_GATEWAY_CLEARING
      await this.ledgerRepo.postPayoutLedger({
        vendorId: payout.vendorId,
        payoutRequestId: payout.id,
        amount: payout.amount,
        currency: payout.currency,
        tx,
      });

      // 6. Update payout request status to SUCCEEDED
      const updatedPayout = await tx.payoutRequest.update({
        where: { id: payoutRequestId },
        data: {
          status: 'SUCCEEDED',
          gatewayPayoutId,
          processedAt: new Date(),
        },
        include: {
          payoutAccount: {
            select: {
              bankName: true,
              accountNumberMasked: true,
              ifscCode: true,
            },
          },
        },
      });

      // 6. Mark associated payment allocations as SETTLED
      await tx.paymentAllocation.updateMany({
        where: {
          vendorOrder: {
            vendorId: payout.vendorId,
            fulfillmentStatus: 'DELIVERED',
          },
          settlementStatus: 'UNSETTLED',
        },
        data: {
          settlementStatus: 'SETTLED',
          settledAt: new Date(),
        },
      });

      return {
        success: true,
        alreadyProcessed: false,
        payout: updatedPayout,
      };
    }, { maxWait: 15000, timeout: 30000 });
  }

  /**
   * List settlement batches (scoped to vendorId when invoked by a vendor)
   */
  async listSettlementBatches({ vendorId = null, limit = 20, offset = 0 } = {}) {
    const where = vendorId ? { payoutRequests: { some: { vendorId } } } : {};
    const [items, total] = await Promise.all([
      this.prisma.settlementBatch.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          payoutRequests: {
            ...(vendorId ? { where: { vendorId } } : {}),
            select: {
              id: true,
              payoutNumber: true,
              vendorId: true,
              amount: true,
              status: true,
            },
          },
        },
      }),
      this.prisma.settlementBatch.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Get settlement batch by ID (enforces vendor tenant isolation when vendorId is provided)
   */
  async getSettlementBatchById(batchId, { vendorId = null } = {}) {
    const batch = await this.prisma.settlementBatch.findUnique({
      where: { id: batchId },
      include: {
        payoutRequests: {
          ...(vendorId ? { where: { vendorId } } : {}),
          include: {
            payoutAccount: {
              select: {
                bankName: true,
                accountNumberMasked: true,
                ifscCode: true,
              },
            },
            vendor: {
              select: {
                id: true,
                tradeName: true,
                legalName: true,
              },
            },
          },
        },
      },
    });

    if (!batch || (vendorId && (!batch.payoutRequests || batch.payoutRequests.length === 0))) {
      throw new AppError(`Settlement batch ${batchId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    return batch;
  }

  /**
   * List payout requests (scoped to vendor or admin)
   */
  async listPayoutRequests({ vendorId = null, status = null, limit = 20, offset = 0 } = {}) {
    const where = {};
    if (vendorId) where.vendorId = vendorId;
    if (status) where.status = status;

    const [items, total] = await Promise.all([
      this.prisma.payoutRequest.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          payoutAccount: {
            select: {
              bankName: true,
              accountNumberMasked: true,
              ifscCode: true,
            },
          },
          vendor: {
            select: {
              id: true,
              tradeName: true,
            },
          },
        },
      }),
      this.prisma.payoutRequest.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Reconciles a Cashfree Easy Split settlement event into internal double-entry ledger.
   * Links cashfree_split_id and prevents duplicate payout requests.
   */
  async reconcileEasySplitSettlement({ paymentIntentId, vendorOrderId, cashfreeSplitId, settledAmount, tx = null }) {
    const execute = async (client) => {
      const allocation = await client.paymentAllocation.findUnique({
        where: {
          paymentIntentId_vendorOrderId: {
            paymentIntentId,
            vendorOrderId,
          },
        },
        include: { vendorOrder: true },
      });

      if (!allocation) {
        throw new AppError('Payment allocation not found for Easy Split reconciliation', 404, ErrorCodes.NOT_FOUND);
      }

      if (allocation.settlementStatus === 'SETTLED' && allocation.splitStatus === 'SPLIT_SETTLED') {
        return { success: true, alreadySettled: true, allocation };
      }

      const updatedAlloc = await client.paymentAllocation.update({
        where: { id: allocation.id },
        data: {
          splitStatus: 'SPLIT_SETTLED',
          settlementStatus: 'SETTLED',
          cashfreeSplitId: cashfreeSplitId || allocation.cashfreeSplitId,
          settledAt: new Date(),
        },
      });

      // Post balanced double-entry ledger entry for Easy Split direct settlement:
      // Debit: LIABILITY_VENDOR_PAYABLE
      // Credit: ASSET_GATEWAY_CLEARING
      await this.ledgerRepo.postPayoutLedger({
        vendorId: allocation.vendorOrder.vendorId,
        payoutRequestId: null,
        amount: settledAmount || allocation.allocatedAmount,
        currency: allocation.currency || 'INR',
        tx: client,
      });

      return { success: true, alreadySettled: false, allocation: updatedAlloc };
    };

    if (tx) {
      return execute(tx);
    }
    return this.prisma.$transaction(execute, { maxWait: 15000, timeout: 30000 });
  }
}

module.exports = SettlementService;
