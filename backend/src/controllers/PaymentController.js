// =========================================================================
// ONE KEEP — Payment Controller
// HTTP request handling for payment intents and idempotent webhooks
// =========================================================================

class PaymentController {
  /**
   * @param {import('../services/PaymentService')} paymentService
   */
  constructor(paymentService) {
    this.paymentService = paymentService;
  }

  /**
   * POST /api/v1/payments/intent
   */
  async createIntent(req, res) {
    try {
      const { customerOrderId, gatewayProvider, idempotencyKey, amount, currency } = req.body;
      const intent = await this.paymentService.createPaymentIntent({
        customerOrderId,
        gatewayProvider,
        idempotencyKey,
        amount,
        currency,
      });

      return res.status(201).json({
        success: true,
        data: intent,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message,
      });
    }
  }

  /**
   * POST /api/v1/webhooks/gateway
   */
  async handleGatewayWebhook(req, res) {
    try {
      const gatewayProvider = req.headers['x-gateway-provider'] || 'RAZORPAY';
      const eventId = req.headers['x-event-id'] || req.body.id;
      const eventType = req.headers['x-event-type'] || req.body.event;
      const signature = req.headers['x-razorpay-signature'] || req.headers['stripe-signature'];
      const rawBody = req.rawBody || JSON.stringify(req.body);

      // Verify webhook signature (Audit Priority 3.16)
      this.paymentService.verifyWebhookSignature({
        gatewayProvider,
        rawBody,
        signature,
      });

      // Process webhook; reservations are resolved strictly server-side (Audit Priority 1.3)
      const result = await this.paymentService.processWebhookEvent({
        gatewayProvider,
        eventId,
        eventType,
        payload: req.body,
      });

      return res.status(200).json(result);
    } catch (err) {
      const status = err.message.startsWith('RESERVATION_EXPIRED_RACE') ? 409 : 500;
      return res.status(status).json({
        success: false,
        error: err.message,
      });
    }
  }
}

module.exports = PaymentController;
