import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Star,
  Store,
  Truck,
  Plus,
  Minus,
  ShoppingBag,
  CheckCircle2,
  MessageSquare,
  AlertCircle,
  Loader2,
  MapPin,
  Info,
  Leaf,
  Layers,
  CalendarClock,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { catalogService } from '../../services/api/catalogService';
import { SafeImage } from '../../components/ui/ProductPlaceholder';
import { WynkieLoader } from '../../components/ui/WynkieLoader';

export const ProductDetailPage = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { addItem, openCart, isLoading: isCartLoading } = useCart();

  const [product, setProduct] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [selectedBranchId, setSelectedBranchId] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [isAdding, setIsAdding] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [addError, setAddError] = useState('');

  useEffect(() => {
    if (!slug) {
      setError('Invalid product identifier.');
      setIsLoading(false);
      return;
    }

    let mounted = true;
    const controller = new AbortController();
    setIsLoading(true);
    setError('');
    setSelectedVariantIndex(0);
    setSelectedBranchId(null);
    setSelectedImageIndex(0);
    setQuantity(1);

    catalogService
      .getListingById(slug, controller.signal)
      .then((data) => {
        if (!mounted) return;
        if (!data) {
          setError('Product not found.');
        } else {
          setProduct(data);
        }
      })
      .catch((err) => {
        if (!mounted || err?.name === 'AbortError') return;
        setError(err?.message || 'Unable to load product details.');
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [slug]);

  const images = useMemo(() => {
    if (!product) return [];
    const list = [];
    const pushUrl = (u) => {
      if (typeof u === 'string' && u.trim() && !list.includes(u.trim())) {
        list.push(u.trim());
      }
    };
    if (Array.isArray(product.images)) product.images.forEach(pushUrl);
    if (Array.isArray(product.media)) {
      product.media.forEach((m) => pushUrl(m?.mediaAsset?.url || m?.mediaAsset?.thumbnailUrl || m?.url));
    }
    pushUrl(product.imageUrl);
    pushUrl(product.thumbnailUrl);
    return list;
  }, [product]);

  const variants = useMemo(() => {
    if (!product) return [];
    if (Array.isArray(product.variants) && product.variants.length > 0) {
      return product.variants;
    }
    return [
      {
        id: product.primaryVariantId || product.id,
        title: product.variantName || 'Standard',
        sellingPrice: product.price ?? 0,
        mrp: product.mrp ?? null,
        availableQty: product.availableQty ?? null,
        branchId: product.branchId || null,
        inStock: product.inStock !== false,
      },
    ];
  }, [product]);

  if (isLoading) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] flex items-center justify-center p-8">
        <WynkieLoader size="md" message="Loading product details…" />
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-16 px-4">
        <div className="max-w-md mx-auto bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-8 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="font-display font-bold text-lg">{error || 'Product not found'}</h1>
          <Link
            to="/discover"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Discover</span>
          </Link>
        </div>
      </div>
    );
  }

  const activeVariant = variants[selectedVariantIndex] || variants[0];
  const price = Number(activeVariant?.sellingPrice ?? activeVariant?.price ?? product.price ?? 0);
  const rawMrp = activeVariant?.mrp ?? product.mrp ?? null;
  const mrp = rawMrp != null ? Number(rawMrp) : null;
  const discount = mrp && price && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;

  const branchBalances = Array.isArray(activeVariant?.branchBalances)
    ? activeVariant.branchBalances
    : [];
  const activeBranch =
    branchBalances.find((b) => b.branchId === selectedBranchId) || branchBalances[0] || null;
  const activeBranchId =
    activeBranch?.branchId ||
    activeVariant?.branchId ||
    product.branchId ||
    product.vendor?.branches?.[0]?.id ||
    null;

  const availableQty =
    activeBranch?.availableQty ?? activeVariant?.availableQty ?? product.availableQty ?? null;
  const inStock =
    activeBranch !== null
      ? Number(activeBranch.availableQty) > 0
      : activeVariant?.inStock !== undefined
      ? Boolean(activeVariant.inStock)
      : availableQty !== null
      ? Number(availableQty) > 0
      : product.inStock !== false;

  const verticalType = String(product.category?.verticalType || '').toUpperCase();
  const catName = String(product.category?.name || '').toLowerCase();
  const isServiceOrRental = Boolean(
    product.serviceDetails || product.rentalDetails || ['SERVICE', 'RENTAL'].includes(verticalType)
  );
  const isFood =
    !isServiceOrRental &&
    (Boolean(product.foodDetails) ||
      ['GROCERY', 'RESTAURANT', 'FOOD', 'BAKERY'].includes(verticalType) ||
      catName.includes('grocery') ||
      catName.includes('food') ||
      catName.includes('bakery') ||
      catName.includes('dairy'));

  const specs = Array.isArray(product.specifications) ? product.specifications : [];
  const vendorRating =
    product.rating != null && Number(product.rating) > 0 ? Number(product.rating) : null;

  const handleAddToCart = async () => {
    if (!activeVariant?.id || isAdding || !inStock) return;
    setIsAdding(true);
    setAddError('');
    try {
      await addItem(activeVariant.id, quantity, activeBranchId);
      setToastMessage(`Added ${quantity} × ${product.title} to cart`);
      setTimeout(() => setToastMessage(''), 3000);
    } catch (err) {
      setAddError(err?.message || 'Unable to add item to cart');
    } finally {
      setIsAdding(false);
    }
  };

  const vendorId = product.vendor?.id || product.vendorId;
  const vendorSlug = product.vendor?.slug || vendorId;

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        <Link
          to="/discover"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--brand-primary)] font-medium transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Discover</span>
        </Link>

        {toastMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{toastMessage}</span>
            </div>
            <button
              onClick={openCart}
              className="text-xs font-bold underline text-emerald-700 dark:text-emerald-400"
            >
              View Cart
            </button>
          </div>
        )}

        {addError && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{addError}</span>
          </div>
        )}

        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          {/* Images Column */}
          <div className="md:col-span-6 space-y-3">
            <div className="aspect-square w-full rounded-2xl overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border-line)]">
              <SafeImage
                src={images[selectedImageIndex] || images[0] || null}
                alt={product.title}
                placeholderType="product"
                className="w-full h-full object-cover"
                iconClassName="w-12 h-12"
              />
            </div>

            {images.length > 1 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar">
                {images.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => setSelectedImageIndex(idx)}
                    className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all shrink-0 ${
                      selectedImageIndex === idx
                        ? 'border-[var(--brand-primary)]'
                        : 'border-[var(--border-line)] opacity-70'
                    }`}
                  >
                    <SafeImage src={img} alt="" placeholderType="product" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details Column */}
          <div className="md:col-span-6 space-y-5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] uppercase tracking-wider">
                {product.category?.name || 'Local Catalog'}
              </span>
              {!inStock ? (
                <span className="text-xs text-rose-500 font-semibold">Out of Stock</span>
              ) : availableQty !== null ? (
                <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>In Stock ({availableQty} available)</span>
                </span>
              ) : (
                <span className="text-xs text-emerald-600 font-semibold">Available</span>
              )}
            </div>

            <h1 className="font-display font-extrabold text-xl sm:text-2xl text-[var(--text-main)] leading-snug">
              {product.title}
            </h1>

            <div className="flex items-baseline gap-3">
              <span className="text-2xl font-extrabold text-[var(--brand-primary)]">
                ₹{price.toLocaleString('en-IN')}
              </span>
              {mrp && mrp > price && (
                <>
                  <span className="text-sm text-[var(--text-muted)] line-through">
                    ₹{mrp.toLocaleString('en-IN')}
                  </span>
                  <span className="text-xs font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                    {discount}% OFF
                  </span>
                </>
              )}
            </div>

            {variants.length > 1 && (
              <div className="space-y-2">
                <span className="text-xs font-bold text-[var(--text-muted)] block">Variant</span>
                <div className="flex flex-wrap gap-2">
                  {variants.map((v, idx) => (
                    <button
                      key={v.id || idx}
                      onClick={() => {
                        setSelectedVariantIndex(idx);
                        setSelectedBranchId(null);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                        selectedVariantIndex === idx
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)]'
                          : 'border-[var(--border-line)] text-[var(--text-main)]'
                      }`}
                    >
                      {v.variantTitle || v.title || v.sku || `Option ${idx + 1}`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {branchBalances.length > 1 && (
              <div className="space-y-2">
                <span className="text-xs font-bold text-[var(--text-muted)] block">Fulfillment Branch</span>
                <div className="flex flex-wrap gap-2">
                  {branchBalances.map((b) => (
                    <button
                      key={b.branchId}
                      onClick={() => setSelectedBranchId(b.branchId)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1 ${
                        activeBranchId === b.branchId
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)]'
                          : 'border-[var(--border-line)] text-[var(--text-main)]'
                      }`}
                    >
                      <MapPin className="w-3 h-3" />
                      <span>{b.branchName || b.city || 'Branch'} ({b.availableQty})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {product.vendor && (
              <div className="p-3.5 rounded-2xl border border-[var(--border-line)] flex items-center justify-between text-xs gap-3">
                <Link
                  to={vendorSlug ? `/shops/${vendorSlug}` : '/discover'}
                  className="flex items-center gap-2.5 min-w-0 group flex-1"
                >
                  <div className="w-9 h-9 rounded-xl overflow-hidden bg-[var(--bg-secondary)] shrink-0">
                    <SafeImage
                      src={product.vendor.logoUrl || null}
                      alt={product.vendor.tradeName || 'Store'}
                      placeholderType="store"
                      className="w-full h-full object-cover"
                      iconClassName="w-4 h-4"
                    />
                  </div>
                  <div className="min-w-0">
                    <span className="font-bold text-[var(--text-main)] block truncate group-hover:text-[var(--brand-primary)]">
                      {product.vendor.tradeName || product.vendor.name || 'Local Store'}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                      <Store className="w-3 h-3" />
                      <span>{product.vendor.businessType || 'Neighborhood Merchant'}</span>
                    </span>
                  </div>
                </Link>
                {vendorRating !== null && (
                  <span className="text-amber-500 font-bold flex items-center gap-1 shrink-0">
                    <Star className="w-3.5 h-3.5 fill-amber-500" />
                    {vendorRating.toFixed(1)}
                  </span>
                )}
                {vendorId && (
                  <button
                    type="button"
                    onClick={() => navigate(`/messages?vendorId=${encodeURIComponent(vendorId)}`)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] font-semibold hover:border-[var(--brand-primary)] flex items-center gap-1 shrink-0"
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    <span>Message</span>
                  </button>
                )}
              </div>
            )}

            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center gap-3 text-xs">
              <div className="w-8 h-8 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-[var(--text-main)] block">Hyperlocal Fulfillment</span>
                <span className="text-[var(--text-muted)]">
                  {activeBranch?.city
                    ? `Dispatched from ${activeBranch.branchName || activeBranch.city}`
                    : `Dispatched from ${product.vendor?.tradeName || 'merchant branch'}`}
                  {product.distanceKm != null ? ` (${product.distanceKm} km away)` : ''}
                </span>
              </div>
            </div>

            {/* Quantity Stepper & Add to Cart */}
            <div className="flex items-center gap-3 pt-2">
              <div className="flex items-center border border-[var(--border-line)] rounded-2xl bg-[var(--bg-secondary)] overflow-hidden">
                <button
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  disabled={quantity <= 1}
                  className="p-3 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-4 font-bold text-sm text-[var(--text-main)]">{quantity}</span>
                <button
                  onClick={() =>
                    setQuantity((q) =>
                      availableQty != null ? Math.min(Math.max(1, Math.floor(Number(availableQty))), q + 1) : q + 1
                    )
                  }
                  disabled={availableQty != null && quantity >= Math.max(1, Math.floor(Number(availableQty)))}
                  className="p-3 hover:bg-[var(--bg-card)] text-[var(--text-main)] disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={handleAddToCart}
                disabled={!inStock || isAdding || isCartLoading}
                className="flex-1 py-3.5 px-6 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isAdding ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingBag className="w-4 h-4" />}
                <span>
                  {!inStock
                    ? 'Out of Stock'
                    : `Add to Cart (₹${(price * quantity).toLocaleString('en-IN')})`}
                </span>
              </button>
            </div>

            {/* Description & Vertical Specs */}
            <div className="space-y-3 pt-4 border-t border-[var(--border-line)] text-xs">
              <h3 className="font-bold text-[var(--text-main)]">Product Description</h3>
              <p className="text-[var(--text-muted)] leading-relaxed">
                {product.description || 'Description not provided by vendor.'}
              </p>

              {isServiceOrRental && (product.serviceDetails || product.rentalDetails) && (
                <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-1.5">
                  <div className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 text-[var(--brand-primary)]" />
                    <span>{product.rentalDetails ? 'Rental Terms' : 'Service Details'}</span>
                  </div>
                  {product.serviceDetails?.durationMinutes && (
                    <p className="text-[var(--text-muted)]">
                      Duration: {product.serviceDetails.durationMinutes} mins · Mode: {product.serviceDetails.locationType}
                    </p>
                  )}
                  {product.rentalDetails && (
                    <p className="text-[var(--text-muted)]">
                      Cycle: {product.rentalDetails.billingCycle} · Security Deposit: ₹
                      {Number(product.rentalDetails.securityDepositAmount || 0).toLocaleString('en-IN')}
                    </p>
                  )}
                </div>
              )}

              {specs.length > 0 ? (
                <div className="space-y-2 pt-2">
                  <h4 className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                    {isFood ? <Leaf className="w-4 h-4 text-emerald-600" /> : <Layers className="w-4 h-4 text-[var(--brand-primary)]" />}
                    <span>{isFood ? 'Ingredients & Attributes' : 'Specifications'}</span>
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    {specs.map((s) => (
                      <div key={s.key || s.label} className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        <span className="block text-[10px] text-[var(--text-muted)]">{s.label}</span>
                        <strong className="text-[var(--text-main)]">{s.value}{s.unit ? ` ${s.unit}` : ''}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] flex items-center gap-2 text-[var(--text-muted)]">
                  <Info className="w-4 h-4 shrink-0" />
                  <span>Additional attributes not provided by vendor.</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductDetailPage;

