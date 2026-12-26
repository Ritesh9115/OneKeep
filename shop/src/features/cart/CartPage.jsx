// =========================================================================
// WYNKIE — Shopping Cart Page
// Server-authoritative multi-vendor cart with stock status & checkout trigger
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
  Users,
  Share2,
  ArrowLeft,
  AlertCircle,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { cartService } from '../../services/api/cartService';
import { checkoutService } from '../../services/api/checkoutService';
import {
  CouponPromoPanel,
  AppendixDPricingBreakdown,
} from '../../components/cart/PricingBreakdownCard';
import { SafeImage } from '../../components/ui';

export const CartPage = () => {
  const {
    cart,
    updateQuantity,
    removeItem,
    clearCart,
    applyCoupon,
    removeCoupon,
    isLoading,
    error,
    clearError,
  } = useCart();
  const { isAuthenticated, openAuthModal } = useAuth();
  const navigate = useNavigate();

  const [availableCoupons, setAvailableCoupons] = useState([]);
  const [serverQuote, setServerQuote] = useState(null);
  const [isQuoting, setIsQuoting] = useState(false);

  const isGroupCart = cart?.cartType === 'GROUP_CART' || cart?.cartType === 'GROUP';
  // Only show Group Cart banner when backend reports a genuine GROUP / GROUP_CART
  const activeGroupCart = isGroupCart
    ? cart.groupCart || { groupName: 'Neighborhood Group Order' }
    : null;

  // Fetch customer-visible active coupons
  useEffect(() => {
    if (!cart?.items || cart.items.length === 0) {
      setAvailableCoupons([]);
      return;
    }
    const controller = new AbortController();
    cartService
      .getAvailableCoupons(cart.id || undefined, controller.signal)
      .then((list) => setAvailableCoupons(list))
      .catch(() => {});
    return () => controller.abort();
  }, [cart?.id, cart?.items, cart?.appliedCouponCode]);

  // Fetch backend-authoritative pricing quote preview when authenticated
  useEffect(() => {
    if (!isAuthenticated || !cart?.items || cart.items.length === 0 || !cart?.id) {
      setServerQuote(null);
      return;
    }
    const controller = new AbortController();
    setIsQuoting(true);
    checkoutService
      .getQuote(
        {
          cartId: cart.id,
          ...(cart.appliedCouponCode ? { couponCode: cart.appliedCouponCode } : {}),
        },
        controller.signal
      )
      .then((q) => {
        setServerQuote(q);
        setIsQuoting(false);
      })
      .catch(() => {
        setServerQuote(null);
        setIsQuoting(false);
      });
    return () => controller.abort();
  }, [isAuthenticated, cart?.id, cart?.items, cart?.appliedCouponCode]);

  // Group items by (vendorId, branchId)
  const groupedVendors = useMemo(() => {
    const groups = new Map();
    const items = cart?.items || [];

    items.forEach((item) => {
      const vId = item.vendorId || item.vendor?.id || 'vendor-default';
      const bId = item.branchId || 'primary';
      const key = `${vId}:${bId}`;
      const vendorName = item.vendorName || item.vendor?.tradeName || item.vendor?.legalName || 'Local shop';
      const branchName = item.branchName || '';

      if (!groups.has(key)) {
        groups.set(key, {
          key,
          vendorId: vId,
          branchId: bId,
          vendorName,
          branchName,
          items: [],
          subtotal: 0,
        });
      }

      const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
      const qty = Number(item.quantity ?? 1);
      const lineTotal = item.totalPrice !== undefined ? Number(item.totalPrice) : Number((unitPrice * qty).toFixed(2));
      const g = groups.get(key);
      g.items.push(item);
      g.subtotal = Number((g.subtotal + lineTotal).toFixed(2));
    });

    return Array.from(groups.values());
  }, [cart]);

  const totalItemsCount = cart?.itemCount || 0;
  const itemsSubtotal = Number(cart?.subtotal ?? 0);
  const hasAvailabilityIssues = Boolean(cart?.hasAvailabilityIssues);

  const handleProceedToCheckout = () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    navigate('/checkout');
  };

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
              Find groceries, clothes, gadgets and more from shops near you.
            </p>
          </div>

          <Link
            to="/discover"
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
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="space-y-0.5">
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[var(--text-main)]">
              Shopping Cart
            </h1>
            <p className="text-xs text-[var(--text-muted)] font-medium">
              {totalItemsCount} {totalItemsCount === 1 ? 'item' : 'items'} from {groupedVendors.length}{' '}
              {groupedVendors.length === 1 ? 'shop' : 'shops'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/discover"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Continue Shopping</span>
            </Link>

            <Link to="/group-carts" className="text-xs font-semibold text-[var(--brand-primary)]">
              Share with friends
            </Link>

            <button
              onClick={() => clearCart().catch(() => {})}
              disabled={isLoading}
              className="text-xs text-[var(--text-muted)] hover:text-red-500 font-semibold transition-colors px-2.5 py-1 rounded-xl hover:bg-red-500/10 disabled:opacity-50"
            >
              Clear Cart
            </button>
          </div>
        </div>

        {/* Cart API / Stock Error Alert */}
        {error && (
          <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-xs flex items-center justify-between gap-2 text-red-600 dark:text-red-400">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button onClick={clearError} className="text-[11px] font-bold underline">
              Dismiss
            </button>
          </div>
        )}

        {hasAvailabilityIssues && (
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs flex items-center gap-2 text-amber-700 dark:text-amber-300 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>One or more items in your cart have low or unavailable live inventory. Please adjust quantities before checkout.</span>
          </div>
        )}

        {/* 5-minute stock lock notice */}
        <div className="p-3.5 rounded-2xl bg-[var(--brand-glow)] border border-[var(--brand-primary)]/25 text-xs flex items-center gap-2.5 text-[var(--brand-primary)] font-medium shadow-2xs">
          <Clock className="w-4 h-4 shrink-0" />
          <span>Checkout locks live local inventory with a strict 5-minute time-to-live to prevent overselling.</span>
        </div>

        {/* Genuine Group Cart Section */}
        {activeGroupCart && (
          <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-transparent border border-orange-500/30 rounded-3xl p-5 space-y-4">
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
          </div>
        )}

        {/* Main Cart Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
          {/* Vendor Groups Column */}
          <div className="lg:col-span-8 space-y-5">
            {groupedVendors.map((vendorGroup) => (
              <div
                key={vendorGroup.key}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-4 sm:p-5 shadow-xs space-y-4"
              >
                {/* Vendor Header */}
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-line)]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                      <Store className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-xs sm:text-sm text-[var(--text-main)] truncate">
                        {vendorGroup.vendorName}
                      </h3>
                      <span className="text-[10px] font-medium text-[var(--text-muted)] block truncate">
                        {vendorGroup.branchName ? `${vendorGroup.branchName} · ` : ''}Live inventory checked
                      </span>
                    </div>
                  </div>
                </div>

                {/* Items in this Vendor Group */}
                <div className="divide-y divide-[var(--border-line)]">
                  {vendorGroup.items.map((item) => {
                    const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
                    const qty = Number(item.quantity ?? 1);
                    const lineSubtotal =
                      item.totalPrice !== undefined
                        ? Number(item.totalPrice)
                        : Number((unitPrice * qty).toFixed(2));
                    const thumbSrc = item.thumbnailUrl || item.image || item.images?.[0] || null;

                    return (
                      <div key={item.id} className="py-3.5 flex items-center gap-3 sm:gap-4 first:pt-0 last:pb-0">
                        {item.listingId ? (
                          <Link to={`/products/${item.listingId}`} className="shrink-0">
                            <SafeImage
                              src={thumbSrc}
                              alt={item.title}
                              placeholderType="product"
                              className="w-16 h-16 rounded-2xl object-cover border border-[var(--border-line)] bg-[var(--bg-secondary)]"
                              placeholderClassName="w-16 h-16 rounded-2xl shrink-0"
                            />
                          </Link>
                        ) : (
                          <SafeImage
                            src={thumbSrc}
                            alt={item.title}
                            placeholderType="product"
                            className="w-16 h-16 rounded-2xl object-cover border border-[var(--border-line)] shrink-0 bg-[var(--bg-secondary)]"
                            placeholderClassName="w-16 h-16 rounded-2xl shrink-0"
                          />
                        )}

                        <div className="flex-1 min-w-0 space-y-1">
                          {item.listingId ? (
                            <Link
                              to={`/products/${item.listingId}`}
                              className="font-semibold text-xs sm:text-sm text-[var(--text-main)] hover:text-[var(--brand-primary)] transition-colors truncate block leading-tight"
                            >
                              {item.title}
                            </Link>
                          ) : (
                            <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] truncate leading-tight">
                              {item.title}
                            </h4>
                          )}
                          {item.extras?.length > 0 && (
                            <p className="text-[11px] text-[var(--text-muted)]">With {item.extras.map((extra) => extra.name).join(', ')}</p>
                          )}
                          {item.variantTitle && item.variantTitle !== item.title && (
                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                              {item.variantTitle}
                            </p>
                          )}
                          <div className="flex items-center flex-wrap gap-2 text-xs">
                            <span className="font-extrabold text-[var(--text-main)]">
                              ₹{unitPrice.toLocaleString('en-IN')}
                            </span>
                            {Number(item.mrp || 0) > unitPrice && (
                              <span className="text-[10px] line-through text-[var(--text-muted)]">
                                ₹{Number(item.mrp).toLocaleString('en-IN')}
                              </span>
                            )}
                            <span className="text-[10px] text-[var(--text-muted)]">
                              Subtotal: ₹{lineSubtotal.toLocaleString('en-IN')}
                            </span>
                            {typeof item.sellableStock === 'number' && item.sellableStock > 0 && item.sellableStock <= 5 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-semibold">
                                {item.sellableStock} left
                              </span>
                            )}
                            {item.isAvailable === false && (
                              <span className="px-1.5 py-0.5 rounded bg-red-500/10 text-red-600 text-[10px] font-semibold">
                                Out of stock
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Quantity Stepper */}
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-center border border-[var(--border-line)] rounded-xl bg-[var(--bg-secondary)] overflow-hidden shadow-2xs">
                            <button
                              onClick={() => updateQuantity(item.id, qty - 1).catch(() => {})}
                              disabled={isLoading}
                              className="p-1.5 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40 transition-colors"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2.5 text-xs font-bold text-[var(--text-main)]">
                              {qty}
                            </span>
                            <button
                              onClick={() => updateQuantity(item.id, qty + 1).catch(() => {})}
                              disabled={isLoading}
                              className="p-1.5 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40 transition-colors"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            onClick={() => removeItem(item.id).catch(() => {})}
                            disabled={isLoading}
                            className="p-2 text-[var(--text-muted)] hover:text-red-500 rounded-xl hover:bg-red-500/10 transition-colors disabled:opacity-40"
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

                {/* Vendor Merchandise Subtotal */}
                <div className="pt-3 border-t border-[var(--border-line)] flex justify-between text-xs text-[var(--text-muted)]">
                  <span>Items subtotal ({vendorGroup.vendorName}):</span>
                  <span className="font-extrabold text-[var(--text-main)]">
                    ₹{vendorGroup.subtotal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            ))}

            <div className="sm:hidden text-center pt-2">
              <Link
                to="/discover"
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
              <h3 className="font-display font-bold text-base text-[var(--text-main)] pb-1">
                Order Summary ({totalItemsCount} items)
              </h3>

              <CouponPromoPanel
                appliedCouponCode={cart?.appliedCouponCode || serverQuote?.appliedCouponCode || null}
                availableCoupons={availableCoupons}
                onApplyCoupon={applyCoupon}
                onRemoveCoupon={removeCoupon}
                isBusy={isLoading || isQuoting}
                couponNotice={
                  cart?.couponNotice ||
                  (serverQuote?.couponStatus && !serverQuote.couponStatus.eligible
                    ? serverQuote.couponStatus.message
                    : null)
                }
              />

              <AppendixDPricingBreakdown
                subtotalAmount={serverQuote?.subtotalAmount ?? itemsSubtotal}
                vendorDiscountAmount={
                  serverQuote?.vendorDiscountAmount ?? cart?.vendorDiscountAmount ?? 0
                }
                platformCouponDiscount={
                  serverQuote?.platformCouponDiscount ?? cart?.platformCouponDiscount ?? 0
                }
                otherDiscountAmount={
                  serverQuote?.otherDiscountAmount ?? cart?.otherDiscountAmount ?? 0
                }
                discountAmount={serverQuote?.discountAmount ?? cart?.discountAmount ?? 0}
                appliedCouponCode={
                  serverQuote?.appliedCouponCode ?? cart?.appliedCouponCode ?? null
                }
                deliveryFeeAmount={serverQuote?.deliveryFeeAmount ?? 0}
                deliveryEvaluated={Boolean(serverQuote)}
                packagingFeeAmount={serverQuote?.packagingFeeAmount ?? 0}
                platformFeeAmount={serverQuote?.platformFeeAmount ?? 0}
                taxAmount={serverQuote?.taxAmount ?? 0}
                totalAmount={
                  serverQuote?.totalAmount ??
                  Math.max(0, itemsSubtotal - Number(cart?.discountAmount || 0))
                }
                mrpSavingsAmount={serverQuote?.mrpSavingsAmount ?? 0}
                isGroupCart={isGroupCart}
                isQuoting={isQuoting}
                totalLabel={serverQuote ? 'Estimated Total' : 'Estimated Merchandise'}
              />

              {(() => {
                const hasDemoItems = (cart?.items || []).some(
                  (it) =>
                    it?.isDemo ||
                    String(it?.vendorSlug || '').startsWith('wynkie-demo-') ||
                    String(it?.vendorName || '').startsWith('WYNKIE Demo')
                );
                return (
                  <>
                    {hasDemoItems && (
                      <div
                        role="status"
                        className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-semibold"
                      >
                        DEMO STORE — Real checkout, payments, and deliveries are disabled for Demo Marketplace items.
                      </div>
                    )}
                    <button
                      onClick={handleProceedToCheckout}
                      disabled={isLoading || hasAvailabilityIssues || hasDemoItems}
                      className="w-full py-3.5 px-4 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 active:scale-98 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span>
                        {hasDemoItems
                          ? 'Demo Checkout Disabled'
                          : isAuthenticated
                            ? 'Proceed to Checkout'
                            : 'Login to Checkout'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </>
                );
              })()}

              <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] pt-2 justify-center">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>We hold your items while you pay</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CartPage;
