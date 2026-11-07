import React, { useState } from 'react';
import {
  X,
  ShoppingBag,
  Star,
  MapPin,
  Clock,
  Check,
  Plus,
  Minus,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { useCart } from '../../../context/CartContext';

export const ReelQuickViewSheet = ({ product, isOpen, onClose, onAddToCart }) => {
  const { cart, openCart } = useCart();
  const [selectedVariant, setSelectedVariant] = useState(
    product?.variants?.[0] || 'Default'
  );
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);

  if (!isOpen || !product) return null;

  const currentPrice = Number(product.price || 0);
  const originalPrice = product.originalPrice ? Number(product.originalPrice) : null;
  const totalPrice = currentPrice * quantity;

  const handleAdd = () => {
    onAddToCart({
      id: product.id,
      title: product.title,
      price: currentPrice,
      variant: selectedVariant,
      quantity,
      vendor: { tradeName: product.vendor, id: product.vendorId || 'vnd_reel' },
      images: [product.image],
    });

    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 2000);
  };

  const handleOpenCartDrawer = () => {
    onClose();
    openCart();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden flex flex-col justify-end">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Slide-Up Bottom Sheet */}
      <div className="relative w-full max-w-lg mx-auto bg-[var(--bg-card)] border-t border-[var(--border-line)] rounded-t-3xl shadow-2xl p-5 sm:p-6 space-y-4 animate-in slide-in-from-bottom duration-200">
        {/* Handle / Drag Notch */}
        <div className="w-12 h-1.5 rounded-full bg-[var(--border-line)] mx-auto mb-1" />

        {/* Header with Close */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src={product.image || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=200'}
              alt={product.title}
              className="w-16 h-16 rounded-2xl object-cover border border-[var(--border-line)] shrink-0"
            />
            <div className="min-w-0">
              <span className="text-[10px] font-bold text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2 py-0.5 rounded-md uppercase tracking-wider">
                Tagged In Reel
              </span>
              <h3 className="font-display font-bold text-base text-[var(--text-main)] truncate mt-1">
                {product.title}
              </h3>
              <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mt-0.5">
                <span>{product.vendor}</span>
                <span>•</span>
                <span className="flex items-center gap-0.5 text-amber-500 font-bold">
                  <Star className="w-3 h-3 fill-amber-500" />
                  {product.rating || '4.8'}
                </span>
                <span>•</span>
                <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                  <Clock className="w-3 h-3" />
                  {product.deliveryTime || '20 min'}
                </span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pricing Display */}
        <div className="flex items-baseline gap-2 pt-1 border-t border-[var(--border-line)]">
          <span className="text-2xl font-display font-extrabold text-[var(--brand-primary)]">
            ₹{currentPrice}
          </span>
          {originalPrice && originalPrice > currentPrice && (
            <span className="text-xs text-[var(--text-muted)] line-through">
              ₹{originalPrice}
            </span>
          )}
          <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded ml-2">
            In Stock · Fast Doorstep Dispatch
          </span>
        </div>

        {/* Variants Selection */}
        {product.variants && product.variants.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Select Variant:
            </span>
            <div className="flex flex-wrap gap-2">
              {product.variants.map((v) => (
                <button
                  key={v}
                  onClick={() => setSelectedVariant(v)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                    selectedVariant === v
                      ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-main)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quantity Stepper & Final Action Row */}
        <div className="pt-2 flex items-center gap-3">
          {/* Stepper */}
          <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl p-1 shrink-0">
            <button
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
              onClick={() => setQuantity((q) => q + 1)}
              className="p-1.5 rounded-xl hover:bg-[var(--bg-card)] text-[var(--text-main)] transition-colors"
              aria-label="Increase quantity"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Add to Cart CTA */}
          <button
            onClick={handleAdd}
            className={`flex-1 py-3 px-4 rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all shadow-md active:scale-98 ${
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
                <span>Add to Cart · ₹{totalPrice}</span>
              </>
            )}
          </button>
        </div>

        {/* View Complete Cart Option without leaving Reel */}
        {cart.itemCount > 0 && (
          <div className="pt-1 text-center">
            <button
              onClick={handleOpenCartDrawer}
              className="text-xs font-semibold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1"
            >
              <span>View Cart ({cart.itemCount} items · ₹{cart.totalAmount})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

