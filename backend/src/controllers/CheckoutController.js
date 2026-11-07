// =========================================================================
// ONE KEEP — Checkout Controller
// HTTP request handling and response mapping for checkout flows
// =========================================================================

class CheckoutController {
  /**
   * @param {import('../services/CheckoutService')} checkoutService
   */
  constructor(checkoutService) {
    this.checkoutService = checkoutService;
  }

  /**
   * POST /api/v1/checkout/session
   */
  async createSession(req, res) {
    try {
      const {
        userId,
        cartId,
        shippingAddressId,
        billingAddressId,
        items,
        deliveryFeeAmount,
        discountAmount,
        reservationTtlMinutes,
      } = req.body;

      const result = await this.checkoutService.initiateCheckout({
        userId,
        cartId,
        shippingAddressId,
        billingAddressId,
        items,
        deliveryFeeAmount,
        discountAmount,
        reservationTtlMinutes,
      });

      return res.status(201).json({
        success: true,
        data: result,
      });
    } catch (err) {
      const status = err.message.startsWith('INSUFFICIENT_STOCK') ? 409 : 400;
      return res.status(status).json({
        success: false,
        error: err.message,
      });
    }
  }

  /**
   * POST /api/v1/checkout/place-order
   */
  async placeOrder(req, res) {
    try {
      const { checkoutSessionId } = req.body;
      const order = await this.checkoutService.placeOrderFromCheckout({
        checkoutSessionId,
      });

      return res.status(200).json({
        success: true,
        data: order,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message,
      });
    }
  }
}

module.exports = CheckoutController;
