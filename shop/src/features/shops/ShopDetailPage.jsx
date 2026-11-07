import React, { useState, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Star,
  MapPin,
  Clock,
  Truck,
  Store,
  Phone,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { DEMO_SHOPS, DEMO_PRODUCTS } from '../../config/demoData';
import { ListingCard } from '../discovery/components/ListingCard';
import { ProductDetailModal } from '../discovery/components/ProductDetailModal';

export const ShopDetailPage = () => {
  const { slug } = useParams();
  const [selectedProduct, setSelectedProduct] = useState(null);

  const shop = useMemo(() => {
    return (
      DEMO_SHOPS.find((s) => s.slug === slug || s.id === slug) ||
      DEMO_SHOPS[0]
    );
  }, [slug]);

  const shopProducts = useMemo(() => {
    return DEMO_PRODUCTS.filter((p) => p.vendorId === shop.vendorId || p.vendor?.id === shop.id);
  }, [shop]);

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

        {/* Shop Header Banner & Card */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-sm">
          {/* Banner */}
          <div className="h-44 sm:h-56 w-full relative">
            <img src={shop.banner} alt={shop.name} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
          </div>

          {/* Shop Details */}
          <div className="p-6 relative -mt-12 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex items-end gap-4">
                <img
                  src={shop.avatar}
                  alt={shop.name}
                  className="w-20 h-20 rounded-3xl object-cover border-4 border-[var(--bg-card)] shadow-md shrink-0"
                />
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h1 className="font-display font-bold text-xl sm:text-2xl text-[var(--text-main)]">
                      {shop.name}
                    </h1>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600">
                      OPEN NOW
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">{shop.category}</p>
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs">
                <div className="p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center gap-1.5 font-bold text-amber-500">
                  <Star className="w-4 h-4 fill-amber-500" />
                  <span>{shop.rating}</span>
                  <span className="text-[var(--text-muted)] font-normal text-[10px]">({shop.reviewCount} reviews)</span>
                </div>
              </div>
            </div>

            {/* Quick Metrics Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[var(--border-line)] text-xs text-[var(--text-muted)]">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                <span className="truncate">{shop.address}</span>
              </div>
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{shop.deliveryTime} • ₹{shop.deliveryFee} fee</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-500 shrink-0" />
                <span>8:00 AM – 10:30 PM</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>FSSAI & GST Verified</span>
              </div>
            </div>
          </div>
        </div>

        {/* Store Catalog */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base text-[var(--text-main)] flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Available in Store ({shopProducts.length})</span>
            </h2>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {shopProducts.map((item) => (
              <ListingCard
                key={item.id}
                item={item}
                onOpenDetail={(product) => setSelectedProduct(product)}
                onOpenVendor={() => {}}
              />
            ))}
          </div>
        </div>
      </div>

      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          onClose={() => setSelectedProduct(null)}
        />
      )}
    </div>
  );
};

export default ShopDetailPage;

