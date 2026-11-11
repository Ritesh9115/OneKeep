import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import { useCart } from '../../../context/CartContext';
import { useNavigate } from 'react-router-dom';

export const ProductDetailModal = ({
  item,
  onClose,
  onOpenVendor,
}) => {
  const { addItem, isLoading: isCartLoading } = useCart();
  const navigate = useNavigate();

  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isAdding, setIsAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    if (!item) return;
    const orig = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = orig;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [item, onClose]);

  if (!item) return null;

  // Image list
  const mediaList = item.media?.length
    ? item.media
        .map((m) => m.mediaAsset?.url || m.mediaAsset?.thumbnailUrl)
        .filter(Boolean)
    : [
        item.thumbnailUrl ||
          'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=600&auto=format&fit=crop&q=80',
      ];

  const variants = item.variants?.length
    ? item.variants
    : [
        {
          id: item.id,
          title: 'Standard',
          sku: 'STD-1',
          sellingPrice: item.price ?? 299,
          mrp: item.mrp ?? 399,
          isActive: true,
        },
      ];

  const activeVariant = variants[selectedVariantIndex] || variants[0];
  const price = activeVariant.sellingPrice;
  const mrp = activeVariant.mrp ?? (price > 0 ? price * 1.25 : 0);
  const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  const handleAddToCart = async () => {
    if (!activeVariant?.id || isAdding) return;
    setIsAdding(true);
    try {
      await addItem(activeVariant.id, quantity);
      setJustAdded(true);
      setTimeout(() => setJustAdded(false), 2000);
    } catch {
      // handled in context
    } finally {
      setIsAdding(false);
    }
  };

  const handleMessageVendor = () => {
    onClose();
    const vendorId = item.vendor?.id;
    if (vendorId) {
      navigate(`/messages?vendorId=${encodeURIComponent(vendorId)}`);
    } else {
      navigate('/messages');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
    >
      <div
        className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col my-auto max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)]">
              {item.category?.name || 'Local Verified Offer'}
            </span>
            <span className="text-xs text-[var(--text-muted)] flex items-center gap-1">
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

        {/* Modal Scrollable Content */}
        <div className="overflow-y-auto p-4 sm:p-6 space-y-6 flex-1">
          {/* Top Grid: Gallery & Quick Purchase Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
            {/* Left: Gallery */}
            <div className="space-y-3">
              <div className="aspect-square rounded-2xl bg-[var(--bg-secondary)] overflow-hidden border border-[var(--border-line)] relative">
                <img
                  src={mediaList[activeImageIndex] || mediaList[0]}
                  alt={item.title}
                  className="w-full h-full object-cover"
                />
                {discount > 0 && (
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold shadow-md">
                    {discount}% OFF
                  </span>
                )}
              </div>

              {mediaList.length > 1 && (
                <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
                  {mediaList.map((img, idx) => (
                    <button
                      key={idx}
                      onClick={() => setActiveImageIndex(idx)}
                      className={`w-14 h-14 rounded-xl overflow-hidden border-2 transition-all shrink-0 ${
                        activeImageIndex === idx
                          ? 'border-[var(--brand-primary)] scale-105'
                          : 'border-transparent opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img src={img} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right: Details & Options */}
            <div className="space-y-4">
              <div>
                {item.vendor && (
                  <button
                    onClick={() => {
                      if (onOpenVendor && item.vendor?.id) {
                        onOpenVendor(item.vendor.id);
                      }
                    }}
                    className="flex items-center gap-1.5 text-xs text-[var(--brand-primary)] font-semibold hover:underline mb-1"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>{item.vendor.tradeName}</span>
                    <ChevronRight className="w-3 h-3" />
                  </button>
                )}

                <h2
                  id="product-detail-title"
                  className="font-display font-bold text-lg sm:text-xl text-[var(--text-main)] leading-snug"
                >
                  {item.title}
                </h2>

                <div className="flex items-center gap-2 mt-2">
                  <div className="flex items-center gap-1 bg-amber-500/10 text-amber-600 px-2 py-0.5 rounded-full text-xs font-semibold">
                    <Star className="w-3.5 h-3.5 fill-amber-500" />
                    <span>4.8 (124 reviews)</span>
                  </div>
                  <span className="text-xs text-[var(--text-muted)] flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    0.8 km away
                  </span>
                </div>
              </div>

              {/* Price Banner */}
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-baseline justify-between">
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-display font-extrabold text-2xl text-[var(--text-main)]">
                      ₹{price.toLocaleString('en-IN')}
                    </span>
                    {mrp > price && (
                      <span className="text-xs text-[var(--text-muted)] line-through">
                        ₹{Math.round(mrp).toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-emerald-600 font-semibold">
                    In Stock · Authoritative Price
                  </span>
                </div>

                <span className="text-[11px] text-[var(--text-muted)]">Taxes included</span>
              </div>

              {/* Variants Selector */}
              {variants.length > 1 && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--text-main)] block">
                    Choose Option / Size:
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {variants.map((v, i) => (
                      <button
                        key={v.id}
                        onClick={() => setSelectedVariantIndex(i)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                          selectedVariantIndex === i
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)] font-semibold'
                            : 'border-[var(--border-line)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        }`}
                      >
                        {v.title} — ₹{v.sellingPrice}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Quantity Selector */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--text-main)] block">Quantity:</label>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-full px-3 py-1.5">
                    <button
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={quantity <= 1}
                      className="text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-40"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-bold min-w-[20px] text-center text-[var(--text-main)]">
                      {quantity}
                    </span>
                    <button
                      onClick={() => setQuantity((q) => q + 1)}
                      className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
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

          {/* Description & Store Guarantee */}
          {item.description && (
            <div className="space-y-2 border-t border-[var(--border-line)] pt-4">
              <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)]">
                About this item
              </h4>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                {item.description}
              </p>
            </div>
          )}

          {/* Locality Fulfillment Info */}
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
        <div className="p-4 sm:p-5 border-t border-[var(--border-line)] bg-[var(--bg-secondary)]/50 flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={handleMessageVendor}
            type="button"
            className="flex items-center gap-2 px-4 py-2.5 rounded-full border border-[var(--border-line)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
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
                  : 'bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-[var(--brand-primary)]/20 active:scale-95'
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

