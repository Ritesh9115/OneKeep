import React from 'react';
import { Film, Heart, ShoppingBag, Eye, Bookmark, Sparkles, CheckCircle2 } from 'lucide-react';

export const SocialDiscoverySection = () => {
  return (
    <section className="py-20 bg-[var(--bg-secondary)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 04 · Social Discovery
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            Social Discovery Through Shops, Stories & Reels
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            Shopping local shouldn't feel like browsing a static spreadsheet. Experience neighborhood products through authentic creator videos, live vendor stories, and zero-friction floating checkout cards.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Visual Showcase (5 cols) */}
          <div className="lg:col-span-5 flex justify-center">
            <div className="w-full max-w-xs rounded-3xl bg-zinc-950 border-4 border-zinc-800 p-3 shadow-2xl relative overflow-hidden aspect-[9/16] flex flex-col justify-between text-white">
              {/* Top Reel Info */}
              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center font-bold text-xs border border-white">
                    SE
                  </div>
                  <div>
                    <span className="text-xs font-bold flex items-center gap-1">
                      Indirapuram Baker
                      <CheckCircle2 className="w-3 h-3 text-[var(--brand-primary)] fill-[var(--brand-primary)] text-white" />
                    </span>
                    <span className="text-[10px] text-white/70">Fresh Chocolate Croissant 🥐</span>
                  </div>
                </div>

                <div className="px-2 py-0.5 rounded-full bg-black/60 text-[10px] font-bold border border-white/10">
                  Reels
                </div>
              </div>

              {/* Center Content Placeholder Graphic */}
              <div className="my-auto text-center space-y-2">
                <div className="w-16 h-16 mx-auto rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/20">
                  <Film className="w-8 h-8 text-[var(--brand-primary)]" />
                </div>
                <p className="text-xs font-semibold text-white/90 px-4">
                  Fresh Batch Just Came Out of the Oven! 350m Away
                </p>
              </div>

              {/* Floating Related-Product Card (Wireframe feature highlight) */}
              <div className="space-y-3 pb-2">
                <div className="bg-black/80 backdrop-blur-md border border-[var(--brand-primary)]/80 rounded-2xl p-3 flex items-center justify-between gap-2 shadow-xl">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-orange-600/40 flex items-center justify-center text-lg flex-shrink-0">
                      🥐
                    </div>
                    <div className="min-w-0">
                      <span className="text-[9px] font-extrabold text-[var(--brand-secondary)] uppercase">
                        Tagged In Video
                      </span>
                      <p className="text-xs font-bold text-white truncate">Artisan Butter Croissant</p>
                      <p className="text-xs font-extrabold text-amber-300">₹149</p>
                    </div>
                  </div>

                  <button className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#FF5A1F] to-[#FF9A1F] text-white text-xs font-bold flex-shrink-0 shadow-md">
                    + Cart
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Feature List (7 cols) */}
          <div className="lg:col-span-7 space-y-6">
            <div className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-2 wynkie-card-shadow">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                  <Film className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  Vertical Video First Commerce
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                Watch actual footage of dishes being cooked, electronic gadgets being tested, or apparel being styled by verified neighborhood creators and shopkeepers before ordering.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-2 wynkie-card-shadow">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  Floating Related-Product Cards
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                No need to exit reels or open a separate browser tab. Tagged items hover gently on screen. Inspect product details in a quick-view bottom sheet and add directly to your universal cart.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-2 wynkie-card-shadow">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                  <Bookmark className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  Permanent PostgreSQL Bookmarks & Sync
                </h3>
              </div>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                Save your favorite reels, recipes, and product deals. Bookmarks persist permanently in the database across all your logged-in phones, tablets, and desktop browsers.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

