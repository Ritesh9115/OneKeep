// =========================================================================
// WYNKIE SHOP — Phase 6 Priority 7 Cart, Coupons & Checkout Tests
// Verifies CartPage (GROUP_CART gating, promo codes, inline promo error
// isolation, MRP/low-stock), and CheckoutPage (per-vendor deliveryFeeAmount,
// Appendix D itemized pricing breakdown & Group Checkout Platform Fee).
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';

import { CartPage } from '../features/cart/CartPage';
import { CheckoutPage } from '../features/checkout/CheckoutPage';
import { cartService } from '../services/api/cartService';
import { checkoutService } from '../services/api/checkoutService';
import { userService } from '../services/api/userService';

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue({
      id: 'usr-cust-1',
      fullName: 'Asha Rao',
      displayName: 'Asha Rao',
      username: 'asha_rao',
      email: 'asha@example.com',
      phoneNumber: '9876543210',
      role: 'CUSTOMER',
    }),
    bootstrapSession: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock('../services/api/cartService', () => ({
  cartService: {
    getCart: vi.fn(),
    getAvailableCoupons: vi.fn(),
    applyCoupon: vi.fn(),
    removeCoupon: vi.fn(),
    validateCoupon: vi.fn(),
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    clearCart: vi.fn(),
  },
}));

vi.mock('../services/api/checkoutService', () => ({
  checkoutService: {
    getQuote: vi.fn(),
    createCheckout: vi.fn(),
    initiatePayment: vi.fn(),
    verifyPayment: vi.fn(),
  },
}));

vi.mock('../services/api/userService', () => ({
  userService: {
    listAddresses: vi.fn(),
    createAddress: vi.fn(),
  },
}));

function buildCart({ cartType = 'PERSONAL', appliedCouponCode = null, discountAmount = 0, platformCouponDiscount = 0, vendorDiscountAmount = 0 } = {}) {
  return {
    id: 'cart-101',
    cartType,
    itemCount: 1,
    subtotal: 300,
    currency: 'INR',
    appliedCouponCode,
    vendorDiscountAmount,
    platformCouponDiscount,
    otherDiscountAmount: 0,
    discountAmount,
    hasAvailabilityIssues: false,
    items: [
      {
        id: 'item-milk',
        listingId: 'list-milk',
        listingVariantId: 'var-milk',
        vendorId: 'ven-1',
        branchId: 'br-1',
        vendorName: 'Fresh Dairy Store',
        branchName: 'Indiranagar',
        title: 'Organic Whole Milk 1L',
        variantTitle: '1L Glass Bottle',
        unitPrice: 300,
        mrp: 350,
        totalPrice: 300,
        quantity: 1,
        sellableStock: 3,
        isAvailable: true,
        thumbnailUrl: 'https://cdn.example.com/milk.jpg',
      },
    ],
  };
}

function renderWithProviders(ui) {
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <CartProvider>
            <MemoryRouter>{ui}</MemoryRouter>
          </CartProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

describe('WYNKIE SHOP — Priority 7: Cart, Coupons & Appendix D Checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    userService.listAddresses.mockResolvedValue([
      {
        id: 'addr-1',
        addressLabel: 'Home',
        recipientName: 'Asha Rao',
        recipientPhone: '9876543210',
        addressLine1: '12 Main St',
        city: 'Bengaluru',
        state: 'KA',
        postalCode: '560001',
        isDefaultDelivery: true,
      },
    ]);
    cartService.getAvailableCoupons.mockResolvedValue([
      {
        id: 'camp-1',
        code: 'SAVE100',
        name: 'Flat ₹100 Platform Off',
        discountLabel: '₹100 OFF',
        minEligibleSubtotalAmount: '250.00',
        eligibleNow: true,
      },
    ]);
  });

  it('CartPage hides Group Cart banner for PERSONAL cart, applies & removes coupon, and isolates inline coupon error', async () => {
    cartService.getCart.mockResolvedValueOnce(buildCart({ cartType: 'PERSONAL' }));
    checkoutService.getQuote.mockResolvedValue({
      cartType: 'PERSONAL',
      subtotalAmount: '300.00',
      deliveryFeeAmount: '40.00',
      packagingFeeAmount: '0.00',
      platformFeeAmount: '0.00',
      taxAmount: '0.00',
      vendorDiscountAmount: '0.00',
      platformCouponDiscount: '0.00',
      otherDiscountAmount: '0.00',
      discountAmount: '0.00',
      mrpSavingsAmount: '50.00',
      totalAmount: '340.00',
      appliedCouponCode: null,
      vendorQuotes: [],
    });

    renderWithProviders(<CartPage />);

    await waitFor(() => {
      expect(screen.getByText('Organic Whole Milk 1L')).toBeInTheDocument();
      expect(screen.getByLabelText('Promo code')).not.toBeDisabled();
    });

    // Personal cart must NOT show ACTIVE GROUP banner; shows MRP strike-through & low stock badge
    expect(screen.queryByText('ACTIVE GROUP')).not.toBeInTheDocument();
    expect(screen.getByText('3 left')).toBeInTheDocument();
    expect(screen.getByText('₹350')).toBeInTheDocument();

    // Invalid promo code displays inline amber error ONLY (no top red CartContext error alert)
    cartService.applyCoupon.mockRejectedValueOnce(new Error('Coupon code "BADCODE" was not found.'));
    const input = screen.getByLabelText('Promo code');
    fireEvent.change(input, { target: { value: 'BADCODE' } });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Apply' })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(screen.getByText('Coupon code "BADCODE" was not found.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Dismiss')).not.toBeInTheDocument();

    // Valid promo code applies & shows Appendix D platform coupon breakdown
    cartService.applyCoupon.mockResolvedValueOnce(
      buildCart({
        cartType: 'PERSONAL',
        appliedCouponCode: 'SAVE100',
        platformCouponDiscount: 100,
        discountAmount: 100,
      })
    );
    checkoutService.getQuote.mockResolvedValue({
      cartType: 'PERSONAL',
      subtotalAmount: '300.00',
      deliveryFeeAmount: '40.00',
      packagingFeeAmount: '0.00',
      platformFeeAmount: '0.00',
      taxAmount: '0.00',
      vendorDiscountAmount: '0.00',
      platformCouponDiscount: '100.00',
      otherDiscountAmount: '0.00',
      discountAmount: '100.00',
      mrpSavingsAmount: '50.00',
      totalAmount: '240.00',
      appliedCouponCode: 'SAVE100',
      vendorQuotes: [],
    });

    fireEvent.change(screen.getByLabelText('Promo code'), { target: { value: 'SAVE100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(screen.getByText('Platform Coupon (SAVE100)')).toBeInTheDocument();
      expect(screen.getByText('-₹100')).toBeInTheDocument();
      expect(screen.getByText('₹240')).toBeInTheDocument();
    });

    // Remove coupon
    cartService.removeCoupon.mockResolvedValueOnce(buildCart({ cartType: 'PERSONAL' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove coupon SAVE100' }));

    await waitFor(() => {
      expect(cartService.removeCoupon).toHaveBeenCalledTimes(1);
    });
  });

  it('CartPage shows Group Cart banner when cartType is GROUP_CART', async () => {
    cartService.getCart.mockResolvedValueOnce(buildCart({ cartType: 'GROUP_CART' }));
    checkoutService.getQuote.mockResolvedValue({
      cartType: 'GROUP_CART',
      subtotalAmount: '300.00',
      deliveryFeeAmount: '40.00',
      packagingFeeAmount: '10.00',
      platformFeeAmount: '6.00',
      taxAmount: '0.00',
      vendorDiscountAmount: '30.00',
      platformCouponDiscount: '50.00',
      otherDiscountAmount: '0.00',
      discountAmount: '80.00',
      mrpSavingsAmount: '50.00',
      totalAmount: '276.00',
      appliedCouponCode: 'MIX50',
      vendorQuotes: [],
    });

    renderWithProviders(<CartPage />);
    await waitFor(() => {
      expect(screen.getByText('ACTIVE GROUP')).toBeInTheDocument();
    });
  });

  it('CheckoutPage renders accurate per-vendor deliveryFeeAmount & Appendix D Group Platform Fee', async () => {
    cartService.getCart.mockResolvedValueOnce(
      buildCart({
        cartType: 'GROUP_CART',
        appliedCouponCode: 'MIX50',
        vendorDiscountAmount: 30,
        platformCouponDiscount: 50,
        discountAmount: 80,
      })
    );
    checkoutService.getQuote.mockResolvedValue({
      cartType: 'GROUP_CART',
      subtotalAmount: '300.00',
      deliveryFeeAmount: '40.00',
      packagingFeeAmount: '10.00',
      platformFeeAmount: '6.00',
      taxAmount: '0.00',
      vendorDiscountAmount: '30.00',
      platformCouponDiscount: '50.00',
      otherDiscountAmount: '0.00',
      discountAmount: '80.00',
      mrpSavingsAmount: '50.00',
      totalAmount: '276.00',
      appliedCouponCode: 'MIX50',
      vendorQuotes: [
        {
          vendorId: 'ven-1',
          vendorName: 'Fresh Dairy Store',
          branchId: 'br-1',
          deliveryFeeAmount: '40.00',
          isWithinDelivery: true,
        },
      ],
    });

    renderWithProviders(<CheckoutPage />);

    await waitFor(() => {
      expect(screen.getByText('Group Cart')).toBeInTheDocument();
      // Fixed per-vendor deliveryFeeAmount bug check: MUST show ₹40, NOT "Free delivery"
      expect(screen.getByText('Delivery ₹40')).toBeInTheDocument();
      expect(screen.getByText('Vendor Discount')).toBeInTheDocument();
      expect(screen.getByText('-₹30')).toBeInTheDocument();
      expect(screen.getByText('Platform Coupon (MIX50)')).toBeInTheDocument();
      expect(screen.getByText('-₹50')).toBeInTheDocument();
      expect(screen.getByText('Packaging Fee')).toBeInTheDocument();
      expect(screen.getByText('Group Checkout Platform Fee')).toBeInTheDocument();
      expect(screen.getByText('₹6')).toBeInTheDocument();
      expect(screen.getByText('₹276')).toBeInTheDocument();
    });
  });
});
