import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { cartService } from '../services/api/cartService';

const CartContext = createContext(undefined);

const initialCart = {
  id: '',
  items: [],
  itemCount: 0,
  subtotal: 0,
};

export function CartProvider({ children }) {
  const [cart, setCart] = useState(initialCart);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const refreshCart = useCallback(async () => {
    try {
      const data = await cartService.getCart();
      setCart(data);
    } catch {
      // keep fallback
    }
  }, []);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const addItem = async (variantId, quantity = 1) => {
    setIsLoading(true);
    try {
      const updated = await cartService.addItem(variantId, quantity);
      setCart(updated);
      setIsOpen(true); // Open side cart on add
    } finally {
      setIsLoading(false);
    }
  };

  const updateQuantity = async (itemId, quantity) => {
    setIsLoading(true);
    try {
      if (quantity <= 0) {
        const updated = await cartService.removeItem(itemId);
        setCart(updated);
      } else {
        const updated = await cartService.updateQuantity(itemId, quantity);
        setCart(updated);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const removeItem = async (itemId) => {
    setIsLoading(true);
    try {
      const updated = await cartService.removeItem(itemId);
      setCart(updated);
    } finally {
      setIsLoading(false);
    }
  };

  const clearCart = async () => {
    setIsLoading(true);
    try {
      await cartService.clearCart();
      setCart({ id: '', items: [], itemCount: 0, subtotal: 0 });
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
        openCart: () => setIsOpen(true),
        closeCart: () => setIsOpen(false),
        toggleCart: () => setIsOpen((prev) => !prev),
        addItem,
        addToCart: addItem,
        updateQuantity,
        removeItem,
        clearCart,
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

