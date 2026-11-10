// =========================================================================
// WYNKIE — Home Stories Row with Right-Aligned Notifications Entry
// Horizontal circular story strip following Instagram mobile-first interaction
// =========================================================================

import React, { useState, useEffect } from 'react';
import { Plus, Bell, Sparkles } from 'lucide-react';
import { storyService } from '../../../services/api/storyService';
import { DEMO_STORIES } from '../../../config/demoData';
import { useAuth } from '../../../context/AuthContext';

export const HomeStoriesRow = ({
  onSelectStory,
  onOpenNotifications,
  unreadNotificationsCount = 2,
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
    // If user has existing story, view it; otherwise show quick create feedback
    if (stories.length > 0) {
      onSelectStory(0, stories);
    }
  };

  const currentUserAvatar =
    user?.avatar ||
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

  return (
    <section
      className="w-full flex items-center justify-between gap-3 py-2 select-none"
      aria-label="Stories & Notifications"
    >
      {/* Scrollable Horizontal Stories Strip */}
      <div className="flex-1 flex items-center gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar py-1 pl-0.5">
        {/* 1. "Your Story" Entry */}
        <button
          onClick={handleYourStoryClick}
          className="flex flex-col items-center gap-1.5 focus:outline-none shrink-0 group"
          aria-label="Add or view your story"
        >
          <div className="relative w-16 h-16 sm:w-17 sm:h-17 rounded-full p-[2px] transition-transform group-hover:scale-105 active:scale-95">
            <div className="w-full h-full rounded-full border-2 border-[var(--bg-main)] overflow-hidden bg-[var(--bg-secondary)]">
              <img
                src={currentUserAvatar}
                alt="Your Profile"
                className="w-full h-full object-cover"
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
          <span className="text-[11px] font-medium text-[var(--text-muted)] group-hover:text-[var(--text-main)] max-w-[68px] truncate">
            Your story
          </span>
        </button>

        {/* 2. Followed Creators & Shops Stories */}
        {stories.map((story, index) => {
          const isViewed = viewedStoryIds.includes(story.id) || !story.hasUnseen;
          const storyName =
            story.name ||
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
            <button
              key={story.id || `story-${index}`}
              onClick={() => handleStoryClick(story, index)}
              className="flex flex-col items-center gap-1.5 focus:outline-none shrink-0 group"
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
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </div>
              </div>
              <span className="text-[11px] font-medium text-[var(--text-main)] max-w-[68px] truncate leading-tight">
                {storyName}
              </span>
            </button>
          );
        })}
      </div>

      {/* 3. Notification Entry on Far Right Side of Stories Row */}
      <div className="shrink-0 pl-1 pr-0.5">
        <button
          onClick={onOpenNotifications}
          className="relative p-2.5 sm:p-3 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 hover:bg-[var(--bg-secondary)] transition-all shadow-xs active:scale-95 group"
          aria-label="Notifications"
          title="Open Notifications"
        >
          <Bell className="w-5 h-5 text-[var(--text-main)] transition-transform group-hover:scale-110" />

          {/* Unread Indicator Badge */}
          {unreadNotificationsCount > 0 && (
            <span className="absolute top-1.5 right-1.5 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--brand-primary)] opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[var(--brand-primary)] ring-2 ring-[var(--bg-card)]" />
            </span>
          )}
        </button>
      </div>
    </section>
  );
};

export default HomeStoriesRow;
