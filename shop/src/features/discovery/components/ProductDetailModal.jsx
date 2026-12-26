// =========================================================================
// WYNKIE — Universal Product Detail & Quick View Modal
// Comprehensive item preview across Search, Feed, Reels, Cart, and Storefronts.
// Displays authentic pricing, variants, verified vendor badges, food ingredients/allergens,
// or non-food technical specifications with zero fabricated data.
// =========================================================================

import React, { useState, useMemo, useEffect } from 'react';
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
  Loader2,
  Info,
  Leaf,
  FileText,
  CalendarClock,
  AlertCircle,
} from 'lucide-react';
import { useCart } from '../../../context/CartContext';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { useProfileModal } from '../../../context/ProfileModalContext';
import { catalogService } from '../../../services/api/catalogService';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';

export const ProductDetailModal = ({
  item,
  product,
  isOpen = true,
  onClose,
  onOpenVendor,
  onAddToCart,
}) => {
  const { addItem, isLoading: isCartLoading } = useCart();
  const { openProfile } = useProfileModal();
  const navigate = useNavigate();

  const baseItem = item || product || null;
  const activeOpen = Boolean(baseItem) && isOpen !== false;

  const [fetchedItem, setFetchedItem] = useState(null);
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [selectedBranchId, setSelectedBranchId] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isAdding, setIsAdding] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [cartError, setCartError] = useState('');

  // Background body scroll locking with Escape key listener
  const { zIndex } = useBodyScrollLock(activeOpen, onClose);

  const baseItemId = baseItem?.id;
  const baseItemSlug = baseItem?.slug;

  // Reset transient state when switching items
  useEffect(() => {
    setFetchedItem(null);
    setSelectedVariantIndex(0);
    setSelectedBranchId(null);
    setQuantity(1);
    setActiveImageIndex(0);
    setJustAdded(false);
    setCartError('');
  }, [baseItemId, baseItemSlug]);

  const baseItemRef = React.useRef(baseItem);
  baseItemRef.current = baseItem;

  // Enrich sparse search/feed items from backend listing endpoint without overwriting passed props synchronously
  useEffect(() => {
    const sourceItem = baseItemRef.current;
    const lookupKey = baseItemId || baseItemSlug;
    if (!activeOpen || !sourceItem || !lookupKey) return;

    const alreadyHydrated = Boolean(
      sourceItem.variants?.[0]?.branchBalances &&
      sourceItem.specifications &&
      sourceItem.description
    );
    if (alreadyHydrated) return;

    let mounted = true;
    catalogService
      .getListingById(lookupKey)
      .then((detail) => {
        if (mounted && detail) {
          setFetchedItem(detail);
        }
      })
      .catch(() => {
        // Keep baseItem cleanly when offline/test environment
      });

    return () => {
      mounted = false;
    };
  }, [activeOpen, baseItemId, baseItemSlug]);

  const activeItem = useMemo(() => {
    if (!baseItem) return null;
    if (!fetchedItem) return baseItem;
    return {
      ...baseItem,
      ...fetchedItem,
      vendor: fetchedItem.vendor || baseItem.vendor,
      category: fetchedItem.category || baseItem.category,
    };
  }, [baseItem, fetchedItem]);

  // Media gallery list (no fabricated Unsplash URLs)
  const mediaList = useMemo(() => {
    if (!activeItem) return [];
    const urls = [];
    const pushUnique = (u) => {
      if (typeof u === 'string' && u.trim() && !urls.includes(u.trim())) {
        urls.push(u.trim());
      }
    };
    if (Array.isArray(activeItem.images)) {
      activeItem.images.forEach(pushUnique);
    }
    if (Array.isArray(activeItem.media)) {
      activeItem.media.forEach((m) => pushUnique(m?.mediaAsset?.url || m?.mediaAsset?.thumbnailUrl || m?.url));
    }
    pushUnique(activeItem.imageUrl);
    pushUnique(activeItem.image);
    pushUnique(activeItem.thumbnailUrl);
    return urls;
  }, [activeItem]);

  // Variant list
  const variants = useMemo(() => {
    if (!activeItem) return [];
    if (Array.isArray(activeItem.variants) && activeItem.variants.length > 0) {
      return activeItem.variants;
    }
    return [
      {
        id: activeItem.primaryVariantId || activeItem.id,
        title: activeItem.variantName || 'Standard',
        sku: activeItem.sku || null,
        sellingPrice: activeItem.price ?? null,
        mrp: activeItem.mrp ?? null,
        availableQty: activeItem.availableQty ?? null,
        branchId: activeItem.branchId || null,
        inStock: activeItem.inStock !== undefined ? Boolean(activeItem.inStock) : true,
        isActive: true,
      },
    ];
  }, [activeItem]);

  if (!activeOpen || !activeItem) return null;

  const activeVariant = variants[selectedVariantIndex] || variants[0];
  const price = Number(activeVariant?.sellingPrice ?? activeVariant?.price ?? activeItem.price ?? 0);
  const rawMrp = activeVariant?.mrp ?? activeItem.mrp ?? null;
  const mrp = rawMrp != null ? Number(rawMrp) : null;
  const discount = mrp && price && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  const branchBalances = Array.isArray(activeVariant?.branchBalances)
    ? activeVariant.branchBalances
    : [];
  const activeBranchEntry =
    branchBalances.find((b) => b.branchId === selectedBranchId) || branchBalances[0] || null;
  const activeBranchId =
    activeBranchEntry?.branchId ||
    activeVariant?.branchId ||
    activeItem.branchId ||
    activeItem.vendor?.branches?.[0]?.id ||
    null;

  const availableQty =
    activeBranchEntry?.availableQty ??
    activeVariant?.availableQty ??
    activeItem.availableQty ??
    null;
  const inStock =
    activeBranchEntry !== null
      ? Number(activeBranchEntry.availableQty) > 0
      : activeVariant?.inStock !== undefined
      ? Boolean(activeVariant.inStock)
      : availableQty !== null
      ? Number(availableQty) > 0
      : activeItem.inStock !== false;

  // Vertical classification
  const verticalType = String(activeItem.category?.verticalType || '').toUpperCase();
  const categoryName = (activeItem.category?.name || activeItem.category || '').toLowerCase();
  const isServiceOrRental = Boolean(
    activeItem.serviceDetails ||
      activeItem.rentalDetails ||
      activeItem.serviceOffering ||
      activeItem.rentalOffering ||
      verticalType === 'SERVICE' ||
      verticalType === 'RENTAL' ||
      categoryName.includes('service') ||
      categoryName.includes('repair') ||
      categoryName.includes('rental')
  );
  const isFoodOrGrocery =
    !isServiceOrRental &&
    (Boolean(activeItem.foodDetails) ||
      ['GROCERY', 'RESTAURANT', 'FOOD', 'BAKERY'].includes(verticalType) ||
      categoryName.includes('grocery') ||
      categoryName.includes('food') ||
      categoryName.includes('bakery') ||
      categoryName.includes('dairy') ||
      categoryName.includes('sweet') ||
      categoryName.includes('fruit') ||
      categoryName.includes('vegetable') ||
      categoryName.includes('restaurant') ||
      categoryName.includes('organic') ||
      categoryName.includes('beverage'));

  // Attribute extraction (preserved from Prisma + specifications array)
  const attributeMap = {};
  if (Array.isArray(activeItem.attributeValues)) {
    activeItem.attributeValues.forEach((av) => {
      const key = av.attributeDefinition?.attributeKey || av.key;
      if (key) {
        attributeMap[key] = av.valueText ?? av.valueJson ?? av.valueNumber;
      }
    });
  }
  if (activeItem.attributes && typeof activeItem.attributes === 'object') {
    Object.assign(attributeMap, activeItem.attributes);
  }
  const specsList = Array.isArray(activeItem.specifications) ? activeItem.specifications : [];

  const ingredients = attributeMap.ingredients || activeItem.ingredients || null;
  const allergens =
    attributeMap.allergens ||
    activeItem.allergens ||
    (activeItem.foodDetails?.allergens?.length ? activeItem.foodDetails.allergens.join(', ') : null);
  const dietary = attributeMap.dietary || activeItem.dietary || activeItem.foodDetails?.dietaryType || null;
  const nutrition = attributeMap.nutrition || activeItem.nutrition || null;
  const packageSize = attributeMap.packageSize || activeItem.packageSize || attributeMap.netWeight || null;
  const shelfLife = attributeMap.shelfLife || activeItem.shelfLife || null;

  const material = attributeMap.material || activeItem.material || null;
  const dimensions = attributeMap.dimensions || activeItem.dimensions || null;
  const warranty = attributeMap.warranty || activeItem.warranty || null;
  const careInstructions = attributeMap.careInstructions || activeItem.careInstructions || null;
  const specificationsText = attributeMap.specifications || null;

  const handleAddToCart = async () => {
    if (!activeVariant?.id || isAdding || !inStock) return;
    setIsAdding(true);
    setCartError('');
    try {
      await addItem(activeVariant.id, quantity, activeBranchId);
      setJustAdded(true);
      onAddToCart?.(activeItem, activeVariant, quantity);
      setTimeout(() => setJustAdded(false), 2000);
    } catch (err) {
      setCartError(err?.message || 'Could not add item to cart');
    } finally {
      setIsAdding(false);
    }
  };

  const handleMessageVendor = () => {
    onClose();
    const vendorId = activeItem.vendor?.id || activeItem.vendorId;
    if (vendorId) {
      navigate(`/messages?vendorId=${encodeURIComponent(vendorId)}`);
    } else {
      navigate('/messages');
    }
  };

  const handleVisitStore = () => {
    onClose();
    const vendorIdent =
      activeItem.vendor?.id || activeItem.vendor?.slug || activeItem.vendorId || activeItem.merchantId;
    if (onOpenVendor && activeItem.vendor) {
      onOpenVendor(activeItem.vendor);
    } else if (vendorIdent) {
      openProfile(vendorIdent, 'VENDOR');
    }
  };

  const ratingVal =
    activeItem.rating != null && Number(activeItem.rating) > 0 ? Number(activeItem.rating) : null;

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-hidden"
        style={{ zIndex }}
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-detail-title"
        data-lenis-prevent
      >
        <div
          className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col my-auto max-h-[92dvh] overscroll-contain"
          onClick={(e) => e.stopPropagation()}
        >
        {/* Header Bar */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[var(--border-line)] shrink-0 bg-[var(--bg-card)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] truncate">
              {activeItem.category?.name || activeItem.category || 'Local Catalog'}
            </span>
            {activeItem.vendor?.isVerified && (
              <span className="text-xs text-[var(--text-muted)] hidden sm:flex items-center gap-1 shrink-0">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                Checked shop
              </span>
            )}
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
        <div className="overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-6 flex-1 no-scrollbar">
          {/* Top Section: Gallery & Purchase Overview */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
            {/* Gallery Column */}
            <div className="space-y-3">
              <div className="aspect-square rounded-2xl bg-[var(--bg-secondary)] overflow-hidden border border-[var(--border-line)] relative flex items-center justify-center">
                <SafeImage
                  src={mediaList[activeImageIndex] || mediaList[0] || null}
                  alt={activeItem.title || activeItem.name || 'Product'}
                  placeholderType="product"
                  className="w-full h-full object-cover transition-all duration-200"
                  iconClassName="w-12 h-12"
                  priority
                  targetWidth={720}
                  widths={[480, 720, 1080]}
                  sizes="(max-width: 640px) 100vw, 360px"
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
                      <SafeImage
                        src={img}
                        alt={`Thumbnail ${idx + 1}`}
                        placeholderType="product"
                        className="w-full h-full object-cover"
                        iconClassName="w-4 h-4"
                        targetWidth={128}
                      />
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
                  {activeItem.title || activeItem.name}
                </h3>

                {/* Vendor / Store link & rating */}
                <div className="mt-1 flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleVisitStore}
                    className="flex items-center gap-1.5 text-xs text-[var(--brand-primary)] font-bold hover:underline"
                  >
                    <Store className="w-3.5 h-3.5" />
                    <span>
                      {activeItem.vendor?.tradeName ||
                        activeItem.vendor?.name ||
                        activeItem.merchantName ||
                        'Local Store'}
                    </span>
                    <ChevronRight className="w-3 h-3" />
                  </button>

                  {ratingVal !== null && (
                    <span className="flex items-center gap-1 text-xs font-semibold text-amber-500">
                      <Star className="w-3.5 h-3.5 fill-amber-500" />
                      {ratingVal.toFixed(1)}
                      {activeItem.reviewCount > 0 && (
                        <span className="text-[var(--text-muted)] font-normal">
                          ({activeItem.reviewCount})
                        </span>
                      )}
                    </span>
                  )}
                </div>
              </div>

              {/* Price Row */}
              <div className="flex items-baseline gap-2.5 pt-1 flex-wrap">
                <span className="font-display font-extrabold text-2xl text-[var(--text-main)]">
                  ₹{price.toLocaleString('en-IN')}
                </span>
                {mrp && mrp > price && (
                  <span className="text-xs text-[var(--text-muted)] line-through">
                    ₹{mrp.toLocaleString('en-IN')}
                  </span>
                )}
                {discount > 0 && (
                  <span className="text-xs font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                    {discount}% OFF
                  </span>
                )}
              </div>

              {/* Authoritative Stock Status */}
              <div className="text-xs font-semibold">
                {!inStock ? (
                  <span className="text-rose-500">Currently out of stock</span>
                ) : availableQty !== null ? (
                  <span className="text-emerald-600">
                    In Stock ({availableQty} available)
                  </span>
                ) : (
                  <span className="text-emerald-600">Available</span>
                )}
              </div>

              {/* Available Variants */}
              {variants.length > 1 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-line)]">
                  <span className="block text-xs font-bold text-[var(--text-muted)]">Choose size or type</span>
                  <div className="flex flex-wrap gap-2">
                    {variants.map((v, i) => (
                      <button
                        key={v.id || i}
                        onClick={() => {
                          setSelectedVariantIndex(i);
                          setSelectedBranchId(null);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                          selectedVariantIndex === i
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)] shadow-2xs'
                            : 'border-[var(--border-line)] text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                        }`}
                      >
                        {v.variantTitle || v.title || v.name || v.sku || `Size or type ${i + 1}`}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Branch Selector when multiple store branches stock this item */}
              {branchBalances.length > 1 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-line)]">
                  <span className="block text-xs font-bold text-[var(--text-muted)]">Select Branch</span>
                  <div className="flex flex-wrap gap-2">
                    {branchBalances.map((b) => (
                      <button
                        key={b.branchId}
                        type="button"
                        onClick={() => setSelectedBranchId(b.branchId)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1 ${
                          activeBranchId === b.branchId
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)]'
                            : 'border-[var(--border-line)] text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                        }`}
                      >
                        <MapPin className="w-3 h-3" />
                        <span>{b.branchName || b.city || 'Branch'}</span>
                        <span className="text-[10px] opacity-75">({b.availableQty})</span>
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
                      onClick={() =>
                        setQuantity((q) =>
                          availableQty != null ? Math.min(Math.max(1, Math.floor(Number(availableQty))), q + 1) : q + 1
                        )
                      }
                      disabled={
                        availableQty != null && quantity >= Math.max(1, Math.floor(Number(availableQty)))
                      }
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-40"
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

          {cartError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{cartError}</span>
            </div>
          )}

          {/* Description */}
          {activeItem.description && (
            <div className="space-y-2 border-t border-[var(--border-line)] pt-4">
              <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>About this item</span>
              </h4>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                {activeItem.description}
              </p>
            </div>
          )}

          {/* DEDICATED VERTICAL DETAILS: SERVICE/RENTAL vs FOOD vs GENERAL MERCHANDISE */}
          <div className="border-t border-[var(--border-line)] pt-4 space-y-3">
            {isServiceOrRental ? (
              <div className="space-y-3">
                <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <CalendarClock className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>
                    {activeItem.rentalDetails ? 'Rental Terms & Availability' : 'Service Details & Booking'}
                  </span>
                </h4>

                {activeItem.serviceDetails ? (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {activeItem.serviceDetails.locationType && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Service Mode</span>
                        <strong className="text-[var(--text-main)]">{activeItem.serviceDetails.locationType}</strong>
                      </div>
                    )}
                    {activeItem.serviceDetails.durationMinutes && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Duration</span>
                        <strong className="text-[var(--text-main)]">{activeItem.serviceDetails.durationMinutes} mins</strong>
                      </div>
                    )}
                    {activeItem.serviceDetails.pricingModel && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Pricing Model</span>
                        <strong className="text-[var(--text-main)]">{activeItem.serviceDetails.pricingModel}</strong>
                      </div>
                    )}
                    {activeItem.serviceDetails.cancellationWindowHours != null && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Free Cancellation</span>
                        <strong className="text-[var(--text-main)]">
                          Up to {activeItem.serviceDetails.cancellationWindowHours}h prior
                        </strong>
                      </div>
                    )}
                  </div>
                ) : activeItem.rentalDetails ? (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                      <span className="block text-[10px] text-[var(--text-muted)]">Billing Cycle</span>
                      <strong className="text-[var(--text-main)]">{activeItem.rentalDetails.billingCycle}</strong>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                      <span className="block text-[10px] text-[var(--text-muted)]">Security Deposit</span>
                      <strong className="text-[var(--text-main)]">
                        ₹{Number(activeItem.rentalDetails.securityDepositAmount || 0).toLocaleString('en-IN')}
                      </strong>
                    </div>
                    {activeItem.rentalDetails.minRentalCycles && (
                      <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Min / Max Duration</span>
                        <strong className="text-[var(--text-main)]">
                          {activeItem.rentalDetails.minRentalCycles}
                          {activeItem.rentalDetails.maxRentalCycles
                            ? `–${activeItem.rentalDetails.maxRentalCycles}`
                            : '+'}{' '}
                          cycles
                        </strong>
                      </div>
                    )}
                    <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                      <span className="block text-[10px] text-[var(--text-muted)]">Inspection</span>
                      <strong className="text-[var(--text-main)]">
                        {activeItem.rentalDetails.requiresInspection ? 'Required at handover' : 'Standard handover'}
                      </strong>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)]/80 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <Info className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span>The shop has not added more details yet.</span>
                  </div>
                )}
              </div>
            ) : isFoodOrGrocery ? (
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
                    <span>The shop has not added ingredients yet.</span>
                  </div>
                )}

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
                  {nutrition && (
                    <div className="col-span-2 p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                      <span className="block text-[10px] text-[var(--text-muted)]">Nutrition</span>
                      <strong className="text-[var(--text-main)]">{nutrition}</strong>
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
              <div className="space-y-3">
                <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Technical Specifications</span>
                </h4>

                {specsList.length > 0 || material || dimensions || warranty || careInstructions || specificationsText ? (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {specsList.map((spec) => (
                      <div key={spec.key || spec.label} className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">{spec.label}</span>
                        <strong className="text-[var(--text-main)]">
                          {spec.value}{spec.unit ? ` ${spec.unit}` : ''}
                        </strong>
                      </div>
                    ))}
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
                    {specificationsText && (
                      <div className="col-span-2 p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">Specifications</span>
                        <strong className="text-[var(--text-main)]">{specificationsText}</strong>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)]/80 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <Info className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                    <span>The shop has not added more details yet.</span>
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
                  Sent from a shop near you
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {activeBranchEntry?.city
                    ? `Dispatched from ${activeBranchEntry.branchName || activeBranchEntry.city}`
                    : 'Dispatched from neighborhood store branch'}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <span className="block text-xs font-semibold text-[var(--text-main)]">
                  We hold it for 5 minutes
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Your item is kept for you while you pay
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
            <span>Chat with shop</span>
          </button>

          <div className="flex items-center gap-3">
            <button
              onClick={handleAddToCart}
              disabled={!inStock || isAdding || isCartLoading}
              className={`px-6 py-2.5 rounded-full font-semibold text-xs sm:text-sm flex items-center gap-2 transition-all shadow-md ${
                !inStock
                  ? 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border border-[var(--border-line)] cursor-not-allowed'
                  : justAdded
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
              ) : !inStock ? (
                <span>Out of Stock</span>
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
    </OverlayPortal>
  );
};

export default ProductDetailModal;
