// =========================================================================
// WYNKIE — Home Stories Row
// Horizontal circular story strip matching Instagram-inspired interaction
// Natural page flow, circular avatars, stories grouped by creator account
// =========================================================================

import React, { useState, useEffect, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { storyService } from '../../../services/api/storyService';
import { DEMO_STORIES } from '../../../config/demoData';
import { useAuth } from '../../../context/AuthContext';
import { groupStoriesByCreator } from '../../stories/StoryViewerModal';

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

  // Group individual story records by creator account
  const creatorGroups = useMemo(() => groupStoriesByCreator(stories), [stories]);

  // Phase 5 Requirement: When user is authenticated, only show stories from accounts they follow.
  // If following nobody or no followed accounts have stories, display empty state prompting discovery.
  const followedCreatorGroups = useMemo(() => {
    // If user has local followed creators map or backend followed state
    let followedMap = {};
    if (user?.id) {
      try {
        followedMap = JSON.parse(localStorage.getItem(`wynkie_followed_creators_${user.id}`) || '{}');
      } catch {}
    }
    const legacyFollowed = JSON.parse(localStorage.getItem('wynkie_followed_creators') || '{}');
    const combinedFollowed = { ...legacyFollowed, ...followedMap };

    const followedKeys = Object.keys(combinedFollowed).filter((k) => combinedFollowed[k] === 'FOLLOWING' || combinedFollowed[k] === true);

    if (followedKeys.length === 0) {
      return [];
    }

    return creatorGroups.filter((g) => {
      const handle = g.creatorHandle || g.creatorName?.toLowerCase().replace(/\s+/g, '');
      const id = g.creatorId;
      return combinedFollowed[handle] === 'FOLLOWING' || combinedFollowed[handle] === true || combinedFollowed[id] === 'FOLLOWING' || combinedFollowed[id] === true;
    });
  }, [creatorGroups, user]);

  const activeStories = followedCreatorGroups.length > 0 ? followedCreatorGroups : [];

  const handleCreatorClick = (creator, index) => {
    // Record view locally and via API for the active story
    const firstUnviewed = creator.stories.find((s) => !viewedStoryIds.includes(s.id)) || creator.stories[0];
    if (firstUnviewed?.id && !viewedStoryIds.includes(firstUnviewed.id)) {
      const updated = [...viewedStoryIds, firstUnviewed.id];
      setViewedStoryIds(updated);
      try {
        localStorage.setItem('wynkie_viewed_stories', JSON.stringify(updated));
      } catch {}
      storyService.recordView(firstUnviewed.id).catch(() => {});
    }

    onSelectStory(index, creatorGroups);
  };

  const handleYourStoryClick = () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (onOpenCreateStory) {
      onOpenCreateStory();
    } else {
      onSelectStory(0, creatorGroups);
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

        {/* 2. Followed Creators & Shops Stories (Grouped by Account) */}
        {activeStories.map((creator, index) => {
          // A creator is viewed if ALL their stories are viewed
          const isViewed = creator.stories.every(
            (s) => viewedStoryIds.includes(s.id) || !s.hasUnseen
          );

          return (
            <div
              key={creator.creatorId || `creator-${index}`}
              className="flex flex-col items-center gap-1.5 shrink-0 snap-start"
            >
              <button
                onClick={() => handleCreatorClick(creator, index)}
                className="group focus:outline-none"
                aria-label={`View story from ${creator.creatorName}`}
              >
                {/* Outer Ring: Brand Gradient if unread; Muted Border if all viewed */}
                <div
                  className={`w-16 h-16 sm:w-17 sm:h-17 rounded-full p-[2.5px] transition-transform group-hover:scale-105 active:scale-95 ${
                    !isViewed
                      ? 'bg-gradient-to-tr from-[#FF6A28] via-[#FFA338] to-[#FFC83D]'
                      : 'bg-[var(--border-line)]'
                  }`}
                >
                  <div className="w-full h-full rounded-full border-2 border-[var(--bg-main)] overflow-hidden bg-[var(--bg-secondary)]">
                    <img
                      src={creator.creatorAvatar}
                      alt={creator.creatorName}
                      className="w-full h-full object-cover aspect-square"
                      loading="lazy"
                    />
                  </div>
                </div>
              </button>
              <span
                className="text-[11px] font-medium text-[var(--text-main)] max-w-[68px] truncate text-center leading-tight"
                title={creator.creatorName}
              >
                {creator.creatorName}
              </span>
            </div>
          );
        })}

        {/* Empty state when following nobody or followed accounts have no stories */}
        {activeStories.length === 0 && (
          <div className="flex items-center gap-2 px-3 py-2 text-xs text-[var(--text-muted)] italic">
            <span>Stories from creators and shops you follow will appear here.</span>
          </div>
        )}
      </div>
    </section>
  );
};

export default HomeStoriesRow;
