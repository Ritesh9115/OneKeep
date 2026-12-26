import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { X, Volume2, VolumeX, Store, ChevronLeft, ChevronRight, Pause, Play, Trash2 } from 'lucide-react';
import { storyService } from '../../services/api/storyService';
import { useAuth } from '../../context/AuthContext';
import { useProfileModal } from '../../context/ProfileModalContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../components/ui/OverlayPortal';
import { SafeImage } from '../../components/ui/ProductPlaceholder';
import { groupStoriesByCreator } from './storyGrouping';

export { groupStoriesByCreator };

export const StoryViewerModal = ({
  isOpen,
  initialCreatorIndex = 0,
  initialStoryIndex = 0,
  creatorGroups: incomingGroups = null,
  stories: incomingStories = null,
  onClose,
  onSelectVendor,
}) => {
  // Normalize into creator groups
  const groups = useMemo(() => {
    if (incomingGroups && incomingGroups.length > 0) {
      return incomingGroups;
    }
    const raw = Array.isArray(incomingStories) ? incomingStories : [];
    return groupStoriesByCreator(raw);
  }, [incomingGroups, incomingStories]);

  const [creatorIndex, setCreatorIndex] = useState(initialCreatorIndex);
  const [storyIndexInCreator, setStoryIndexInCreator] = useState(initialStoryIndex);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const timerRef = useRef(null);
  const { openProfile } = useProfileModal();
  const { user } = useAuth();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const activeGroup = groups[creatorIndex] || groups[0];
  const activeStories = activeGroup?.stories || [];
  const currentStory = activeStories[storyIndexInCreator] || activeStories[0];

  const { zIndex } = useBodyScrollLock(Boolean(isOpen && currentStory), onClose);

  // Synchronize initial indices when modal opens
  useEffect(() => {
    if (isOpen) {
      const validCIndex = initialCreatorIndex >= 0 && initialCreatorIndex < groups.length ? initialCreatorIndex : 0;
      setCreatorIndex(validCIndex);
      const groupStories = groups[validCIndex]?.stories || [];
      const validSIndex = initialStoryIndex >= 0 && initialStoryIndex < groupStories.length ? initialStoryIndex : 0;
      setStoryIndexInCreator(validSIndex);
      setProgress(0);
      setIsPaused(false);
    }
  }, [isOpen, initialCreatorIndex, initialStoryIndex, groups]);

  const isMine = Boolean(user?.id && currentStory?.authorUserId === user.id);

  useEffect(() => {
    setConfirmDelete(false);
    setDeleteError('');
  }, [currentStory?.id]);

  const handleDelete = async () => {
    setIsDeleting(true);
    setDeleteError('');
    try {
      await storyService.deleteStory(currentStory.id);
      window.dispatchEvent(new CustomEvent('wynkie:stories-updated'));
      onClose();
    } catch (err) {
      setDeleteError(err?.message || 'Could not delete this story. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Record view on current active story
  useEffect(() => {
    if (isOpen && currentStory?.id) {
      storyService.recordView(currentStory.id).catch(() => {});
    }
  }, [isOpen, currentStory?.id]);

  const handleNext = useCallback(() => {
    if (storyIndexInCreator < activeStories.length - 1) {
      // Advance to next story within this creator
      setStoryIndexInCreator((prev) => prev + 1);
      setProgress(0);
    } else if (creatorIndex < groups.length - 1) {
      // Advance to next creator's first story
      setCreatorIndex((prev) => prev + 1);
      setStoryIndexInCreator(0);
      setProgress(0);
    } else {
      // All creators completed
      onClose();
    }
  }, [storyIndexInCreator, activeStories.length, creatorIndex, groups.length, onClose]);

  const handlePrev = useCallback(() => {
    if (storyIndexInCreator > 0) {
      // Previous story within this creator
      setStoryIndexInCreator((prev) => prev - 1);
      setProgress(0);
    } else if (creatorIndex > 0) {
      // Previous creator's last story
      const prevC = creatorIndex - 1;
      setCreatorIndex(prevC);
      const prevStories = groups[prevC]?.stories || [];
      setStoryIndexInCreator(Math.max(0, prevStories.length - 1));
      setProgress(0);
    } else {
      setProgress(0);
    }
  }, [storyIndexInCreator, creatorIndex, groups]);

  // Story progression timer (5 seconds)
  useEffect(() => {
    if (!isOpen || isPaused || confirmDelete || !currentStory) return;

    const interval = 50; // update every 50ms
    const step = (100 / (5000 / interval)); // total 5000ms

    timerRef.current = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 100) {
          handleNext();
          return 0;
        }
        return prev + step;
      });
    }, interval);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isOpen, isPaused, confirmDelete, currentStory, handleNext]);

  // Keyboard navigation (Escape is handled LIFO by useBodyScrollLock)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'ArrowRight') handleNext();
      if (e.key === 'ArrowLeft') handlePrev();
      if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleNext, handlePrev]);

  if (!isOpen || !currentStory || !activeGroup) return null;

  const isVideo = currentStory.mediaType === 'VIDEO' || currentStory.mediaUrl?.includes('.mp4');

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 flex items-center justify-center bg-black/95 backdrop-blur-md animate-in fade-in duration-200 select-none overflow-hidden"
        style={{ zIndex }}
        data-lenis-prevent
        role="dialog"
        aria-modal="true"
        aria-label={`Story by ${activeGroup.creatorName}`}
      >
        {/* Click outside to close on desktop */}
        <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />

        {/* Story Card Container */}
        <div
          className="relative w-full h-full sm:h-[90dvh] sm:max-w-md sm:rounded-3xl overflow-hidden overscroll-contain bg-neutral-900 shadow-2xl z-10 flex flex-col justify-between"
        onMouseDown={() => setIsPaused(true)}
        onMouseUp={() => setIsPaused(false)}
        onTouchStart={() => setIsPaused(true)}
        onTouchEnd={() => setIsPaused(false)}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Story Background (Image or Video) */}
        {isVideo ? (
          <video
            src={currentStory.mediaUrl}
            autoPlay
            loop
            muted={isMuted}
            playsInline
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <SafeImage
            src={currentStory.mediaUrl || currentStory.thumbnailUrl || null}
            alt={activeGroup.creatorName}
            placeholderType="reel"
            className="absolute inset-0 w-full h-full object-cover"
            iconClassName="w-12 h-12"
          />
        )}

        {/* Dark Vignette Gradients for Text Contrast */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-transparent to-black/85 pointer-events-none" />

        {/* Top Header: Segments Progress Bar (ONLY for THIS creator) & Profile */}
        <div className="relative z-20 p-4 space-y-3">
          {/* Segment Progress Bars: One per story of THIS creator */}
          <div className="flex gap-1.5 items-center">
            {activeStories.map((s, idx) => (
              <div
                key={s.id || `seg-${idx}`}
                className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden"
              >
                <div
                  className="h-full bg-white transition-all duration-75"
                  style={{
                    width:
                      idx < storyIndexInCreator
                        ? '100%'
                        : idx === storyIndexInCreator
                        ? `${progress}%`
                        : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          {/* Creator Profile & Controls */}
          <div className="flex items-center justify-between text-white">
            <div
              className="flex items-center gap-2.5 min-w-0 cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                onClose?.();
                const isVendor = Boolean(
                  currentStory?.authorVendorId ||
                  currentStory?.vendorId ||
                  activeGroup?.stories?.some((s) => s.authorVendorId || s.vendorId)
                );
                openProfile(activeGroup.creatorId || activeGroup.creatorName, isVendor ? 'VENDOR' : 'USER');
              }}
            >
              <div className="w-9 h-9 rounded-full overflow-hidden border-2 border-[var(--brand-primary)] shrink-0 hover:scale-105 transition-transform">
                <SafeImage
                  src={activeGroup.creatorAvatar}
                  alt={activeGroup.creatorName}
                  placeholderType="avatar"
                  className="w-full h-full object-cover"
                  iconClassName="w-4 h-4"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 truncate">
                  <span className="font-semibold text-sm truncate hover:underline">{activeGroup.creatorName}</span>
                  {activeStories.length > 1 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/20 font-bold shrink-0">
                      {storyIndexInCreator + 1}/{activeStories.length}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-white/70 block">
                  {currentStory.timeAgo || 'Active story'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsPaused((p) => !p);
                }}
                className="p-2 text-white/80 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                aria-label={isPaused ? 'Resume Story' : 'Pause Story'}
              >
                {isPaused ? <Play className="w-4 h-4 fill-white" /> : <Pause className="w-4 h-4" />}
              </button>
              {isVideo && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMuted((m) => !m);
                  }}
                  className="p-2 text-white/80 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              )}
              {isMine && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDelete(true);
                  }}
                  className="p-2 text-white/80 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                  aria-label="Delete story"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className="p-2 text-white/80 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                aria-label="Close Story"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Left & Right Tap Navigation Zones */}
        <div className="absolute inset-0 top-20 bottom-24 flex z-10 pointer-events-auto">
          <div
            className="w-1/3 h-full cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              handlePrev();
            }}
            aria-label="Previous Story"
          />
          <div
            className="w-2/3 h-full cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              handleNext();
            }}
            aria-label="Next Story"
          />
        </div>

        {/* Bottom Caption & Tagged Shop CTA */}
        <div className="relative z-20 p-5 space-y-3 text-white">
          {confirmDelete && (
            <div role="alertdialog" aria-label="Delete this story?" className="rounded-2xl bg-black/80 border border-white/20 p-4 space-y-3">
              <p className="text-sm font-semibold">Delete this story? People will not be able to see it.</p>
              {deleteError && <p className="text-xs text-rose-300">{deleteError}</p>}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleDelete}
                  className="flex-1 min-h-[44px] rounded-xl bg-rose-600 text-sm font-bold disabled:opacity-60"
                >
                  {isDeleting ? 'Deleting…' : 'Delete'}
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setConfirmDelete(false)}
                  className="flex-1 min-h-[44px] rounded-xl bg-white/20 text-sm font-bold"
                >
                  Keep it
                </button>
              </div>
            </div>
          )}
          {currentStory.caption && (
            <p className="text-sm font-medium leading-relaxed drop-shadow-md">
              {currentStory.caption}
            </p>
          )}

          {currentStory.shopId && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
                onSelectVendor?.(currentStory.shopId, currentStory.shopName || activeGroup.creatorName);
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-md border border-white/30 flex items-center justify-center gap-2 text-xs font-semibold transition-all active:scale-98"
            >
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Visit Storefront</span>
            </button>
          )}
        </div>
      </div>

      {/* Desktop Prev / Next Chevrons */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          handlePrev();
        }}
        disabled={creatorIndex === 0 && storyIndexInCreator === 0}
        className="hidden md:flex absolute left-8 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center backdrop-blur-md disabled:opacity-20 disabled:cursor-not-allowed transition-all"
        aria-label="Previous Story"
      >
        <ChevronLeft className="w-6 h-6" />
      </button>

      <button
        onClick={(e) => {
          e.stopPropagation();
          handleNext();
        }}
        disabled={creatorIndex === groups.length - 1 && storyIndexInCreator === activeStories.length - 1}
        className="hidden md:flex absolute right-8 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center backdrop-blur-md disabled:opacity-20 disabled:cursor-not-allowed transition-all"
        aria-label="Next Story"
      >
        <ChevronRight className="w-6 h-6" />
      </button>
      </div>
    </OverlayPortal>
  );
};

export default StoryViewerModal;
