// =========================================================================
// ONE KEEP — Payment & Webhook Repository
// Idempotent webhook inbox, payment attempts, and multi-vendor allocations
// =========================================================================

const { Prisma } = require('@prisma/client');

class PaymentRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Create an authorized payment intent attempt.
   * 
   * @param {Object} params
   * @param {string} params.customerOrderId
   * @param {string} params.gatewayProvider - e.g. 'RAZORPAY', 'STRIPE', 'COD'
   * @param {string} params.idempotencyKey
   * @param {number|string} params.amount
   * @param {string} [params.currency='INR']
   * @param {string} [params.gatewayOrderId]
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async createPaymentIntent({
    customerOrderId,
    gatewayProvider,
    idempotencyKey,
    amount,
    currency = 'INR',
    gatewayOrderId = null,
    tx = null,
  }) {
    const client = tx || this.prisma;

    // Verify order existence and derive amount/currency strictly from server
    const order = await client.customerOrder.findUnique({
      where: { id: customerOrderId },
    });
    if (!order) {
      throw new Error(`Customer order ${customerOrderId} not found`);
    }

    const serverAmount = order.totalAmount;
    const serverCurrency = order.currency || 'INR';

    // If client supplied amount or currency, verify it matches server-persisted order
    if (amount !== undefined && amount !== null) {
      const clientAmountDecimal = new Prisma.Decimal(amount);
      if (!clientAmountDecimal.equals(serverAmount)) {
        throw new Error(
          `PAYMENT_AMOUNT_MISMATCH: Provided amount (${clientAmountDecimal.toString()}) does not match server order total (${serverAmount.toString()})`
        );
      }
    }

    if (currency && currency !== serverCurrency) {
      throw new Error(
        `PAYMENT_CURRENCY_MISMATCH: Provided currency (${currency}) does not match server order currency (${serverCurrency})`
      );
    }

    if (serverAmount.lte(0)) {
      throw new Error('Payment intent amount must be positive');
    }

    return client.paymentIntent.create({
      data: {
        customerOrderId,
        gatewayProvider,
        idempotencyKey,
        gatewayOrderId,
        amount: serverAmount,
        currency: serverCurrency,
        status: 'CREATED',
      },
    });
  }

  /**
   * Record an incoming payment gateway webhook into the idempotent inbox.
   * If the event was already received, returns { isDuplicate: true, event }.
   * 
   * @param {Object} params
   * @param {string} params.gatewayProvider
   * @param {string} params.eventId
   * @param {string} params.eventType
   * @param {Object} params.payloadJson
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async recordWebhookEvent({ gatewayProvider, eventId, eventType, payloadJson, tx = null }) {
    const client = tx || this.prisma;

    // 1. Check if event was already received
    const existing = await client.webhookEvent.findUnique({
      where: {
        gatewayProvider_eventId: {
          gatewayProvider,
          eventId,
        },
      },
    });

    if (existing) {
      return { isDuplicate: true, event: existing };
    }

    // 2. Insert new webhook event into inbox
    const event = await client.webhookEvent.create({
      data: {
        gatewayProvider,
        eventId,
        eventType,
        payloadJson: JSON.parse(JSON.stringify(payloadJson)),
        status: 'RECEIVED',
      },
    });

    return { isDuplicate: false, event };
  }

  /**
   * Mark a webhook event as successfully processed or failed.
   * 
   * @param {Object} params
   * @param {string} params.id - Webhook event UUID
   * @param {string} [params.status='PROCESSED']
   * @param {string} [params.error=null]
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async markWebhookProcessed({ id, status = 'PROCESSED', error = null, tx = null }) {
    const client = tx || this.prisma;
    return client.webhookEvent.update({
      where: { id },
      data: {
        status,
        processingError: error,
        processedAt: new Date(),
      },
    });
  }

  /**
   * Record payment capture success, update customer order payment status,
   * and allocate captured funds across child vendor orders.
   * 
   * @param {Object} params
   * @param {string} params.paymentIntentId
   * @param {string} params.gatewayTransactionId
   * @param {string} [params.paymentMethodType='UPI']
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async recordPaymentSuccess({
    paymentIntentId,
    gatewayTransactionId,
    paymentMethodType = 'UPI',
    tx = null,
  }) {
    const client = tx || this.prisma;

    const intent = await client.paymentIntent.findUnique({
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

    if (intent.status === 'SUCCEEDED') {
      return { alreadyCaptured: true, intent };
    }

    // 1. Transition payment intent status to SUCCEEDED
    await client.paymentIntent.update({
      where: { id: paymentIntentId },
      data: {
        status: 'SUCCEEDED',
        gatewayTransactionId,
        paymentMethodType,
        capturedAt: new Date(),
        updatedAt: new Date(),
      },
    });

    // 2. Mark master customer order as PAID
    await client.customerOrder.update({
      where: { id: intent.customerOrderId },
      data: {
        paymentStatus: 'PAID',
        updatedAt: new Date(),
      },
    });

    // 3. Create payment allocations for each vendor sub-order
    for (const vo of intent.customerOrder.vendorOrders) {
      await client.paymentAllocation.upsert({
        where: {
          paymentIntentId_vendorOrderId: {
            paymentIntentId,
            vendorOrderId: vo.id,
          },
        },
        create: {
          paymentIntentId,
          vendorOrderId: vo.id,
          allocatedAmount: vo.totalAmount,
          currency: vo.currency,
        },
        update: {
          allocatedAmount: vo.totalAmount,
        },
      });
    }

    return { success: true, customerOrderId: intent.customerOrderId };
  }
}

module.exports = PaymentRepository;
