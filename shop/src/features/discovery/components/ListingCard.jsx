import React, { useState } from 'react';
import { Star, MapPin, Check, Plus, Loader2, Eye } from 'lucide-react';
import { useCart } from '../../../context/CartContext';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';

export const ListingCard = ({
  item,
  onOpenDetail,
  onOpenVendor,
}) => {
  const { addItem, isLoading: isCartLoading } = useCart();
  const [isAdding, setIsAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [addError, setAddError] = useState('');

  // Extract authoritative thumbnail and primary variant
  const thumbnail =
    item.thumbnailUrl ||
    item.imageUrl ||
    item.images?.[0] ||
    item.media?.[0]?.mediaAsset?.thumbnailUrl ||
    item.media?.[0]?.mediaAsset?.url ||
    null;

  const variants = Array.isArray(item.variants) ? item.variants : [];
  const defaultVariant = variants[0] || null;
  const price = Number(item.price ?? defaultVariant?.sellingPrice ?? defaultVariant?.price ?? 0);
  const rawMrp = item.mrp ?? defaultVariant?.mrp ?? null;
  const mrp = rawMrp != null ? Number(rawMrp) : null;
  const discount =
    item.discountPercent ??
    (mrp && price && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);

  const variantId = item.primaryVariantId || defaultVariant?.id || item.id;
  const branchId = defaultVariant?.branchId || item.branchId || null;
  const availableQty = defaultVariant?.availableQty ?? item.availableQty ?? null;
  const inStock =
    item.inStock !== undefined
      ? Boolean(item.inStock)
      : availableQty !== null
      ? Number(availableQty) > 0
      : true;

  const rating = item.rating != null && Number(item.rating) > 0 ? Number(item.rating) : null;
  const distanceKm = item.distanceKm != null ? Number(item.distanceKm) : null;
  const requiresVariantChoice = variants.length > 1 && !item.primaryVariantId;

  const handleAddToCart = async (e) => {
    e.stopPropagation();
    setAddError('');
    if (!inStock) return;
    if (requiresVariantChoice && onOpenDetail) {
      onOpenDetail(item);
      return;
    }
    if (!variantId || isAdding) return;
    setIsAdding(true);
    try {
      await addItem(variantId, 1, branchId);
      setJustAdded(true);
      setTimeout(() => setJustAdded(false), 2000);
    } catch (err) {
      setAddError(err?.message || 'Unable to add');
      setTimeout(() => setAddError(''), 2500);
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
    const vId = item.vendor?.id || item.vendorId;
    if (onOpenVendor && vId) {
      onOpenVendor(vId);
    }
  };

  return (
    <article
      onClick={handleCardClick}
      className="group bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl overflow-hidden hover:border-[var(--brand-primary)]/40 hover:shadow-lg transition-all flex flex-col justify-between cursor-pointer"
    >
      {/* Top Image & Badge */}
      <div className="relative aspect-[4/3] bg-[var(--bg-secondary)] overflow-hidden">
        <SafeImage
          src={thumbnail}
          alt={item.title || item.name || 'Product'}
          placeholderType="product"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          iconClassName="w-8 h-8"
          targetWidth={480}
          widths={[320, 480, 720]}
          sizes="(max-width: 640px) 50vw, 300px"
          loading="lazy"
        />

        {discount > 0 && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-white text-[10px] font-bold shadow-sm">
            {discount}% OFF
          </span>
        )}

        {rating !== null && (
          <div className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-xs text-white text-[10px] font-medium flex items-center gap-1">
            <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />
            <span>{rating.toFixed(1)}</span>
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="p-3.5 flex flex-col flex-1 justify-between space-y-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <span
              onClick={handleVendorClick}
              className="truncate hover:text-[var(--brand-primary)] transition-colors cursor-pointer"
            >
              {item.vendor?.tradeName || item.vendor?.name || 'Local Store'}
            </span>
            {distanceKm !== null && (
              <>
                <span>·</span>
                <span className="flex items-center gap-0.5 shrink-0">
                  <MapPin className="w-2.5 h-2.5" />
                  {distanceKm.toFixed(1)} km
                </span>
              </>
            )}
          </div>

          <h3 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] line-clamp-2 leading-snug group-hover:text-[var(--brand-primary)] transition-colors">
            {item.title || item.name}
          </h3>
        </div>

        {/* Pricing & Add to Cart button */}
        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-line)] gap-2">
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display font-bold text-sm sm:text-base text-[var(--text-main)]">
                ₹{price.toLocaleString('en-IN')}
              </span>
              {mrp && mrp > price && (
                <span className="text-[11px] text-[var(--text-muted)] line-through">
                  ₹{Math.round(mrp).toLocaleString('en-IN')}
                </span>
              )}
            </div>
            {addError ? (
              <span className="text-[10px] text-rose-500 font-medium block truncate">{addError}</span>
            ) : !inStock ? (
              <span className="text-[10px] text-rose-500 font-semibold block">Out of stock</span>
            ) : availableQty !== null ? (
              <span className="text-[10px] text-emerald-600 font-medium block">
                {Number(availableQty) <= 5 ? `Only ${availableQty} left` : 'In stock'}
              </span>
            ) : (
              <span className="text-[10px] text-emerald-600 font-medium block">Available</span>
            )}
          </div>

          <button
            onClick={handleAddToCart}
            disabled={!inStock || isAdding || isCartLoading}
            className={`p-2 rounded-xl text-xs font-semibold flex items-center gap-1 transition-all shrink-0 ${
              !inStock
                ? 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border border-[var(--border-line)] cursor-not-allowed'
                : justAdded
                ? 'bg-emerald-600 text-white'
                : 'bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-sm active:scale-95'
            }`}
            aria-label={inStock ? `Add ${item.title || item.name} to cart` : `${item.title || item.name} out of stock`}
          >
            {isAdding ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : justAdded ? (
              <>
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span className="hidden sm:inline">Added</span>
              </>
            ) : requiresVariantChoice ? (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Options</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{inStock ? 'Add' : 'Sold out'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
};

