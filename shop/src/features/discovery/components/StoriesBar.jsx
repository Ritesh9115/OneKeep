import React, { useState, useEffect } from 'react';
import { X, Play, Clock } from 'lucide-react';
import { storyService } from '../../../services/api/storyService';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';

export const StoriesBar = () => {
  const [stories, setStories] = useState([]);
  const [activeStory, setActiveStory] = useState(null);
  const { zIndex } = useBodyScrollLock(Boolean(activeStory), () => setActiveStory(null));

  useEffect(() => {
    let mounted = true;
    storyService
      .listStories()
      .then((data) => {
        if (mounted && Array.isArray(data)) {
          setStories(data);
        }
      })
      .catch(() => {
        if (mounted) setStories([]);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleOpenStory = (story) => {
    setActiveStory(story);
    if (story.id) {
      storyService.recordView(story.id).catch(() => {});
    }
    // Mark as seen locally
    setStories((prev) =>
      prev.map((s) => (s.id === story.id ? { ...s, hasUnseen: false } : s))
    );
  };

  if (stories.length === 0) {
    return (
      <div className="w-full py-2 px-1 text-xs text-[var(--text-muted)]">
        No active stories right now.
      </div>
    );
  }

  return (
    <div className="w-full">
      {/* Horizontal Scroll Bar */}
      <div className="flex items-center gap-4 overflow-x-auto py-2 no-scrollbar">
        {stories.map((story) => {
          const displayName =
            story.authorVendor?.tradeName ||
            story.authorUser?.fullName ||
            story.name ||
            'Neighbor';
          const avatarSrc =
            story.authorVendor?.logoUrl ||
            story.authorUser?.avatarUrl ||
            story.avatar ||
            null;

          return (
            <button
              key={story.id}
              onClick={() => handleOpenStory(story)}
              className="flex flex-col items-center gap-1.5 focus:outline-none shrink-0 group"
              aria-label={`View story from ${displayName}`}
            >
              <div
                className={`w-16 h-16 rounded-full p-[2.5px] transition-transform group-hover:scale-105 active:scale-95 ${
                  story.hasUnseen
                    ? 'bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D]'
                    : 'bg-[var(--border-line)]'
                }`}
              >
                <div className="w-full h-full rounded-full border-2 border-[var(--bg-card)] overflow-hidden bg-[var(--bg-secondary)]">
                  <SafeImage
                    src={avatarSrc}
                    alt={displayName}
                    placeholderType="avatar"
                    className="w-full h-full object-cover"
                    iconClassName="w-5 h-5"
                    loading="lazy"
                  />
                </div>
              </div>
              <span className="text-[11px] font-medium text-[var(--text-main)] max-w-[68px] truncate">
                {displayName}
              </span>
            </button>
          );
        })}
      </div>

      {/* Story Modal Popup */}
      {activeStory && (
        <OverlayPortal>
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in overflow-hidden"
            style={{ zIndex }}
            onClick={() => setActiveStory(null)}
            data-lenis-prevent
          >
            <div
              className="relative w-full max-w-sm bg-[var(--bg-card)] rounded-3xl overflow-hidden shadow-2xl border border-[var(--border-line)] flex flex-col max-h-[90dvh] overscroll-contain"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Story preview"
            >
            {/* Top progress indicator */}
            <div className="absolute top-3 left-3 right-3 flex gap-1 z-20">
              <div className="h-1 flex-1 bg-white/40 rounded-full overflow-hidden">
                <div className="h-full bg-white animate-[pulse_2s_infinite]" style={{ width: '100%' }} />
              </div>
            </div>

            {/* Header info */}
            <div className="p-4 pt-6 flex items-center justify-between border-b border-[var(--border-line)] bg-[var(--bg-card)]/90 backdrop-blur">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full overflow-hidden ring-2 ring-[var(--brand-primary)] shrink-0">
                  <SafeImage
                    src={
                      activeStory.authorVendor?.logoUrl ||
                      activeStory.authorUser?.avatarUrl ||
                      activeStory.avatar ||
                      null
                    }
                    alt={activeStory.authorVendor?.tradeName || activeStory.name || 'Creator'}
                    placeholderType="avatar"
                    className="w-full h-full object-cover"
                    iconClassName="w-4 h-4"
                  />
                </div>
                <div>
                  <h4 className="font-semibold text-xs text-[var(--text-main)] leading-tight">
                    {activeStory.authorVendor?.tradeName || activeStory.authorUser?.fullName || activeStory.name}
                  </h4>
                  <span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                    <Clock className="w-2.5 h-2.5" />
                    {activeStory.timeAgo || 'Active'}
                  </span>
                </div>
              </div>

              <button
                onClick={() => setActiveStory(null)}
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] bg-[var(--bg-secondary)]"
                aria-label="Close story"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Story Visual / Content */}
            <div className="relative aspect-[4/5] bg-neutral-900 flex items-center justify-center p-6">
              <SafeImage
                src={activeStory.mediaUrl || activeStory.thumbnailUrl || activeStory.avatar || null}
                alt={activeStory.name || 'Story'}
                placeholderType="reel"
                className="absolute inset-0 w-full h-full object-cover opacity-80"
                iconClassName="w-10 h-10"
              />
              <div className="relative z-10 text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-md mx-auto flex items-center justify-center text-white">
                  <Play className="w-7 h-7 fill-white translate-x-0.5" />
                </div>
                {activeStory.caption && (
                  <p className="text-white font-medium text-sm sm:text-base leading-relaxed px-4 drop-shadow">
                    "{activeStory.caption}"
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}
    </div>
  );
};

