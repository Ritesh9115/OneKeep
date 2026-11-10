// =========================================================================
// WYNKIE — Shopping Cart Page
// Personal multi-vendor cart with atomic stock notices and conditional Group Cart
// =========================================================================

import React, { useMemo, useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ShoppingBag,
  Store,
  Trash2,
  Plus,
  Minus,
  ArrowRight,
  ShieldCheck,
  Clock,
  Sparkles,
  Users,
  CheckCircle,
  Share2,
  ChevronRight,
  ArrowLeft,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export const CartPage = () => {
  const { cart, updateQuantity, removeFromCart, clearCart, isUpdating } = useCart();
  const { isAuthenticated, openAuthModal, user } = useAuth();
  const navigate = useNavigate();

  // Conditional Group Cart state: only populate if an active group cart genuinely exists
  const [activeGroupCart, setActiveGroupCart] = useState(() => {
    try {
      const stored = localStorage.getItem('wynkie_active_group_cart');
      return stored ? JSON.parse(stored) : (cart?.groupCart || null);
    } catch {
      return cart?.groupCart || null;
    }
  });

  // Group items by vendor / local shop
  const groupedVendors = useMemo(() => {
    const groups = {};
    const items = cart?.items || [];

    items.forEach((item) => {
      const vendorId = item.vendorId || item.vendor?.id || 'vendor-local';
      const vendorName = item.vendorName || item.vendor?.tradeName || item.vendor?.name || 'Local Merchant';
      const deliveryFee = item.deliveryFee ?? 20;

      if (!groups[vendorId]) {
        groups[vendorId] = {
          vendorId,
          vendorName,
          deliveryFee,
          items: [],
          subtotal: 0,
        };
      }

      const itemTotal = (item.unitPrice || item.price || 0) * (item.quantity || 1);
      groups[vendorId].items.push(item);
      groups[vendorId].subtotal += itemTotal;
    });

    return Object.values(groups);
  }, [cart]);

  // Overall calculations
  const totalItemsCount = cart?.itemCount || 0;
  const itemsSubtotal = (cart?.items || []).reduce(
    (sum, item) => sum + (item.unitPrice || item.price || 0) * (item.quantity || 1),
    0
  );
  const totalDeliveryFee = groupedVendors.reduce((sum, g) => sum + g.deliveryFee, 0);
  const grandTotal = itemsSubtotal + totalDeliveryFee;

  const handleProceedToCheckout = () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    navigate('/checkout');
  };

  // Empty Cart State
  if (!cart?.items || cart.items.length === 0) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-12 px-4 flex items-center justify-center">
        <div className="max-w-md w-full bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <div className="w-16 h-16 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center mx-auto">
            <ShoppingBag className="w-8 h-8" />
          </div>

          <div className="space-y-1">
            <h2 className="font-display font-bold text-xl text-[var(--text-main)]">
              Your Cart is Empty
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Discover fresh neighborhood groceries, trending fashion, electronics, and rental services nearby.
            </p>
          </div>

          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 w-full py-3 px-5 rounded-2xl bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-90 shadow-md shadow-[var(--brand-primary)]/20 transition-all active:scale-98"
          >
            <span>Start Exploring Neighborhood</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-6 sm:py-8">
      <div className="max-w-5xl mx-auto px-3.5 sm:px-6 space-y-6">
        {/* Top Header Bar */}
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[var(--text-main)]">
              Shopping Cart
            </h1>
            <p className="text-xs text-[var(--text-muted)] font-medium">
              {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'} from {groupedVendors.length}{' '}
              {groupedVendors.length === 1 ? 'neighborhood merchant' : 'neighborhood merchants'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Continue Shopping</span>
            </Link>

            <button
              onClick={clearCart}
              className="text-xs text-[var(--text-muted)] hover:text-red-500 font-semibold transition-colors px-2.5 py-1 rounded-xl hover:bg-red-500/10"
            >
              Clear Cart
            </button>
          </div>
        </div>

        {/* 5-minute stock lock notice */}
        <div className="p-3.5 rounded-2xl bg-[var(--brand-glow)] border border-[var(--brand-primary)]/25 text-xs flex items-center gap-2.5 text-[var(--brand-primary)] font-medium shadow-2xs">
          <Clock className="w-4 h-4 shrink-0" />
          <span>Checkout locks live local inventory with a strict 5-minute time-to-live to prevent overselling.</span>
        </div>

        {/* ========================================================================= */}
        {/* CONDITIONAL GROUP CART SECTION                                            */}
        {/* Only rendered when an active group cart genuinely exists for the user     */}
        {/* ========================================================================= */}
        {activeGroupCart && (
          <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-transparent border border-orange-500/30 rounded-3xl p-5 space-y-4 animate-in fade-in">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-orange-500 text-white flex items-center justify-center shadow-xs">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display font-bold text-sm text-[var(--text-main)]">
                      {activeGroupCart.groupName || 'Neighborhood Group Order'}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-orange-500/20 text-orange-600 dark:text-orange-400 border border-orange-500/30">
                      ACTIVE GROUP
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {activeGroupCart.members?.length || 2} participants sharing delivery fees
                  </span>
                </div>
              </div>

              <button
                onClick={() => {
                  if (navigator.share) {
                    navigator.share({
                      title: 'Join our WYNKIE Group Cart',
                      url: window.location.href,
                    }).catch(() => {});
                  }
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-semibold hover:border-[var(--brand-primary)] text-[var(--text-main)] transition-colors shadow-2xs"
              >
                <Share2 className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                <span>Invite</span>
              </button>
            </div>

            {/* Participants list */}
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                Members:
              </span>
              <div className="flex items-center -space-x-2">
                {(activeGroupCart.members || ['You', 'Amit S.']).map((m, idx) => (
                  <div
                    key={idx}
                    className="w-7 h-7 rounded-full bg-[var(--bg-card)] border-2 border-[var(--bg-main)] flex items-center justify-center text-[10px] font-extrabold text-[var(--brand-primary)] shadow-2xs"
                    title={m}
                  >
                    {typeof m === 'string' ? m[0] : 'U'}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* MAIN CART GRID                                                            */}
        {/* ========================================================================= */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
          {/* Vendor Groups Column (Left Rail) */}
          <div className="lg:col-span-8 space-y-5">
            {groupedVendors.map((vendorGroup) => (
              <div
                key={vendorGroup.vendorId}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-4 sm:p-5 shadow-xs space-y-4"
              >
                {/* Vendor Header */}
                <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center">
                      <Store className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-xs sm:text-sm text-[var(--text-main)]">
                        {vendorGroup.vendorName}
                      </h3>
                      <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        In Stock · 15–20 min dispatch
                      </span>
                    </div>
                  </div>

                  <span className="text-xs font-semibold text-[var(--text-muted)]">
                    Store Delivery: <strong className="text-[var(--text-main)]">₹{vendorGroup.deliveryFee}</strong>
                  </span>
                </div>

                {/* Items in this Vendor Group */}
                <div className="divide-y divide-[var(--border-line)]">
                  {vendorGroup.items.map((item) => {
                    const unitPrice = item.unitPrice || item.price || 0;
                    const qty = item.quantity || 1;
                    const lineSubtotal = unitPrice * qty;

                    return (
                      <div key={item.id} className="py-3.5 flex items-center gap-3 sm:gap-4 first:pt-0 last:pb-0">
                        <img
                          src={
                            item.thumbnailUrl ||
                            item.image ||
                            item.images?.[0] ||
                            'https://images.unsplash.com/photo-1542838132-92c53300491e?w=150'
                          }
                          alt={item.title}
                          className="w-16 h-16 rounded-2xl object-cover border border-[var(--border-line)] shrink-0 bg-[var(--bg-secondary)]"
                          loading="lazy"
                        />

                        <div className="flex-1 min-w-0 space-y-1">
                          <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] truncate leading-tight">
                            {item.title}
                          </h4>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-extrabold text-[var(--text-main)]">
                              ₹{unitPrice}
                            </span>
                            <span className="text-[10px] text-[var(--text-muted)]">
                              Subtotal: ₹{lineSubtotal}
                            </span>
                          </div>
                        </div>

                        {/* Quantity Stepper */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center border border-[var(--border-line)] rounded-xl bg-[var(--bg-secondary)] overflow-hidden shadow-2xs">
                            <button
                              onClick={() => updateQuantity(item.id, qty - 1)}
                              disabled={isUpdating}
                              className="p-1.5 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40 transition-colors"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2.5 text-xs font-bold text-[var(--text-main)]">
                              {qty}
                            </span>
                            <button
                              onClick={() => updateQuantity(item.id, qty + 1)}
                              disabled={isUpdating}
                              className="p-1.5 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40 transition-colors"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            onClick={() => removeFromCart(item.id)}
                            disabled={isUpdating}
                            className="p-2 text-[var(--text-muted)] hover:text-red-500 rounded-xl hover:bg-red-500/10 transition-colors"
                            aria-label="Remove item"
                            title="Remove"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Vendor Subtotal */}
                <div className="pt-3 border-t border-[var(--border-line)] flex justify-between text-xs text-[var(--text-muted)]">
                  <span>Subtotal from {vendorGroup.vendorName}:</span>
                  <span className="font-extrabold text-[var(--text-main)]">
                    ₹{vendorGroup.subtotal + vendorGroup.deliveryFee}
                  </span>
                </div>
              </div>
            ))}

            {/* Mobile Continue Shopping Link */}
            <div className="sm:hidden text-center pt-2">
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary)]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Explore more neighborhood items</span>
              </Link>
            </div>
          </div>

          {/* Right Column: Order Summary Card */}
          <div className="lg:col-span-4 sticky top-6 space-y-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 sm:p-6 shadow-xs space-y-4">
              <h3 className="font-display font-bold text-base text-[var(--text-main)] pb-3 border-b border-[var(--border-line)]">
                Order Summary
              </h3>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Item Total ({totalItemsCount} items)</span>
                  <span className="text-[var(--text-main)] font-semibold">₹{itemsSubtotal}</span>
                </div>

                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Delivery Fees ({groupedVendors.length} stores)</span>
                  <span className="text-[var(--text-main)] font-semibold">₹{totalDeliveryFee}</span>
                </div>

                <div className="pt-3 border-t border-[var(--border-line)] flex justify-between text-sm">
                  <span className="font-bold text-[var(--text-main)]">Grand Total</span>
                  <span className="font-extrabold text-[var(--brand-primary)] text-base">
                    ₹{grandTotal}
                  </span>
                </div>
              </div>

              <button
                onClick={handleProceedToCheckout}
                className="w-full py-3.5 px-4 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 active:scale-98 transition-all flex items-center justify-center gap-2"
              >
                <span>{isAuthenticated ? 'Proceed to Checkout' : 'Login to Checkout'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] pt-2 justify-center">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>100% Concurrency Safe Stock Reservation</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CartPage;
