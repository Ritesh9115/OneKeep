// =========================================================================
// WYNKIE — Payment Domain Service (Part 6)
// Payment intents, gateway webhook idempotency, reservation consumption,
// late-payment expiry reconciliation, and Digital POD state transitions
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const {
  PaymentRepository,
  OrderRepository,
  InventoryRepository,
  LedgerRepository,
} = require('../../repositories');
const CorePaymentService = require('../../services/PaymentService');
const { getCashfreeAdapter, CashfreeAdapter } = require('../../infrastructure/payments');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class PaymentService {
  /**
   * @param {Object} [deps]
   * @param {PaymentRepository} [deps.paymentRepo]
   * @param {OrderRepository} [deps.orderRepo]
   * @param {InventoryRepository} [deps.inventoryRepo]
   * @param {LedgerRepository} [deps.ledgerRepo]
   * @param {CorePaymentService} [deps.corePaymentService]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.paymentRepo = deps.paymentRepo || new PaymentRepository(prisma);
    this.orderRepo = deps.orderRepo || new OrderRepository(prisma);
    this.inventoryRepo = deps.inventoryRepo || new InventoryRepository(prisma);
    this.ledgerRepo = deps.ledgerRepo || new LedgerRepository(prisma);
    this.cashfreeAdapter = deps.cashfreeAdapter || getCashfreeAdapter();

    this.corePaymentService = deps.corePaymentService || new CorePaymentService({
      prisma,
      paymentRepo: this.paymentRepo,
      inventoryRepo: this.inventoryRepo,
      ledgerRepo: this.ledgerRepo,
      orderRepo: this.orderRepo,
      cashfreeAdapter: this.cashfreeAdapter,
    });
  }

  /**
   * Initiates payment for a customer order or active checkout session.
   * If checkoutSessionId is provided, converts the checkout session into
   * decomposed CustomerOrder and child VendorOrders first.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.checkoutSessionId]
   * @param {string} [params.customerOrderId]
   * @param {string} [params.paymentMethodType='UPI']
   * @param {string} [params.gatewayProvider='RAZORPAY']
   * @param {string} [params.idempotencyKey]
   */
  async initiatePayment({
    userId,
    checkoutSessionId = null,
    customerOrderId = null,
    paymentMethodType = 'UPI',
    gatewayProvider = 'RAZORPAY',
    idempotencyKey = null,
  }) {
    let order = null;

    // 1. If checkoutSessionId is given, decompose into orders
    if (checkoutSessionId) {
      const session = await this.prisma.checkoutSession.findUnique({
        where: { id: checkoutSessionId },
      });
      if (!session) {
        throw new AppError('Checkout session not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (session.userId !== userId) {
        throw new AppError('Access denied to checkout session', 403, ErrorCodes.FORBIDDEN);
      }

      // Check if session has expired
      if (new Date() > new Date(session.expiresAt)) {
        throw new AppError('Checkout session has expired', 410, ErrorCodes.BAD_REQUEST);
      }

      // Convert to customer and vendor orders atomically
      order = await this.prisma.$transaction(async (tx) => {
        return this.orderRepo.createSplitOrdersFromCheckout({
          checkoutSessionId,
          tx,
        });
      });
    } else if (customerOrderId) {
      order = await this.prisma.customerOrder.findUnique({
        where: { id: customerOrderId },
        include: { vendorOrders: true },
      });
      if (!order) {
        throw new AppError('Customer order not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (order.userId !== userId) {
        throw new AppError('Access denied to order', 403, ErrorCodes.FORBIDDEN);
      }
    } else {
      throw new AppError(
        'Either checkoutSessionId or customerOrderId must be provided',
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    const orderVendorIds = Array.from(
      new Set((order?.vendorOrders || []).map((vo) => vo.vendorId).filter(Boolean))
    );
    if (orderVendorIds.length > 0 && typeof this.prisma.vendor?.findMany === 'function') {
      const orderVendors = await this.prisma.vendor.findMany({
        where: { id: { in: orderVendorIds } },
        select: { id: true, slug: true },
      });
      if ((orderVendors || []).some((v) => String(v.slug || '').startsWith('wynkie-demo-'))) {
        throw new AppError(
          'Demo Marketplace orders cannot initiate real payment or payouts.',
          403,
          'DEMO_CHECKOUT_FORBIDDEN'
        );
      }
    }

    const effectiveIdempotencyKey =
      idempotencyKey || `pay_${order.id}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    if (paymentMethodType === 'COD') {
      throw new AppError(
        'Physical cash on delivery (COD) is strictly prohibited. One Keep supports prepaid digital payments and Dynamic UPI QR on delivery only.',
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    // 2. Special workflow for Digital Pay on Delivery (DIGITAL_POD)
    if (paymentMethodType === 'DIGITAL_POD') {
      const paymentIntent = await this.paymentRepo.createPaymentIntent({
        customerOrderId: order.id,
        gatewayProvider: 'INTERNAL_DIGITAL_POD',
        amount: order.totalAmount,
        currency: order.currency || 'INR',
        idempotencyKey: effectiveIdempotencyKey,
      });

      // Update intent status to AWAITING_DOORSTEP_QR_PAYMENT (fits PaymentIntent.status VarChar(30) & chk_pi_status)
      const updatedIntent = await this.prisma.paymentIntent.update({
        where: { id: paymentIntent.id },
        data: {
          status: 'AWAITING_DOORSTEP_QR_PAYMENT',
          paymentMethodType: 'DIGITAL_POD',
          authorizedAt: new Date(),
        },
      });

      await this.prisma.customerOrder.update({
        where: { id: order.id },
        data: {
          paymentStatus: 'COLLECTION_DUE',
          orderStatus: 'CONFIRMED_PENDING_POD_PAYMENT',
        },
      });

      // Update child vendor suborders to COLLECTION_DUE
      await this.prisma.vendorOrder.updateMany({
        where: { customerOrderId: order.id },
        data: {
          paymentStatus: 'COLLECTION_DUE',
        },
      });

      // INVENTORY CORRECTION: Convert 5-minute reservations into persistent ORDER_COMMITTED allocations
      if (order.checkoutSessionId) {
        await this.inventoryRepo.commitReservationsForOrder({
          checkoutSessionId: order.checkoutSessionId,
          customerOrderId: order.id,
        });
      }

      // Mark originating active cart as CONVERTED cleanly
      if (order.checkoutSessionId && this.prisma.checkoutSession?.findUnique && this.prisma.cart?.updateMany) {
        try {
          const sessionRecord = await this.prisma.checkoutSession.findUnique({
            where: { id: order.checkoutSessionId },
            select: { cartId: true },
          });
          if (sessionRecord?.cartId) {
            await this.prisma.cart.updateMany({
              where: { id: sessionRecord.cartId, status: 'ACTIVE' },
              data: { status: 'CONVERTED', updatedAt: new Date() },
            });
          }
        } catch (_) {}
      }

      return {
        paymentIntent: updatedIntent,
        customerOrderId: order.id,
        orderNumber: order.orderNumber,
        status: 'CONFIRMED_PENDING_POD_PAYMENT',
        paymentStatus: 'COLLECTION_DUE',
        requiresAction: false,
        isDigitalPod: true,
        message: 'Digital Pay on Delivery confirmed. Single-use dynamic UPI QR will be generated per vendor suborder at doorstep delivery.',
      };
    }

    // 3. Standard online payment intent
    const paymentIntent = await this.paymentRepo.createPaymentIntent({
      customerOrderId: order.id,
      gatewayProvider,
      amount: order.totalAmount,
      currency: order.currency || 'INR',
      idempotencyKey: effectiveIdempotencyKey,
    });

    if (gatewayProvider === 'CASHFREE') {
      const amountPaise = Math.round(Number(order.totalAmount) * 100);
      let userProfile = null;
      if (this.prisma.user?.findUnique) {
        try {
          userProfile = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { displayName: true, email: true, phoneNumber: true },
          });
        } catch (_) {}
      }

      const snap = order.shippingAddressSnapshot || {};
      const customerName =
        snap.recipientName || snap.fullName || userProfile?.displayName || 'Wynkie Customer';
      const rawPhone =
        snap.recipientPhone || snap.phoneNumber || userProfile?.phoneNumber || '9999999999';
      const cleanedDigits = String(rawPhone).replace(/\D/g, '');
      const customerPhone =
        cleanedDigits.length >= 10 ? cleanedDigits.slice(-10) : '9999999999';
      const customerEmail = userProfile?.email || 'customer@wynkie.in';

      const shopBaseUrl = (
        process.env.SHOP_URL ||
        process.env.FRONTEND_URL ||
        'https://shop.wynkie.in'
      ).replace(/\/$/, '');
      const returnUrl = `${shopBaseUrl}/checkout?order_id=${encodeURIComponent(
        order.id
      )}&payment_intent_id=${encodeURIComponent(paymentIntent.id)}`;

      const cfOrder = await this.cashfreeAdapter.createOrder({
        orderId: paymentIntent.id,
        amountPaise,
        currency: order.currency || 'INR',
        customer: {
          id: userId,
          name: customerName,
          phone: customerPhone,
          email: customerEmail,
        },
        returnUrl,
        notes: `Order ${order.orderNumber}`,
      });

      await this.prisma.paymentIntent.update({
        where: { id: paymentIntent.id },
        data: {
          gatewayOrderId: cfOrder.cfOrderId,
          cashfreeOrderId: cfOrder.cfOrderId,
          cashfreePaymentSessionId: cfOrder.paymentSessionId,
          paymentMethodType,
        },
      });

      return {
        paymentIntent: {
          ...paymentIntent,
          gatewayOrderId: cfOrder.cfOrderId,
          cashfreeOrderId: cfOrder.cfOrderId,
          cashfreePaymentSessionId: cfOrder.paymentSessionId,
          paymentMethodType,
        },
        customerOrderId: order.id,
        orderNumber: order.orderNumber,
        paymentSessionId: cfOrder.paymentSessionId,
        cashfreeOrderId: cfOrder.cfOrderId,
        environment: this.cashfreeAdapter.env || 'sandbox',
        simulated: Boolean(cfOrder.simulated),
        amount: order.totalAmount,
        currency: order.currency,
        status: 'CREATED',
        gatewayProvider: 'CASHFREE',
      };
    }

    // Populate mock gateway client payload for frontend SDK initialization
    const clientSecret = `cs_live_${crypto.randomBytes(16).toString('hex')}`;
    const gatewayOrderId = `order_${crypto.randomBytes(12).toString('hex')}`;

    await this.prisma.paymentIntent.update({
      where: { id: paymentIntent.id },
      data: {
        gatewayOrderId,
        paymentMethodType,
      },
    });

    return {
      paymentIntent: {
        ...paymentIntent,
        gatewayOrderId,
        paymentMethodType,
      },
      customerOrderId: order.id,
      orderNumber: order.orderNumber,
      clientSecret,
      gatewayOrderId,
      amount: order.totalAmount,
      currency: order.currency,
      status: 'CREATED',
    };
  }

  /**
   * Verify prepaid online payment status directly with gateway provider (Cashfree PG).
   * Strictly server-authoritative: only marks order PAID when Cashfree reports PAID.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.paymentIntentId]
   * @param {string} [params.customerOrderId]
   * @param {string} [params.orderId]
   * @param {string} [params.cfOrderId]
   */
  async verifyPrepaidPayment({
    userId,
    paymentIntentId = null,
    customerOrderId = null,
    orderId = null,
    cfOrderId = null,
  }) {
    const targetOrderId = customerOrderId || orderId || null;
    if (!paymentIntentId && !targetOrderId && !cfOrderId) {
      throw new AppError(
        'One of paymentIntentId, customerOrderId, orderId, or cfOrderId is required',
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    let intent = null;
    if (paymentIntentId) {
      intent = await this.prisma.paymentIntent.findUnique({
        where: { id: paymentIntentId },
        include: {
          customerOrder: { include: { vendorOrders: true } },
        },
      });
    } else if (targetOrderId) {
      intent = await this.prisma.paymentIntent.findFirst({
        where: { customerOrderId: targetOrderId },
        orderBy: { createdAt: 'desc' },
        include: {
          customerOrder: { include: { vendorOrders: true } },
        },
      });
    } else if (cfOrderId) {
      intent = await this.prisma.paymentIntent.findFirst({
        where: {
          OR: [{ cashfreeOrderId: cfOrderId }, { gatewayOrderId: cfOrderId }],
        },
        include: {
          customerOrder: { include: { vendorOrders: true } },
        },
      });
    }

    if (!intent || !intent.customerOrder) {
      throw new AppError('Payment intent or order not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (intent.customerOrder.userId !== userId) {
      throw new AppError('Access denied to payment verification for this order', 403, ErrorCodes.FORBIDDEN);
    }

    if (intent.status === 'SUCCEEDED' || intent.customerOrder.paymentStatus === 'PAID') {
      return {
        verified: true,
        alreadyCaptured: true,
        paymentIntentId: intent.id,
        customerOrderId: intent.customerOrderId,
        orderNumber: intent.customerOrder.orderNumber,
        paymentStatus: 'PAID',
        orderStatus: intent.customerOrder.orderStatus,
        gatewayProvider: intent.gatewayProvider,
        gatewayStatus: 'PAID',
      };
    }

    if (intent.gatewayProvider === 'CASHFREE' && this.cashfreeAdapter) {
      let orderStatusRes = null;
      try {
        orderStatusRes = await this.cashfreeAdapter.getOrderStatus({ orderId: intent.id });
      } catch (err) {
        if (this.cashfreeAdapter.simulationMode) {
          return {
            verified: false,
            paymentIntentId: intent.id,
            customerOrderId: intent.customerOrderId,
            orderNumber: intent.customerOrder.orderNumber,
            paymentStatus: intent.customerOrder.paymentStatus,
            orderStatus: intent.customerOrder.orderStatus,
            gatewayProvider: 'CASHFREE',
            gatewayStatus: 'ACTIVE',
            message: 'Sandbox payment order is awaiting gateway confirmation or webhook delivery.',
          };
        }
        throw new AppError(
          err.message || 'Unable to reach Cashfree to verify payment status',
          502,
          ErrorCodes.EXTERNAL_SERVICE_ERROR
        );
      }

      const gatewayStatus = String(orderStatusRes?.orderStatus || 'ACTIVE').toUpperCase();
      let payments = [];
      try {
        payments = await this.cashfreeAdapter.getOrderPayments({ orderId: intent.id });
      } catch (_) {
        payments = [];
      }

      const successPayment = Array.isArray(payments)
        ? payments.find((p) => String(p.payment_status || '').toUpperCase() === 'SUCCESS')
        : null;

      if (gatewayStatus === 'PAID') {
        await this.corePaymentService.processWebhookEvent({
          gatewayProvider: 'CASHFREE',
          eventId: `verify_${intent.id}`,
          eventType: 'PAYMENT_SUCCESS_WEBHOOK',
          payload: {
            paymentIntentId: intent.id,
            order_id: intent.id,
            capturedAmount: orderStatusRes.orderAmount,
            currency: orderStatusRes.currency || intent.currency,
            gatewayTransactionId: successPayment?.cf_payment_id
              ? String(successPayment.cf_payment_id)
              : `cf_verify_${intent.id}`,
            method: successPayment?.payment_group || intent.paymentMethodType || 'ONLINE',
          },
        });

        const updatedOrder = await this.prisma.customerOrder.findUnique({
          where: { id: intent.customerOrderId },
          select: { id: true, orderNumber: true, paymentStatus: true, orderStatus: true },
        });

        return {
          verified: true,
          alreadyCaptured: false,
          paymentIntentId: intent.id,
          customerOrderId: intent.customerOrderId,
          orderNumber: updatedOrder?.orderNumber || intent.customerOrder.orderNumber,
          paymentStatus: updatedOrder?.paymentStatus || 'PAID',
          orderStatus: updatedOrder?.orderStatus || intent.customerOrder.orderStatus,
          gatewayProvider: 'CASHFREE',
          gatewayStatus: 'PAID',
        };
      }

      if (['EXPIRED', 'TERMINATED', 'FAILED', 'CANCELLED'].includes(gatewayStatus)) {
        const failedPayment = Array.isArray(payments)
          ? payments.find((p) => ['FAILED', 'USER_DROPPED', 'CANCELLED'].includes(String(p.payment_status || '').toUpperCase()))
          : null;
        await this.corePaymentService.processWebhookEvent({
          gatewayProvider: 'CASHFREE',
          eventId: `verify_fail_${intent.id}_${gatewayStatus}`,
          eventType: 'PAYMENT_FAILED_WEBHOOK',
          payload: {
            paymentIntentId: intent.id,
            order_id: intent.id,
            error: failedPayment?.payment_message || `Cashfree order ${gatewayStatus.toLowerCase()}`,
          },
        });

        return {
          verified: false,
          paymentIntentId: intent.id,
          customerOrderId: intent.customerOrderId,
          orderNumber: intent.customerOrder.orderNumber,
          paymentStatus: 'FAILED',
          orderStatus: intent.customerOrder.orderStatus,
          gatewayProvider: 'CASHFREE',
          gatewayStatus,
          message: failedPayment?.payment_message || `Payment ${gatewayStatus.toLowerCase()} at Cashfree.`,
        };
      }

      return {
        verified: false,
        paymentIntentId: intent.id,
        customerOrderId: intent.customerOrderId,
        orderNumber: intent.customerOrder.orderNumber,
        paymentStatus: intent.customerOrder.paymentStatus,
        orderStatus: intent.customerOrder.orderStatus,
        gatewayProvider: 'CASHFREE',
        gatewayStatus,
        message: 'Payment has not completed at Cashfree yet. Complete payment in checkout or try again.',
      };
    }

    return {
      verified: false,
      paymentIntentId: intent.id,
      customerOrderId: intent.customerOrderId,
      orderNumber: intent.customerOrder.orderNumber,
      paymentStatus: intent.customerOrder.paymentStatus,
      orderStatus: intent.customerOrder.orderStatus,
      gatewayProvider: intent.gatewayProvider,
      gatewayStatus: intent.status,
      message: 'Payment confirmation pending from payment gateway.',
    };
  }

  /**
   * Processes gateway webhook event with signature verification, idempotency,
   * reservation consumption, and late-payment refund reconciliation.
   * 
   * @param {Object} params
   * @param {string} params.gatewayProvider
   * @param {string} params.eventId
   * @param {string} params.eventType
   * @param {Object} params.payload
   * @param {string|Buffer} [params.rawBody]
   * @param {string} [params.signature]
   * @param {string|number} [params.timestamp]
   * @param {Object} [params.headers]
   * @param {Array<string>} [params.reservationIds]
   */
  async processWebhook({
    gatewayProvider,
    eventId,
    eventType,
    payload,
    rawBody = null,
    signature = null,
    timestamp = null,
    headers = {},
    reservationIds = [],
    requireSignature = false,
  }) {
    // 1. Fail-closed signature verification:
    // Cashfree and HTTP webhook callers (requireSignature=true) MUST provide rawBody + signature.
    const normalizedProvider = (gatewayProvider || '').toUpperCase();
    const mustVerifySignature = requireSignature || normalizedProvider === 'CASHFREE';

    if (mustVerifySignature) {
      if (!rawBody || !signature) {
        throw new AppError(
          'Missing webhook signature or raw request body',
          401,
          ErrorCodes.UNAUTHORIZED
        );
      }
      if (normalizedProvider === 'CASHFREE' && !timestamp && !headers['x-webhook-timestamp'] && !headers['X-Webhook-Timestamp']) {
        throw new AppError(
          'Missing Cashfree webhook timestamp header (x-webhook-timestamp)',
          401,
          ErrorCodes.UNAUTHORIZED
        );
      }
    }

    if (mustVerifySignature || (signature && rawBody)) {
      let isValid = false;
      try {
        isValid = this.corePaymentService.verifyWebhookSignature({
          gatewayProvider,
          rawBody,
          signature,
          timestamp,
          headers,
        });
      } catch (err) {
        throw new AppError(
          err?.message || 'Invalid webhook signature',
          401,
          ErrorCodes.UNAUTHORIZED
        );
      }
      if (!isValid) {
        throw new AppError('Invalid webhook signature', 401, ErrorCodes.UNAUTHORIZED);
      }
    }

    // 2. Delegate to Core Payment Service for atomic state machine processing
    return this.corePaymentService.processWebhookEvent({
      gatewayProvider,
      eventId,
      eventType,
      payload,
      reservationIds,
    });
  }

  /**
   * Retrieves payment status for a customer order.
   * 
   * @param {string} orderId
   * @param {string} [userId]
   */
  async getPaymentStatus(orderId, userId = null) {
    const order = await this.prisma.customerOrder.findUnique({
      where: { id: orderId },
      include: {
        paymentIntents: {
          orderBy: { createdAt: 'desc' },
          include: { allocations: true, refunds: true },
        },
      },
    });

    if (!order) {
      throw new AppError('Order not found', 404, ErrorCodes.NOT_FOUND);
    }
    if (userId && order.userId !== userId) {
      throw new AppError('Access denied to order', 403, ErrorCodes.FORBIDDEN);
    }

    return {
      customerOrderId: order.id,
      orderNumber: order.orderNumber,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
      totalAmount: order.totalAmount,
      currency: order.currency,
      paymentIntents: order.paymentIntents,
    };
  }

  /**
   * Generates a unique, fixed-amount, single-use dynamic UPI QR code
   * for a specific vendor suborder at the customer doorstep.
   * Cash collection is strictly prohibited.
   * 
   * @param {Object} params
   * @param {string} params.suborderId - Vendor suborder UUID
   * @param {string} [params.userId] - Delivery agent or staff user ID
   * @param {boolean} [params.forceRefresh=false] - Invalidate previous unpaid QR and issue fresh one
   */
  async generatePodQrForSuborder({ suborderId, userId = null, forceRefresh = false, gatewayProvider = null }) {
    const suborder = await this.prisma.vendorOrder.findUnique({
      where: { id: suborderId },
      include: {
        customerOrder: true,
        vendor: true,
        branch: true,
      },
    });

    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (suborder.paymentStatus === 'PAID') {
      throw new AppError('Suborder has already been paid and settled', 400, ErrorCodes.BAD_REQUEST);
    }

    // Cash check invariant: cash collection is strictly forbidden
    // Digital POD is 100% digital UPI collection at the doorstep
    const activeQr = await this.paymentRepo.getActivePodQrForSuborder(suborderId);

    if (activeQr && !forceRefresh) {
      return {
        qrCodeId: activeQr.qrCodeId,
        qrPayload: activeQr.qrPayload,
        amount: activeQr.amount,
        currency: activeQr.currency,
        status: activeQr.status,
        expiresAt: activeQr.expiresAt,
        suborderId: suborder.id,
        vendorOrderNumber: suborder.vendorOrderNumber,
        customerOrderId: suborder.customerOrderId,
        gatewayProvider: activeQr.gatewayProvider,
        isSingleUse: true,
        isFixedAmount: true,
        cashPaymentAllowed: false,
        message: 'Active doorstep QR code retrieved. Present to customer for UPI scan.',
      };
    }

    // If active QR exists and refresh requested, first check provider status
    if (activeQr && forceRefresh) {
      await this.paymentRepo.invalidateDoorstepPodQr({
        qrId: activeQr.id,
        reason: 'REPLACED_BY_DELIVERY_AGENT',
      });
    }

    const effectiveGatewayProvider =
      gatewayProvider || (process.env.CASHFREE_DIGITAL_POD_QR_ENABLED === 'true' ? 'CASHFREE' : 'RAZORPAY');

    let qrCodeId = `qr_pod_${crypto.randomBytes(12).toString('hex')}`;
    let qrPayload = '';
    let qrImageUrl = null;
    let cfOrderId = null;
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15-minute doorstep window

    if (effectiveGatewayProvider === 'CASHFREE' && this.cashfreeAdapter) {
      const amountPaise = Math.round(Number(suborder.totalAmount) * 100);
      const cfQrRes = await this.cashfreeAdapter.createDynamicQr({
        orderId: `pod_${suborder.id.slice(0, 8)}_${Date.now()}`,
        amountPaise,
        currency: suborder.currency || 'INR',
        customer: {
          id: suborder.customerOrder?.userId || 'cust_pod',
          name:
            suborder.customerOrder?.shippingAddressSnapshot?.recipientName ||
            suborder.customerOrder?.shippingAddressSnapshot?.fullName ||
            'Wynkie Customer',
          phone:
            suborder.customerOrder?.shippingAddressSnapshot?.recipientPhone ||
            suborder.customerOrder?.shippingAddressSnapshot?.phoneNumber ||
            '9999999999',
        },
        expiryMinutes: 15,
      });

      qrCodeId = cfQrRes.qrCodeId;
      qrPayload = cfQrRes.qrPayload;
      qrImageUrl = cfQrRes.qrImageUrl;
      cfOrderId = cfQrRes.cfOrderId;
    } else {
      const vendorName = suborder.vendor?.name || 'Merchant';
      const txRef = `pod_${suborder.id.slice(0, 8)}_${Date.now()}`;
      qrPayload = `upi://pay?pa=wynkie.pod@icici&pn=Wynkie+${encodeURIComponent(vendorName)}&am=${suborder.totalAmount.toString()}&cu=INR&tr=${txRef}&tn=Suborder+${suborder.vendorOrderNumber}`;
    }

    // Create suborder payment intent
    const idempotencyKey = `pod_intent_${suborder.id}_${Date.now()}`;
    const suborderIntent = await this.prisma.paymentIntent.create({
      data: {
        customerOrderId: suborder.customerOrderId,
        vendorOrderId: suborder.id,
        gatewayProvider: effectiveGatewayProvider,
        amount: suborder.totalAmount,
        currency: suborder.currency || 'INR',
        status: 'AWAITING_DOORSTEP_QR_PAYMENT',
        paymentMethodType: 'DIGITAL_POD_UPI',
        cashfreeOrderId: cfOrderId,
        idempotencyKey,
      },
    });

    // Create DoorstepPodQr record
    const doorstepQr = await this.paymentRepo.createDoorstepPodQr({
      vendorOrderId: suborder.id,
      customerOrderId: suborder.customerOrderId,
      paymentIntentId: suborderIntent.id,
      qrCodeId,
      qrPayload,
      amount: suborder.totalAmount,
      currency: suborder.currency || 'INR',
      expiresAt,
      gatewayProvider: effectiveGatewayProvider,
      cashfreeOrderId: cfOrderId,
    });

    // Update suborder status
    await this.prisma.vendorOrder.update({
      where: { id: suborder.id },
      data: {
        paymentStatus: 'AWAITING_DOORSTEP_QR_PAYMENT',
      },
    });

    return {
      qrCodeId: doorstepQr.qrCodeId,
      qrPayload: doorstepQr.qrPayload,
      qrImageUrl,
      amount: doorstepQr.amount,
      currency: doorstepQr.currency,
      status: doorstepQr.status,
      expiresAt: doorstepQr.expiresAt,
      suborderId: suborder.id,
      vendorOrderNumber: suborder.vendorOrderNumber,
      customerOrderId: suborder.customerOrderId,
      gatewayProvider: effectiveGatewayProvider,
      isSingleUse: true,
      isFixedAmount: true,
      cashPaymentAllowed: false,
      message: 'Single-use dynamic UPI QR code generated. Payment must be verified via gateway webhook.',
    };
  }

  /**
   * Verifies payment with the gateway provider for a suborder QR code.
   * Never accepts screenshot, frontend callback, or delivery-agent assertions.
   * Relies strictly on provider verification.
   * 
   * @param {Object} params
   * @param {string} params.suborderId
   * @param {string} [params.qrCodeId]
   * @param {Object} [params.mockProviderConfirmation] - For test harness verification
   */
  async verifyPodPayment({ suborderId, qrCodeId = null, mockProviderConfirmation = null }) {
    const suborder = await this.prisma.vendorOrder.findUnique({
      where: { id: suborderId },
      include: {
        customerOrder: {
          include: { vendorOrders: true },
        },
      },
    });

    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (suborder.paymentStatus === 'PAID') {
      return {
        isPaid: true,
        suborderId: suborder.id,
        paymentStatus: 'PAID',
        fulfillmentStatus: suborder.fulfillmentStatus,
        message: 'Suborder is already confirmed paid',
      };
    }

    const qrRecord = qrCodeId
      ? await this.paymentRepo.findDoorstepPodQr(qrCodeId)
      : await this.paymentRepo.getActivePodQrForSuborder(suborderId);

    if (!qrRecord) {
      throw new AppError('No active QR code found for this suborder', 404, ErrorCodes.NOT_FOUND);
    }

    if (qrRecord.vendorOrderId && qrRecord.vendorOrderId !== suborder.id) {
      throw new AppError('QR code does not belong to this vendor suborder', 400, ErrorCodes.BAD_REQUEST);
    }

    const expectedAmount = Number(suborder.totalAmount);
    const qrAmount = Number(qrRecord.amount);
    if (Number.isFinite(expectedAmount) && Number.isFinite(qrAmount) && Math.abs(expectedAmount - qrAmount) > 0.01) {
      throw new AppError('QR payment amount mismatch with suborder total', 400, ErrorCodes.BAD_REQUEST);
    }

    if (
      qrRecord.currency &&
      suborder.currency &&
      String(qrRecord.currency).toUpperCase() !== String(suborder.currency).toUpperCase()
    ) {
      throw new AppError('QR currency mismatch with suborder currency', 400, ErrorCodes.BAD_REQUEST);
    }

    // Never trust client-supplied confirmation in non-test environments
    const allowMock = process.env.NODE_ENV === 'test';
    let isConfirmedByProvider = allowMock ? Boolean(mockProviderConfirmation?.isPaid) : false;
    let providerTxId = allowMock ? mockProviderConfirmation?.gatewayTransactionId || null : null;

    if (!isConfirmedByProvider && qrRecord.gatewayProvider === 'CASHFREE' && this.cashfreeAdapter) {
      try {
        const tnMatch = String(qrRecord.qrPayload || '').match(/(?:^|[?&])tn=(?:Suborder|Order)_([^&]+)/);
        const merchantOrderId = tnMatch ? decodeURIComponent(tnMatch[1]) : null;
        const candidateIds = Array.from(
          new Set([merchantOrderId, qrRecord.cashfreeOrderId, qrRecord.qrCodeId].filter(Boolean))
        );

        let orderStatus = null;
        for (const candidateId of candidateIds) {
          try {
            orderStatus = await this.cashfreeAdapter.getOrderStatus({ orderId: candidateId });
            if (orderStatus?.orderStatus === 'PAID') break;
          } catch (_) {
            // Try next candidate identifier (merchant order_id vs cfOrderId)
          }
        }

        const providerAmount = orderStatus?.orderAmount != null ? Number(orderStatus.orderAmount) : expectedAmount;
        if (orderStatus?.orderStatus === 'PAID' && Math.abs(providerAmount - expectedAmount) <= 0.01) {
          isConfirmedByProvider = true;
          providerTxId = orderStatus.paymentId || `cf_tx_${qrRecord.qrCodeId}`;
        }
      } catch (_) {
        isConfirmedByProvider = false;
      }
    }

    if (!isConfirmedByProvider) {
      return {
        isPaid: false,
        suborderId: suborder.id,
        paymentStatus: suborder.paymentStatus,
        status: qrRecord.status,
        message: 'Payment has not yet been confirmed by payment gateway. Awaiting customer scan and UPI authorization.',
      };
    }

    const gatewayTransactionId =
      providerTxId || mockProviderConfirmation?.gatewayTransactionId || `tx_${crypto.randomBytes(8).toString('hex')}`;

    return this.prisma.$transaction(async (tx) => {
      const currentSuborder = await tx.vendorOrder.findUnique({
        where: { id: suborder.id },
        select: { id: true, paymentStatus: true, fulfillmentStatus: true },
      });
      if (currentSuborder?.paymentStatus === 'PAID') {
        return {
          isPaid: true,
          suborderId: suborder.id,
          paymentStatus: 'PAID',
          fulfillmentStatus: currentSuborder.fulfillmentStatus,
          message: 'Suborder is already confirmed paid',
        };
      }

      // 1. Consume stock reservation
      const checkoutSessionId = suborder.customerOrder?.checkoutSessionId;
      if (checkoutSessionId) {
        const reservations = await tx.stockReservation.findMany({
          where: {
            checkoutSessionId,
            branchId: suborder.branchId,
            reservationStatus: { in: ['ORDER_COMMITTED', 'PENDING', 'ACTIVE'] },
          },
        });
        for (const res of reservations) {
          await this.inventoryRepo.consumeReservation({
            reservationId: res.id,
            orderId: suborder.customerOrderId,
            tx,
          });
        }
      }

      // 2. Record suborder payment success
      const result = await this.paymentRepo.recordSuborderPaymentSuccess({
        vendorOrderId: suborder.id,
        doorstepPodQrId: qrRecord.id,
        paymentIntentId: qrRecord.paymentIntentId,
        gatewayTransactionId,
        paymentMethodType: 'DIGITAL_POD_UPI',
        tx,
      });

      // 3. Post double-entry ledger entries for this suborder
      await this.ledgerRepo.postOrderPaymentLedger({
        vendorOrder: suborder,
        tx,
      });

      return {
        isPaid: true,
        suborderId: suborder.id,
        paymentStatus: 'PAID',
        fulfillmentStatus: 'DELIVERED',
        parentPaymentStatus: result.parentPaymentStatus,
        parentOrderStatus: result.parentOrderStatus,
        message: 'Doorstep UPI payment verified by provider. Suborder marked PAID and DELIVERED.',
      };
    });
  }

  /**
   * Closes / invalidates an active QR code safely.
   * 
   * @param {Object} params
   * @param {string} params.suborderId
   * @param {string} [params.reason='CLOSED_BY_AGENT']
   */
  async invalidatePodQrForSuborder({ suborderId, reason = 'CLOSED_BY_AGENT' }) {
    const activeQr = await this.paymentRepo.getActivePodQrForSuborder(suborderId);
    if (!activeQr) {
      throw new AppError('No active QR code found to invalidate', 404, ErrorCodes.NOT_FOUND);
    }

    return this.paymentRepo.invalidateDoorstepPodQr({
      qrId: activeQr.id,
      reason,
    });
  }

  /**
   * Onboard or update vendor for Cashfree Easy Split settlement.
   */
  async onboardVendorForEasySplit({
    vendorId,
    name,
    email,
    phone,
    bankAccount = null,
    ifsc = null,
    upiId = null,
    scheduleOption = 1,
  }) {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
    });
    if (!vendor) {
      throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
    }

    const effectiveName = name || vendor.legalName || vendor.tradeName;
    const effectiveEmail = email || vendor.primaryContactEmail;
    const effectivePhone = phone || vendor.primaryContactPhone;

    const cfVendor = await this.cashfreeAdapter.createVendor({
      vendorId: vendor.id,
      name: effectiveName,
      email: effectiveEmail,
      phone: effectivePhone,
      bankAccount,
      ifsc,
      upiId,
      scheduleOption,
    });

    await this.paymentRepo.updateVendorCashfreeStatus({
      vendorId: vendor.id,
      cashfreeVendorId: cfVendor.vendorId,
      cashfreeStatus: cfVendor.status || 'ACTIVE',
    });

    return {
      vendorId: vendor.id,
      cashfreeVendorId: cfVendor.vendorId,
      status: cfVendor.status,
      message: 'Vendor onboarded to Cashfree Easy Split successfully',
    };
  }

  /**
   * Retrieve vendor Easy Split onboarding & settlement status.
   */
  async getVendorEasySplitStatus(vendorId) {
    const vendor = await this.paymentRepo.getVendorCashfreeStatus(vendorId);
    if (!vendor) {
      throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
    }

    let cfDetails = null;
    if (vendor.cashfreeVendorId) {
      try {
        cfDetails = await this.cashfreeAdapter.getVendor({ vendorId: vendor.cashfreeVendorId });
      } catch (err) {
        cfDetails = { status: vendor.cashfreeStatus || 'ACTIVE', error: err.message };
      }
    }

    return {
      vendorId: vendor.id,
      legalName: vendor.legalName,
      tradeName: vendor.tradeName,
      cashfreeVendorId: vendor.cashfreeVendorId,
      cashfreeStatus: vendor.cashfreeStatus,
      providerDetails: cfDetails,
    };
  }

  /**
   * Triggers Easy Split for a captured payment intent across its child vendor suborders.
   */
  async triggerOrderSplit({ paymentIntentId, customSplits = null }) {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: paymentIntentId },
      include: {
        customerOrder: {
          include: {
            vendorOrders: true,
          },
        },
        allocations: true,
      },
    });

    if (!intent) {
      throw new AppError('Payment intent not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (intent.status !== 'SUCCEEDED') {
      throw new AppError('Cannot split payment that has not succeeded', 400, ErrorCodes.BAD_REQUEST);
    }

    const orderIdToSplit = intent.cashfreeOrderId || intent.id;
    const vendorOrders = intent.customerOrder?.vendorOrders || [];

    const splits =
      customSplits ||
      vendorOrders.map((vo) => ({
        vendorId: vo.vendorId,
        amount: Number(vo.vendorPayoutAmount || vo.totalAmount),
      }));

    const splitRes = await this.cashfreeAdapter.splitAfterPayment({
      orderId: orderIdToSplit,
      splits,
    });

    // Update payment allocations in database
    await this.prisma.$transaction(async (tx) => {
      for (const vo of vendorOrders) {
        await this.paymentRepo.updatePaymentAllocationSplit({
          paymentIntentId: intent.id,
          vendorOrderId: vo.id,
          splitStatus: 'SPLIT_CREATED',
          cashfreeSplitId: splitRes.splitId,
          settlementStatus: 'UNSETTLED',
          tx,
        });
      }
    });

    return {
      paymentIntentId: intent.id,
      orderId: orderIdToSplit,
      splitId: splitRes.splitId,
      status: splitRes.status,
      splits: splitRes.splits,
    };
  }

  /**
   * Retrieves Easy Split details for an order from Cashfree & local allocations.
   */
  async getOrderSplitDetails(paymentIntentId) {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: paymentIntentId },
      include: {
        allocations: {
          include: {
            vendorOrder: {
              include: { vendor: true },
            },
          },
        },
      },
    });

    if (!intent) {
      throw new AppError('Payment intent not found', 404, ErrorCodes.NOT_FOUND);
    }

    const orderIdToQuery = intent.cashfreeOrderId || intent.id;
    let providerSplit = null;
    try {
      providerSplit = await this.cashfreeAdapter.getSplitDetails({ orderId: orderIdToQuery });
    } catch (err) {
      providerSplit = { error: err.message };
    }

    return {
      paymentIntentId: intent.id,
      cashfreeOrderId: intent.cashfreeOrderId,
      allocations: intent.allocations,
      providerSplit,
    };
  }

  /**
   * Initiate a split-aware refund apportioned to specific vendor suborders.
   */
  async initiateSplitRefund({
    refundId,
    vendorOrderId,
    paymentIntentId,
    amount,
    reason = 'Customer cancellation or return',
  }) {
    const intent = await this.prisma.paymentIntent.findUnique({
      where: { id: paymentIntentId },
    });
    if (!intent) {
      throw new AppError('Payment intent not found', 404, ErrorCodes.NOT_FOUND);
    }

    const suborder = await this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
    });
    if (!suborder) {
      throw new AppError('Vendor order not found', 404, ErrorCodes.NOT_FOUND);
    }

    const refundAmountDecimal = Number(amount);
    const amountPaise = Math.round(refundAmountDecimal * 100);
    const orderId = intent.cashfreeOrderId || intent.id;

    const cfRefundRes = await this.cashfreeAdapter.createRefund({
      refundId,
      orderId,
      amountPaise,
      reason,
      splits: [
        {
          vendorId: suborder.vendorId,
          amountPaise,
        },
      ],
    });

    // Update allocation adjustment in database
    await this.paymentRepo.updatePaymentAllocationSplit({
      paymentIntentId: intent.id,
      vendorOrderId: suborder.id,
      splitStatus: 'ADJUSTED_REFUND',
      settlementStatus: 'REFUND_DEDUCTED',
    });

    return {
      refundId,
      cfRefundId: cfRefundRes.cfRefundId,
      orderId,
      refundAmount: cfRefundRes.refundAmount,
      refundStatus: cfRefundRes.refundStatus,
      vendorOrderId: suborder.id,
    };
  }
}

module.exports = PaymentService;

