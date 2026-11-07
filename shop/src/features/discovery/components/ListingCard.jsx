import React, { useState } from 'react';
import { ShoppingBag, Star, MapPin, Check, Plus, Loader2 } from 'lucide-react';
import { useCart } from '../../../context/CartContext';

export const ListingCard = ({
  item,
  onOpenDetail,
  onOpenVendor,
}) => {
  const { addItem, isLoading: isCartLoading } = useCart();
  const [isAdding, setIsAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);

  // Extract thumbnail and primary variant
  const thumbnail =
    item.thumbnailUrl ||
    item.media?.[0]?.mediaAsset?.thumbnailUrl ||
    item.media?.[0]?.mediaAsset?.url ||
    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400&auto=format&fit=crop&q=80';

  const defaultVariant = item.variants?.[0];
  const price = item.price ?? defaultVariant?.sellingPrice ?? 0;
  const mrp = item.mrp ?? defaultVariant?.mrp ?? (price > 0 ? price * 1.2 : 0);
  const discount =
    item.discountPercent ??
    (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);

  const variantId = defaultVariant?.id || item.id;

  const handleAddToCart = async (e) => {
    e.stopPropagation();
    if (!variantId || isAdding) return;
    setIsAdding(true);
    try {
      await addItem(variantId, 1);
      setJustAdded(true);
      setTimeout(() => setJustAdded(false), 2000);
    } catch {
      // handled in context
    } finally {
      setIsAdding(false);
    }
  };

  const handleCardClick = () => {
    if (onOpenDetail) {
      onOpenDetail(item);
    }
  };

  const handleVendorClick = (e) => {
    e.stopPropagation();
    if (onOpenVendor && item.vendor?.id) {
      onOpenVendor(item.vendor.id);
    }
  };

  return (
    <article
      onClick={handleCardClick}
      className="group bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl overflow-hidden hover:border-[var(--brand-primary)]/40 hover:shadow-lg transition-all flex flex-col justify-between cursor-pointer"
    >
      {/* Top Image & Badge */}
      <div className="relative aspect-[4/3] bg-[var(--bg-secondary)] overflow-hidden">
        <img
          src={thumbnail}
          alt={item.title}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          loading="lazy"
        />

        {discount > 0 && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-white text-[10px] font-bold shadow-sm">
            {discount}% OFF
          </span>
        )}

        <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-xs text-white text-[10px] font-medium flex items-center gap-1">
          <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />
          <span>4.7</span>
        </div>
      </div>

      {/* Card Body */}
      <div className="p-3.5 flex flex-col flex-1 justify-between space-y-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <span
              onClick={handleVendorClick}
              className="truncate hover:text-[var(--brand-primary)] transition-colors cursor-pointer"
            >
              {item.vendor?.tradeName || 'Local Merchant'}
            </span>
            <span>·</span>
            <span className="flex items-center gap-0.5 shrink-0">
              <MapPin className="w-2.5 h-2.5" />
              0.8 km
            </span>
          </div>

          <h3 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] line-clamp-2 leading-snug group-hover:text-[var(--brand-primary)] transition-colors">
            {item.title}
          </h3>
        </div>

        {/* Pricing & Add to Cart button */}
        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-line)]">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-display font-bold text-sm sm:text-base text-[var(--text-main)]">
                ₹{price.toLocaleString('en-IN')}
              </span>
              {mrp > price && (
                <span className="text-[11px] text-[var(--text-muted)] line-through">
                  ₹{Math.round(mrp).toLocaleString('en-IN')}
                </span>
              )}
            </div>
            <span className="text-[10px] text-emerald-600 font-medium block">In stock</span>
          </div>

          <button
            onClick={handleAddToCart}
            disabled={isAdding || isCartLoading}
            className={`p-2 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all ${
              justAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-sm active:scale-95'
            }`}
            aria-label={`Add ${item.title} to cart`}
          >
            {isAdding ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : justAdded ? (
              <>
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span className="hidden sm:inline">Added</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Add</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
};

