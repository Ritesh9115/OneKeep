import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { CartDrawer } from '../components/cart/CartDrawer';
import { CartProvider, useCart } from '../context/CartContext';
import { AuthProvider } from '../context/AuthContext';
import { LanguageProvider } from '../context/LanguageContext';
import { cartService } from '../services/api/cartService';

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue(null),
    bootstrapSession: vi.fn(),
    logout: vi.fn(),
  },
}));

const { mockCartData } = vi.hoisted(() => ({
  mockCartData: {
    id: 'cart-1',
    items: [
      {
        id: 'item-1',
        variantId: 'var-1',
        quantity: 2,
        unitPrice: 120,
        totalPrice: 240,
        title: 'Full Cream Milk · 1L',
        vendorName: 'Sharma Kirana',
      },
    ],
    itemCount: 2,
    subtotal: 240,
    currency: 'INR',
  },
}));

vi.mock('../services/api/cartService', () => ({
  cartService: {
    getCart: vi.fn().mockResolvedValue(mockCartData),
    addItem: vi.fn().mockResolvedValue(mockCartData),
    updateQuantity: vi.fn().mockResolvedValue({
      ...mockCartData,
      items: [
        {
          ...mockCartData.items[0],
          quantity: 3,
          totalPrice: 360,
        },
      ],
      itemCount: 3,
      subtotal: 360,
    }),
    removeItem: vi.fn().mockResolvedValue({
      id: 'cart-1',
      items: [],
      itemCount: 0,
      subtotal: 0,
      currency: 'INR',
    }),
    clearCart: vi.fn().mockResolvedValue(undefined),
  },
}));

function TestCartConsumer() {
  const { openCart, cart } = useCart();
  return (
    <div>
      <button onClick={openCart}>Open Drawer</button>
      <span data-testid="cart-count">{cart?.itemCount ?? 0}</span>
      <span data-testid="cart-subtotal">{cart?.subtotal ?? 0}</span>
      <CartDrawer />
    </div>
  );
}

describe('WYNKIE — Cart Operations & Drawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders cart state with line items and subtotal', async () => {
    render(
      <AuthProvider>
        <LanguageProvider>
          <CartProvider>
            <BrowserRouter>
              <TestCartConsumer />
            </BrowserRouter>
          </CartProvider>
        </LanguageProvider>
      </AuthProvider>
    );

    // Initial state
    await waitFor(() => {
      expect(screen.getByTestId('cart-count')).toHaveTextContent('2');
      expect(screen.getByTestId('cart-subtotal')).toHaveTextContent('240');
    });

    // Open cart drawer
    fireEvent.click(screen.getByText('Open Drawer'));

    // Drawer header
    expect(screen.getByText('Your Shopping Cart')).toBeInTheDocument();
    expect(screen.getByText('Full Cream Milk · 1L')).toBeInTheDocument();
    expect(screen.getByText('Sharma Kirana')).toBeInTheDocument();
  });

  it('handles item quantity updates correctly', async () => {
    render(
      <AuthProvider>
        <LanguageProvider>
          <CartProvider>
            <BrowserRouter>
              <TestCartConsumer />
            </BrowserRouter>
          </CartProvider>
        </LanguageProvider>
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('cart-count')).toHaveTextContent('2');
    });

    // Open drawer
    fireEvent.click(screen.getByText('Open Drawer'));

    // Find increment button
    const incButtons = screen.getAllByLabelText('Increase quantity');
    expect(incButtons.length).toBeGreaterThan(0);
    fireEvent.click(incButtons[0]);

    expect(cartService.updateQuantity).toHaveBeenCalledWith('item-1', 3);
  });
});

