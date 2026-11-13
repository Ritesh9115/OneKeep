import React from 'react';
import { useNavigate } from 'react-router-dom';
import { X, Trash2, Plus, Minus, ShoppingBag, ArrowRight, AlertCircle, Tag } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../ui/OverlayPortal';
import { SafeImage } from '../ui/ProductPlaceholder';

export const CartDrawer = () => {
  const navigate = useNavigate();
  const { cart, isOpen, closeCart, updateQuantity, removeItem, clearCart, isLoading, error, clearError } = useCart();
  const { t } = useLanguage();
  const { isAuthenticated, openAuthModal } = useAuth();

  const { zIndex } = useBodyScrollLock(isOpen, closeCart);

  if (!isOpen) return null;

  const handleProceedToCheckout = () => {
    if (!isAuthenticated) {
      closeCart();
      openAuthModal();
      return;
    }
    closeCart();
    navigate('/checkout');
  };

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 overflow-hidden"
        style={{ zIndex }}
        data-lenis-prevent
        aria-labelledby="cart-drawer-title"
        role="dialog"
        aria-modal="true"
      >
        {/* Backdrop */}
        <div
          className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
          onClick={closeCart}
          aria-hidden="true"
        />

        <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
          <div className="w-screen max-w-md bg-surface-card border-l border-surface-line shadow-2xl flex flex-col">
          {/* Header */}
          <div className="p-5 border-b border-surface-line flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-brand-orange/10 flex items-center justify-center text-brand-orange">
                <ShoppingBag className="h-4 w-4" />
              </div>
              <h2 id="cart-drawer-title" className="font-display font-bold text-lg text-surface-ink">
                {t.cart.title}
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-surface-bg2 text-surface-muted text-xs font-semibold">
                {cart.itemCount}
              </span>
            </div>
            <button
              onClick={closeCart}
              className="w-8 h-8 rounded-full border border-surface-line hover:border-surface-ink flex items-center justify-center text-surface-muted hover:text-surface-ink transition-colors"
              aria-label="Close cart"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
                <button onClick={clearError} className="text-[11px] font-bold underline">
                  Dismiss
                </button>
              </div>
            )}

            {cart.items.length === 0 ? (
              <div className="py-16 text-center space-y-4">
                <div className="w-16 h-16 mx-auto rounded-full bg-surface-bg2 flex items-center justify-center text-surface-muted">
                  <ShoppingBag className="h-8 w-8 stroke-[1.5]" />
                </div>
                <p className="text-sm text-surface-muted max-w-[260px] mx-auto">{t.cart.emptyMessage}</p>
                <button
                  onClick={closeCart}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-full bg-brand-gradient text-white text-xs font-semibold shadow-sm hover:opacity-95"
                >
                  Explore Neighbourhood Shops
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  {cart.items.map((item) => {
                    const title = item.title || item.variant?.listing?.title || item.variant?.title || 'Product';
                    const vendor = item.vendorName || item.variant?.listing?.vendor?.tradeName || 'Local Shop';
                    const targetListingId = item.listingId || item.variant?.listingId || item.variant?.listing?.id || null;
                    const thumb =
                      item.thumbnailUrl ||
                      item.variant?.listing?.media?.[0]?.mediaAsset?.thumbnailUrl ||
                      item.variant?.listing?.media?.[0]?.mediaAsset?.url ||
                      null;

                    const handleViewDetails = () => {
                      if (targetListingId) {
                        closeCart();
                        navigate(`/products/${targetListingId}`);
                      }
                    };

                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl border border-surface-line bg-surface-bg/50 flex gap-3.5 items-center group transition-colors hover:border-surface-ink/30"
                      >
                        <div
                          onClick={handleViewDetails}
                          className={`flex-none ${targetListingId ? 'cursor-pointer hover:opacity-90' : ''}`}
                        >
                          <SafeImage
                            src={thumb}
                            alt={title}
                            placeholderType="product"
                            className="w-16 h-16 rounded-xl object-cover border border-surface-line flex-none"
                            placeholderClassName="w-16 h-16 rounded-xl flex-none"
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <p
                            onClick={handleViewDetails}
                            className={`text-xs font-semibold text-surface-ink truncate ${
                              targetListingId ? 'cursor-pointer hover:text-brand-orange' : ''
                            }`}
                          >
                            {title}
                          </p>
                          <p className="text-[11px] text-surface-muted truncate">{vendor}</p>
                          <p className="text-xs font-bold text-surface-ink mt-1">₹{item.unitPrice}</p>
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex items-center gap-1.5 bg-surface-card border border-surface-line rounded-full px-2 py-1">
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity - 1).catch(() => {})}
                            disabled={isLoading}
                            className="w-5 h-5 flex items-center justify-center text-surface-muted hover:text-surface-ink disabled:opacity-40"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="text-xs font-semibold min-w-[16px] text-center text-surface-ink">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity + 1).catch(() => {})}
                            disabled={isLoading}
                            className="w-5 h-5 flex items-center justify-center text-surface-muted hover:text-surface-ink disabled:opacity-40"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        <button
                          onClick={() => removeItem(item.id).catch(() => {})}
                          disabled={isLoading}
                          className="text-surface-muted hover:text-red-500 p-1 transition-colors disabled:opacity-40"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 flex justify-between items-center text-xs text-surface-muted">
                  <button
                    onClick={() => clearCart().catch(() => {})}
                    className="hover:text-red-500 underline transition-colors"
                  >
                    Clear cart
                  </button>
                  <span>Prices verified against live stock</span>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          {cart.items.length > 0 && (
            <div className="p-5 border-t border-surface-line bg-surface-card space-y-3">
              {cart.appliedCouponCode && (
                <div className="flex justify-between items-center text-xs text-emerald-600 dark:text-emerald-400">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Tag className="w-3.5 h-3.5" />
                    <span>Promo ({cart.appliedCouponCode})</span>
                  </span>
                  <span className="font-bold">
                    {Number(cart.discountAmount || 0) > 0
                      ? `-₹${Number(cart.discountAmount).toLocaleString('en-IN')}`
                      : 'Applied'}
                  </span>
                </div>
              )}

              <div className="flex justify-between items-baseline">
                <span className="text-sm font-medium text-surface-muted">{t.cart.subtotal}</span>
                <span className="font-display font-bold text-xl text-surface-ink">₹{cart.subtotal}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    closeCart();
                    navigate('/cart');
                  }}
                  className="px-4 h-12 rounded-full border border-surface-line bg-surface-bg text-surface-ink font-semibold text-xs hover:border-surface-ink/40 transition-colors shrink-0"
                >
                  View Cart &amp; Coupons
                </button>
                <button
                  onClick={handleProceedToCheckout}
                  disabled={isLoading || cart.hasAvailabilityIssues}
                  className="flex-1 h-12 rounded-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white font-semibold text-sm shadow-md transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                >
                  <span>{t.cart.checkout}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
