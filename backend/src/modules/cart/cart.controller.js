// =========================================================================
// WYNKIE — Cart Controller (Part 6)
// HTTP endpoints for personal cart, guest cart token handling,
// line item management, and post-login cart merges
// =========================================================================

const CartService = require('./cart.service');
const {
  addItemSchema,
  updateQuantitySchema,
  mergeConfirmSchema,
  applyCartCouponSchema,
} = require('./cart.validation');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const GUEST_COOKIE_NAME = 'wynkie_guest_cart';
const GUEST_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

class CartController {
  /**
   * @param {CartService} [service]
   */
  constructor(service = null) {
    this.service = service || new CartService();

    this.getCart = this.getCart.bind(this);
    this.addItem = this.addItem.bind(this);
    this.updateQuantity = this.updateQuantity.bind(this);
    this.removeItem = this.removeItem.bind(this);
    this.clearCart = this.clearCart.bind(this);
    this.applyCoupon = this.applyCoupon.bind(this);
    this.removeCoupon = this.removeCoupon.bind(this);
    this.getMergePreview = this.getMergePreview.bind(this);
    this.executeMerge = this.executeMerge.bind(this);
  }

  /**
   * Extract guest token from Cookie header or X-Guest-Cart-Token header.
   * 
   * @private
   * @param {import('express').Request} req
   * @returns {string|null}
   */
  _extractGuestToken(req) {
    // 1. Check custom header (useful for mobile and API clients)
    const headerToken = req.headers['x-guest-cart-token'];
    if (headerToken && typeof headerToken === 'string' && headerToken.trim()) {
      return headerToken.trim();
    }

    // 2. Check Cookie
    const cookieHeader = req.headers.cookie;
    if (cookieHeader) {
      const cookies = cookieHeader.split(';').reduce((acc, pair) => {
        const [k, v] = pair.split('=');
        if (k && v) acc[k.trim()] = decodeURIComponent(v.trim());
        return acc;
      }, {});
      if (cookies[GUEST_COOKIE_NAME]) {
        return cookies[GUEST_COOKIE_NAME];
      }
    }

    return null;
  }

  /**
   * Attaches new guest token to response cookie and header if newly generated.
   * 
   * @private
   * @param {import('express').Response} res
   * @param {string} [rawGuestToken]
   * @param {boolean} [isNewGuestToken]
   */
  _handleGuestTokenResponse(res, rawGuestToken, isNewGuestToken) {
    if (isNewGuestToken && rawGuestToken) {
      res.setHeader('X-Guest-Cart-Token', rawGuestToken);
      res.cookie(GUEST_COOKIE_NAME, rawGuestToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: GUEST_COOKIE_MAX_AGE_MS,
        path: '/',
      });
    }
  }

  /**
   * GET /api/v1/cart
   * Retrieves active cart for current user or guest.
   */
  async getCart(req, res, next) {
    try {
      const userId = req.auth?.userId || null;
      const guestToken = this._extractGuestToken(req);

      const result = await this.service.getCartDetails({ userId, guestToken });
      this._handleGuestTokenResponse(res, result.rawGuestToken, result.isNewGuestToken);

      return res.status(200).json({
        success: true,
        data: {
          cart: result.cart,
          guestToken: result.rawGuestToken || null,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/cart/items
   * Adds an item to the current user or guest cart.
   */
  async addItem(req, res, next) {
    try {
      const parsed = addItemSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const userId = req.auth?.userId || null;
      const guestToken = this._extractGuestToken(req);

      const result = await this.service.addItem({
        userId,
        guestToken,
        listingVariantId: parsed.data.listingVariantId,
        branchId: parsed.data.branchId,
        quantity: parsed.data.quantity,
        selectedOptions: parsed.data.selectedOptions,
        notes: parsed.data.notes,
      });

      this._handleGuestTokenResponse(res, result.rawGuestToken, result.isNewGuestToken);

      return res.status(201).json({
        success: true,
        data: {
          item: result.item,
          cart: result.cart,
          guestToken: result.rawGuestToken || null,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/cart/items/:itemId
   * Updates an item's quantity or notes in the current cart.
   */
  async updateQuantity(req, res, next) {
    try {
      const parsed = updateQuantitySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const userId = req.auth?.userId || null;
      const guestToken = this._extractGuestToken(req);
      const { itemId } = req.params;

      const result = await this.service.updateQuantity({
        userId,
        guestToken,
        itemId,
        quantity: parsed.data.quantity,
        notes: parsed.data.notes,
      });

      this._handleGuestTokenResponse(res, result.rawGuestToken, result.isNewGuestToken);

      return res.status(200).json({
        success: true,
        data: {
          cart: result.cart,
          guestToken: result.rawGuestToken || null,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/v1/cart/items/:itemId
   * Removes an item from the cart.
   */
  async removeItem(req, res, next) {
    try {
      const userId = req.auth?.userId || null;
      const guestToken = this._extractGuestToken(req);
      const { itemId } = req.params;

      const result = await this.service.removeItem({
        userId,
        guestToken,
        itemId,
      });

      this._handleGuestTokenResponse(res, result.rawGuestToken, result.isNewGuestToken);

      return res.status(200).json({
        success: true,
        data: {
          cart: result.cart,
          guestToken: result.rawGuestToken || null,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/v1/cart
   * Clears all items from the current cart.
   */
  async clearCart(req, res, next) {
    try {
      const userId = req.auth?.userId || null;
      const guestToken = this._extractGuestToken(req);

      const result = await this.service.clearCart({ userId, guestToken });
      this._handleGuestTokenResponse(res, result.rawGuestToken, result.isNewGuestToken);

      return res.status(200).json({
        success: true,
        data: {
          cart: result.cart,
          guestToken: result.rawGuestToken || null,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/cart/coupon
   * Validates and applies a promo coupon code to the current cart.
   */
  async applyCoupon(req, res, next) {
    try {
      const parsed = applyCartCouponSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const userId = req.auth?.userId || null;
      const guestToken = this._extractGuestToken(req);

      const result = await this.service.applyCoupon({
        userId,
        guestToken,
        couponCode: parsed.data.couponCode,
      });

      this._handleGuestTokenResponse(res, result.rawGuestToken, result.isNewGuestToken);

      return res.status(200).json({
        success: true,
        data: {
          cart: result.cart,
          couponEvaluation: result.couponEvaluation,
          guestToken: result.rawGuestToken || null,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * DELETE /api/v1/cart/coupon
   * Removes applied coupon from the current cart.
   */
  async removeCoupon(req, res, next) {
    try {
      const userId = req.auth?.userId || null;
      const guestToken = this._extractGuestToken(req);

      const result = await this.service.removeCoupon({ userId, guestToken });
      this._handleGuestTokenResponse(res, result.rawGuestToken, result.isNewGuestToken);

      return res.status(200).json({
        success: true,
        data: {
          cart: result.cart,
          guestToken: result.rawGuestToken || null,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/cart/merge-preview
   * Previews merge of guest cart into authenticated customer cart.
   */
  async getMergePreview(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required to preview cart merge', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const guestToken = req.query.guestToken || this._extractGuestToken(req);
      if (!guestToken) {
        throw new AppError('Guest token is required to preview cart merge', 400, ErrorCodes.BAD_REQUEST);
      }

      const preview = await this.service.getMergePreview({ userId, guestToken });

      return res.status(200).json({
        success: true,
        data: preview,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/cart/merge
   * Confirms and executes merge of guest cart into authenticated customer cart.
   */
  async executeMerge(req, res, next) {
    try {
      const userId = req.auth?.userId;
      if (!userId) {
        throw new AppError('Authentication required to merge cart', 401, ErrorCodes.AUTH_REQUIRED);
      }

      const guestTokenFromHeader = this._extractGuestToken(req);
      const parsed = mergeConfirmSchema.safeParse({
        guestToken: req.body.guestToken || guestTokenFromHeader,
        strategy: req.body.strategy || 'MERGE_COMBINE',
      });

      if (!parsed.success) {
        throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.service.executeMerge({
        userId,
        guestToken: parsed.data.guestToken,
        strategy: parsed.data.strategy,
      });

      // Clear guest cookie once merged into authenticated account
      res.clearCookie(GUEST_COOKIE_NAME, { path: '/' });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = CartController;

