import React, { useState, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Star,
  Store,
  ShieldCheck,
  Truck,
  Plus,
  Minus,
  ShoppingBag,
  Share2,
  CheckCircle2,
} from 'lucide-react';
import { DEMO_PRODUCTS } from '../../config/demoData';
import { useCart } from '../../context/CartContext';

export const ProductDetailPage = () => {
  const { slug } = useParams();
  const { addToCart, openCart } = useCart();
  const [quantity, setQuantity] = useState(1);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [toastMessage, setToastMessage] = useState('');

  const product = useMemo(() => {
    return (
      DEMO_PRODUCTS.find((p) => p.slug === slug || p.id === slug) ||
      DEMO_PRODUCTS[0]
    );
  }, [slug]);

  const discount =
    product.mrp && product.mrp > product.price
      ? Math.round(((product.mrp - product.price) / product.mrp) * 100)
      : 0;

  const handleAddToCart = () => {
    addToCart({
      id: product.id,
      title: product.title,
      price: product.price,
      vendor: product.vendor,
      images: product.images,
      quantity,
    });
    setToastMessage(`Added ${quantity} × ${product.title} to cart`);
    setTimeout(() => setToastMessage(''), 3000);
  };

  const images = product.images?.length > 0 ? product.images : ['https://images.unsplash.com/photo-1542838132-92c53300491e?w=600'];

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Back Link */}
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

        {/* Product Details Grid */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          {/* Images Column */}
          <div className="md:col-span-6 space-y-3">
            <div className="aspect-square w-full rounded-2xl overflow-hidden bg-neutral-100 dark:bg-neutral-900 border border-[var(--border-line)]">
              <img
                src={images[selectedImageIndex] || images[0]}
                alt={product.title}
                className="w-full h-full object-cover"
              />
            </div>

            {images.length > 1 && (
              <div className="flex gap-2">
                {images.map((img, idx) => (
                  <button
                    key={idx}
                    onClick={() => setSelectedImageIndex(idx)}
                    className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all ${
                      selectedImageIndex === idx
                        ? 'border-[var(--brand-primary)]'
                        : 'border-[var(--border-line)] opacity-70'
                    }`}
                  >
                    <img src={img} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Details Column */}
          <div className="md:col-span-6 space-y-5">
            {/* Category & Verified Badge */}
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] uppercase tracking-wider">
                {product.category?.name || 'Local Catalog'}
              </span>
              <span className="text-xs text-emerald-600 font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>In Stock ({product.availableQty || 25} available)</span>
              </span>
            </div>

            {/* Title */}
            <h1 className="font-display font-extrabold text-xl sm:text-2xl text-[var(--text-main)] leading-snug">
              {product.title}
            </h1>

            {/* Price Row */}
            <div className="flex items-baseline gap-3">
              <span className="text-2xl font-extrabold text-[var(--brand-primary)]">
                ₹{product.price}
              </span>
              {product.mrp && product.mrp > product.price && (
                <>
                  <span className="text-sm text-[var(--text-muted)] line-through">₹{product.mrp}</span>
                  <span className="text-xs font-bold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                    {discount}% OFF
                  </span>
                </>
              )}
            </div>

            {/* Delivery badge */}
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center gap-3 text-xs">
              <div className="w-8 h-8 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-[var(--text-main)] block">Hyperlocal Express Delivery</span>
                <span className="text-[var(--text-muted)]">Dispatches from {product.vendor?.name} in {product.vendor?.distance || '0.5 km'}</span>
              </div>
            </div>

            {/* Vendor Card Link */}
            <Link
              to={`/shops/${product.vendor?.slug || 'sharma-kirana-store'}`}
              className="p-3.5 rounded-2xl border border-[var(--border-line)] hover:border-[var(--brand-primary)] flex items-center justify-between text-xs transition-colors group"
            >
              <div className="flex items-center gap-2.5">
                <img
                  src={product.vendor?.avatar || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=100'}
                  alt=""
                  className="w-8 h-8 rounded-xl object-cover"
                />
                <div>
                  <span className="font-bold text-[var(--text-main)] block group-hover:text-[var(--brand-primary)]">
                    {product.vendor?.name}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">{product.vendor?.category}</span>
                </div>
              </div>
              <span className="text-amber-500 font-bold">★ {product.vendor?.rating || 4.8}</span>
            </Link>

            {/* Quantity Stepper & Add to Cart */}
            <div className="flex items-center gap-3 pt-2">
              <div className="flex items-center border border-[var(--border-line)] rounded-2xl bg-[var(--bg-secondary)] overflow-hidden">
                <button
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="p-3 hover:bg-[var(--bg-card)] text-[var(--text-main)]"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-4 font-bold text-sm text-[var(--text-main)]">{quantity}</span>
                <button
                  onClick={() => setQuantity((q) => q + 1)}
                  className="p-3 hover:bg-[var(--bg-card)] text-[var(--text-main)]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={handleAddToCart}
                className="flex-1 py-3.5 px-6 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity shadow-sm flex items-center justify-center gap-2"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Add to Cart (₹{product.price * quantity})</span>
              </button>
            </div>

            {/* Description */}
            <div className="space-y-2 pt-4 border-t border-[var(--border-line)] text-xs">
              <h3 className="font-bold text-[var(--text-main)]">Product Description</h3>
              <p className="text-[var(--text-muted)] leading-relaxed">{product.description}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductDetailPage;

