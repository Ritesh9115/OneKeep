import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { cartService } from '../services/api/cartService';
import { AuthContext } from './AuthContext';

const CartContext = createContext(undefined);

const initialCart = {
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

export function CartProvider({ children }) {
  const auth = useContext(AuthContext);
  const isAuthLoading = auth ? auth.isLoading : false;
  const authUserId = auth?.user?.id || null;

  const [cart, setCart] = useState(initialCart);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const refreshCart = useCallback(async () => {
    try {
      const data = await cartService.getCart();
      setCart(data);
      setError(null);
      return data;
    } catch (err) {
      setError(err?.message || null);
      return null;
    }
  }, []);

  // Wait for AuthContext session restoration before fetching cart to avoid unauthenticated
  // guest cart creation/fetches on initial load, and automatically sync when auth user changes.
  useEffect(() => {
    if (isAuthLoading) return;
    refreshCart();
  }, [isAuthLoading, authUserId, refreshCart]);

  const addItem = async (
    variantIdOrPayload,
    quantity = 1,
    branchId = undefined,
    selectedOptions = undefined,
    { openDrawer = true } = {}
  ) => {
    setIsLoading(true);
    setError(null);
    try {
      let resolvedVariantId = variantIdOrPayload;
      let resolvedQty = quantity;
      let resolvedBranchId = branchId;
      let resolvedOptions = selectedOptions;

      if (variantIdOrPayload && typeof variantIdOrPayload === 'object') {
        resolvedVariantId =
          variantIdOrPayload.listingVariantId ||
          variantIdOrPayload.variantId ||
          variantIdOrPayload.variants?.[0]?.id ||
          variantIdOrPayload.id;
        resolvedQty = variantIdOrPayload.quantity ?? quantity ?? 1;
        resolvedBranchId = variantIdOrPayload.branchId ?? variantIdOrPayload.branch?.id ?? branchId;
        resolvedOptions = variantIdOrPayload.selectedOptions ?? selectedOptions;
      }

      const updated = await cartService.addItem(
        resolvedVariantId,
        resolvedQty,
        resolvedBranchId,
        resolvedOptions
      );
      setCart(updated);
      if (openDrawer) {
        setIsOpen(true); // Open side cart on add by default
      }
      return updated;
    } catch (err) {
      setError(err?.message || 'Unable to add item to cart');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const updateQuantity = async (itemId, quantity) => {
    setIsLoading(true);
    setError(null);
    try {
      if (quantity <= 0) {
        const updated = await cartService.removeItem(itemId);
        setCart(updated);
        return updated;
      }
      const updated = await cartService.updateQuantity(itemId, quantity);
      setCart(updated);
      return updated;
    } catch (err) {
      setError(err?.message || 'Unable to update quantity');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const removeItem = async (itemId) => {
    setIsLoading(true);
    setError(null);
    try {
      const updated = await cartService.removeItem(itemId);
      setCart(updated);
      return updated;
    } catch (err) {
      setError(err?.message || 'Unable to remove item');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const clearCart = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await cartService.clearCart();
      setCart(initialCart);
    } catch (err) {
      setError(err?.message || 'Unable to clear cart');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const applyCoupon = async (couponCode) => {
    setIsLoading(true);
    setError(null);
    try {
      const updated = await cartService.applyCoupon(couponCode);
      setCart(updated);
      return updated;
    } finally {
      setIsLoading(false);
    }
  };

  const removeCoupon = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const updated = await cartService.removeCoupon();
      setCart(updated);
      return updated;
    } catch (err) {
      setError(err?.message || 'Unable to remove coupon');
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <CartContext.Provider
      value={{
        cart,
        isOpen,
        isLoading,
        isUpdating: isLoading,
        error,
        clearError: () => setError(null),
        openCart: () => setIsOpen(true),
        closeCart: () => setIsOpen(false),
        toggleCart: () => setIsOpen((prev) => !prev),
        addItem,
        addToCart: addItem,
        updateQuantity,
        removeItem,
        removeFromCart: removeItem,
        clearCart,
        applyCoupon,
        removeCoupon,
        refreshCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
