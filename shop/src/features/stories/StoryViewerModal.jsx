import React, { useState, useEffect, useRef, useCallback } from 'react';
import { X, Volume2, VolumeX, Store, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { storyService } from '../../services/api/storyService';
import { DEMO_STORIES } from '../../config/demoData';

export const StoryViewerModal = ({
  isOpen,
  initialStoryIndex = 0,
  stories: incomingStories = null,
  onClose,
  onSelectVendor,
}) => {
  const [currentIndex, setCurrentIndex] = useState(initialStoryIndex);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(true);

  const stories = (incomingStories && incomingStories.length > 0) ? incomingStories : DEMO_STORIES;
  const currentStory = stories[currentIndex] || stories[0];
  const timerRef = useRef(null);

  // Synchronize initial index when modal opens and record view
  useEffect(() => {
    if (isOpen) {
      setCurrentIndex(initialStoryIndex >= 0 && initialStoryIndex < stories.length ? initialStoryIndex : 0);
      setProgress(0);
      setIsPaused(false);
    }
  }, [isOpen, initialStoryIndex, stories.length]);

  useEffect(() => {
    if (isOpen && currentStory?.id) {
      storyService.recordView(currentStory.id).catch(() => {});
    }
  }, [isOpen, currentStory?.id]);

  const handleNext = useCallback(() => {
    if (currentIndex < stories.length - 1) {
      setCurrentIndex((prev) => prev + 1);
      setProgress(0);
    } else {
      onClose();
    }
  }, [currentIndex, stories.length, onClose]);

  const handlePrev = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex((prev) => prev - 1);
      setProgress(0);
    } else {
      setProgress(0);
    }
  }, [currentIndex]);

  // Story progression timer (5 seconds)
  useEffect(() => {
    if (!isOpen || isPaused) return;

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
  }, [isOpen, isPaused, handleNext]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') handleNext();
      if (e.key === 'ArrowLeft') handlePrev();
      if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, handleNext, handlePrev]);

  if (!isOpen || !currentStory) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={`Story by ${currentStory.name}`}
    >
      {/* Click outside to close on desktop */}
      <div className="absolute inset-0" onClick={onClose} />

      {/* Story Card Container */}
      <div
        className="relative w-full h-full sm:h-[90vh] sm:max-w-md sm:rounded-3xl overflow-hidden bg-neutral-900 shadow-2xl z-10 flex flex-col justify-between"
        onMouseDown={() => setIsPaused(true)}
        onMouseUp={() => setIsPaused(false)}
        onTouchStart={() => setIsPaused(true)}
        onTouchEnd={() => setIsPaused(false)}
      >
        {/* Story Background Image */}
        <img
          src={currentStory.mediaUrl || currentStory.avatar}
          alt={currentStory.name}
          className="absolute inset-0 w-full h-full object-cover select-none"
        />

        {/* Dark Vignette Gradients */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/80 pointer-events-none" />

        {/* Top Header: Progress Bars & Info */}
        <div className="relative z-20 p-4 space-y-3">
          {/* Segment Progress Bars */}
          <div className="flex gap-1.5 items-center">
            {stories.map((s, idx) => (
              <div
                key={s.id}
                className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden"
              >
                <div
                  className="h-full bg-white transition-all duration-75"
                  style={{
                    width:
                      idx < currentIndex
                        ? '100%'
                        : idx === currentIndex
                        ? `${progress}%`
                        : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          {/* Creator Profile & Controls */}
          <div className="flex items-center justify-between text-white">
            <div className="flex items-center gap-2.5">
              <img
                src={currentStory.avatar}
                alt={currentStory.name}
                className="w-9 h-9 rounded-full object-cover border-2 border-[var(--brand-primary)]"
              />
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-sm">{currentStory.name}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/20 font-medium">
                    {currentStory.category}
                  </span>
                </div>
                <span className="text-[11px] text-white/70">{currentStory.timeAgo}</span>
              </div>
            </div>

            <div className="flex items-center gap-1">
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
          <p className="text-sm font-medium leading-relaxed drop-shadow-md">
            {currentStory.caption}
          </p>

          {currentStory.shopId && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose();
                onSelectVendor?.(currentStory.shopId, currentStory.shopName);
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-white/20 hover:bg-white/30 backdrop-blur-md border border-white/30 flex items-center justify-center gap-2 text-xs font-semibold transition-all active:scale-98"
            >
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Visit {currentStory.shopName || 'Shop Storefront'}</span>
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
        disabled={currentIndex === 0}
        className="hidden md:flex absolute left-8 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center backdrop-blur-md disabled:opacity-30 disabled:cursor-not-allowed transition-all"
        aria-label="Previous"
      >
        <ChevronLeft className="w-6 h-6" />
      </button>

      <button
        onClick={(e) => {
          e.stopPropagation();
          handleNext();
        }}
        disabled={currentIndex === stories.length - 1}
        className="hidden md:flex absolute right-8 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center backdrop-blur-md disabled:opacity-30 disabled:cursor-not-allowed transition-all"
        aria-label="Next"
      >
        <ChevronRight className="w-6 h-6" />
      </button>
    </div>
  );
};

export default StoryViewerModal;

