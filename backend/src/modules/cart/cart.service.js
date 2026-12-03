// =========================================================================
// WYNKIE — Cart Domain Service (Part 6)
// Personal cart, guest cart with cryptographic tokens, server-side
// price/stock revalidation, and login cart-merge workflows
// =========================================================================

const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { CartRepository } = require('../../repositories');
const { CouponService } = require('../coupons/coupon.service');
const { toPaise } = require('../../shared/utils/money');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class CartService {
  /**
   * @param {Object} [deps]
   * @param {CartRepository} [deps.cartRepo]
   * @param {CouponService} [deps.couponService]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.cartRepo = deps.cartRepo || new CartRepository(prisma);
    this.couponService = deps.couponService || new CouponService({ prisma });
  }

  /**
   * Re-evaluate any applied promo code on cart details, clearing stale/ineligible codes cleanly.
   *
   * @private
   */
  async _attachCouponEvaluation(detailedCart, userId = null) {
    if (!detailedCart) return detailedCart;

    if (!detailedCart.appliedCouponCode) {
      return {
        ...detailedCart,
        vendorDiscountAmount: 0,
        platformCouponDiscount: 0,
        discountAmount: 0,
        couponEvaluation: null,
        couponNotice: null,
      };
    }

    if (!Array.isArray(detailedCart.items) || detailedCart.items.length === 0) {
      try {
        await this.cartRepo.clearCoupon(detailedCart.id);
      } catch (_) {}
      return {
        ...detailedCart,
        appliedCouponCode: null,
        appliedCouponCampaignId: null,
        vendorDiscountAmount: 0,
        platformCouponDiscount: 0,
        discountAmount: 0,
        couponEvaluation: null,
        couponNotice: null,
      };
    }

    const lineDetails = detailedCart.items.map((it) => ({
      listingId: it.listingId,
      listingVariantId: it.listingVariantId,
      vendorId: it.vendorId,
      categoryId: it.categoryId || null,
      branchId: it.branchId || null,
      subtotalPaise: toPaise(it.totalPrice ?? 0),
    }));

    try {
      const evaluation = await this.couponService.evaluateCouponForLines({
        userId,
        couponCode: detailedCart.appliedCouponCode,
        lineDetails,
        throwOnInvalid: false,
      });

      if (evaluation.eligible) {
        return {
          ...detailedCart,
          appliedCouponCampaignId: evaluation.campaignId || detailedCart.appliedCouponCampaignId,
          vendorDiscountAmount: Number(evaluation.vendorDiscountAmount || 0),
          platformCouponDiscount: Number(evaluation.platformCouponDiscount || 0),
          discountAmount: Number(evaluation.discountAmount || 0),
          couponEvaluation: {
            eligible: true,
            code: evaluation.code,
            campaignId: evaluation.campaignId,
            campaignName: evaluation.campaignName,
            fundingSource: evaluation.fundingSource,
            message: evaluation.message,
            discountAmount: Number(evaluation.discountAmount || 0),
            vendorDiscountAmount: Number(evaluation.vendorDiscountAmount || 0),
            platformCouponDiscount: Number(evaluation.platformCouponDiscount || 0),
          },
          couponNotice: null,
        };
      }

      // Coupon no longer meets eligibility/minimum after cart changes (Appendix D §4.4)
      try {
        await this.cartRepo.clearCoupon(detailedCart.id);
      } catch (_) {}

      return {
        ...detailedCart,
        appliedCouponCode: null,
        appliedCouponCampaignId: null,
        vendorDiscountAmount: 0,
        platformCouponDiscount: 0,
        discountAmount: 0,
        couponEvaluation: null,
        couponNotice: `Coupon ${detailedCart.appliedCouponCode} was removed: ${evaluation.message}`,
      };
    } catch (_) {
      return {
        ...detailedCart,
        vendorDiscountAmount: 0,
        platformCouponDiscount: 0,
        discountAmount: 0,
        couponEvaluation: null,
        couponNotice: null,
      };
    }
  }

  /**
   * Resolves or creates a cart based on authenticated userId or guest token.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @returns {Promise<{ cart: Object, isNewGuestToken?: boolean, rawGuestToken?: string }>}
   */
  async getOrCreateCart({ userId = null, guestToken = null }) {
    return this.cartRepo.getOrCreateCart({ userId, guestToken });
  }

  /**
   * Retrieves full cart details with live price/inventory validation and vendor/branch grouping.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   */
  async getCartDetails({ userId = null, guestToken = null }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
      includeDetails: true,
    });

    const hydratedCart = typeof this.cartRepo.hydrateCartDetails === 'function'
      ? await this.cartRepo.hydrateCartDetails(cart)
      : await this.cartRepo.getCartWithDetails(cart.id);

    const detailedCart = await this._attachCouponEvaluation(hydratedCart, userId);

    return {
      cart: detailedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Adds an item to the cart.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @param {string} params.listingVariantId
   * @param {string} [params.branchId]
   * @param {number|string} params.quantity
   * @param {Object} [params.selectedOptions]
   * @param {string} [params.notes]
   */
  async addItem({
    userId = null,
    guestToken = null,
    listingVariantId,
    branchId = null,
    quantity = 1,
    selectedOptions = {},
    notes = null,
  }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
      includeItems: false,
      touchActivity: false,
    });

    const item = await this.cartRepo.addItem({
      cartId: cart.id,
      listingVariantId,
      branchId,
      quantity,
      selectedOptions,
      notes,
    });

    const updatedCart = await this._attachCouponEvaluation(
      await this.cartRepo.getCartWithDetails(cart.id),
      userId
    );

    return {
      item,
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Updates an item's quantity in the cart.
   * If quantity is 0, removes the item.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @param {string} params.itemId
   * @param {number|string} params.quantity
   * @param {string} [params.notes]
   */
  async updateQuantity({
    userId = null,
    guestToken = null,
    itemId,
    quantity,
    notes = null,
  }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
      includeItems: false,
      touchActivity: false,
    });

    if (Number(quantity) === 0) {
      await this.cartRepo.removeItem({ cartId: cart.id, itemId });
    } else {
      await this.cartRepo.updateItemQuantity({
        cartId: cart.id,
        itemId,
        quantity,
        notes,
      });
    }

    const updatedCart = await this._attachCouponEvaluation(
      await this.cartRepo.getCartWithDetails(cart.id),
      userId
    );

    return {
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Removes an item from the cart.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @param {string} params.itemId
   */
  async removeItem({ userId = null, guestToken = null, itemId }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
      includeItems: false,
      touchActivity: false,
    });

    await this.cartRepo.removeItem({ cartId: cart.id, itemId });
    const updatedCart = await this._attachCouponEvaluation(
      await this.cartRepo.getCartWithDetails(cart.id),
      userId
    );

    return {
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Clears all items from the cart.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   */
  async clearCart({ userId = null, guestToken = null }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
      includeItems: false,
      touchActivity: false,
    });

    await this.cartRepo.clearCart(cart.id);
    const updatedCart = await this._attachCouponEvaluation(
      await this.cartRepo.getCartWithDetails(cart.id),
      userId
    );

    return {
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Validate and persist a promo coupon onto the active cart.
   */
  async applyCoupon({ userId = null, guestToken = null, couponCode }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
      includeDetails: true,
      touchActivity: false,
    });

    const detailedCart = typeof this.cartRepo.hydrateCartDetails === 'function'
      ? await this.cartRepo.hydrateCartDetails(cart)
      : await this.cartRepo.getCartWithDetails(cart.id);
    if (!detailedCart.items || detailedCart.items.length === 0) {
      throw new AppError('Add items to your cart before applying a coupon', 400, ErrorCodes.BAD_REQUEST);
    }

    const lineDetails = detailedCart.items.map((it) => ({
      listingId: it.listingId,
      listingVariantId: it.listingVariantId,
      vendorId: it.vendorId,
      categoryId: it.categoryId || null,
      branchId: it.branchId || null,
      subtotalPaise: toPaise(it.totalPrice ?? 0),
    }));

    const evaluation = await this.couponService.evaluateCouponForLines({
      userId,
      couponCode,
      lineDetails,
      throwOnInvalid: true,
    });

    await this.cartRepo.applyCoupon({
      cartId: cart.id,
      couponCode: evaluation.code,
      campaignId: evaluation.campaignId,
    });

    const refreshed = await this._attachCouponEvaluation(
      await this.cartRepo.getCartWithDetails(cart.id),
      userId
    );

    return {
      cart: refreshed,
      couponEvaluation: refreshed.couponEvaluation,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Remove applied promo coupon from active cart.
   */
  async removeCoupon({ userId = null, guestToken = null }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
      includeItems: false,
      touchActivity: false,
    });

    await this.cartRepo.clearCoupon(cart.id);
    const refreshed = await this._attachCouponEvaluation(
      await this.cartRepo.getCartWithDetails(cart.id),
      userId
    );

    return {
      cart: refreshed,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Previews a merge of guest cart into authenticated customer cart upon login.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.guestToken
   */
  async getMergePreview({ userId, guestToken }) {
    if (!userId) {
      throw new AppError('Authentication required to preview cart merge', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (!guestToken) {
      throw new AppError('Guest token is required to preview cart merge', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.cartRepo.getMergePreview({ userId, guestToken });
  }

  /**
   * Executes a merge of guest cart into authenticated customer cart upon login.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.guestToken
   * @param {'MERGE_COMBINE'|'KEEP_AUTHENTICATED'|'OVERWRITE_WITH_GUEST'} [params.strategy]
   */
  async executeMerge({ userId, guestToken, strategy = 'MERGE_COMBINE' }) {
    if (!userId) {
      throw new AppError('Authentication required to merge cart', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (!guestToken) {
      throw new AppError('Guest token is required to merge cart', 400, ErrorCodes.BAD_REQUEST);
    }

    const result = await this.cartRepo.executeMerge({ userId, guestToken, strategy });
    const targetCartId = result.userCartId || result.cartId || result.cart?.id;
    const updatedCart = await this.cartRepo.getCartWithDetails(targetCartId);

    return {
      ...result,
      cart: updatedCart,
    };
  }
}

module.exports = CartService;
