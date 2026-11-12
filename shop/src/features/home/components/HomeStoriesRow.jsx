// =========================================================================
// WYNKIE — Home Stories Row
// Horizontal circular story strip matching Instagram-inspired interaction
// Natural page flow, circular avatars, stories grouped by creator account
// =========================================================================

import React, { useState, useEffect, useMemo } from 'react';
import { Plus } from 'lucide-react';
import { storyService } from '../../../services/api/storyService';
import { useAuth } from '../../../context/AuthContext';
import { groupStoriesByCreator } from '../../stories/StoryViewerModal';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { useSafeQuery } from '../../../lib/queryClient';

export const HomeStoriesRow = ({
  onSelectStory,
  onOpenCreateStory,
}) => {
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const [viewedStoryIds, setViewedStoryIds] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('wynkie_viewed_stories') || '[]');
    } catch {
      return [];
    }
  });

  const { data: stories = [], refetch: refetchStories } = useSafeQuery({
    queryKey: ['stories', user?.id || 'guest'],
    queryFn: async () => {
      const data = await storyService.listStories();
      return Array.isArray(data) ? data : [];
    },
    staleTime: 1000 * 60,
  });

  useEffect(() => {
    const handleUpdated = () => {
      refetchStories();
    };
    window.addEventListener('wynkie:stories-updated', handleUpdated);
    return () => {
      window.removeEventListener('wynkie:stories-updated', handleUpdated);
    };
  }, [refetchStories]);

  // Group individual story records by creator account
  const creatorGroups = useMemo(() => groupStoriesByCreator(stories), [stories]);

  // Show stories from accounts the user follows or returned explicitly as followed/own by API
  const followedCreatorGroups = useMemo(() => {
    let followedMap = {};
    if (user?.id) {
      try {
        followedMap = JSON.parse(localStorage.getItem(`wynkie_followed_creators_${user.id}`) || '{}');
      } catch {}
    }
    let legacyFollowed = {};
    try {
      legacyFollowed = JSON.parse(localStorage.getItem('wynkie_followed_creators') || '{}');
    } catch {}
    const combinedFollowed = { ...legacyFollowed, ...followedMap };

    return creatorGroups.filter((g) => {
      if (g.stories?.some((s) => s.isFollowed || s.isOwn || (user?.id && s.authorUserId === user.id))) {
        return true;
      }
      const handle = g.creatorHandle || g.creatorName?.toLowerCase().replace(/\s+/g, '');
      const id = g.creatorId;
      return (
        combinedFollowed[handle] === 'FOLLOWING' ||
        combinedFollowed[handle] === true ||
        combinedFollowed[id] === 'FOLLOWING' ||
        combinedFollowed[id] === true
      );
    });
  }, [creatorGroups, user]);

  const activeStories = followedCreatorGroups.length > 0 ? followedCreatorGroups : creatorGroups;

  const handleCreatorClick = (creator, index) => {
    const firstUnviewed = creator.stories.find((s) => !viewedStoryIds.includes(s.id)) || creator.stories[0];
    if (firstUnviewed?.id && !viewedStoryIds.includes(firstUnviewed.id)) {
      const updated = [...viewedStoryIds, firstUnviewed.id];
      setViewedStoryIds(updated);
      try {
        localStorage.setItem('wynkie_viewed_stories', JSON.stringify(updated));
      } catch {}
      storyService.recordView(firstUnviewed.id).catch(() => {});
    }

    onSelectStory(index, activeStories);
  };

  const handleYourStoryClick = () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (onOpenCreateStory) {
      onOpenCreateStory();
    } else if (activeStories.length > 0) {
      onSelectStory(0, activeStories);
    }
  };

  const currentUserAvatar = user?.avatar || user?.avatarUrl || null;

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
            <div className="relative w-16 h-16 sm:w-17 sm:h-17 rounded-full p-[2px] transition-transform group-hover:scale-105 active:scale-95">
              <div className="w-full h-full rounded-full border-2 border-[var(--bg-main)] overflow-hidden bg-[var(--bg-secondary)]">
                <SafeImage
                  src={currentUserAvatar}
                  alt={user?.fullName || user?.name || 'Your Profile'}
                  placeholderType="avatar"
                  className="w-full h-full object-cover aspect-square"
                  iconClassName="w-5 h-5"
                  loading="eager"
                />
              </div>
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
        {activeStories.map((creator, index) => {
          const isViewed = creator.stories.every(
            (s) => viewedStoryIds.includes(s.id) || s.hasUnseen === false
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
                <div
                  className={`w-16 h-16 sm:w-17 sm:h-17 rounded-full p-[2.5px] transition-transform group-hover:scale-105 active:scale-95 ${
                    !isViewed
                      ? 'bg-gradient-to-tr from-[#FF6A28] via-[#FFA338] to-[#FFC83D]'
                      : 'bg-[var(--border-line)]'
                  }`}
                >
                  <div className="w-full h-full rounded-full border-2 border-[var(--bg-main)] overflow-hidden bg-[var(--bg-secondary)]">
                    <SafeImage
                      src={creator.creatorAvatar}
                      alt={creator.creatorName}
                      placeholderType="avatar"
                      className="w-full h-full object-cover aspect-square"
                      iconClassName="w-5 h-5"
                      targetWidth={128}
                      loading={index < 5 ? 'eager' : 'lazy'}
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
