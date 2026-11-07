import React, { useState } from 'react';
import {
  Sparkles,
  Search,
  ShoppingBag,
  Heart,
  Film,
  MapPin,
  Clock,
  Check,
  Star,
  ArrowRight,
  TrendingUp,
} from 'lucide-react';

export const ProductPreviewVisual = () => {
  const [activeQuery, setActiveQuery] = useState('Fresh organic paneer near me');
  const [cartCount, setCartCount] = useState(2);
  const [hasLikedReel, setHasLikedReel] = useState(false);

  const sampleQueries = [
    'Fresh organic paneer near me',
    'iPhone 15 case under ₹500',
    'Best bakery open right now',
    'Emergency plumber in 30 mins',
  ];

  return (
    <div className="relative mx-auto max-w-4xl w-full">
      {/* Decorative backdrop glow */}
      <div className="absolute -inset-4 bg-gradient-to-r from-[#FF5A1F]/20 via-[#FF9A1F]/15 to-[#FFC83D]/20 rounded-3xl blur-2xl -z-10 pointer-events-none" />

      {/* Main Container Card */}
      <div className="relative bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 sm:p-8 shadow-2xl overflow-hidden wynkie-card-shadow">
        {/* Top Floating Badge Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-6 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-bold text-[var(--text-main)] uppercase tracking-wider">
              Live Hyperlocal Network
            </span>
            <span className="hidden sm:inline-block text-[11px] text-[var(--text-muted)] bg-[var(--bg-secondary)] px-2.5 py-0.5 rounded-full">
              Indirapuram, Sector 4 · 34 Shops Online
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] text-xs font-bold">
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>Multi-Vendor Cart: {cartCount} Items</span>
            </div>
          </div>
        </div>

        {/* 1. Natural Language AI Search Bar Mockup */}
        <div className="mt-6 space-y-3">
          <div className="flex items-center gap-2 px-4 py-3 bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl shadow-inner">
            <Search className="w-5 h-5 text-[var(--text-muted)]" />
            <input
              type="text"
              readOnly
              value={activeQuery}
              className="bg-transparent text-sm sm:text-base font-semibold text-[var(--text-main)] w-full focus:outline-none cursor-default"
            />
            <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-[#FF5A1F] to-[#FF9A1F] text-white text-[11px] font-bold shadow-sm">
              <Sparkles className="w-3 h-3" />
              <span>AI Search</span>
            </div>
          </div>

          {/* Prompt Suggestion Pills */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-[var(--brand-primary)]" />
              Try prompt:
            </span>
            {sampleQueries.map((q) => (
              <button
                key={q}
                onClick={() => setActiveQuery(q)}
                className={`px-2.5 py-1 rounded-full text-[11px] transition-all ${
                  activeQuery === q
                    ? 'bg-[var(--brand-primary)] text-white font-bold'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Three-Column Interactive Layout Mockup */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          {/* Left Column: Local Shop & Verified Listing (5 cols) */}
          <div className="md:col-span-5 space-y-4">
            <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center text-white font-extrabold text-sm shadow-sm">
                    SE
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[var(--text-main)]">Sharma Electronics</h4>
                    <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[var(--brand-primary)]" />
                      500m away · Fast 20m delivery
                    </span>
                  </div>
                </div>
                <span className="flex items-center gap-0.5 text-xs font-bold text-amber-500 bg-amber-500/10 px-2 py-0.5 rounded-md">
                  <Star className="w-3 h-3 fill-amber-500" />
                  4.9
                </span>
              </div>

              {/* Tagged Listing */}
              <div className="p-3 bg-[var(--bg-card)] rounded-xl border border-[var(--border-line)] flex items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="text-[10px] font-bold text-emerald-600 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                    In Stock (3 left)
                  </span>
                  <p className="text-xs font-bold text-[var(--text-main)]">MagSafe 20W Fast Charger</p>
                  <p className="text-xs font-extrabold text-[var(--brand-primary)]">
                    ₹699 <span className="text-[10px] text-[var(--text-muted)] line-through">₹1,299</span>
                  </p>
                </div>

                <button
                  onClick={() => setCartCount((c) => c + 1)}
                  className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95 transition-all shadow-sm active:scale-95"
                >
                  + Add
                </button>
              </div>
            </div>

            {/* Second Shop Mini-Card */}
            <div className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center text-white font-bold text-xs">
                  OG
                </div>
                <div>
                  <h5 className="text-xs font-bold text-[var(--text-main)]">Organic Greens Farm</h5>
                  <p className="text-[10px] text-[var(--text-muted)]">Fresh Malai Paneer 250g · ₹120</p>
                </div>
              </div>
              <button
                onClick={() => setCartCount((c) => c + 1)}
                className="px-2.5 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--brand-primary)] hover:text-white transition-colors"
              >
                Add
              </button>
            </div>
          </div>

          {/* Middle/Right Column: Reels & Floating Product Card Preview (7 cols) */}
          <div className="md:col-span-7 bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl p-4 relative overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Film className="w-4 h-4 text-[var(--brand-primary)]" />
                <span className="text-xs font-bold text-[var(--text-main)]">Hyperlocal Social Reel</span>
              </div>
              <span className="text-[10px] font-bold text-rose-500 bg-rose-500/10 px-2 py-0.5 rounded-full flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-ping" />
                Trending Nearby
              </span>
            </div>

            {/* Mock Video Container */}
            <div className="relative rounded-xl overflow-hidden aspect-[16/10] bg-zinc-900 flex flex-col justify-between p-3.5 text-white shadow-inner">
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent pointer-events-none" />

              {/* Creator Top Info */}
              <div className="relative z-10 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-orange-500 border border-white font-bold text-[10px] flex items-center justify-center">
                    CA
                  </div>
                  <div>
                    <span className="text-xs font-bold">Chef Aarav Kitchen</span>
                    <p className="text-[9px] text-white/70">Authentic Tandoor Review</p>
                  </div>
                </div>

                <button
                  onClick={() => setHasLikedReel(!hasLikedReel)}
                  className={`p-1.5 rounded-full transition-all ${
                    hasLikedReel ? 'bg-rose-500 text-white' : 'bg-black/50 text-white'
                  }`}
                  aria-label="Like"
                >
                  <Heart className={`w-3.5 h-3.5 ${hasLikedReel ? 'fill-white' : ''}`} />
                </button>
              </div>

              {/* FLOATING RELATED PRODUCT CARD OVERLAY (Wireframe Key Feature) */}
              <div className="relative z-10 bg-black/75 backdrop-blur-md border border-[var(--brand-primary)]/60 rounded-xl p-2.5 flex items-center justify-between gap-3 shadow-lg">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-orange-600/50 flex-shrink-0 flex items-center justify-center text-white font-bold text-xs">
                    🥘
                  </div>
                  <div className="min-w-0">
                    <span className="text-[9px] font-bold text-[var(--brand-secondary)] uppercase">
                      Tagged In Reel
                    </span>
                    <p className="text-xs font-bold text-white truncate">Special Dum Biryani Combo</p>
                    <p className="text-[11px] font-extrabold text-amber-300">₹349</p>
                  </div>
                </div>

                <button
                  onClick={() => setCartCount((c) => c + 1)}
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#FF5A1F] to-[#FF9A1F] text-white text-[11px] font-bold shadow hover:opacity-90 transition-all flex-shrink-0 flex items-center gap-1 active:scale-95"
                >
                  <span>Add to Cart</span>
                </button>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>Customer watches video & adds to cart without switching screens</span>
              <span className="font-bold text-[var(--brand-primary)] flex items-center gap-1">
                Zero Friction <Check className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>
        </div>

        {/* Bottom Banner inside Preview */}
        <div className="mt-6 pt-4 border-t border-[var(--border-line)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5 font-medium">
              <Check className="w-4 h-4 text-emerald-500" />
              1 Unified Multi-Vendor Checkout
            </span>
            <span className="flex items-center gap-1.5 font-medium">
              <Check className="w-4 h-4 text-emerald-500" />
              Digital Pay On Delivery (UPI QR)
            </span>
          </div>

          <a
            href={import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in'}
            className="text-xs font-bold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1"
          >
            Launch Interactive App <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};

