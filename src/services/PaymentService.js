// =========================================================================
// ONE KEEP — Payment Application Service
// Orchestrates payment intents, idempotent webhooks, reservation consumption,
// payment vs expiry race handling, and balanced double-entry ledger postings.
// =========================================================================

const { Prisma } = require('@prisma/client');

const crypto = require('crypto');

class PaymentService {
  /**
   * @param {Object} params
   * @param {import('@prisma/client').PrismaClient} params.prisma
   * @param {import('../repositories/PaymentRepository')} params.paymentRepo
   * @param {import('../repositories/InventoryRepository')} params.inventoryRepo
   * @param {import('../repositories/LedgerRepository')} params.ledgerRepo
   * @param {import('../repositories/OrderRepository')} params.orderRepo
   * @param {import('../repositories/FulfilmentRepository')} [params.fulfilmentRepo]
   */
  constructor({ prisma, paymentRepo, inventoryRepo, ledgerRepo, orderRepo, fulfilmentRepo = null }) {
    this.prisma = prisma;
    this.paymentRepo = paymentRepo;
    this.inventoryRepo = inventoryRepo;
    this.ledgerRepo = ledgerRepo;
    this.orderRepo = orderRepo;
    this.fulfilmentRepo = fulfilmentRepo;
  }

  /**
   * Verify gateway webhook signature using configured secrets and HMAC-SHA256.
   * If secret is not configured in current environment, allows processing with audit notice.
   * 
   * @param {Object} params
   * @param {string} params.gatewayProvider - 'RAZORPAY', 'STRIPE', etc.
   * @param {string|Buffer} params.rawBody - Raw webhook request body
   * @param {string} params.signature - Signature header from gateway
   * @returns {boolean}
   */
  verifyWebhookSignature({ gatewayProvider, rawBody, signature }) {
    if (!signature) {
      const secret = process.env[`${gatewayProvider}_WEBHOOK_SECRET`];
      if (secret) {
        throw new Error(`Missing ${gatewayProvider} webhook signature header`);
      }
      return true; // No secret configured in local/test environment
    }

    const secret = process.env[`${gatewayProvider}_WEBHOOK_SECRET`];
    if (!secret) {
      // Configuration placeholder: in production this secret must be set
      return true;
    }

    if (gatewayProvider === 'RAZORPAY') {
      const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
    }

    if (gatewayProvider === 'STRIPE') {
      // Stripe v1 signature verification
      const parts = signature.split(',').reduce((acc, part) => {
        const [k, v] = part.split('=');
        acc[k] = v;
        return acc;
      }, {});
      if (!parts.t || !parts.v1) return false;
      const signedPayload = `${parts.t}.${typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8')}`;
      const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('hex');
      return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1));
    }

    return true;
  }

  /**
   * Create an authorized payment intent for a customer order.
   */
  async createPaymentIntent(params) {
    return this.paymentRepo.createPaymentIntent(params);
  }

  /**
   * Ingest and process a payment gateway webhook idempotently.
   * Handles payment success, reservation consumption, race condition checks,
   * late-payment expiry reconciliation, and double-entry ledger posting.
   * 
   * @param {Object} params
   * @param {string} params.gatewayProvider - e.g. 'RAZORPAY', 'STRIPE'
   * @param {string} params.eventId - Provider event ID
   * @param {string} params.eventType - e.g. 'payment_intent.succeeded', 'payment_intent.failed'
   * @param {Object} params.payload - Gateway webhook payload
   * @param {Array<string>} [params.reservationIds=[]] - Optional fallback reservation IDs
   */
  async processWebhookEvent({
    gatewayProvider,
    eventId,
    eventType,
    payload,
    reservationIds = [],
  }) {
    // 1. Idempotency Check & Ingestion
    const { isDuplicate, event } = await this.paymentRepo.recordWebhookEvent({
      gatewayProvider,
      eventId,
      eventType,
      payloadJson: payload,
    });

    if (isDuplicate && event.status === 'PROCESSED') {
      return { status: 'ALREADY_PROCESSED', eventId };
    }

    // 2. Process within transaction
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        if (eventType === 'payment_intent.succeeded' || eventType === 'payment.captured') {
          const paymentIntentId = payload.paymentIntentId || payload.id;
          const gatewayTransactionId = payload.gatewayTransactionId || payload.transactionId || eventId;

          // A. Fetch payment intent with order details
          const intent = await tx.paymentIntent.findUnique({
            where: { id: paymentIntentId },
            include: {
              customerOrder: {
                include: {
                  vendorOrders: true,
                },
              },
            },
          });

          if (!intent) {
            throw new Error(`Payment intent ${paymentIntentId} not found`);
          }

          // B. Gateway Captured Amount and Currency Verification (Audit Priority 1.1)
          if (payload.amount !== undefined || payload.capturedAmount !== undefined) {
            const capturedAmountRaw = payload.capturedAmount !== undefined ? payload.capturedAmount : payload.amount;
            const capturedDecimal = new Prisma.Decimal(capturedAmountRaw);
            const intentDecimal = new Prisma.Decimal(intent.amount);
            // Allow for major currency units (e.g. 500.00) or minor units / paise (e.g. 50000)
            const intentMinorUnits = intentDecimal.mul(100);

            const isAmountMatch = capturedDecimal.equals(intentDecimal) || capturedDecimal.equals(intentMinorUnits);
            if (!isAmountMatch) {
              throw new Error(
                `PAYMENT_CAPTURE_AMOUNT_MISMATCH: Gateway captured amount (${capturedDecimal.toString()}) does not match expected intent amount (${intentDecimal.toString()})`
              );
            }
          }

          if (payload.currency && payload.currency.toUpperCase() !== intent.currency.toUpperCase()) {
            throw new Error(
              `PAYMENT_CAPTURE_CURRENCY_MISMATCH: Gateway currency (${payload.currency}) does not match intent currency (${intent.currency})`
            );
          }

          // C. Resolve stock reservations from persisted checkout/order relationship (Audit Priority 1.3)
          let targetReservations = [];
          if (intent.customerOrder && intent.customerOrder.checkoutSessionId) {
            targetReservations = await tx.stockReservation.findMany({
              where: { checkoutSessionId: intent.customerOrder.checkoutSessionId },
            });
          }

          // Fallback to explicit reservationIds only if none found via checkoutSessionId
          if (targetReservations.length === 0 && reservationIds.length > 0) {
            targetReservations = await tx.stockReservation.findMany({
              where: { id: { in: reservationIds } },
            });
          }

          // D. Detect Expired Reservations & Execute Idempotent Recovery Workflow (Audit Priority 1.4)
          const hasExpiredReservation = targetReservations.some(
            (r) => r.reservationStatus !== 'ACTIVE'
          );

          if (hasExpiredReservation) {
            // Money was captured, but stock was released and may no longer be available.
            // 1. Mark payment intent as captured
            await tx.paymentIntent.update({
              where: { id: paymentIntentId },
              data: {
                status: 'SUCCEEDED',
                gatewayTransactionId,
                paymentMethodType: payload.method || 'UPI',
                capturedAt: new Date(),
                updatedAt: new Date(),
              },
            });

            // 2. Mark master order as pending refund due to expired stock hold
            await tx.customerOrder.update({
              where: { id: intent.customerOrderId },
              data: {
                paymentStatus: 'REFUND_PENDING',
                orderStatus: 'EXPIRED_RESERVATION_REFUND_PENDING',
                updatedAt: new Date(),
              },
            });

            // 3. Cancel child vendor orders
            for (const vo of intent.customerOrder.vendorOrders) {
              await this.orderRepo.transitionVendorOrderStatus({
                vendorOrderId: vo.id,
                newStatus: 'CANCELLED',
                reason: 'Stock reservation expired before payment capture - automated refund initiated',
                tx,
              });

              // 4. Enqueue automated full refund with stable idempotency key
              if (this.fulfilmentRepo) {
                await this.fulfilmentRepo.createRefund({
                  vendorOrderId: vo.id,
                  paymentIntentId,
                  amount: vo.totalAmount,
                  reason: 'Automated refund: stock reservation expired before payment confirmation',
                  idempotencyKey: `expired_reservation_refund_${vo.id}`,
                  tx,
                });
              }
            }

            return {
              status: 'EXPIRED_RESERVATION_REFUND_QUEUED',
              customerOrderId: intent.customerOrderId,
              refundInitiated: true,
            };
          }

          // E. Atomically consume active stock reservations exactly once
          for (const res of targetReservations) {
            await this.inventoryRepo.consumeReservation({
              reservationId: res.id,
              orderId: intent.customerOrderId,
              tx,
            });
          }

          // F. Record payment capture success and vendor allocations
          await this.paymentRepo.recordPaymentSuccess({
            paymentIntentId,
            gatewayTransactionId,
            paymentMethodType: payload.method || 'UPI',
            tx,
          });

          // G. Post balanced double-entry ledger entries for each vendor order
          for (const vo of intent.customerOrder.vendorOrders) {
            await this.ledgerRepo.postOrderPaymentLedger({
              vendorOrder: vo,
              tx,
            });
          }

          return { status: 'CAPTURED', customerOrderId: intent.customerOrderId };
        } else if (eventType === 'payment_intent.failed') {
          const paymentIntentId = payload.paymentIntentId || payload.id;

          // Resolve reservations to release
          let toRelease = [];
          const intent = await tx.paymentIntent.findUnique({
            where: { id: paymentIntentId },
            include: { customerOrder: true },
          });

          if (intent?.customerOrder?.checkoutSessionId) {
            toRelease = await tx.stockReservation.findMany({
              where: { checkoutSessionId: intent.customerOrder.checkoutSessionId },
            });
          } else if (reservationIds.length > 0) {
            toRelease = await tx.stockReservation.findMany({
              where: { id: { in: reservationIds } },
            });
          }

          // Release any held reservations immediately
          for (const res of toRelease) {
            try {
              await this.inventoryRepo.cancelReservation({
                reservationId: res.id,
                reason: 'Payment attempt failed',
                tx,
              });
            } catch (_) {
              // Ignore if already released
            }
          }

          await tx.paymentIntent.update({
            where: { id: paymentIntentId },
            data: {
              status: 'FAILED',
              failureReason: payload.error || 'Payment failed at gateway',
              updatedAt: new Date(),
            },
          });

          return { status: 'PAYMENT_FAILED' };
        }

        return { status: 'IGNORED_EVENT_TYPE' };
      });

      // 3. Mark webhook as PROCESSED
      await this.paymentRepo.markWebhookProcessed({
        id: event.id,
        status: 'PROCESSED',
      });

      return { success: true, ...result };
    } catch (err) {
      // Record failure on webhook record
      await this.paymentRepo.markWebhookProcessed({
        id: event.id,
        status: 'FAILED',
        error: err.message,
      });

      throw err;
    }
  }
}

module.exports = PaymentService;
