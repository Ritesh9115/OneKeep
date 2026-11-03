// =========================================================================
// WYNKIE — Customer Return & Vendor Adjudication Service (MOD-07)
// Policy window verification, vendor adjudication, and automated refund trigger
// =========================================================================

const { Prisma } = require('@prisma/client');
const { prisma: defaultPrisma } = require('../infrastructure/prisma/client');
const ReturnRepository = require('../repositories/ReturnRepository');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class ReturnService {
  /**
   * @param {Object} [params]
   * @param {import('@prisma/client').PrismaClient} [params.prisma]
   * @param {ReturnRepository} [params.returnRepo]
   * @param {import('./RefundService')} [params.refundService]
   * @param {import('./InvoiceService')} [params.invoiceService]
   */
  constructor({ prisma = null, returnRepo = null, refundService = null, invoiceService = null } = {}) {
    this.prisma = prisma || defaultPrisma;
    this.returnRepo = returnRepo || new ReturnRepository(this.prisma);
    this.refundService = refundService;
    this.invoiceService = invoiceService;
  }

  /**
   * Customer submits a return request for a delivered vendor order
   */
  async submitReturnRequest({ userId, vendorOrderId, customerReason, items }) {
    if (!items || items.length === 0) {
      throw new AppError('Return request must contain at least one item', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const vendorOrder = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        customerOrder: true,
        policySnapshot: true,
        items: true,
      },
    });

    if (!vendorOrder) {
      throw new AppError(`Vendor order ${vendorOrderId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    // 1. Authorization: verify customer ownership
    if (vendorOrder.customerOrder?.userId !== userId) {
      throw new AppError('Unauthorized: cannot submit return for another customer order', 403, ErrorCodes.FORBIDDEN);
    }

    // 2. Validate order state: must be DELIVERED to request a return
    if (vendorOrder.fulfillmentStatus !== 'DELIVERED') {
      throw new AppError(
        `Cannot request return: order status is ${vendorOrder.fulfillmentStatus}, expected DELIVERED`,
        400,
        ErrorCodes.INVALID_STATE_TRANSITION
      );
    }

    // 3. Validate return window against frozen policy snapshot
    if (vendorOrder.policySnapshot) {
      const snap = vendorOrder.policySnapshot;
      if (snap.returnDeadlineAt) {
        if (Date.now() > new Date(snap.returnDeadlineAt).getTime()) {
          throw new AppError(
            `Return window expired at ${new Date(snap.returnDeadlineAt).toISOString()}`,
            400,
            ErrorCodes.VALIDATION_ERROR
          );
        }
      } else {
        const deliveredDate = vendorOrder.updatedAt || vendorOrder.acceptedAt || new Date();
        const windowMinutes = snap.returnWindowMinutes != null
          ? snap.returnWindowMinutes
          : (snap.returnWindowDays ? snap.returnWindowDays * 1440 : 2880);
        const windowMs = windowMinutes * 60 * 1000;
        if (Date.now() - new Date(deliveredDate).getTime() > windowMs) {
          const displayStr = snap.returnWindowDays ? `${snap.returnWindowDays} days` : `${windowMinutes} minutes`;
          throw new AppError(
            `Return window of ${displayStr} has expired`,
            400,
            ErrorCodes.VALIDATION_ERROR
          );
        }
      }
    }

    // 4. Validate items against original order items
    for (const reqItem of items) {
      const matching = vendorOrder.items.find((oi) => oi.id === reqItem.orderItemId);
      if (!matching) {
        throw new AppError(
          `Order item ${reqItem.orderItemId} does not belong to vendor order ${vendorOrderId}`,
          400,
          ErrorCodes.VALIDATION_ERROR
        );
      }
      if (new Prisma.Decimal(reqItem.quantity).gt(matching.quantity)) {
        throw new AppError(
          `Return quantity (${reqItem.quantity}) exceeds purchased quantity (${matching.quantity}) for item ${reqItem.orderItemId}`,
          400,
          ErrorCodes.VALIDATION_ERROR
        );
      }
    }

    return this.returnRepo.createReturnRequest({
      vendorOrderId,
      userId,
      customerReason,
      items,
    });
  }

  /**
   * List return requests for authenticated customer
   */
  async listUserReturns({ userId, status = null, limit = 20, offset = 0 }) {
    return this.returnRepo.listReturnRequestsForUser(userId, { status, limit, offset });
  }

  /**
   * List return requests for authenticated vendor
   */
  async listVendorReturns({ vendorId, status = null, limit = 20, offset = 0 }) {
    return this.returnRepo.listReturnRequestsForVendor(vendorId, { status, limit, offset });
  }

  /**
   * Vendor adjudicates return request: APPROVE (or ACCEPT) or REJECT
   */
  async adjudicateReturn({ vendorId, returnRequestId, decision, vendorResponse, changedByUserId = null }) {
    const validDecisions = ['APPROVED', 'ACCEPTED', 'REJECTED'];
    if (!validDecisions.includes(decision)) {
      throw new AppError(
        `Invalid return decision '${decision}', expected one of ${validDecisions.join(', ')}`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const returnRequest = await this.returnRepo.getReturnRequestById(returnRequestId);
    if (!returnRequest) {
      throw new AppError(`Return request ${returnRequestId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (returnRequest.vendorOrder.vendorId !== vendorId) {
      throw new AppError('Unauthorized: return request does not belong to your vendor tenant', 403, ErrorCodes.FORBIDDEN);
    }

    if (returnRequest.status !== 'REQUESTED') {
      throw new AppError(
        `Cannot adjudicate return in '${returnRequest.status}' status (must be REQUESTED)`,
        400,
        ErrorCodes.INVALID_STATE_TRANSITION
      );
    }

    // Case 1: REJECTED
    if (decision === 'REJECTED') {
      return this.returnRepo.updateReturnRequestStatus({
        id: returnRequestId,
        status: 'REJECTED',
        vendorResponse: vendorResponse || 'Return request declined by vendor',
      });
    }

    // Case 2: ACCEPTED -> Automatically compute refund amount and trigger RefundService
    return this.prisma.$transaction(async (tx) => {
      // 1. Calculate refundable amount
      let refundableAmount = new Prisma.Decimal(0);
      const refundItems = [];

      for (const item of returnRequest.items) {
        const orderItem = item.orderItem;
        const unitPrice = new Prisma.Decimal(orderItem.unitPrice);
        const qty = new Prisma.Decimal(item.quantity);
        const itemRefund = unitPrice.mul(qty);
        refundableAmount = refundableAmount.add(itemRefund);

        refundItems.push({
          orderItemId: orderItem.id,
          quantity: item.quantity,
          refundAmount: itemRefund,
        });
      }

      // 2. Fetch payment intent for order
      const paymentIntent = await tx.paymentIntent.findFirst({
        where: {
          customerOrderId: returnRequest.vendorOrder.customerOrderId,
          status: 'SUCCEEDED',
        },
      });

      let refundId = null;
      let refundResult = null;

      if (paymentIntent && this.refundService) {
        const idempotencyKey = `return_refund_${returnRequest.id}`;
        refundResult = await this.refundService.processRefund({
          vendorOrderId: returnRequest.vendorOrderId,
          paymentIntentId: paymentIntent.id,
          amount: refundableAmount,
          merchandiseAmount: refundableAmount,
          deliveryFeeAmount: 0, // merchandise return; delivery fee not refunded
          reason: `Customer return accepted: ${returnRequest.returnNumber}`,
          idempotencyKey,
          refundItems,
          initiatedByUserId: changedByUserId,
          tx,
        });
        refundId = refundResult.refund.id;
      }

      // 3. Generate statutory Credit Note if InvoiceService is provided
      let creditNote = null;
      if (this.invoiceService) {
        creditNote = await this.invoiceService.generateCreditNote({
          vendorOrderId: returnRequest.vendorOrderId,
          refundId,
          reason: `Goods Return: ${returnRequest.returnNumber}`,
          items: refundItems,
          tx,
        });
      }

      // 4. Update return request status to APPROVED (aligned with PostgreSQL check constraint chk_rr_status)
      const updatedReturn = await tx.returnRequest.update({
        where: { id: returnRequestId },
        data: {
          status: 'APPROVED',
          vendorResponse: vendorResponse || 'Return request approved and refund initiated',
          refundId,
        },
        include: {
          items: true,
          refund: true,
        },
      });

      return {
        returnRequest: updatedReturn,
        refund: refundResult?.refund || null,
        creditNote: creditNote || null,
      };
    }, { maxWait: 15000, timeout: 30000 });
  }
}

module.exports = ReturnService;
