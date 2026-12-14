// =========================================================================
// WYNKIE — Payment Controller (Part 6)
// HTTP endpoints for payment intents, webhook processing, and status checks
// =========================================================================

const PaymentService = require('./payment.service');
const DisputeService = require('../../services/DisputeService');
const {
  initiatePaymentSchema,
  webhookEventSchema,
  verifyPaymentSchema,
} = require('./payment.validation');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class PaymentController {
  /**
   * @param {PaymentService} [service]
   */
  constructor(service = null) {
    this.service = service || new PaymentService();
    this.disputeService = new DisputeService();

    this.initiatePayment = this.initiatePayment.bind(this);
    this.verifyPayment = this.verifyPayment.bind(this);
    this.handleWebhook = this.handleWebhook.bind(this);
    this.getOrderPaymentStatus = this.getOrderPaymentStatus.bind(this);
    this.onboardVendorForEasySplit = this.onboardVendorForEasySplit.bind(this);
    this.getVendorEasySplitStatus = this.getVendorEasySplitStatus.bind(this);
    this.getOrderSplitDetails = this.getOrderSplitDetails.bind(this);
    this.triggerOrderSplit = this.triggerOrderSplit.bind(this);
    this.handleDisputeWebhook = this.handleDisputeWebhook.bind(this);
    this.listDisputes = this.listDisputes.bind(this);
  }

  /**
   * POST /api/v1/payments/initiate
   * Initiates payment intent for order/checkout.
   */
  async initiatePayment(req, res, next) {
    try {
      const parsed = initiatePaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required to initiate payment', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const result = await this.service.initiatePayment({
        userId,
        checkoutSessionId: parsed.data.checkoutSessionId,
        customerOrderId: parsed.data.customerOrderId,
        paymentMethodType: parsed.data.paymentMethodType,
        gatewayProvider: parsed.data.gatewayProvider,
        idempotencyKey: parsed.data.idempotencyKey,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/payments/verify
   * Verifies prepaid Cashfree payment status directly with gateway and settles order idempotently.
   */
  async verifyPayment(req, res, next) {
    try {
      const parsed = verifyPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required to verify payment', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const result = await this.service.verifyPrepaidPayment({
        userId,
        paymentIntentId: parsed.data.paymentIntentId,
        customerOrderId: parsed.data.customerOrderId,
        orderId: parsed.data.orderId,
        cfOrderId: parsed.data.cfOrderId,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/payments/webhook
   * Ingests and processes payment gateway webhooks idempotently.
   */
  async handleWebhook(req, res, next) {
    try {
      const isCashfreeRoute = Boolean(req.path && req.path.toLowerCase().includes('cashfree'));
      let gatewayProvider = isCashfreeRoute ? 'CASHFREE' : req.body?.gatewayProvider;
      let signature = null;
      const timestamp = req.headers['x-webhook-timestamp'] || req.headers['X-Webhook-Timestamp'] || null;

      if (isCashfreeRoute || req.headers['x-webhook-signature'] || req.headers['X-Webhook-Signature']) {
        gatewayProvider = isCashfreeRoute ? 'CASHFREE' : (gatewayProvider || 'CASHFREE');
        signature = req.headers['x-webhook-signature'] || req.headers['X-Webhook-Signature'] || null;
      } else if (req.headers['x-razorpay-signature']) {
        gatewayProvider = gatewayProvider || 'RAZORPAY';
        signature = req.headers['x-razorpay-signature'];
      } else if (req.headers['stripe-signature']) {
        gatewayProvider = gatewayProvider || 'STRIPE';
        signature = req.headers['stripe-signature'];
      }

      if (!req.rawBody || !signature) {
        throw new AppError(
          'Missing webhook signature or raw request body',
          401,
          ErrorCodes.UNAUTHORIZED
        );
      }

      if ((gatewayProvider || '').toUpperCase() === 'CASHFREE' && !timestamp) {
        throw new AppError(
          'Missing Cashfree webhook timestamp header (x-webhook-timestamp)',
          401,
          ErrorCodes.UNAUTHORIZED
        );
      }

      const eventId =
        req.body?.eventId ||
        req.body?.event_id ||
        req.body?.id ||
        req.headers['x-razorpay-event-id'] ||
        req.headers['stripe-event-id'] ||
        req.headers['x-cashfree-event-id'] ||
        `evt_${Date.now()}`;

      const eventType =
        req.body?.eventType ||
        req.body?.event_type ||
        req.body?.type ||
        req.body?.event ||
        'payment_intent.succeeded';

      const payload = req.body?.payload || req.body?.data || req.body;

      const result = await this.service.processWebhook({
        gatewayProvider: gatewayProvider || 'RAZORPAY',
        eventId,
        eventType,
        payload,
        rawBody: req.rawBody,
        signature,
        timestamp,
        headers: req.headers,
        reservationIds: req.body?.reservationIds || [],
        requireSignature: true,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/payments/order/:orderId
   * Retrieves payment status and allocations for customer order.
   */
  async getOrderPaymentStatus(req, res, next) {
    try {
      const { orderId } = req.params;
      const userId = req.auth?.userId || null;

      const status = await this.service.getPaymentStatus(orderId, userId);

      return res.status(200).json({
        success: true,
        data: status,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/payments/vendors/onboard-split
   * Onboards or updates vendor for Cashfree Easy Split settlement.
   */
  async onboardVendorForEasySplit(req, res, next) {
    try {
      const { vendorId: bodyVendorId, name, email, phone, bankAccount, ifsc, upiId, scheduleOption } = req.body;
      const vendorId = req.auth?.isCoreAdmin ? (bodyVendorId || req.vendorScopeId) : req.vendorScopeId;
      if (!vendorId) {
        throw new AppError('vendorId is required', 400, ErrorCodes.BAD_REQUEST);
      }
      if (!req.auth?.isCoreAdmin && bodyVendorId && bodyVendorId !== vendorId) {
        throw new AppError('Unauthorized: cannot onboard another vendor for Easy Split', 403, ErrorCodes.FORBIDDEN);
      }

      const result = await this.service.onboardVendorForEasySplit({
        vendorId,
        name,
        email,
        phone,
        bankAccount,
        ifsc,
        upiId,
        scheduleOption,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/payments/vendors/:vendorId/split-status
   * Retrieves vendor Easy Split onboarding & settlement status.
   */
  async getVendorEasySplitStatus(req, res, next) {
    try {
      const { vendorId } = req.params;
      const status = await this.service.getVendorEasySplitStatus(vendorId);

      return res.status(200).json({
        success: true,
        data: status,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/payments/split/:paymentIntentId
   * Triggers post-payment split across suborders.
   */
  async triggerOrderSplit(req, res, next) {
    try {
      const { paymentIntentId } = req.params;
      const { customSplits } = req.body;

      const result = await this.service.triggerOrderSplit({
        paymentIntentId,
        customSplits,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/payments/split/:paymentIntentId
   * Retrieves split details for a payment intent.
   */
  async getOrderSplitDetails(req, res, next) {
    try {
      const { paymentIntentId } = req.params;
      const result = await this.service.getOrderSplitDetails(paymentIntentId);

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/payments/disputes/webhook
   * Ingest payment dispute or chargeback webhook from gateway (API-FIN-13)
   */
  async handleDisputeWebhook(req, res, next) {
    try {
      let gatewayProvider = null;
      let signature = null;
      const timestamp = req.headers['x-webhook-timestamp'] || req.headers['X-Webhook-Timestamp'] || null;

      if (req.headers['x-webhook-signature'] || req.headers['X-Webhook-Signature']) {
        gatewayProvider = 'CASHFREE';
        signature = req.headers['x-webhook-signature'] || req.headers['X-Webhook-Signature'];
      } else if (req.headers['x-razorpay-signature']) {
        gatewayProvider = 'RAZORPAY';
        signature = req.headers['x-razorpay-signature'];
      } else if (req.headers['stripe-signature']) {
        gatewayProvider = 'STRIPE';
        signature = req.headers['stripe-signature'];
      }

      if (!gatewayProvider || !req.rawBody || !signature) {
        throw new AppError(
          'Missing dispute webhook signature, supported gateway header, or raw request body',
          401,
          ErrorCodes.UNAUTHORIZED
        );
      }

      if (gatewayProvider === 'CASHFREE' && !timestamp) {
        throw new AppError(
          'Missing Cashfree webhook timestamp header (x-webhook-timestamp)',
          401,
          ErrorCodes.UNAUTHORIZED
        );
      }

      // Verify cryptographic signature + timestamp replay window BEFORE any dispute/ledger write
      const corePayment = this.service?.corePaymentService || this.service;
      if (!corePayment || typeof corePayment.verifyWebhookSignature !== 'function') {
        throw new AppError('Payment signature verifier unavailable', 503, ErrorCodes.SERVICE_UNAVAILABLE);
      }
      if (gatewayProvider === 'RAZORPAY' && !process.env.RAZORPAY_WEBHOOK_SECRET) {
        throw new AppError('Razorpay webhook secret not configured', 401, ErrorCodes.UNAUTHORIZED);
      }
      if (gatewayProvider === 'STRIPE' && !process.env.STRIPE_WEBHOOK_SECRET) {
        throw new AppError('Stripe webhook secret not configured', 401, ErrorCodes.UNAUTHORIZED);
      }

      let isValidSig = false;
      try {
        isValidSig = corePayment.verifyWebhookSignature({
          gatewayProvider,
          rawBody: req.rawBody,
          signature,
          timestamp,
          headers: req.headers,
        });
      } catch (sigErr) {
        throw new AppError(sigErr.message || 'Invalid dispute webhook signature', 401, ErrorCodes.UNAUTHORIZED);
      }
      if (!isValidSig) {
        throw new AppError('Invalid dispute webhook signature', 401, ErrorCodes.UNAUTHORIZED);
      }

      const eventId =
        req.body?.eventId ||
        req.body?.event_id ||
        req.body?.id ||
        req.headers['x-razorpay-event-id'] ||
        req.headers['stripe-event-id'] ||
        req.headers['x-cashfree-event-id'] ||
        null;
      if (!eventId || String(eventId).trim().length === 0) {
        throw new AppError('Missing deterministic dispute webhook eventId', 400, ErrorCodes.BAD_REQUEST);
      }

      const eventType = String(req.body?.eventType || req.body?.event_type || req.body?.type || 'DISPUTE_CREATED').trim();
      const payload = req.body?.payload || req.body?.data || req.body;

      const result = await this.disputeService.handleDisputeWebhook({
        gatewayProvider,
        eventId: String(eventId).trim(),
        eventType,
        payload,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/payments/disputes
   * List payment disputes
   */
  async listDisputes(req, res, next) {
    try {
      const vendorId = req.auth?.isCoreAdmin
        ? (req.query.vendorId || req.headers['x-vendor-id'] || null)
        : req.vendorScopeId;
      if (!req.auth?.isCoreAdmin && !vendorId) {
        throw new AppError('Vendor context required to list payment disputes', 403, ErrorCodes.FORBIDDEN);
      }
      const status = req.query.status || null;
      const limit = parseInt(req.query.limit || '20', 10);
      const offset = parseInt(req.query.offset || '0', 10);

      const result = await this.disputeService.listDisputes({
        vendorId,
        status,
        limit,
        offset,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = PaymentController;
