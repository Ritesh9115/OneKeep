// =========================================================================
// ONE KEEP — Payment Application Service
// Orchestrates payment intents, idempotent webhooks, reservation consumption,
// payment vs expiry race handling, and balanced double-entry ledger postings.
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const CouponRepository = require('../repositories/CouponRepository');

class PaymentService {
  /**
   * @param {Object} params
   * @param {import('@prisma/client').PrismaClient} params.prisma
   * @param {import('../repositories/PaymentRepository')} params.paymentRepo
   * @param {import('../repositories/InventoryRepository')} params.inventoryRepo
   * @param {import('../repositories/LedgerRepository')} params.ledgerRepo
   * @param {import('../repositories/OrderRepository')} params.orderRepo
   * @param {import('../repositories/FulfilmentRepository')} [params.fulfilmentRepo]
   * @param {CouponRepository} [params.couponRepo]
   */
  constructor({
    prisma,
    paymentRepo,
    inventoryRepo,
    ledgerRepo,
    orderRepo,
    fulfilmentRepo = null,
    cashfreeAdapter = null,
    couponRepo = null,
  }) {
    this.prisma = prisma;
    this.paymentRepo = paymentRepo;
    this.inventoryRepo = inventoryRepo;
    this.ledgerRepo = ledgerRepo;
    this.orderRepo = orderRepo;
    this.fulfilmentRepo = fulfilmentRepo;
    this.cashfreeAdapter = cashfreeAdapter;
    this.couponRepo = couponRepo || new CouponRepository(prisma);
  }

  /**
   * Verify gateway webhook signature using configured secrets and HMAC-SHA256.
   * If secret is not configured in current environment, allows processing with audit notice.
   * 
   * @param {Object} params
   * @param {string} params.gatewayProvider - 'RAZORPAY', 'STRIPE', 'CASHFREE', etc.
   * @param {string|Buffer} params.rawBody - Raw webhook request body
   * @param {string} params.signature - Signature header from gateway
   * @param {string|number} [params.timestamp] - Webhook timestamp header (required for Cashfree)
   * @param {Object} [params.headers={}] - Full request headers
   * @returns {boolean}
   */
  verifyWebhookSignature({ gatewayProvider, rawBody, signature, timestamp = null, headers = {} }) {
    if (!signature) {
      const secret =
        process.env[`${gatewayProvider}_WEBHOOK_SECRET`] ||
        (gatewayProvider === 'CASHFREE' ? process.env.CASHFREE_SECRET_KEY : null);
      if (secret) {
        throw new Error(`Missing ${gatewayProvider} webhook signature header`);
      }
      return true; // No secret configured in local/test environment
    }

    if (gatewayProvider === 'CASHFREE') {
      const secret = process.env.CASHFREE_SECRET_KEY || process.env.CASHFREE_WEBHOOK_SECRET;
      if (!secret) {
        throw new Error('Cashfree webhook secret is not configured');
      }
      if (!rawBody) {
        throw new Error('Missing Cashfree webhook raw body');
      }
      const effectiveTimestamp =
        timestamp || headers['x-webhook-timestamp'] || headers['X-Webhook-Timestamp'];
      if (!effectiveTimestamp) {
        throw new Error('Missing Cashfree webhook timestamp header (x-webhook-timestamp)');
      }

      const timestampMs =
        effectiveTimestamp.toString().length === 10
          ? Number(effectiveTimestamp) * 1000
          : Number(effectiveTimestamp);
      if (isNaN(timestampMs) || Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000) {
        const err = new Error('WEBHOOK_TIMESTAMP_EXPIRED: Timestamp exceeds 5-minute replay window');
        err.code = 'WEBHOOK_TIMESTAMP_EXPIRED';
        throw err;
      }

      const signedData = `${effectiveTimestamp}${typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8')}`;
      const expected = crypto.createHmac('sha256', secret).update(signedData).digest('base64');
      const sigBuf = Buffer.from(signature, 'utf8');
      const expBuf = Buffer.from(expected, 'utf8');
      if (sigBuf.length !== expBuf.length) return false;
      return crypto.timingSafeEqual(sigBuf, expBuf);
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
        // Handle Dynamic UPI QR doorstep credit events
        if (eventType === 'qr_code.credited' || payload.qrCodeId || payload.qr_code_id || payload.qr_code?.id) {
          const qrCodeId = payload.qrCodeId || payload.qr_code_id || payload.qr_code?.id;
          const gatewayTransactionId =
            payload.gatewayTransactionId || payload.payment?.id || payload.payment_id || payload.transactionId || eventId;

          // 1. Fetch QR record with suborder and order details
          const qrRecord = await this.paymentRepo.findDoorstepPodQr(qrCodeId, tx);
          if (!qrRecord) {
            throw new Error(`Doorstep QR code ${qrCodeId} not found`);
          }

          if (qrRecord.status === 'PAID') {
            return { status: 'ALREADY_PAID', qrCodeId, vendorOrderId: qrRecord.vendorOrderId };
          }

          if (qrRecord.status === 'INVALIDATED') {
            throw new Error(`Doorstep QR code ${qrCodeId} has been invalidated`);
          }

          // 2. Validate Amount and Currency
          const capturedAmountRaw =
            payload.amount !== undefined ? payload.amount : payload.payment?.amount;
          if (capturedAmountRaw !== undefined) {
            const capturedDecimal = new Prisma.Decimal(capturedAmountRaw);
            const expectedDecimal = new Prisma.Decimal(qrRecord.amount);
            const expectedMinor = expectedDecimal.mul(100);
            const isMatch =
              capturedDecimal.equals(expectedDecimal) || capturedDecimal.equals(expectedMinor);
            if (!isMatch) {
              throw new Error(
                `QR_PAYMENT_AMOUNT_MISMATCH: Gateway captured amount (${capturedDecimal.toString()}) does not match expected QR amount (${expectedDecimal.toString()})`
              );
            }
          }

          const suborder = qrRecord.vendorOrder;

          // 3. Atomically consume stock reservations committed for this vendor suborder
          const checkoutSessionId = suborder.customerOrder?.checkoutSessionId;
          let suborderReservations = [];
          if (checkoutSessionId) {
            suborderReservations = await tx.stockReservation.findMany({
              where: {
                checkoutSessionId,
                branchId: suborder.branchId,
                reservationStatus: { in: ['ORDER_COMMITTED', 'PENDING', 'ACTIVE'] },
              },
            });
          }

          for (const res of suborderReservations) {
            await this.inventoryRepo.consumeReservation({
              reservationId: res.id,
              orderId: suborder.customerOrderId,
              tx,
            });
          }

          // 4. Mark suborder & QR as PAID and update parent order status
          const suborderResult = await this.paymentRepo.recordSuborderPaymentSuccess({
            vendorOrderId: suborder.id,
            doorstepPodQrId: qrRecord.id,
            paymentIntentId: qrRecord.paymentIntentId,
            gatewayTransactionId,
            paymentMethodType: 'DIGITAL_POD_UPI',
            tx,
          });

          // 5. Post balanced double-entry ledger entries ONLY for this collected vendor suborder
          await this.ledgerRepo.postOrderPaymentLedger({
            vendorOrder: suborder,
            tx,
          });

          // 6. Finalize coupon redemption ONLY when parent order reaches verified PAID status (Appendix D Invariant #7)
          if (
            suborderResult.parentPaymentStatus === 'PAID' &&
            suborder.customerOrder?.appliedCouponCampaignId &&
            this.couponRepo &&
            tx.couponRedemption?.findUnique
          ) {
            await this.couponRepo.recordRedemptionOnPaymentSuccess({
              customerOrder: suborder.customerOrder,
              paymentIntentId: qrRecord.paymentIntentId,
              tx,
            });
          }

          return {
            status: 'CAPTURED',
            vendorOrderId: suborder.id,
            suborderNumber: suborder.vendorOrderNumber,
            parentPaymentStatus: suborderResult.parentPaymentStatus,
            parentOrderStatus: suborderResult.parentOrderStatus,
          };
        }

        const isPaymentSuccess =
          eventType === 'payment_intent.succeeded' ||
          eventType === 'payment.captured' ||
          eventType === 'PAYMENT_SUCCESS_WEBHOOK' ||
          eventType === 'order.payment.success';

        const isPaymentFailed =
          eventType === 'payment_intent.failed' ||
          eventType === 'PAYMENT_FAILED_WEBHOOK' ||
          eventType === 'order.payment.failed';

        if (isPaymentSuccess) {
          const paymentIntentId =
            payload.paymentIntentId ||
            payload.id ||
            payload.data?.order?.order_id ||
            payload.order?.order_id ||
            payload.order_id;

          const gatewayTransactionId =
            payload.gatewayTransactionId ||
            payload.transactionId ||
            payload.data?.payment?.cf_payment_id ||
            payload.payment?.cf_payment_id ||
            payload.payment_id ||
            eventId;

          // A. Fetch payment intent with order details
          let intent = await tx.paymentIntent.findUnique({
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
            intent = await tx.paymentIntent.findFirst({
              where: {
                OR: [
                  { cashfreeOrderId: paymentIntentId },
                  { gatewayOrderId: paymentIntentId },
                ],
              },
              include: {
                customerOrder: {
                  include: {
                    vendorOrders: true,
                  },
                },
              },
            });
          }

          if (!intent) {
            throw new Error(`Payment intent ${paymentIntentId} not found`);
          }

          const canonicalPaymentIntentId = intent.id;

          // B. Gateway Captured Amount and Currency Verification (Audit Priority 1.1)
          const capturedAmountRaw =
            payload.capturedAmount !== undefined
              ? payload.capturedAmount
              : payload.data?.payment?.payment_amount !== undefined
              ? payload.data?.payment?.payment_amount
              : payload.data?.order?.order_amount !== undefined
              ? payload.data?.order?.order_amount
              : payload.amount;

          if (capturedAmountRaw !== undefined) {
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

          const capturedCurrency =
            payload.currency ||
            payload.data?.payment?.payment_currency ||
            payload.data?.order?.order_currency;

          if (capturedCurrency && capturedCurrency.toUpperCase() !== intent.currency.toUpperCase()) {
            throw new Error(
              `PAYMENT_CAPTURE_CURRENCY_MISMATCH: Gateway currency (${capturedCurrency}) does not match intent currency (${intent.currency})`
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
          const now = new Date();
          const hasExpiredReservation = targetReservations.some(
            (r) => (r.reservationStatus !== 'ACTIVE' && r.reservationStatus !== 'PENDING') || new Date(r.expiresAt) <= now
          );

          if (hasExpiredReservation) {
            // Money was captured, but stock was released and may no longer be available.
            // 1. Mark payment intent as captured
            await tx.paymentIntent.update({
              where: { id: canonicalPaymentIntentId },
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
                  paymentIntentId: canonicalPaymentIntentId,
                  amount: vo.totalAmount,
                  reason: 'Automated refund: stock reservation expired before payment confirmation',
                  idempotencyKey: `expired_reservation_refund_${vo.id}`,
                  tx,
                });
              }
            }

            // Release any held coupon budget reservation on expired checkout
            if (
              intent.customerOrder?.appliedCouponGrantId &&
              intent.customerOrder?.appliedCouponCampaignId &&
              this.couponRepo &&
              tx.couponGrant?.findUnique
            ) {
              await this.couponRepo.releaseGrantReservation({
                grantId: intent.customerOrder.appliedCouponGrantId,
                campaignId: intent.customerOrder.appliedCouponCampaignId,
                customerOrderId: intent.customerOrderId,
                reason: 'Stock reservation expired prior to capture - coupon reservation released',
                tx,
              });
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
            paymentIntentId: canonicalPaymentIntentId,
            gatewayTransactionId,
            paymentMethodType: payload.data?.payment?.payment_group || payload.method || 'UPI',
            tx,
          });

          // Mark originating active cart as CONVERTED cleanly (when tables exist)
          if (tx.checkoutSession?.findUnique && tx.cart?.updateMany && intent.customerOrder?.checkoutSessionId) {
            try {
              const sessionRecord = await tx.checkoutSession.findUnique({
                where: { id: intent.customerOrder.checkoutSessionId },
                select: { cartId: true },
              });
              if (sessionRecord?.cartId) {
                await tx.cart.updateMany({
                  where: { id: sessionRecord.cartId, status: 'ACTIVE' },
                  data: { status: 'CONVERTED', updatedAt: new Date() },
                });
              }
            } catch (_) {}
          }

          // Mark vendor suborders as PAID
          if (tx.vendorOrder?.update && intent.customerOrder?.vendorOrders) {
            for (const vo of intent.customerOrder.vendorOrders) {
              await tx.vendorOrder.update({
                where: { id: vo.id },
                data: { paymentStatus: 'PAID', updatedAt: new Date() },
              });
            }
          }

          // G. Post balanced double-entry ledger entries for each vendor order
          for (const vo of intent.customerOrder.vendorOrders) {
            await this.ledgerRepo.postOrderPaymentLedger({
              vendorOrder: vo,
              tx,
            });
          }

          // G2. Record coupon redemption & convert budget reservation ONLY on verified payment success (Appendix D §5)
          if (
            intent.customerOrder?.appliedCouponCampaignId &&
            this.couponRepo &&
            tx.couponRedemption?.findUnique
          ) {
            await this.couponRepo.recordRedemptionOnPaymentSuccess({
              customerOrder: intent.customerOrder,
              paymentIntentId: canonicalPaymentIntentId,
              tx,
            });
          }

          // H. Easy Split post-payment splitting if enabled
          const isCashfreeSplit =
            (gatewayProvider === 'CASHFREE' || intent.gatewayProvider === 'CASHFREE') &&
            process.env.CASHFREE_EASY_SPLIT_ENABLED === 'true' &&
            this.cashfreeAdapter &&
            intent.customerOrder?.vendorOrders?.length > 0;

          if (isCashfreeSplit) {
            try {
              const splits = intent.customerOrder.vendorOrders.map((vo) => ({
                vendorId: vo.vendorId,
                amount: Number(vo.vendorPayoutAmount || vo.totalAmount),
              }));
              const splitRes = await this.cashfreeAdapter.splitAfterPayment({
                orderId: intent.cashfreeOrderId || canonicalPaymentIntentId,
                splits,
              });

              for (const vo of intent.customerOrder.vendorOrders) {
                await this.paymentRepo.updatePaymentAllocationSplit({
                  paymentIntentId: canonicalPaymentIntentId,
                  vendorOrderId: vo.id,
                  splitStatus: 'SPLIT_CREATED',
                  cashfreeSplitId: splitRes.splitId,
                  tx,
                });
              }
            } catch (splitErr) {
              console.error('[CashfreeEasySplit] Post-payment split failed:', splitErr.message);
            }
          }

          return { status: 'CAPTURED', customerOrderId: intent.customerOrderId };
        } else if (isPaymentFailed) {
          const paymentIntentId =
            payload.paymentIntentId ||
            payload.id ||
            payload.data?.order?.order_id ||
            payload.order?.order_id ||
            payload.order_id;

          // Resolve reservations to release
          let toRelease = [];
          let intent = await tx.paymentIntent.findUnique({
            where: { id: paymentIntentId },
            include: { customerOrder: true },
          });

          if (!intent) {
            intent = await tx.paymentIntent.findFirst({
              where: {
                OR: [
                  { cashfreeOrderId: paymentIntentId },
                  { gatewayOrderId: paymentIntentId },
                ],
              },
              include: { customerOrder: true },
            });
          }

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

          if (intent) {
            await tx.paymentIntent.update({
              where: { id: intent.id },
              data: {
                status: 'FAILED',
                errorMessage: payload.error || payload.data?.payment?.payment_message || 'Payment failed at gateway',
                updatedAt: new Date(),
              },
            });

            if (
              intent.customerOrder?.appliedCouponGrantId &&
              intent.customerOrder?.appliedCouponCampaignId &&
              this.couponRepo &&
              tx.couponGrant?.findUnique
            ) {
              await this.couponRepo.releaseGrantReservation({
                grantId: intent.customerOrder.appliedCouponGrantId,
                campaignId: intent.customerOrder.appliedCouponCampaignId,
                customerOrderId: intent.customerOrderId,
                reason: 'Payment failed at gateway - coupon reservation released',
                tx,
              });
            }
          }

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
