import React from 'react';
import { ArrowRight, Sparkles, Store, ShieldCheck, Zap } from 'lucide-react';
import { ProductPreviewVisual } from './ProductPreviewVisual';

export const Hero = () => {
  const shopUrl = import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in';

  return (
    <section className="relative pt-28 sm:pt-36 pb-20 overflow-hidden bg-gradient-blush-hero">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Main Headline & Supporting Text */}
        <div className="text-center max-w-3xl mx-auto space-y-6">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/20 text-[var(--brand-primary)] text-xs font-bold uppercase tracking-wider shadow-sm animate-in fade-in slide-in-from-bottom-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Hyperlocal Social Commerce</span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-display font-extrabold tracking-tight text-[var(--text-main)] leading-[1.12]">
            Your whole neighbourhood.{' '}
            <span className="text-brand-gradient">One search.</span>
          </h1>

          <p className="text-base sm:text-lg text-[var(--text-muted)] font-normal leading-relaxed max-w-2xl mx-auto">
            Discover nearby shops, food, groceries, repairs, rentals and services. Connect with local businesses and shop your neighbourhood in one place.
          </p>

          {/* CTAs */}
          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-4">
            <a
              href={shopUrl}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-full bg-gradient-to-r from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] text-white font-bold text-sm sm:text-base shadow-lg hover:shadow-xl hover:opacity-95 active:scale-98 transition-all"
            >
              <span>Explore WYNKIE</span>
              <ArrowRight className="w-4 h-4" />
            </a>

            <a
              href="#for-businesses"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] font-semibold text-sm hover:bg-[var(--bg-secondary)] hover:border-[var(--text-muted)] transition-all"
            >
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>For Businesses</span>
            </a>
          </div>

          {/* Micro Trust Proof */}
          <div className="pt-3 flex flex-wrap items-center justify-center gap-6 text-xs text-[var(--text-muted)]">
            <span className="flex items-center gap-1.5 font-medium">
              <Zap className="w-4 h-4 text-amber-500" />
              Instant 30-min local dispatch
            </span>
            <span className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              100% Digital Pay on Delivery (UPI QR)
            </span>
            <span className="flex items-center gap-1.5 font-medium">
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              Direct local vendor connection
            </span>
          </div>
        </div>

        {/* Custom Interactive Product Preview Visual */}
        <div className="mt-14 sm:mt-18">
          <ProductPreviewVisual />
        </div>
      </div>
    </section>
  );
};

