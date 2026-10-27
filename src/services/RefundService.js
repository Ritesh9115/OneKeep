// =========================================================================
// ONE KEEP — Refund & Cancellation Application Service
// Manages refund limits, policy snapshots, stock restoration, and balanced ledger adjustments
// =========================================================================

const { Prisma } = require('@prisma/client');

class RefundService {
  /**
   * @param {Object} params
   * @param {import('@prisma/client').PrismaClient} params.prisma
   * @param {import('../repositories/FulfilmentRepository')} params.fulfilmentRepo
   * @param {import('../repositories/LedgerRepository')} params.ledgerRepo
   * @param {import('../repositories/OrderRepository')} params.orderRepo
   * @param {import('../repositories/InventoryRepository')} [params.inventoryRepo]
   */
  constructor({ prisma, fulfilmentRepo, ledgerRepo, orderRepo, inventoryRepo }) {
    this.prisma = prisma;
    this.fulfilmentRepo = fulfilmentRepo;
    this.ledgerRepo = ledgerRepo;
    this.orderRepo = orderRepo;
    this.inventoryRepo = inventoryRepo;
  }

  /**
   * Process a full or partial refund with strict balance limits and balanced ledger adjustment.
   * 
   * @param {Object} params
   * @param {string} params.vendorOrderId
   * @param {string} params.paymentIntentId
   * @param {number|string} params.amount
   * @param {string} params.reason
   * @param {string} params.idempotencyKey
   * @param {Array<Object>} [params.refundItems=[]]
   * @param {string} [params.initiatedByUserId]
   */
  async processRefund({
    vendorOrderId,
    paymentIntentId,
    amount,
    merchandiseAmount = null,
    deliveryFeeAmount = 0,
    reason,
    idempotencyKey,
    refundItems = [],
    initiatedByUserId = null,
    tx: externalTx = null,
  }) {
    const executeInTx = async (tx) => {
      // 1. Create refund record (enforces amount <= available refundable balance & idempotency)
      const { isDuplicate, refund } = await this.fulfilmentRepo.createRefund({
        vendorOrderId,
        paymentIntentId,
        amount,
        reason,
        idempotencyKey,
        refundItems,
        initiatedByUserId,
        tx,
      });

      if (isDuplicate) {
        return { isDuplicate: true, refund };
      }

      // 2. Fetch vendor order to extract commission rate and currency
      const vendorOrder = await tx.vendorOrder.findUnique({
        where: { id: vendorOrderId },
      });

      if (!vendorOrder) {
        throw new Error(`Vendor order ${vendorOrderId} not found`);
      }

      // 3. Post balanced double-entry ledger adjustment:
      //    Separates merchandise vs delivery fee reversal (Audit Priority 1.2)
      const ledgerResult = await this.ledgerRepo.postRefundLedger({
        vendorId: vendorOrder.vendorId,
        vendorOrderId,
        refundId: refund.id,
        refundAmount: refund.amount,
        merchandiseAmount,
        deliveryFeeAmount,
        commissionRate: vendorOrder.commissionRate,
        currency: vendorOrder.currency,
        tx,
      });

      // 4. Update refund status to COMPLETED
      const updatedRefund = await tx.refund.update({
        where: { id: refund.id },
        data: {
          status: 'COMPLETED',
          processedAt: new Date(),
        },
        include: {
          items: true,
        },
      });

      return {
        success: true,
        refund: updatedRefund,
        ledgerBatchId: ledgerResult.journalBatchId,
      };
    };

    if (externalTx) {
      return executeInTx(externalTx);
    }
    return this.prisma.$transaction(executeInTx);
  }

  /**
   * Cancel an unfulfilled vendor order and issue a full refund with balanced ledger adjustment.
   * Uses a stable idempotency key to prevent duplicate refunds on retries (Audit Priority 1.5).
   * 
   * @param {Object} params
   * @param {string} params.vendorOrderId
   * @param {string} params.reason
   * @param {string} [params.changedByUserId]
   */
  async cancelAndRefundOrder({
    vendorOrderId,
    reason,
    changedByUserId = null,
  }) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.vendorOrder.findUnique({
        where: { id: vendorOrderId },
        include: {
          customerOrder: true,
          policySnapshot: true,
        },
      });

      if (!order) {
        throw new Error(`Vendor order ${vendorOrderId} not found`);
      }

      // Check cancellation validity against policy window
      if (order.policySnapshot && order.policySnapshot.cancellationWindowMinutes) {
        const orderAgeMinutes = (Date.now() - new Date(order.createdAt).getTime()) / (60 * 1000);
        if (orderAgeMinutes > order.policySnapshot.cancellationWindowMinutes) {
          throw new Error(
            `Cancellation window of ${order.policySnapshot.cancellationWindowMinutes} minutes has expired (order placed ${Math.round(orderAgeMinutes)}m ago)`
          );
        }
      }

      // 1. Transition status to CANCELLED
      await this.orderRepo.transitionVendorOrderStatus({
        vendorOrderId,
        newStatus: 'CANCELLED',
        changedByUserId,
        reason,
        tx,
      });

      // 2. Find associated payment intent
      const paymentIntent = await tx.paymentIntent.findFirst({
        where: {
          customerOrderId: order.customerOrderId,
          status: 'SUCCEEDED',
        },
      });

      if (!paymentIntent) {
        // Order was not paid yet; simply mark cancelled
        return { success: true, orderId: vendorOrderId, refunded: false };
      }

      // 3. Issue full refund for vendor order total with stable idempotency key (Audit Priority 1.5)
      const idempotencyKey = `cancel_refund_${vendorOrderId}`;
      const merchandiseAmount = order.totalAmount.sub(order.deliveryFeeAmount);

      const refundResult = await this.processRefund({
        vendorOrderId,
        paymentIntentId: paymentIntent.id,
        amount: order.totalAmount,
        merchandiseAmount,
        deliveryFeeAmount: order.deliveryFeeAmount,
        reason: `Full refund for cancellation: ${reason}`,
        idempotencyKey,
        initiatedByUserId: changedByUserId,
        tx,
      });

      return {
        success: true,
        orderId: vendorOrderId,
        refunded: true,
        refundResult,
      };
    });
  }
}

module.exports = RefundService;
