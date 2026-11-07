import React from 'react';
import { ArrowRight, Sparkles, Store } from 'lucide-react';

export const FinalCtaSection = () => {
  const shopUrl = import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in';

  return (
    <section className="py-24 bg-gradient-blush-hero border-t border-[var(--border-line)] relative overflow-hidden">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
        <div className="space-y-6 max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] text-xs font-bold uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ready to Experience Your Neighbourhood?</span>
          </div>

          <h2 className="text-3xl sm:text-5xl font-display font-extrabold text-[var(--text-main)] tracking-tight">
            Shop your neighbourhood in{' '}
            <span className="text-brand-gradient">one place.</span>
          </h2>

          <p className="text-sm sm:text-base text-[var(--text-muted)] max-w-xl mx-auto leading-relaxed">
            From emergency repairs and fresh groceries to trending local food reels, discover what your local district has to offer right now.
          </p>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-4">
            <a
              href={shopUrl}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-full bg-gradient-to-r from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] text-white font-extrabold text-sm sm:text-base shadow-xl hover:shadow-2xl hover:opacity-95 active:scale-98 transition-all"
            >
              <span>Explore WYNKIE Now</span>
              <ArrowRight className="w-5 h-5" />
            </a>

            <a
              href={`${shopUrl}/signup?role=vendor`}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-4 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] font-semibold text-sm hover:bg-[var(--bg-secondary)] hover:border-[var(--text-muted)] transition-all"
            >
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Join as Merchant</span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};

