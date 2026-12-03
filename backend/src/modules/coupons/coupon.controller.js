// =========================================================================
// WYNKIE — Coupon HTTP Controller
// =========================================================================

const { CouponService } = require('./coupon.service');
const {
  validateCouponSchema,
  claimCouponSchema,
  createVendorCouponSchema,
  createAdminCouponSchema,
  updateCouponStatusSchema,
} = require('./coupon.validation');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class CouponController {
  constructor(service = null) {
    this.service = service || new CouponService();

    this.listAvailable = this.listAvailable.bind(this);
    this.listWallet = this.listWallet.bind(this);
    this.claimCoupon = this.claimCoupon.bind(this);
    this.validateCoupon = this.validateCoupon.bind(this);
    this.listVendorCoupons = this.listVendorCoupons.bind(this);
    this.createVendorCoupon = this.createVendorCoupon.bind(this);
    this.updateVendorCouponStatus = this.updateVendorCouponStatus.bind(this);
    this.getVendorCouponRedemptions = this.getVendorCouponRedemptions.bind(this);
    this.listAdminCoupons = this.listAdminCoupons.bind(this);
    this.createAdminPlatformCoupon = this.createAdminPlatformCoupon.bind(this);
    this.updateAdminCouponStatus = this.updateAdminCouponStatus.bind(this);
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

  async listVendorCoupons(req, res, next) {
    try {
      const vendorId = req.vendorScopeId;
      const result = await this.service.listVendorCoupons(vendorId, {
        status: req.query.status || null,
        limit: req.query.limit || 50,
        offset: req.query.offset || 0,
      });
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async createVendorCoupon(req, res, next) {
    try {
      const vendorId = req.vendorScopeId;
      if (req.body?.fundingSource && String(req.body.fundingSource).toUpperCase() !== 'VENDOR') {
        throw new AppError(
          'Vendors cannot create platform-funded coupons; fundingSource must be VENDOR.',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      const parsed = createVendorCouponSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.createVendorCoupon(vendorId, parsed.data, req.auth?.userId);
      return res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async updateVendorCouponStatus(req, res, next) {
    try {
      const vendorId = req.vendorScopeId;
      const parsed = updateCouponStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.updateVendorCouponStatus(
        vendorId,
        req.params.id,
        parsed.data,
        req.auth?.userId
      );
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async getVendorCouponRedemptions(req, res, next) {
    try {
      const vendorId = req.vendorScopeId;
      const result = await this.service.getVendorCouponRedemptions(vendorId, req.params.id, {
        limit: req.query.limit || 50,
        offset: req.query.offset || 0,
      });
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async listAdminCoupons(req, res, next) {
    try {
      const result = await this.service.listAdminCoupons({
        status: req.query.status || null,
        fundingSource: req.query.fundingSource || null,
        limit: req.query.limit || 50,
        offset: req.query.offset || 0,
      });
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async createAdminPlatformCoupon(req, res, next) {
    try {
      const parsed = createAdminCouponSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.createAdminPlatformCoupon(parsed.data, req.auth?.userId);
      return res.status(201).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async updateAdminCouponStatus(req, res, next) {
    try {
      const parsed = updateCouponStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }
      const result = await this.service.updateAdminCouponStatus(req.params.id, parsed.data, req.auth?.userId);
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CouponController;
