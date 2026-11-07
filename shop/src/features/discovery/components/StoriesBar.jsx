import React, { useState, useEffect } from 'react';
import { X, Play, Clock } from 'lucide-react';
import { storyService } from '../../../services/api/storyService';
import { DEMO_STORIES } from '../../../config/demoData';

export const StoriesBar = () => {
  const [stories, setStories] = useState(DEMO_STORIES);
  const [activeStory, setActiveStory] = useState(null);

  useEffect(() => {
    let mounted = true;
    storyService
      .listStories()
      .then((data) => {
        if (mounted && data && data.length > 0) {
          setStories(data);
        }
      })
      .catch((err) => {
        console.warn('[StoriesBar] Unable to fetch stories from backend:', err.message);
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

  return (
    <div className="w-full">
      {/* Horizontal Scroll Bar */}
      <div className="flex items-center gap-4 overflow-x-auto py-2 no-scrollbar">
        {stories.map((story) => (
          <button
            key={story.id}
            onClick={() => handleOpenStory(story)}
            className="flex flex-col items-center gap-1.5 focus:outline-none shrink-0 group"
            aria-label={`View story from ${story.name}`}
          >
            <div
              className={`w-16 h-16 rounded-full p-[2.5px] transition-transform group-hover:scale-105 active:scale-95 ${
                story.hasUnseen
                  ? 'bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D]'
                  : 'bg-[var(--border-line)]'
              }`}
            >
              <div className="w-full h-full rounded-full border-2 border-[var(--bg-card)] overflow-hidden bg-[var(--bg-secondary)]">
                <img
                  src={story.avatar}
                  alt={story.name}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              </div>
            </div>
            <span className="text-[11px] font-medium text-[var(--text-main)] max-w-[68px] truncate">
              {story.name}
            </span>
          </button>
        ))}
      </div>

      {/* Story Modal Popup */}
      {activeStory && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setActiveStory(null)}
        >
          <div
            className="relative w-full max-w-sm bg-[var(--bg-card)] rounded-3xl overflow-hidden shadow-2xl border border-[var(--border-line)] flex flex-col"
            onClick={(e) => e.stopPropagation()}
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
                <img
                  src={activeStory.avatar}
                  alt={activeStory.name}
                  className="w-9 h-9 rounded-full object-cover ring-2 ring-[var(--brand-primary)]"
                />
                <div>
                  <h4 className="font-semibold text-xs text-[var(--text-main)] leading-tight">
                    {activeStory.name}
                  </h4>
                  <span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
                    <Clock className="w-2.5 h-2.5" />
                    {activeStory.timeAgo} · {activeStory.category}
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
              <img
                src={activeStory.avatar}
                alt={activeStory.name}
                className="absolute inset-0 w-full h-full object-cover opacity-60 blur-xs"
              />
              <div className="relative z-10 text-center space-y-4">
                <div className="w-16 h-16 rounded-full bg-white/20 backdrop-blur-md mx-auto flex items-center justify-center text-white">
                  <Play className="w-7 h-7 fill-white translate-x-0.5" />
                </div>
                <p className="text-white font-medium text-sm sm:text-base leading-relaxed px-4 drop-shadow">
                  "{activeStory.caption}"
                </p>
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="p-4 bg-[var(--bg-card)] flex items-center justify-between gap-3">
              <input
                type="text"
                placeholder="Reply to story..."
                className="flex-1 bg-[var(--bg-secondary)] text-xs rounded-full px-4 py-2 border border-[var(--border-line)] focus:outline-none focus:border-[var(--brand-primary)] text-[var(--text-main)]"
              />
              <button
                onClick={() => setActiveStory(null)}
                className="px-4 py-2 rounded-full bg-[var(--brand-primary)] text-white text-xs font-semibold hover:opacity-90"
              >
                Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

