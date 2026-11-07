import React, { useState } from 'react';
import { Play, Eye, X } from 'lucide-react';

const DEMO_REELS = [
  {
    id: 'reel-1',
    title: 'Live Tandoor Naan & Paneer Tikka Prep 🔥',
    creator: 'Punjabi Zaika',
    views: '2.4k',
    thumbnail: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?w=300&auto=format&fit=crop&q=80',
    videoDuration: '0:28',
  },
  {
    id: 'reel-2',
    title: 'iPhone 15 Screen Replacement in 15 mins 📱',
    creator: 'Cell Doctor',
    views: '4.8k',
    thumbnail: 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?w=300&auto=format&fit=crop&q=80',
    videoDuration: '0:45',
  },
  {
    id: 'reel-3',
    title: 'Quick 3-Layer Chocolate Cake Frosting 🎂',
    creator: 'Cake Corner',
    views: '7.1k',
    thumbnail: 'https://images.unsplash.com/photo-1535141192574-5d4897c13136?w=300&auto=format&fit=crop&q=80',
    videoDuration: '0:34',
  },
  {
    id: 'reel-4',
    title: 'Cinematic 4K Drone Footage in Indirapuram 🚁',
    creator: 'LensRent Hub',
    views: '5.2k',
    thumbnail: 'https://images.unsplash.com/photo-1508614589041-895b88991e3e?w=300&auto=format&fit=crop&q=80',
    videoDuration: '0:50',
  },
];

export const ReelsCarousel = () => {
  const [activeReel, setActiveReel] = useState(null);

  return (
    <div className="w-full space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-bold text-base text-[var(--text-main)] flex items-center gap-2">
          <span>Local Reels</span>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)]">
            LIVE CLIPS
          </span>
        </h3>
      </div>

      <div className="flex gap-3 overflow-x-auto no-scrollbar py-1">
        {DEMO_REELS.map((reel) => (
          <button
            key={reel.id}
            onClick={() => setActiveReel(reel)}
            className="relative aspect-[9/16] w-32 sm:w-36 rounded-2xl overflow-hidden bg-neutral-900 shrink-0 group focus:outline-none shadow-sm hover:scale-102 transition-transform text-left"
          >
            <img
              src={reel.thumbnail}
              alt={reel.title}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 opacity-90"
              loading="lazy"
            />

            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col justify-between p-2.5">
              <div className="flex justify-between items-center text-white text-[10px]">
                <span className="flex items-center gap-1 bg-black/40 backdrop-blur-xs px-1.5 py-0.5 rounded">
                  <Eye className="w-2.5 h-2.5" />
                  {reel.views}
                </span>
                <span className="text-[9px] opacity-80">{reel.videoDuration}</span>
              </div>

              <div className="space-y-1">
                <div className="w-7 h-7 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white mx-auto my-auto group-hover:scale-110 transition-transform">
                  <Play className="w-3.5 h-3.5 fill-white translate-x-0.5" />
                </div>
                <h4 className="text-white text-[11px] font-semibold line-clamp-2 leading-tight drop-shadow">
                  {reel.title}
                </h4>
                <p className="text-white/80 text-[9px] truncate drop-shadow">@{reel.creator}</p>
              </div>
            </div>
          </button>
        ))}
      </div>

      {/* Reel Modal Player */}
      {activeReel && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setActiveReel(null)}
        >
          <div
            className="relative w-full max-w-xs bg-neutral-950 rounded-3xl overflow-hidden shadow-2xl border border-white/10 flex flex-col aspect-[9/16]"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={activeReel.thumbnail}
              alt={activeReel.title}
              className="absolute inset-0 w-full h-full object-cover opacity-80"
            />
            <div className="relative z-10 flex-1 flex flex-col justify-between p-4 bg-gradient-to-t from-black via-transparent to-black/60">
              <div className="flex justify-between items-center text-white">
                <div>
                  <h4 className="font-semibold text-xs">{activeReel.title}</h4>
                  <span className="text-[10px] text-white/70">@{activeReel.creator}</span>
                </div>
                <button
                  onClick={() => setActiveReel(null)}
                  className="p-1.5 rounded-full bg-white/20 hover:bg-white/30 text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-white/30 backdrop-blur-md mx-auto flex items-center justify-center text-white animate-pulse">
                  <Play className="w-8 h-8 fill-white translate-x-0.5" />
                </div>
                <p className="text-xs text-white/80">Preview clip · Full playback enabled</p>
              </div>

              <div className="pt-2">
                <button
                  onClick={() => setActiveReel(null)}
                  className="w-full py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-semibold hover:opacity-95"
                >
                  Visit Vendor Storefront
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

