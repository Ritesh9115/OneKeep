// =========================================================================
// WYNKIE — Cart API Service
// Server-authoritative cart management, guest token persistence, and coupon state
// Zero localStorage demo item fallbacks or placeholder stock URLs.
// =========================================================================

import { apiRequest, setGuestCartToken } from './apiClient';

export function normalizeCartPayload(raw) {
  if (!raw) {
    return {
      id: '',
      items: [],
      itemCount: 0,
      subtotal: 0,
      currency: 'INR',
      vendorBranchGroups: [],
      cartType: 'PERSONAL',
      appliedCouponCode: null,
      appliedCouponCampaignId: null,
      vendorDiscountAmount: 0,
      platformCouponDiscount: 0,
      otherDiscountAmount: 0,
      discountAmount: 0,
      couponEvaluation: null,
      couponNotice: null,
      hasPriceChanges: false,
      hasAvailabilityIssues: false,
    };
  }

  const rawCart = raw.cart || raw;
  const incomingToken = raw.guestToken || raw.rawGuestToken || rawCart.guestToken;
  if (incomingToken) {
    setGuestCartToken(incomingToken);
  }

  const rawItems = Array.isArray(rawCart.items) ? rawCart.items : [];
  let calculatedSubtotal = 0;
  let calculatedCount = 0;

  const items = rawItems.map((item) => {
    const qty = Number(item.quantity) || 1;
    calculatedCount += item.isWeighted ? 1 : Math.ceil(qty);

    const variant = item.listingVariant || item.variant;
    const unitPrice =
      item.currentPrice !== undefined && item.currentPrice !== null
        ? Number(item.currentPrice)
        : item.unitPrice !== undefined && item.unitPrice !== null
        ? Number(item.unitPrice)
        : item.addedPrice !== undefined && item.addedPrice !== null
        ? Number(item.addedPrice)
        : item.priceSnapshot !== undefined && item.priceSnapshot !== null
        ? Number(item.priceSnapshot)
        : variant?.sellingPrice !== undefined
        ? Number(variant.sellingPrice)
        : 0;

    const lineTotal =
      item.totalPrice !== undefined && item.totalPrice !== null
        ? Number(item.totalPrice)
        : item.lineTotal !== undefined && item.lineTotal !== null
        ? Number(item.lineTotal)
        : Number((unitPrice * qty).toFixed(2));
    calculatedSubtotal += lineTotal;

    const title =
      item.listingTitle ||
      item.title ||
      variant?.listing?.title ||
      variant?.variantTitle ||
      variant?.title ||
      'Product';

    const variantTitle = item.variantTitle || variant?.variantTitle || '';
    const vendorName =
      item.vendorName ||
      variant?.listing?.vendor?.tradeName ||
      variant?.listing?.vendor?.legalName ||
      'Local shop';

    const thumbnailUrl =
      item.thumbnailUrl ||
      variant?.listing?.media?.[0]?.mediaAsset?.thumbnailUrl ||
      variant?.listing?.media?.[0]?.mediaAsset?.url ||
      null;

    return {
      id: item.id,
      variantId: item.listingVariantId || item.variantId || variant?.id || '',
      listingVariantId: item.listingVariantId || item.variantId || variant?.id || '',
      listingId: item.listingId || variant?.listing?.id || null,
      categoryId: item.categoryId || variant?.listing?.categoryId || null,
      title,
      variantTitle,
      vendorId: item.vendorId || variant?.listing?.vendorId || null,
      vendorName,
      branchId: item.branchId || null,
      branchName: item.branchName || null,
      quantity: qty,
      unitOfMeasure: item.unitOfMeasure || variant?.quantityUnit || 'UNIT',
      isWeighted: Boolean(item.isWeighted),
      unitPrice,
      mrp: item.mrp !== undefined && item.mrp !== null ? Number(item.mrp) : null,
      addedPrice: item.addedPrice !== undefined ? Number(item.addedPrice) : unitPrice,
      totalPrice: lineTotal,
      currency: item.currency || 'INR',
      thumbnailUrl,
      isPriceChanged: Boolean(item.isPriceChanged),
      isAvailable: item.isAvailable !== undefined ? Boolean(item.isAvailable) : true,
      sellableStock: item.sellableStock ?? null,
      selectedOptions: item.selectedOptions || {},
      extras: Array.isArray(item.extras) ? item.extras : [],
      notes: item.notes || null,
      variant,
    };
  });

  const subtotal =
    rawCart.subtotalAmount !== undefined
      ? Number(rawCart.subtotalAmount)
      : rawCart.subtotal !== undefined
      ? Number(rawCart.subtotal)
      : Number(calculatedSubtotal.toFixed(2));

  const itemCount =
    rawCart.totalItemsCount !== undefined
      ? Number(rawCart.totalItemsCount)
      : rawCart.itemCount !== undefined
      ? Number(rawCart.itemCount)
      : calculatedCount;

  return {
    id: rawCart.id || '',
    items,
    itemCount,
    subtotal,
    currency: rawCart.currency || 'INR',
    cartType: rawCart.cartType || 'PERSONAL',
    appliedCouponCode: rawCart.appliedCouponCode || null,
    appliedCouponCampaignId: rawCart.appliedCouponCampaignId || null,
    vendorDiscountAmount: Number(rawCart.vendorDiscountAmount ?? raw.couponEvaluation?.vendorDiscountAmount ?? 0),
    platformCouponDiscount: Number(rawCart.platformCouponDiscount ?? raw.couponEvaluation?.platformCouponDiscount ?? 0),
    otherDiscountAmount: Number(rawCart.otherDiscountAmount ?? 0),
    discountAmount: Number(rawCart.discountAmount ?? raw.couponEvaluation?.discountAmount ?? 0),
    couponEvaluation: rawCart.couponEvaluation || raw.couponEvaluation || null,
    couponNotice: rawCart.couponNotice || null,
    hasPriceChanges: Boolean(rawCart.hasPriceChanges),
    hasAvailabilityIssues: Boolean(rawCart.hasAvailabilityIssues),
    vendorBranchGroups: Array.isArray(rawCart.vendorBranchGroups) ? rawCart.vendorBranchGroups : [],
    groupCart: rawCart.groupCart || null,
    guestToken: incomingToken || undefined,
  };
}

export const cartService = {
  /**
   * Retrieve active cart (authenticated or guest token)
   */
  async getCart(signal) {
    const res = await apiRequest('/cart', {
      method: 'GET',
      signal,
    });
    return normalizeCartPayload(res.data);
  },

  /**
   * Add variant to cart on the backend server
   */
  async addItem(variantId, quantity = 1, branchId, selectedOptions) {
    if (!variantId) {
      throw new Error('Please choose a size or type first');
    }
    const payload = {
      listingVariantId: variantId,
      quantity: Number(quantity) || 1,
      ...(branchId ? { branchId } : {}),
      ...(selectedOptions ? { selectedOptions } : {}),
    };
    const res = await apiRequest('/cart/items', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return normalizeCartPayload(res.data);
  },

  /**
   * Update quantity of an existing item in cart
   */
  async updateQuantity(itemId, quantity) {
    const res = await apiRequest(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity: Number(quantity) }),
    });
    return normalizeCartPayload(res.data);
  },

  /**
   * Remove item from cart
   */
  async removeItem(itemId) {
    const res = await apiRequest(`/cart/items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
    return normalizeCartPayload(res.data);
  },

  /**
   * Clear all items from cart
   */
  async clearCart() {
    await apiRequest('/cart', {
      method: 'DELETE',
    });
    return normalizeCartPayload({ items: [] });
  },

  /**
   * Merge an anonymous guest cart into the newly authenticated user's cart
   */
  async mergeGuestCart(guestToken, strategy = 'COMBINE') {
    const res = await apiRequest('/cart/merge', {
      method: 'POST',
      body: JSON.stringify({ guestToken, strategy }),
    });
    return normalizeCartPayload(res.data);
  },

  /**
   * Apply a promo coupon code to the active cart (server-validated & persisted)
   */
  async applyCoupon(couponCode) {
    const res = await apiRequest('/cart/coupon', {
      method: 'POST',
      body: JSON.stringify({ couponCode: String(couponCode || '').trim().toUpperCase() }),
    });
    return normalizeCartPayload(res.data);
  },

  /**
   * Remove the applied coupon code from the active cart
   */
  async removeCoupon() {
    const res = await apiRequest('/cart/coupon', {
      method: 'DELETE',
    });
    return normalizeCartPayload(res.data);
  },

  /**
   * Fetch active customer-visible coupons with live cart eligibility preview
   */
  async getAvailableCoupons(cartId, signal) {
    const res = await apiRequest('/coupons/available', {
      method: 'GET',
      ...(cartId ? { params: { cartId } } : {}),
      signal,
    });
    return Array.isArray(res.data?.coupons) ? res.data.coupons : [];
  },

  /**
   * Validate a coupon code without mutating persisted cart state
   */
  async validateCoupon({ couponCode, cartId = null, items = undefined }) {
    const res = await apiRequest('/coupons/validate', {
      method: 'POST',
      body: JSON.stringify({ couponCode, cartId, ...(items ? { items } : {}) }),
    });
    return res.data;
  },

  /**
   * List authenticated customer's coupon wallet & history
   */
  async getMyCoupons(signal) {
    const res = await apiRequest('/coupons/my', {
      method: 'GET',
      signal,
    });
    return res.data || { wallet: [], history: [] };
  },
};
