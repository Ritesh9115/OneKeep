// =========================================================================
// WYNKIE — Payment Disputes & Chargebacks Service (MOD-07)
// Gateway dispute webhook ingestion, balance hold & double-entry accounting
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const { prisma: defaultPrisma } = require('../infrastructure/prisma/client');
const LedgerRepository = require('../repositories/LedgerRepository');
const PaymentRepository = require('../repositories/PaymentRepository');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class DisputeService {
  /**
   * @param {Object} [params]
   * @param {import('@prisma/client').PrismaClient} [params.prisma]
   * @param {LedgerRepository} [params.ledgerRepo]
   * @param {PaymentRepository} [params.paymentRepo]
   */
  constructor({ prisma = null, ledgerRepo = null, paymentRepo = null } = {}) {
    this.prisma = prisma || defaultPrisma;
    this.ledgerRepo = ledgerRepo || new LedgerRepository(this.prisma);
    this.paymentRepo = paymentRepo || new PaymentRepository(this.prisma);
  }

  /**
   * Ingest dispute webhook from payment gateway (Cashfree / Razorpay)
   */
  async handleDisputeWebhook({
    gatewayProvider = 'CASHFREE',
    eventId,
    eventType = 'DISPUTE_CREATED',
    payload,
  }) {
    const cleanProvider = String(gatewayProvider || '').toUpperCase();
    if (!['CASHFREE', 'RAZORPAY', 'STRIPE'].includes(cleanProvider)) {
      throw new AppError(`Unsupported dispute gatewayProvider: ${gatewayProvider}`, 400, ErrorCodes.BAD_REQUEST);
    }
    if (!eventId || String(eventId).trim().length === 0) {
      throw new AppError('Missing dispute webhook eventId', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Idempotent webhook deduplication
      const { isDuplicate, event } = await this.paymentRepo.recordWebhookEvent({
        gatewayProvider: cleanProvider,
        eventId: String(eventId).trim(),
        eventType,
        payloadJson: payload,
        tx,
      });

      if (isDuplicate) {
        return {
          alreadyProcessed: true,
          message: 'Dispute webhook already processed idempotently',
        };
      }

      // 2. Parse dispute payload using provider-specific documented amount units (no threshold heuristics)
      const disputeData = payload.data || payload;
      const gatewayDisputeId = disputeData.dispute_id || disputeData.disputeId || eventId;
      const orderId = disputeData.order_id || disputeData.orderId || payload.order_id;
      const rawAmount = disputeData.dispute_amount ?? disputeData.amount ?? 0;
      const numericAmount = Number(rawAmount);
      if (!Number.isFinite(numericAmount) || numericAmount < 0) {
        throw new AppError('Invalid dispute amount in webhook payload', 422, ErrorCodes.VALIDATION_ERROR);
      }
      // Cashfree reports major currency units (INR decimal); Razorpay & Stripe report minor units (paise/cents)
      const majorAmount = cleanProvider === 'CASHFREE' ? numericAmount : numericAmount / 100;
      const amountDecimal = new Prisma.Decimal(majorAmount.toFixed(2));
      const payloadCurrency = disputeData.currency ? String(disputeData.currency).toUpperCase() : null;
      const reason = disputeData.dispute_reason || disputeData.reason || 'Customer Chargeback / Payment Dispute';

      // 3. Find payment intent
      let paymentIntent = null;
      if (orderId) {
        paymentIntent = await tx.paymentIntent.findFirst({
          where: {
            OR: [
              { gatewayOrderId: orderId },
              { cashfreeOrderId: orderId },
              { id: orderId.length === 36 ? orderId : undefined },
            ],
          },
          include: {
            allocations: true,
          },
        });
      }

      if (!paymentIntent) {
        // Acknowledge webhook without failing
        await this.paymentRepo.markWebhookProcessed({
          id: event.id,
          status: 'PROCESSED',
          tx,
        });
        return {
          alreadyProcessed: false,
          dispute: null,
          message: 'Payment intent not found for dispute webhook; event logged',
        };
      }

      const expectedCurrency = (paymentIntent.currency || 'INR').toUpperCase();
      if (payloadCurrency && payloadCurrency !== expectedCurrency) {
        throw new AppError(`Dispute currency ${payloadCurrency} does not match payment currency ${expectedCurrency}`, 422, ErrorCodes.VALIDATION_ERROR);
      }
      const effectiveAmount = amountDecimal.gt(0) ? amountDecimal : paymentIntent.amount;
      if (effectiveAmount.gt(paymentIntent.amount)) {
        throw new AppError('Dispute amount cannot exceed original payment intent amount', 422, ErrorCodes.VALIDATION_ERROR);
      }

      // Determine vendor and vendor order
      const vendorOrderId = paymentIntent.vendorOrderId || paymentIntent.allocations[0]?.vendorOrderId || null;
      let vendorId = null;
      if (vendorOrderId) {
        const vo = await tx.vendorOrder.findUnique({
          where: { id: vendorOrderId },
          select: { vendorId: true },
        });
        vendorId = vo?.vendorId || null;
      }

      const disputeNumber = `DISP-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      // 4. Create PaymentDispute record
      const dispute = await tx.paymentDispute.create({
        data: {
          disputeNumber,
          gatewayDisputeId,
          paymentIntentId: paymentIntent.id,
          vendorOrderId,
          vendorId,
          amount: effectiveAmount,
          currency: paymentIntent.currency || 'INR',
          reason,
          status: 'INITIATED',
        },
      });

      // 5. Freeze vendor balance if vendor identified
      if (vendorId) {
        await this.ledgerRepo.postDisputeHoldLedger({
          vendorId,
          disputeId: dispute.id,
          amount: dispute.amount,
          currency: dispute.currency,
          tx,
        });
      }

      // Mark webhook processed
      await this.paymentRepo.markWebhookProcessed({
        id: event.id,
        status: 'PROCESSED',
        tx,
      });

      return {
        alreadyProcessed: false,
        dispute,
      };
    });
  }

  /**
   * Adjudicate dispute: WON, LOST, or REVERSED
   */
  async adjudicateDispute({ disputeId, decision, notes = null, adminUserId = null }) {
    const validDecisions = ['WON', 'LOST', 'REVERSED'];
    if (!validDecisions.includes(decision)) {
      throw new AppError(
        `Invalid dispute decision '${decision}', expected one of ${validDecisions.join(', ')}`,
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const dispute = await tx.paymentDispute.findUnique({
        where: { id: disputeId },
      });

      if (!dispute) {
        throw new AppError(`Dispute ${disputeId} not found`, 404, ErrorCodes.NOT_FOUND);
      }

      if (['WON', 'LOST', 'REVERSED'].includes(dispute.status)) {
        throw new AppError(`Dispute ${disputeId} is already resolved with status ${dispute.status}`, 400, ErrorCodes.INVALID_STATE_TRANSITION);
      }

      // Case 1: Merchant WON -> release hold back to vendor payable
      if (decision === 'WON' && dispute.vendorId) {
        await this.ledgerRepo.releaseDisputeHoldLedger({
          vendorId: dispute.vendorId,
          disputeId: dispute.id,
          amount: dispute.amount,
          currency: dispute.currency,
          tx,
        });
      }

      // Case 2: Merchant LOST -> confirm chargeback deduction
      if (decision === 'LOST' && dispute.vendorId) {
        await this.ledgerRepo.confirmDisputeChargebackLedger({
          vendorId: dispute.vendorId,
          disputeId: dispute.id,
          amount: dispute.amount,
          currency: dispute.currency,
          tx,
        });
      }

      const updatedDispute = await tx.paymentDispute.update({
        where: { id: disputeId },
        data: {
          status: decision,
          notes: notes ? (dispute.notes ? `${dispute.notes}\n${notes}` : notes) : dispute.notes,
          resolvedAt: new Date(),
        },
      });

      return updatedDispute;
    });
  }

  /**
   * List disputes (scoped to vendor or admin)
   */
  async listDisputes({ vendorId = null, status = null, limit = 20, offset = 0 } = {}) {
    const where = {};
    if (vendorId) where.vendorId = vendorId;
    if (status) where.status = status;

    const [items, total] = await Promise.all([
      this.prisma.paymentDispute.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { createdAt: 'desc' },
        include: {
          vendorOrder: {
            select: {
              id: true,
              vendorOrderNumber: true,
            },
          },
        },
      }),
      this.prisma.paymentDispute.count({ where }),
    ]);

    return { items, total };
  }
}

module.exports = DisputeService;
