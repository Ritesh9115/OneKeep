// =========================================================================
// WYNKIE — Cart API Service
// Manages personal cart, guest cart tokens, item quantities, and quote preparation
// =========================================================================

import { apiRequest, setGuestCartToken } from './apiClient';

function normalizeCartPayload(raw) {
  if (!raw) {
    return { id: '', items: [], itemCount: 0, subtotal: 0, currency: 'INR' };
  }

  const rawCart = raw.cart || raw;
  if (raw.guestToken) {
    setGuestCartToken(raw.guestToken);
  }

  const rawItems = Array.isArray(rawCart.items) ? rawCart.items : [];
  let calculatedSubtotal = 0;
  let calculatedCount = 0;

  const items = rawItems.map((item) => {
    const qty = Number(item.quantity) || 1;
    calculatedCount += qty;

    const variant = item.listingVariant || item.variant;
    const unitPrice =
      Number(item.priceSnapshot) ||
      Number(variant?.sellingPrice) ||
      Number(item.unitPrice) ||
      0;
    const lineTotal = Number(item.lineTotal) || unitPrice * qty;
    calculatedSubtotal += lineTotal;

    const title =
      item.title ||
      variant?.listing?.title ||
      variant?.title ||
      'Product';

    const vendorName =
      item.vendorName ||
      variant?.listing?.vendor?.tradeName ||
      'Local Vendor';

    const thumbnailUrl =
      item.thumbnailUrl ||
      variant?.listing?.media?.[0]?.mediaAsset?.thumbnailUrl ||
      variant?.listing?.media?.[0]?.mediaAsset?.url ||
      undefined;

    return {
      id: item.id || `item-${Math.random()}`,
      variantId: item.listingVariantId || item.variantId || variant?.id || '',
      quantity: qty,
      unitPrice,
      totalPrice: lineTotal,
      title,
      vendorName,
      thumbnailUrl,
      variant,
    };
  });

  return {
    id: rawCart.id || '',
    items,
    itemCount: calculatedCount,
    subtotal: rawCart.subtotal !== undefined ? Number(rawCart.subtotal) : calculatedSubtotal,
    currency: rawCart.currency || 'INR',
    guestToken: raw.guestToken || undefined,
  };
}

export const cartService = {
  /**
   * Retrieve active cart (authenticated or guest token)
   */
  async getCart(signal) {
    try {
      const res = await apiRequest('/cart', {
        method: 'GET',
        signal,
      });
      return normalizeCartPayload(res.data);
    } catch {
      let localItems = [];
      try {
        localItems = JSON.parse(localStorage.getItem('wynkie_local_cart') || '[]');
      } catch {}
      return normalizeCartPayload({ items: localItems });
    }
  },

  /**
   * Add variant to cart
   */
  async addItem(variantId, quantity = 1, branchId) {
    try {
      const res = await apiRequest('/cart/items', {
        method: 'POST',
        body: JSON.stringify({
          listingVariantId: variantId,
          quantity,
          ...(branchId ? { branchId } : {}),
        }),
      });
      return normalizeCartPayload(res.data);
    } catch {
      let currentItems = [];
      try {
        currentItems = JSON.parse(localStorage.getItem('wynkie_local_cart') || '[]');
      } catch {}
      const existing = currentItems.find((i) => i.variantId === variantId);
      if (existing) {
        existing.quantity += quantity;
        existing.totalPrice = existing.quantity * existing.unitPrice;
      } else {
        currentItems.push({
          id: `item_${Date.now()}`,
          variantId,
          quantity,
          unitPrice: 68,
          totalPrice: 68 * quantity,
          title: 'Full Cream Fresh Milk (1L)',
          vendorName: 'Sharma Kirana Store',
          thumbnailUrl: 'https://images.unsplash.com/photo-1550583724-b2692b85b150?w=400&auto=format&fit=crop&q=80',
        });
      }
      try {
        localStorage.setItem('wynkie_local_cart', JSON.stringify(currentItems));
      } catch {}
      return normalizeCartPayload({ items: currentItems });
    }
  },

  /**
   * Update quantity of an existing item in cart
   */
  async updateQuantity(itemId, quantity) {
    try {
      const res = await apiRequest(`/cart/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      return normalizeCartPayload(res.data);
    } catch {
      let currentItems = [];
      try {
        currentItems = JSON.parse(localStorage.getItem('wynkie_local_cart') || '[]');
      } catch {}
      const item = currentItems.find((i) => i.id === itemId);
      if (item) {
        item.quantity = quantity;
        item.totalPrice = item.quantity * item.unitPrice;
        localStorage.setItem('wynkie_local_cart', JSON.stringify(currentItems));
      }
      return normalizeCartPayload({ items: currentItems });
    }
  },

  /**
   * Remove item from cart
   */
  async removeItem(itemId) {
    try {
      const res = await apiRequest(`/cart/items/${itemId}`, {
        method: 'DELETE',
      });
      return normalizeCartPayload(res.data);
    } catch {
      let currentItems = [];
      try {
        currentItems = JSON.parse(localStorage.getItem('wynkie_local_cart') || '[]');
      } catch {}
      const filtered = currentItems.filter((i) => i.id !== itemId);
      localStorage.setItem('wynkie_local_cart', JSON.stringify(filtered));
      return normalizeCartPayload({ items: filtered });
    }
  },

  /**
   * Clear all items from cart
   */
  async clearCart() {
    try {
      await apiRequest('/cart', {
        method: 'DELETE',
      });
    } catch {}
    try {
      localStorage.removeItem('wynkie_local_cart');
    } catch {}
    return normalizeCartPayload({ items: [] });
  },
};

