import React, { useState, useEffect } from 'react';
import { Play, Heart, Film } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { socialService } from '../../../services/api/socialService';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';

export const ReelsCarousel = () => {
  const navigate = useNavigate();
  const [reels, setReels] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    setIsLoading(true);

    socialService
      .getReels({ limit: 8 }, controller.signal)
      .then((list) => {
        if (!mounted || !Array.isArray(list)) return;
        const videoPosts = list.filter((p) => p.postType === 'REEL_VIDEO');
        setReels(videoPosts.length > 0 ? videoPosts : list.slice(0, 6));
      })
      .catch(() => {
        if (!mounted) return;
        setReels([]);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  return (
    <div className="w-full space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-bold text-base text-[var(--text-main)] flex items-center gap-2">
          <span>Local Reels</span>
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)]">
            WYNKS
          </span>
        </h3>
        <button
          type="button"
          onClick={() => navigate('/reels')}
          className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline"
        >
          Watch all
        </button>
      </div>

      {isLoading ? (
        <div className="flex gap-3 overflow-x-auto no-scrollbar py-1">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="aspect-[9/16] w-32 sm:w-36 rounded-2xl bg-[var(--bg-secondary)] animate-pulse shrink-0"
            />
          ))}
        </div>
      ) : reels.length === 0 ? (
        <div className="py-6 text-center space-y-1.5 text-xs text-[var(--text-muted)]">
          <Film className="w-6 h-6 mx-auto opacity-50" />
          <p>No local Wynks yet. Check back soon!</p>
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto no-scrollbar py-1">
          {reels.map((reel) => {
            const creator =
              reel.authorVendor?.tradeName ||
              reel.authorUser?.fullName ||
              reel.authorUser?.username ||
              'creator';
            const thumb =
              reel.mediaItems?.[0]?.mediaAsset?.thumbnailUrl ||
              reel.mediaItems?.[0]?.mediaAsset?.url ||
              reel.thumbnail ||
              null;

            return (
              <button
                key={reel.id}
                onClick={() => navigate(`/reels?reelId=${encodeURIComponent(reel.id)}`)}
                className="relative aspect-[9/16] w-32 sm:w-36 rounded-2xl overflow-hidden bg-neutral-900 shrink-0 group focus:outline-none shadow-sm hover:scale-102 transition-transform text-left"
              >
                <SafeImage
                  src={thumb}
                  alt={reel.caption || 'Wynk'}
                  placeholderType="reel"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 opacity-90"
                  iconClassName="w-7 h-7"
                  loading="lazy"
                />

                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex flex-col justify-between p-2.5">
                  <div className="flex justify-between items-center text-white text-[10px]">
                    <span className="flex items-center gap-1 bg-black/40 backdrop-blur-xs px-1.5 py-0.5 rounded">
                      <Heart className="w-2.5 h-2.5" />
                      {reel.likeCount ?? 0}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <div className="w-7 h-7 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white mx-auto my-auto group-hover:scale-110 transition-transform">
                      <Play className="w-3.5 h-3.5 fill-white translate-x-0.5" />
                    </div>
                    <h4 className="text-white text-[11px] font-semibold line-clamp-2 leading-tight drop-shadow">
                      {reel.caption || 'Watch Wynk'}
                    </h4>
                    <p className="text-white/80 text-[9px] truncate drop-shadow">@{creator}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

