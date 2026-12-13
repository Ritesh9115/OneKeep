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
    cashfreeOrderId = null,
    cashfreePaymentId = null,
    cashfreePaymentSessionId = null,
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
        cashfreeOrderId,
        cashfreePaymentId,
        cashfreePaymentSessionId,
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

    // 4. Atomic Outbox Event Persistence for Payment Capture (MOD-13 Integration)
    if (client.transactionalOutboxEvent && typeof client.transactionalOutboxEvent.create === 'function') {
      try {
        await client.transactionalOutboxEvent.create({
          data: {
            aggregateType: 'PAYMENT',
            aggregateId: intent.id,
            eventType: 'PAYMENT_CAPTURED',
            idempotencyKey: `PAYMENT_CAPTURED:${intent.id}`,
            payload: {
              paymentIntentId: intent.id,
              orderId: intent.customerOrderId,
              userId: intent.customerOrder?.userId,
              recipientUserId: intent.customerOrder?.userId,
              amount: intent.amount ? intent.amount.toString() : '0.00',
              currency: intent.currency || 'INR',
              gatewayTransactionId,
              title: 'Payment Successful',
              body: `Your payment of ₹${intent.amount} has been successfully received.`,
            },
            status: 'PENDING',
            attemptCount: 0,
            maxAttempts: 5,
            nextRetryAt: new Date(),
          },
        });
      } catch (_) {}
    }

    return { success: true, customerOrderId: intent.customerOrderId };
  }

  /**
   * Create a dynamic single-use fixed-amount UPI QR code record for a vendor suborder.
   * 
   * @param {Object} params
   * @param {string} params.vendorOrderId
   * @param {string} params.customerOrderId
   * @param {string} [params.paymentIntentId]
   * @param {string} params.qrCodeId
   * @param {string} params.qrPayload
   * @param {number|string|Prisma.Decimal} params.amount
   * @param {string} [params.currency='INR']
   * @param {Date} params.expiresAt
   * @param {string} [params.gatewayProvider='RAZORPAY']
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async createDoorstepPodQr({
    vendorOrderId,
    customerOrderId,
    paymentIntentId = null,
    qrCodeId,
    qrPayload,
    amount,
    currency = 'INR',
    expiresAt,
    gatewayProvider = 'RAZORPAY',
    cashfreeOrderId = null,
    tx = null,
  }) {
    const client = tx || this.prisma;
    return client.doorstepPodQr.create({
      data: {
        vendorOrderId,
        customerOrderId,
        paymentIntentId,
        qrCodeId,
        qrPayload,
        amount: new Prisma.Decimal(amount),
        currency,
        status: 'ACTIVE',
        gatewayProvider,
        cashfreeOrderId,
        expiresAt,
      },
    });
  }

  /**
   * Find a dynamic QR code record by its unique code ID.
   * 
   * @param {string} qrCodeId
   * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
   */
  async findDoorstepPodQr(qrCodeId, tx = null) {
    const client = tx || this.prisma;
    return client.doorstepPodQr.findUnique({
      where: { qrCodeId },
      include: {
        vendorOrder: {
          include: {
            items: true,
            customerOrder: {
              include: { vendorOrders: true },
            },
          },
        },
        paymentIntent: true,
      },
    });
  }

  /**
   * Retrieve active, unexpired QR code for a vendor suborder.
   * 
   * @param {string} vendorOrderId
   * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
   */
  async getActivePodQrForSuborder(vendorOrderId, tx = null) {
    const client = tx || this.prisma;
    return client.doorstepPodQr.findFirst({
      where: {
        vendorOrderId,
        status: 'ACTIVE',
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Invalidate an active QR code (e.g. before replacement or upon order cancellation).
   * 
   * @param {Object} params
   * @param {string} params.qrId
   * @param {string} [params.reason='REPLACED_BY_NEW_QR']
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async invalidateDoorstepPodQr({ qrId, reason = 'REPLACED_BY_NEW_QR', tx = null }) {
    const client = tx || this.prisma;
    return client.doorstepPodQr.update({
      where: { id: qrId },
      data: {
        status: 'INVALIDATED',
        invalidatedAt: new Date(),
        invalidationReason: reason,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Record payment success for a specific vendor suborder collected via Digital POD dynamic QR.
   * Updates suborder status, marks QR as PAID, evaluates parent order partial vs full payment status.
   * 
   * @param {Object} params
   * @param {string} params.vendorOrderId
   * @param {string} [params.doorstepPodQrId]
   * @param {string} [params.paymentIntentId]
   * @param {string} params.gatewayTransactionId
   * @param {string} [params.paymentMethodType='DIGITAL_POD_UPI']
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async recordSuborderPaymentSuccess({
    vendorOrderId,
    doorstepPodQrId = null,
    paymentIntentId = null,
    gatewayTransactionId,
    paymentMethodType = 'DIGITAL_POD_UPI',
    tx = null,
  }) {
    const client = tx || this.prisma;

    // 1. Fetch suborder with sibling suborders under parent order
    const suborder = await client.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        customerOrder: {
          include: {
            vendorOrders: true,
          },
        },
      },
    });

    if (!suborder) {
      throw new Error(`Vendor suborder ${vendorOrderId} not found`);
    }

    if (suborder.paymentStatus === 'PAID') {
      return { alreadyPaid: true, suborder };
    }

    // 2. Mark QR code as PAID if provided
    if (doorstepPodQrId) {
      await client.doorstepPodQr.update({
        where: { id: doorstepPodQrId },
        data: {
          status: 'PAID',
          paidAt: new Date(),
          gatewayTransactionId,
          updatedAt: new Date(),
        },
      });
    }

    // 3. Mark payment intent as SUCCEEDED if provided
    if (paymentIntentId) {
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
    }

    // 4. Mark VendorOrder as PAID
    const updatedSuborder = await client.vendorOrder.update({
      where: { id: vendorOrderId },
      data: {
        paymentStatus: 'PAID',
        fulfillmentStatus: 'DELIVERED',
        updatedAt: new Date(),
      },
    });

    // Sync waiting Digital POD delivery tasks (OTP already verified) & shipments atomically
    if (client.deliveryTask && typeof client.deliveryTask.updateMany === 'function') {
      await client.deliveryTask.updateMany({
        where: {
          vendorOrderId,
          taskStatus: 'HANDOVER_VERIFIED_PAYMENT_PENDING',
          isOtpVerified: true,
        },
        data: {
          taskStatus: 'DELIVERED',
          deliveredAt: new Date(),
          updatedAt: new Date(),
        },
      });
    }
    if (client.shipment && typeof client.shipment.updateMany === 'function') {
      await client.shipment.updateMany({
        where: {
          vendorOrderId,
          status: { in: ['OUT_FOR_DELIVERY', 'IN_TRANSIT'] },
        },
        data: {
          status: 'DELIVERED',
          deliveredAt: new Date(),
          updatedAt: new Date(),
        },
      });
    }

    // 5. Check all sibling suborders to determine parent CustomerOrder paymentStatus
    const allSiblings = suborder.customerOrder.vendorOrders.map((vo) =>
      vo.id === vendorOrderId ? { ...vo, paymentStatus: 'PAID' } : vo
    );

    const payableSiblings = allSiblings.filter((vo) => vo.fulfillmentStatus !== 'CANCELLED' && vo.fulfillmentStatus !== 'REJECTED');
    const allPaid = payableSiblings.length > 0 && payableSiblings.every((vo) => vo.paymentStatus === 'PAID');
    const somePaid = payableSiblings.some((vo) => vo.paymentStatus === 'PAID');

    let parentPaymentStatus = 'COLLECTION_DUE';
    let parentOrderStatus = suborder.customerOrder.orderStatus;

    if (allPaid) {
      parentPaymentStatus = 'PAID';
      parentOrderStatus = 'COMPLETED';
    } else if (somePaid) {
      parentPaymentStatus = 'PARTIALLY_PAID';
    }

    await client.customerOrder.update({
      where: { id: suborder.customerOrderId },
      data: {
        paymentStatus: parentPaymentStatus,
        orderStatus: parentOrderStatus,
        updatedAt: new Date(),
      },
    });

    return {
      success: true,
      suborder: updatedSuborder,
      parentPaymentStatus,
      parentOrderStatus,
    };
  }

  /**
   * Update PaymentAllocation split and settlement status
   */
  async updatePaymentAllocationSplit({
    paymentIntentId,
    vendorOrderId,
    splitStatus = null,
    cashfreeSplitId = null,
    settlementStatus = null,
    settledAt = null,
    tx = null,
  }) {
    const client = tx || this.prisma;
    const updateData = {};
    if (splitStatus) updateData.splitStatus = splitStatus;
    if (cashfreeSplitId) updateData.cashfreeSplitId = cashfreeSplitId;
    if (settlementStatus) updateData.settlementStatus = settlementStatus;
    if (settledAt) updateData.settledAt = settledAt;

    return client.paymentAllocation.update({
      where: {
        paymentIntentId_vendorOrderId: {
          paymentIntentId,
          vendorOrderId,
        },
      },
      data: updateData,
    });
  }

  /**
   * Update Vendor Cashfree onboarding status
   */
  async updateVendorCashfreeStatus({
    vendorId,
    cashfreeVendorId,
    cashfreeStatus = 'ACTIVE',
    tx = null,
  }) {
    const client = tx || this.prisma;
    return client.vendor.update({
      where: { id: vendorId },
      data: {
        cashfreeVendorId,
        cashfreeStatus,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Get Vendor Cashfree status
   */
  async getVendorCashfreeStatus(vendorId, tx = null) {
    const client = tx || this.prisma;
    return client.vendor.findUnique({
      where: { id: vendorId },
      select: {
        id: true,
        legalName: true,
        tradeName: true,
        primaryContactEmail: true,
        primaryContactPhone: true,
        cashfreeVendorId: true,
        cashfreeStatus: true,
      },
    });
  }
}

module.exports = PaymentRepository;
