import React, { useState, useEffect } from 'react';
import {
  X,
  ShoppingBag,
  Star,
  Clock,
  Check,
  Plus,
  Minus,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { useCart } from '../../../context/CartContext';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';

export const ReelQuickViewSheet = ({ product, isOpen, onClose, onAddToCart }) => {
  const { cart, openCart } = useCart();
  const variantsList = Array.isArray(product?.variants) ? product.variants : [];
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { zIndex } = useBodyScrollLock(Boolean(isOpen && product), onClose);

  useEffect(() => {
    setSelectedVariantIndex(0);
    setQuantity(1);
    setJustAdded(false);
    setError('');
  }, [product?.id, isOpen]);

  if (!isOpen || !product) return null;

  const activeVariant = variantsList[selectedVariantIndex] || variantsList[0] || null;
  const rawPrice = activeVariant?.sellingPrice ?? activeVariant?.price ?? product.price;
  const hasValidPrice = rawPrice !== null && rawPrice !== undefined && Number.isFinite(Number(rawPrice));
  const currentPrice = hasValidPrice ? Number(rawPrice) : null;
  const rawMrp = activeVariant?.mrp ?? product.mrp ?? product.originalPrice ?? null;
  const originalPrice = rawMrp !== null && rawMrp !== undefined && Number.isFinite(Number(rawMrp)) ? Number(rawMrp) : null;
  const availableQty = activeVariant?.availableQty ?? product.availableQty ?? null;
  const inStock =
    activeVariant?.inStock !== undefined
      ? Boolean(activeVariant.inStock)
      : availableQty !== null
      ? Number(availableQty) > 0
      : product.inStock !== false;

  const totalPrice = currentPrice !== null ? Number((currentPrice * quantity).toFixed(2)) : null;
  const vendorName =
    product.vendor?.tradeName || product.vendor?.name || product.vendorName || 'Verified Store';
  const imageSrc =
    product.thumbnailUrl || product.imageUrl || product.images?.[0] || product.image || null;

  const handleAdd = async () => {
    if (!inStock || !hasValidPrice || isSubmitting) return;
    setIsSubmitting(true);
    setError('');
    try {
      await onAddToCart({
        ...product,
        listingVariantId: activeVariant?.id || product.primaryVariantId || product.variantId,
        variantId: activeVariant?.id || product.primaryVariantId || product.variantId,
        branchId: activeVariant?.branchId || product.branchId || product.defaultBranchId,
        quantity,
      });
      setJustAdded(true);
      setTimeout(() => setJustAdded(false), 2000);
    } catch (err) {
      setError(err?.message || 'Unable to add item to cart');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenCartDrawer = () => {
    onClose();
    openCart();
  };

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 overflow-hidden flex flex-col justify-end"
        style={{ zIndex }}
        data-lenis-prevent
      >
        {/* Backdrop */}
        <div
          className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
          onClick={onClose}
        />

        {/* Slide-Up Bottom Sheet */}
        <div
          className="relative w-full max-w-lg mx-auto bg-[var(--bg-card)] border-t border-[var(--border-line)] rounded-t-3xl shadow-2xl p-5 sm:p-6 space-y-4 max-h-[85dvh] overflow-y-auto overscroll-contain animate-in slide-in-from-bottom duration-200"
          onClick={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label={product.title || 'Product quick view'}
        >
        {/* Handle / Drag Notch */}
        <div className="w-12 h-1.5 rounded-full bg-[var(--border-line)] mx-auto mb-1" />

        {/* Header with Close */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-16 h-16 rounded-2xl overflow-hidden border border-[var(--border-line)] shrink-0 bg-[var(--bg-secondary)]">
              <SafeImage
                src={imageSrc}
                alt={product.title}
                placeholderType="product"
                className="w-full h-full object-cover"
                iconClassName="w-6 h-6"
              />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-bold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2 py-0.5 rounded-md uppercase tracking-wider">
                Linked in Wynk
              </span>
              <h3 className="font-display font-bold text-base text-[var(--text-main)] truncate mt-1">
                {product.title}
              </h3>
              <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5 flex-wrap">
                <span className="truncate max-w-[160px]">{vendorName}</span>
                {product.rating != null && (
                  <>
                    <span>•</span>
                    <span className="flex items-center gap-0.5 text-amber-500 font-bold">
                      <Star className="w-3 h-3 fill-amber-500" />
                      {product.rating}
                    </span>
                  </>
                )}
                {product.deliveryTime && (
                  <>
                    <span>•</span>
                    <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                      <Clock className="w-3 h-3" />
                      {product.deliveryTime}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pricing Display */}
        <div className="flex items-baseline gap-2 pt-2 border-t border-[var(--border-line)] flex-wrap">
          {hasValidPrice ? (
            <span className="text-2xl font-display font-extrabold text-[var(--brand-primary)]">
              ₹{currentPrice}
            </span>
          ) : (
            <span className="text-sm font-bold text-[var(--text-muted)]">Price unavailable</span>
          )}
          {originalPrice !== null && currentPrice !== null && originalPrice > currentPrice && (
            <span className="text-xs text-[var(--text-muted)] line-through">
              ₹{originalPrice}
            </span>
          )}
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded ml-auto ${
              inStock
                ? 'text-emerald-600 bg-emerald-500/10'
                : 'text-rose-500 bg-rose-500/10'
            }`}
          >
            {inStock
              ? availableQty !== null
                ? `In Stock (${availableQty} available)`
                : 'In Stock'
              : 'Out of Stock'}
          </span>
        </div>

        {/* Variants Selection */}
        {variantsList.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Choose size or type:
            </span>
            <div className="flex flex-wrap gap-2">
              {variantsList.map((v, idx) => {
                const label =
                  typeof v === 'string'
                    ? v
                    : v.variantTitle || v.title || v.name || `Option ${idx + 1}`;
                const selected = selectedVariantIndex === idx;
                return (
                  <button
                    key={v?.id || label || idx}
                    type="button"
                    onClick={() => setSelectedVariantIndex(idx)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                      selected
                        ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-main)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Quantity Stepper & Final Action Row */}
        <div className="pt-2 flex items-center gap-3">
          {/* Stepper */}
          <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl p-1 shrink-0">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="p-1.5 rounded-xl hover:bg-[var(--bg-card)] text-[var(--text-main)] transition-colors"
              aria-label="Decrease quantity"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-8 text-center text-xs font-bold text-[var(--text-main)]">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => q + 1)}
              className="p-1.5 rounded-xl hover:bg-[var(--bg-card)] text-[var(--text-main)] transition-colors"
              aria-label="Increase quantity"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Add to Cart CTA */}
          <button
            type="button"
            onClick={handleAdd}
            disabled={!inStock || !hasValidPrice || isSubmitting}
            className={`flex-1 py-3 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md active:scale-98 disabled:opacity-50 ${
              justAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-gradient-to-r from-[#FF5A1F] to-[#FF9A1F] text-white hover:opacity-95'
            }`}
          >
            {justAdded ? (
              <>
                <Check className="w-4 h-4" />
                <span>Added to Cart!</span>
              </>
            ) : (
              <>
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {inStock
                    ? totalPrice !== null
                      ? `Add to Cart · ₹${totalPrice}`
                      : 'Add to Cart'
                    : 'Out of Stock'}
                </span>
              </>
            )}
          </button>
        </div>

        {/* View Complete Cart Option */}
        {cart.itemCount > 0 && (
          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={handleOpenCartDrawer}
              className="text-xs font-semibold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1"
            >
              <span>View Cart ({cart.itemCount} items · ₹{Number(cart.subtotal || 0).toFixed(2)})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        </div>
      </div>
    </OverlayPortal>
  );
};
