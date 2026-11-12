// =========================================================================
// WYNKIE — Coupon HTTP Controller
// =========================================================================

const { CouponService } = require('./coupon.service');
const { validateCouponSchema, claimCouponSchema } = require('./coupon.validation');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class CouponController {
  constructor(service = null) {
    this.service = service || new CouponService();

    this.listAvailable = this.listAvailable.bind(this);
    this.listWallet = this.listWallet.bind(this);
    this.claimCoupon = this.claimCoupon.bind(this);
    this.validateCoupon = this.validateCoupon.bind(this);
  }

  async listAvailable(req, res, next) {
    try {
      const userId = req.auth?.userId || null;
      const cartId = req.query.cartId || null;
      const result = await this.service.listAvailableCoupons({ userId, cartId });
      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async listWallet(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
      }
      const result = await this.service.listCustomerWallet({ userId });
      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async claimCoupon(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
      }
      const parsed = claimCouponSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.service.claimCouponToWallet({
        userId,
        couponCode: parsed.data.couponCode,
      });
      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async validateCoupon(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required to validate a coupon', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const parsed = validateCouponSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.service.validateCouponForUser({
        userId,
        couponCode: parsed.data.couponCode,
        cartId: parsed.data.cartId,
        items: parsed.data.items,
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

module.exports = CouponController;
