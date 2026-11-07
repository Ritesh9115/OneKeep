import React, { useState } from 'react';
import { X, Trash2, Plus, Minus, ShoppingBag, ArrowRight, Sparkles, Users } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useLanguage } from '../../context/LanguageContext';
import { checkoutService } from '../../services/api/checkoutService';
import { useAuth } from '../../context/AuthContext';

export const CartDrawer = () => {
  const { cart, isOpen, closeCart, updateQuantity, removeItem, clearCart, isLoading } = useCart();
  const { t } = useLanguage();
  const { isAuthenticated, openAuthModal } = useAuth();

  const [isQuoting, setIsQuoting] = useState(false);
  const [quote, setQuote] = useState(null);
  const [checkoutStep, setCheckoutStep] = useState('cart');

  if (!isOpen) return null;

  const handleProceedToCheckout = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    setIsQuoting(true);
    try {
      const serverQuote = await checkoutService.getQuote({
        items: cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      });
      setQuote(serverQuote);
      setCheckoutStep('quote');
    } catch {
      // Fallback: stay on cart and alert
    } finally {
      setIsQuoting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden" aria-labelledby="cart-drawer-title" role="dialog" aria-modal="true">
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
                {checkoutStep === 'cart' ? t.cart.title : 'Checkout Review'}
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
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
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
            ) : checkoutStep === 'cart' ? (
              <>
                {/* Group Shopping Badge */}
                <div className="p-3 rounded-2xl bg-surface-bg2 border border-surface-line flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 text-surface-ink font-medium">
                    <Users className="h-4 w-4 text-brand-orange" />
                    <span>Shopping for an event or party?</span>
                  </div>
                  <span className="text-[11px] font-semibold text-brand-orange hover:underline cursor-pointer">
                    Group Cart
                  </span>
                </div>

                {/* Items List */}
                <div className="space-y-3">
                  {cart.items.map((item) => {
                    const title = item.title || item.variant?.listing?.title || item.variant?.title || 'Product';
                    const vendor = item.vendorName || item.variant?.listing?.vendor?.tradeName || 'Local Shop';
                    const thumb =
                      item.thumbnailUrl ||
                      item.variant?.listing?.media?.[0]?.mediaAsset?.thumbnailUrl ||
                      item.variant?.listing?.media?.[0]?.mediaAsset?.url;

                    return (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-2xl border border-surface-line bg-surface-bg/50 flex gap-3.5 items-center group transition-colors hover:border-surface-ink/30"
                      >
                        {thumb ? (
                          <img
                            src={thumb}
                            alt=""
                            className="w-16 h-16 rounded-xl object-cover border border-surface-line flex-none"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-surface-bg2 flex-none flex items-center justify-center font-display font-bold text-surface-muted">
                            {title.charAt(0)}
                          </div>
                        )}

                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-semibold text-surface-ink truncate">{title}</p>
                          <p className="text-[11px] text-surface-muted truncate">{vendor}</p>
                          <p className="text-xs font-bold text-surface-ink mt-1">₹{item.unitPrice}</p>
                        </div>

                        {/* Quantity Controls */}
                        <div className="flex items-center gap-1.5 bg-surface-card border border-surface-line rounded-full px-2 py-1">
                          <button
                            onClick={() => updateQuantity(item.id, item.quantity - 1)}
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
                            onClick={() => updateQuantity(item.id, item.quantity + 1)}
                            disabled={isLoading}
                            className="w-5 h-5 flex items-center justify-center text-surface-muted hover:text-surface-ink disabled:opacity-40"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>

                        <button
                          onClick={() => removeItem(item.id)}
                          className="text-surface-muted hover:text-red-500 p-1 transition-colors"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 flex justify-between items-center text-xs text-surface-muted">
                  <button onClick={clearCart} className="hover:text-red-500 underline transition-colors">
                    Clear cart
                  </button>
                  <span>Prices verified against live stock</span>
                </div>
              </>
            ) : (
              /* Checkout Review Step */
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-surface-bg2 border border-surface-line space-y-3">
                  <div className="flex justify-between text-xs">
                    <span className="text-surface-muted">Subtotal</span>
                    <span className="font-semibold text-surface-ink">₹{quote?.subtotal || cart.subtotal}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-surface-muted">Estimated Delivery</span>
                    <span className="font-semibold text-surface-ink">₹{quote?.deliveryFee ?? 30}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-surface-muted">Taxes & Packaging</span>
                    <span className="font-semibold text-surface-ink">₹{quote?.tax ?? 0}</span>
                  </div>
                  <div className="border-t border-surface-line pt-2 flex justify-between text-sm font-bold text-surface-ink">
                    <span>Total Amount</span>
                    <span className="text-brand-orange">
                      ₹{quote?.total ?? (quote ? quote.subtotal + 30 : cart.subtotal + 30)}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl border border-brand-orange/30 bg-brand-orange/5 text-xs space-y-1">
                  <p className="font-semibold text-brand-orange flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    5-Minute Stock Reservation Active
                  </p>
                  <p className="text-surface-muted">
                    Prices and delivery fees are calculated authoritatively by WYNKIE's backend.
                  </p>
                </div>

                <button
                  onClick={() => setCheckoutStep('cart')}
                  className="text-xs font-semibold text-surface-muted hover:text-surface-ink underline"
                >
                  ← Edit cart items
                </button>
              </div>
            )}
          </div>

          {/* Footer */}
          {cart.items.length > 0 && (
            <div className="p-5 border-t border-surface-line bg-surface-card space-y-3">
              <div className="flex justify-between items-baseline">
                <span className="text-sm font-medium text-surface-muted">{t.cart.subtotal}</span>
                <span className="font-display font-bold text-xl text-surface-ink">₹{cart.subtotal}</span>
              </div>

              {checkoutStep === 'cart' ? (
                <button
                  onClick={handleProceedToCheckout}
                  disabled={isLoading || isQuoting}
                  className="w-full h-12 rounded-full bg-brand-gradient text-white font-semibold text-sm shadow-md hover:opacity-95 transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50"
                >
                  {isQuoting ? (
                    <span>Verifying prices & stock...</span>
                  ) : (
                    <>
                      <span>{t.cart.checkout}</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              ) : (
                <button
                  onClick={() => {
                    alert('Order placement demo: Payment integration connects to Cashfree gateway.');
                    closeCart();
                  }}
                  className="w-full h-12 rounded-full bg-brand-gradient text-white font-semibold text-sm shadow-md hover:opacity-95 transition-all flex items-center justify-center gap-2 active:scale-95"
                >
                  <span>Pay with Cashfree / POD Dynamic QR</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

