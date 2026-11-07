import React, { useMemo } from 'react';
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
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export const CartPage = () => {
  const { cart, updateQuantity, removeFromCart, clearCart, isUpdating } = useCart();
  const { isAuthenticated, openAuthModal } = useAuth();
  const navigate = useNavigate();

  // Group items by vendor / shop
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

      const itemTotal = (item.price || 0) * (item.quantity || 1);
      groups[vendorId].items.push(item);
      groups[vendorId].subtotal += itemTotal;
    });

    return Object.values(groups);
  }, [cart]);

  // Overall calculations
  const totalItemsCount = cart?.itemCount || 0;
  const itemsSubtotal = (cart?.items || []).reduce(
    (sum, item) => sum + (item.price || 0) * (item.quantity || 1),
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

  if (!cart?.items || cart.items.length === 0) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-16 flex items-center justify-center">
        <div className="max-w-md mx-auto text-center p-8 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-4 shadow-sm">
          <div className="w-16 h-16 rounded-3xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center mx-auto">
            <ShoppingBag className="w-8 h-8" />
          </div>
          <h2 className="font-display font-bold text-xl text-[var(--text-main)]">Your Cart is Empty</h2>
          <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
            Explore nearby supermarkets, local bakeries, mobile clinics, and rental gear to start shopping.
          </p>
          <Link
            to="/discover"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity shadow-sm"
          >
            <span>Start Shopping</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[var(--text-main)]">
              Shopping Cart
            </h1>
            <p className="text-xs text-[var(--text-muted)] pt-1">
              {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'} from {groupedVendors.length}{' '}
              {groupedVendors.length === 1 ? 'local store' : 'local stores'}
            </p>
          </div>

          <button
            onClick={clearCart}
            className="text-xs text-[var(--text-muted)] hover:text-red-500 font-medium transition-colors"
          >
            Clear All
          </button>
        </div>

        {/* 5-minute stock lock notice */}
        <div className="p-3.5 rounded-2xl bg-[var(--brand-glow)] border border-[var(--brand-primary)]/20 text-xs flex items-center gap-2.5 text-[var(--brand-primary)] font-medium">
          <Clock className="w-4 h-4 shrink-0" />
          <span>Checkout locks live local inventory with a strict 5-minute time-to-live to prevent overselling.</span>
        </div>

        {/* Main Grid: Vendor Groups (Left) & Order Summary (Right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Vendor Groups Column */}
          <div className="lg:col-span-8 space-y-6">
            {groupedVendors.map((vendorGroup) => (
              <div
                key={vendorGroup.vendorId}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4"
              >
                {/* Vendor Header */}
                <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center">
                      <Store className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-[var(--text-main)]">{vendorGroup.vendorName}</h3>
                      <span className="text-[10px] text-[var(--text-muted)]">Verified Local Branch</span>
                    </div>
                  </div>

                  <span className="text-xs font-semibold text-emerald-600">
                    Delivery: ₹{vendorGroup.deliveryFee}
                  </span>
                </div>

                {/* Items in this Vendor Group */}
                <div className="divide-y divide-[var(--border-line)]">
                  {vendorGroup.items.map((item) => (
                    <div key={item.id} className="py-3.5 flex items-center gap-4 first:pt-0 last:pb-0">
                      <img
                        src={item.image || item.images?.[0] || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=150'}
                        alt={item.title}
                        className="w-16 h-16 rounded-2xl object-cover border border-[var(--border-line)] shrink-0"
                      />

                      <div className="flex-1 min-w-0 space-y-1">
                        <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] truncate">
                          {item.title}
                        </h4>
                        <div className="text-xs font-bold text-[var(--text-main)]">
                          ₹{item.price}{' '}
                          {item.mrp && item.mrp > item.price && (
                            <span className="text-[11px] text-[var(--text-muted)] line-through font-normal pl-1">
                              ₹{item.mrp}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Quantity Stepper */}
                      <div className="flex items-center gap-2">
                        <div className="flex items-center border border-[var(--border-line)] rounded-xl bg-[var(--bg-secondary)] overflow-hidden">
                          <button
                            onClick={() => updateQuantity(item.id, (item.quantity || 1) - 1)}
                            disabled={isUpdating}
                            className="p-1.5 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2.5 text-xs font-bold text-[var(--text-main)]">
                            {item.quantity || 1}
                          </span>
                          <button
                            onClick={() => updateQuantity(item.id, (item.quantity || 1) + 1)}
                            disabled={isUpdating}
                            className="p-1.5 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40"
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
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Vendor Subtotal */}
                <div className="pt-3 border-t border-[var(--border-line)] flex justify-between text-xs text-[var(--text-muted)]">
                  <span>Subtotal from {vendorGroup.vendorName}:</span>
                  <span className="font-bold text-[var(--text-main)]">
                    ₹{vendorGroup.subtotal + vendorGroup.deliveryFee}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Right Column: Order Summary Card */}
          <div className="lg:col-span-4 sticky top-24 space-y-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-4">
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
                className="w-full py-3.5 px-4 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity shadow-sm flex items-center justify-center gap-2"
              >
                <span>{isAuthenticated ? 'Proceed to Checkout' : 'Login to Checkout'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] pt-2 justify-center">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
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

