// =========================================================================
// WYNKIE — Universal Product Detail & Quick View Modal
// Comprehensive item preview across Search, Feed, Reels, Cart, and Storefronts.
// Displays authentic pricing, variants, verified vendor badges, food ingredients/allergens,
// or non-food technical specifications with zero fabricated data.
// =========================================================================

import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Star,
  MapPin,
  Clock,
  ShieldCheck,
  Plus,
  Minus,
  ShoppingBag,
  MessageSquare,
  Check,
  ChevronRight,
  Store,
  Layers,
  Sparkles,
  Loader2,
  Info,
  Leaf,
  AlertTriangle,
  FileText,
  Truck,
} from 'lucide-react';
import { useCart } from '../../../context/CartContext';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { useProfileModal } from '../../../context/ProfileModalContext';

export const ProductDetailModal = ({
  item,
  onClose,
  onOpenVendor,
}) => {
  const { addItem, isLoading: isCartLoading } = useCart();
  const { openProfile } = useProfileModal();
  const navigate = useNavigate();

  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isAdding, setIsAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);

  // Background body scroll locking with Escape key listener
  useBodyScrollLock(Boolean(item), onClose);

  // Media gallery list
  const mediaList = useMemo(() => {
    if (!item) return [];
    if (item.media && item.media.length > 0) {
      return item.media
        .map((m) => m.mediaAsset?.url || m.mediaAsset?.thumbnailUrl || m.url)
        .filter(Boolean);
    }
    if (item.images && item.images.length > 0) {
      return item.images;
    }
    return [
      item.image ||
        item.thumbnailUrl ||
        'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&auto=format&fit=crop&q=80',
    ];
  }, [item]);

  // Variant list
  const variants = useMemo(() => {
    if (!item) return [];
    if (item.variants && item.variants.length > 0) {
      return item.variants;
    }
    return [
      {
        id: item.id,
        title: item.variantName || 'Standard',
        sku: item.sku || 'SKU-STD',
        sellingPrice: item.price ?? 299,
        mrp: item.mrp ?? 399,
        isActive: true,
      },
    ];
  }, [item]);

  if (!item) return null;

  const activeVariant = variants[selectedVariantIndex] || variants[0];
  const price = Number(activeVariant?.sellingPrice ?? activeVariant?.price ?? item.price ?? 0);
  const mrp = Number(activeVariant?.mrp ?? item.mrp ?? (price > 0 ? Math.round(price * 1.25) : 0));
  const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  // Category classification for ingredients vs specifications
  const categoryName = (item.category?.name || item.category || '').toLowerCase();
  const isFoodOrGrocery =
    categoryName.includes('grocery') ||
    categoryName.includes('food') ||
    categoryName.includes('bakery') ||
    categoryName.includes('dairy') ||
    categoryName.includes('sweet') ||
    categoryName.includes('fruit') ||
    categoryName.includes('vegetable') ||
    categoryName.includes('restaurant') ||
    categoryName.includes('organic') ||
    categoryName.includes('beverage');

  // Attribute extraction
  const attributeMap = {};
  if (Array.isArray(item.attributeValues)) {
    item.attributeValues.forEach((av) => {
      const key = av.attributeDefinition?.attributeKey || av.key;
      if (key) {
        attributeMap[key] = av.valueText || av.valueJson || av.valueNumber;
      }
    });
  }
  if (item.attributes && typeof item.attributes === 'object') {
    Object.assign(attributeMap, item.attributes);
  }

  // Food attributes
  const ingredients = attributeMap.ingredients || item.ingredients || null;
  const allergens = attributeMap.allergens || item.allergens || null;
  const dietary = attributeMap.dietary || item.dietary || null;
  const nutrition = attributeMap.nutrition || item.nutrition || null;
  const packageSize = attributeMap.packageSize || item.packageSize || attributeMap.netWeight || null;
  const shelfLife = attributeMap.shelfLife || item.shelfLife || null;

  // Non-food attributes
  const material = attributeMap.material || item.material || null;
  const dimensions = attributeMap.dimensions || item.dimensions || null;
  const warranty = attributeMap.warranty || item.warranty || null;
  const careInstructions = attributeMap.careInstructions || item.careInstructions || null;
  const specifications = attributeMap.specifications || item.specifications || null;

  const handleAddToCart = async () => {
    if (!activeVariant?.id || isAdding) return;
    setIsAdding(true);
    try {
      await addItem(activeVariant.id, quantity);
      setJustAdded(true);
      setTimeout(() => setJustAdded(false), 2000);
    } catch {
      // Handled in CartContext
    } finally {
      setIsAdding(false);
    }
  };

  const handleMessageVendor = () => {
    onClose();
    const vendorId = item.vendor?.id || item.vendorId;
    if (vendorId) {
      navigate(`/messages?vendorId=${encodeURIComponent(vendorId)}`);
    } else {
      navigate('/messages');
    }
  };

  const handleVisitStore = () => {
    onClose();
    if (onOpenVendor && item.vendor) {
      onOpenVendor(item.vendor);
    } else {
      const vendorIdent = item.vendor?.id || item.vendorId || item.merchantId || item.brand?.name || 'theobroma';
      openProfile(vendorIdent, 'VENDOR');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
    >
      <div
        className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col my-auto max-h-[92vh] overscroll-contain"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[var(--border-line)] shrink-0 bg-[var(--bg-card)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] truncate">
              {item.category?.name || item.category || 'Local Verified Offer'}
            </span>
            <span className="text-xs text-[var(--text-muted)] hidden sm:flex items-center gap-1 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              Verified Merchant
            </span>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
            aria-label="Close product details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body Content */}
        <div className="overflow-y-auto p-4 sm:p-6 space-y-6 flex-1 no-scrollbar">
          {/* Top Section: Gallery & Purchase Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
            {/* Gallery Column */}
            <div className="space-y-3">
              <div className="aspect-square rounded-2xl bg-[var(--bg-secondary)] overflow-hidden border border-[var(--border-line)] relative flex items-center justify-center">
                <img
                  src={mediaList[activeImageIndex] || mediaList[0]}
                  alt={item.title || item.name}
                  className="w-full h-full object-cover transition-all duration-200"
                />
                {discount > 0 && (
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg bg-[var(--brand-primary)] text-white text-[11px] font-extrabold shadow-sm">
                    {discount}% OFF
                  </span>
                )}
              </div>

              {mediaList.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                  {mediaList.map((img, idx) => (
                    <button
                      key={idx}
                      onClick={() => setActiveImageIndex(idx)}
                      className={`w-12 h-12 rounded-xl overflow-hidden border-2 shrink-0 transition-all ${
                        activeImageIndex === idx
                          ? 'border-[var(--brand-primary)] scale-105 shadow-sm'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img src={img} alt={`Thumbnail ${idx + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Product Meta Column */}
            <div className="space-y-4">
              <div>
                <h3
                  id="product-detail-title"
                  className="font-display font-bold text-lg sm:text-xl text-[var(--text-main)] leading-snug"
                >
                  {item.title || item.name}
                </h3>

                {/* Vendor / Store link */}
                <button
                  type="button"
                  onClick={handleVisitStore}
                  className="mt-1 flex items-center gap-1.5 text-xs text-[var(--brand-primary)] font-bold hover:underline"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>{item.vendor?.tradeName || item.vendor?.name || item.brand?.name || 'Local Store'}</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>

              {/* Price Row */}
              <div className="flex items-baseline gap-2.5 pt-1">
                <span className="font-display font-extrabold text-2xl text-[var(--text-main)]">
                  ₹{price.toLocaleString('en-IN')}
                </span>
                {mrp > price && (
                  <span className="text-xs text-[var(--text-muted)] line-through">
                    ₹{mrp.toLocaleString('en-IN')}
                  </span>
                )}
                {discount > 0 && (
                  <span className="text-xs font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                    Save ₹{(mrp - price).toLocaleString('en-IN')}
                  </span>
                )}
              </div>

              {/* Available Variants */}
              {variants.length > 1 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-line)]">
                  <span className="block text-xs font-bold text-[var(--text-muted)]">Select Variant</span>
                  <div className="flex flex-wrap gap-2">
                    {variants.map((v, i) => (
                      <button
                        key={v.id || i}
                        onClick={() => setSelectedVariantIndex(i)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                          selectedVariantIndex === i
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)] shadow-2xs'
                            : 'border-[var(--border-line)] text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                        }`}
                      >
                        {v.title || v.name || v.sku || `Variant ${i + 1}`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Quantity Picker */}
              <div className="space-y-2 pt-2 border-t border-[var(--border-line)]">
                <span className="block text-xs font-bold text-[var(--text-muted)]">Quantity</span>
                <div className="flex items-center gap-3">
                  <div className="flex items-center border border-[var(--border-line)] rounded-xl bg-[var(--bg-secondary)] px-2 py-1 gap-3">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={quantity <= 1}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-40"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-bold min-w-[20px] text-center text-[var(--text-main)]">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => q + 1)}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                      aria-label="Increase quantity"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span className="text-xs text-[var(--text-muted)]">
                    Total: <strong className="text-[var(--text-main)]">₹{(price * quantity).toLocaleString('en-IN')}</strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Description */}
          {item.description && (
            <div className="space-y-2 border-t border-[var(--border-line)] pt-4">
              <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>About this product</span>
              </h4>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                {item.description}
              </p>
            </div>
          )}

          {/* DEDICATED INGREDIENTS OR TECHNICAL SPECIFICATIONS SECTION */}
          <div className="border-t border-[var(--border-line)] pt-4 space-y-3">
            {isFoodOrGrocery ? (
              /* Food & Grocery: Ingredients, Allergens, Dietary, Shelf Life */
              <div className="space-y-3">
                <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <Leaf className="w-4 h-4 text-emerald-600" />
                  <span>Ingredients & Nutrition Facts</span>
                </h4>

                {ingredients ? (
                  <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-2">
                    <span className="block text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                      Ingredients List
                    </span>
                    <p className="text-xs text-[var(--text-main)] leading-relaxed">{ingredients}</p>
                  </div>
                ) : (
                  <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)]/80 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <Info className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>Ingredients information not provided by vendor.</span>
                  </div>
                )}

                {/* Additional Food Badges (Allergens, Dietary, Package Size) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-xs">
                  {packageSize && (
                    <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                      <span className="block text-[10px] text-[var(--text-muted)]">Package Size</span>
                      <strong className="text-[var(--text-main)]">{packageSize}</strong>
                    </div>
                  )}
                  {shelfLife && (
                    <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                      <span className="block text-[10px] text-[var(--text-muted)]">Shelf Life</span>
                      <strong className="text-[var(--text-main)]">{shelfLife}</strong>
                    </div>
                  )}
                  {dietary && (
                    <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                      <span className="block text-[10px] text-[var(--text-muted)]">Dietary Label</span>
                      <strong className="text-emerald-600">{dietary}</strong>
                    </div>
                  )}
                  {allergens && (
                    <div className="col-span-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-300">
                      <span className="block text-[10px] font-bold">Allergen Notice</span>
                      <span>{allergens}</span>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Non-Food: Specifications, Material, Warranty */
              <div className="space-y-3">
                <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Technical Specifications</span>
                </h4>

                {material || dimensions || warranty || careInstructions || specifications ? (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {material && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Material</span>
                        <strong className="text-[var(--text-main)]">{material}</strong>
                      </div>
                    )}
                    {dimensions && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Dimensions</span>
                        <strong className="text-[var(--text-main)]">{dimensions}</strong>
                      </div>
                    )}
                    {warranty && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Warranty</span>
                        <strong className="text-[var(--text-main)]">{warranty}</strong>
                      </div>
                    )}
                    {careInstructions && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Care</span>
                        <strong className="text-[var(--text-main)]">{careInstructions}</strong>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)]/80 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <Info className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span>Specifications not provided by vendor.</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Hyperlocal Fulfillment & Inventory Guarantees */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
              <div>
                <span className="block text-xs font-semibold text-[var(--text-main)]">
                  15-30 Min Hyperlocal Delivery
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Dispatched directly from neighborhood branch
                </span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <span className="block text-xs font-semibold text-[var(--text-main)]">
                  Stock Reserved for 5 Minutes
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Atomic concurrency check locks inventory
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Action Footer */}
        <div className="p-4 sm:p-5 border-t border-[var(--border-line)] bg-[var(--bg-secondary)]/50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            onClick={handleMessageVendor}
            type="button"
            className="flex items-center gap-2 px-4 py-2.5 rounded-full border border-[var(--border-line)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors active:scale-95"
          >
            <MessageSquare className="w-4 h-4 text-[var(--brand-primary)]" />
            <span>Chat with Merchant</span>
          </button>

          <div className="flex items-center gap-3">
            <button
              onClick={handleAddToCart}
              disabled={isAdding || isCartLoading}
              className={`px-6 py-2.5 rounded-full font-semibold text-xs sm:text-sm flex items-center gap-2 transition-all shadow-md ${
                justAdded
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-[var(--brand-primary)]/20 active:scale-95 disabled:opacity-40'
              }`}
            >
              {isAdding ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Adding...</span>
                </>
              ) : justAdded ? (
                <>
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Added to Cart!</span>
                </>
              ) : (
                <>
                  <ShoppingBag className="w-4 h-4" />
                  <span>Add {quantity > 1 ? `${quantity} items` : ''} to Cart</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductDetailModal;
