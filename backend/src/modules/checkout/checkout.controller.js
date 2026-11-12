// =========================================================================
// WYNKIE — Checkout Controller (Part 6)
// HTTP endpoints for checkout quotes, sessions, and atomic reservations
// =========================================================================

const CheckoutService = require('./checkout.service');
const { checkoutQuoteSchema, checkoutCreateSchema } = require('./checkout.validation');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class CheckoutController {
  /**
   * @param {CheckoutService} [service]
   */
  constructor(service = null) {
    this.service = service || new CheckoutService();

    this.getQuote = this.getQuote.bind(this);
    this.createCheckout = this.createCheckout.bind(this);
    this.getSession = this.getSession.bind(this);
  }

  /**
   * POST /api/v1/checkout/quote
   * Generates server-authoritative checkout quote with multi-vendor decomposition.
   */
  async getQuote(req, res, next) {
    try {
      const parsed = checkoutQuoteSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required for checkout quote', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const quote = await this.service.getQuote({
        userId,
        cartId: parsed.data.cartId,
        items: parsed.data.items,
        shippingAddressId: parsed.data.shippingAddressId,
        destinationLatitude: parsed.data.destinationLatitude,
        destinationLongitude: parsed.data.destinationLongitude,
        couponCode: parsed.data.couponCode,
      });

      const { _couponMeta: _internalMeta, ...publicQuote } = quote || {};

      return res.status(200).json({
        success: true,
        data: publicQuote,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/checkout
   * Creates checkout session with frozen lines and 5-minute atomic stock reservations.
   */
  async createCheckout(req, res, next) {
    try {
      const parsed = checkoutCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required for checkout', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const result = await this.service.createCheckout({
        userId,
        cartId: parsed.data.cartId,
        items: parsed.data.items,
        shippingAddressId: parsed.data.shippingAddressId,
        billingAddressId: parsed.data.billingAddressId,
        reservationTtlMinutes: parsed.data.reservationTtlMinutes,
        deliveryFeeAmount: parsed.data.deliveryFeeAmount,
        discountAmount: parsed.data.discountAmount,
        couponCode: parsed.data.couponCode,
      });

      return res.status(201).json({
        success: true,
        data: {
          sessionToken: result.sessionToken,
          sessionId: result.session.id,
          expiresAt: result.expiresAt,
          totalAmount: result.session.totalAmount,
          currency: result.session.currency,
          subtotalAmount: result.session.subtotalAmount,
          deliveryFeeAmount: result.session.deliveryFeeAmount,
          packagingFeeAmount: result.session.packagingFeeAmount ?? '0.00',
          platformFeeAmount: result.session.platformFeeAmount ?? '0.00',
          taxAmount: result.session.taxAmount ?? '0.00',
          vendorDiscountAmount: result.session.vendorDiscountAmount ?? '0.00',
          platformCouponDiscount: result.session.platformCouponDiscount ?? '0.00',
          discountAmount: result.session.discountAmount ?? '0.00',
          appliedCouponCode: result.session.appliedCouponCode ?? null,
          itemCount: result.session.items.length,
          reservations: result.reservations.map((r) => ({
            reservationId: r.reservationId || r.id,
            expiresAt: r.expiresAt,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/checkout/:sessionToken
   * Retrieves active checkout session.
   */
  async getSession(req, res, next) {
    try {
      const { sessionToken } = req.params;
      const userId = req.auth?.userId || null;

      const session = await this.service.getSession(sessionToken, userId);

      return res.status(200).json({
        success: true,
        data: session,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CheckoutController;

