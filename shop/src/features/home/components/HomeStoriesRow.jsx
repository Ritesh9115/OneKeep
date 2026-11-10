// =========================================================================
// WYNKIE — Home Stories Row
// Horizontal circular story strip matching Instagram-inspired interaction
// Natural page flow, no oval avatars, clean centered labels, no duplicate bells
// =========================================================================

import React, { useState, useEffect } from 'react';
import { Plus } from 'lucide-react';
import { storyService } from '../../../services/api/storyService';
import { DEMO_STORIES } from '../../../config/demoData';
import { useAuth } from '../../../context/AuthContext';

export const HomeStoriesRow = ({
  onSelectStory,
  onOpenCreateStory,
}) => {
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const [stories, setStories] = useState(DEMO_STORIES);
  const [viewedStoryIds, setViewedStoryIds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('wynkie_viewed_stories') || '[]');
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let mounted = true;
    storyService
      .listStories()
      .then((data) => {
        if (mounted && Array.isArray(data) && data.length > 0) {
          setStories(data);
        }
      })
      .catch((err) => {
        // Fallback gracefully to demo stories
        console.warn('[HomeStoriesRow] Using local stories fallback:', err.message);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const handleStoryClick = (story, index) => {
    // Record view locally and via API
    if (story.id && !viewedStoryIds.includes(story.id)) {
      const updated = [...viewedStoryIds, story.id];
      setViewedStoryIds(updated);
      try {
        localStorage.setItem('wynkie_viewed_stories', JSON.stringify(updated));
      } catch {}
      storyService.recordView(story.id).catch(() => {});
    }
    onSelectStory(index, stories);
  };

  const handleYourStoryClick = () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (onOpenCreateStory) {
      onOpenCreateStory();
    } else {
      onSelectStory(0, stories);
    }
  };

  const currentUserAvatar =
    user?.avatar ||
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80';

  return (
    <section
      className="w-full select-none py-1 border-b border-[var(--border-line)]/40"
      aria-label="Stories Feed"
    >
      <div className="flex items-center gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar py-1 px-1 snap-x">
        {/* 1. "Your Story" Entry */}
        <div className="flex flex-col items-center gap-1.5 shrink-0 snap-start">
          <button
            onClick={handleYourStoryClick}
            className="group relative focus:outline-none"
            aria-label="Add or view your story"
          >
            {/* 1:1 Aspect ratio circular frame */}
            <div className="relative w-16 h-16 sm:w-17 sm:h-17 rounded-full p-[2px] transition-transform group-hover:scale-105 active:scale-95">
              <div className="w-full h-full rounded-full border-2 border-[var(--bg-main)] overflow-hidden bg-[var(--bg-secondary)]">
                <img
                  src={currentUserAvatar}
                  alt="Your Profile"
                  className="w-full h-full object-cover aspect-square"
                  loading="eager"
                />
              </div>
              {/* Plus badge */}
              <span
                className="absolute bottom-0 right-0 w-5 h-5 rounded-full bg-[var(--brand-primary)] text-white border-2 border-[var(--bg-main)] flex items-center justify-center shadow-xs"
                title="Add to story"
              >
                <Plus className="w-3 h-3 stroke-[3]" />
              </span>
            </div>
          </button>
          <span className="text-[11px] font-medium text-[var(--text-muted)] group-hover:text-[var(--text-main)] max-w-[68px] truncate text-center leading-tight">
            Your story
          </span>
        </div>

        {/* 2. Followed Creators & Shops Stories */}
        {stories.map((story, index) => {
          const isViewed = viewedStoryIds.includes(story.id) || !story.hasUnseen;
          const storyName =
            story.name ||
            story.handle ||
            story.authorUser?.fullName ||
            story.authorUser?.displayName ||
            story.authorVendor?.tradeName ||
            'Neighbor';
          const storyAvatar =
            story.avatar ||
            story.authorUser?.avatarUrl ||
            story.authorVendor?.logoUrl ||
            'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100';

          return (
            <div
              key={story.id || `story-${index}`}
              className="flex flex-col items-center gap-1.5 shrink-0 snap-start"
            >
              <button
                onClick={() => handleStoryClick(story, index)}
                className="group focus:outline-none"
                aria-label={`View story from ${storyName}`}
              >
                {/* Outer Ring: Brand Gradient if unread; Muted Border if viewed */}
                <div
                  className={`w-16 h-16 sm:w-17 sm:h-17 rounded-full p-[2.5px] transition-transform group-hover:scale-105 active:scale-95 ${
                    !isViewed
                      ? 'bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D]'
                      : 'bg-[var(--border-line)]'
                  }`}
                >
                  <div className="w-full h-full rounded-full border-2 border-[var(--bg-main)] overflow-hidden bg-[var(--bg-secondary)]">
                    <img
                      src={storyAvatar}
                      alt={storyName}
                      className="w-full h-full object-cover aspect-square"
                      loading="lazy"
                    />
                  </div>
                </div>
              </button>
              <span
                className="text-[11px] font-medium text-[var(--text-main)] max-w-[68px] truncate text-center leading-tight"
                title={storyName}
              >
                {storyName}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default HomeStoriesRow;
