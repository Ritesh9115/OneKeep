import React, { useState, useRef, useEffect } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Volume2,
  VolumeX,
  ShoppingBag,
  Sparkles,
  Check,
  X,
  Send,
  Plus,
  ArrowRight,
  Eye,
  Store,
} from 'lucide-react';
import { DEMO_REELS } from '../../config/demoData';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { socialService } from '../../services/api/socialService';
import { ReelQuickViewSheet } from './components/ReelQuickViewSheet';

export const ReelsPage = () => {
  const { addToCart, openCart } = useCart();
  const { isAuthenticated, user, openAuthModal } = useAuth();
  const userId = user?.id || null;
  const [reels, setReels] = useState(DEMO_REELS);
  const [activeReelIndex, setActiveReelIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);

  // Helper to namespace storage per authenticated user to prevent account cross-contamination
  const getStorageKey = (key) => (userId ? `${key}_${userId}` : key);

  // Load persistent social interactions from account-namespaced localStorage
  const [likedReels, setLikedReels] = useState(() => {
    try {
      const key = userId ? `wynkie_liked_reels_${userId}` : 'wynkie_liked_reels';
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const [savedReels, setSavedReels] = useState(() => {
    try {
      const key = userId ? `wynkie_saved_reels_${userId}` : 'wynkie_saved_reels';
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  const [followedCreators, setFollowedCreators] = useState(() => {
    try {
      const key = userId ? `wynkie_followed_creators_${userId}` : 'wynkie_followed_creators';
      const stored = localStorage.getItem(key);
      return stored ? JSON.parse(stored) : {};
    } catch {
      return {};
    }
  });

  // Re-sync local storage state when user logs in, logs out, or switches accounts
  useEffect(() => {
    try {
      const keyLiked = userId ? `wynkie_liked_reels_${userId}` : 'wynkie_liked_reels';
      const keySaved = userId ? `wynkie_saved_reels_${userId}` : 'wynkie_saved_reels';
      const keyFollowed = userId ? `wynkie_followed_creators_${userId}` : 'wynkie_followed_creators';

      const storedLiked = localStorage.getItem(keyLiked);
      setLikedReels(storedLiked ? JSON.parse(storedLiked) : {});

      const storedSaved = localStorage.getItem(keySaved);
      setSavedReels(storedSaved ? JSON.parse(storedSaved) : {});

      const storedFollowed = localStorage.getItem(keyFollowed);
      setFollowedCreators(storedFollowed ? JSON.parse(storedFollowed) : {});
    } catch {
      setLikedReels({});
      setSavedReels({});
      setFollowedCreators({});
    }

    // When authenticated, sync authoritative bookmarks from backend
    if (isAuthenticated && userId) {
      socialService.getBookmarks()
        .then((bookmarks) => {
          if (Array.isArray(bookmarks) && bookmarks.length > 0) {
            const map = {};
            bookmarks.forEach((b) => {
              if (b.postId) map[b.postId] = true;
            });
            setSavedReels((prev) => {
              const updated = { ...prev, ...map };
              try {
                localStorage.setItem(`wynkie_saved_reels_${userId}`, JSON.stringify(updated));
              } catch {}
              return updated;
            });
          }
        })
        .catch(() => {});
    }
  }, [userId, isAuthenticated]);

  const [toastMessage, setToastMessage] = useState('');

  // Comment Drawer State
  const [isCommentOpen, setIsCommentOpen] = useState(false);
  const [commentReelId, setCommentReelId] = useState(null);
  const [commentsMap, setCommentsMap] = useState({
    'reel-1': [
      { id: 'c-1', user: 'Pooja V.', text: 'The paneer tikka looks so juicy! Ordering for dinner right now! 🤤', time: '10m ago' },
      { id: 'c-2', user: 'Chef Amit', text: 'Crisp naan perfection right there! 🔥', time: '25m ago' },
    ],
    'reel-2': [
      { id: 'c-3', user: 'Rahul S.', text: 'Can confirm! Got my screen fixed yesterday in 20 mins!', time: '1h ago' },
    ],
  });
  const [newCommentText, setNewCommentText] = useState('');

  // Selected Product for quick view bottom sheet
  const [quickViewProduct, setQuickViewProduct] = useState(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [expandedBundleReelId, setExpandedBundleReelId] = useState(null);

  const containerRef = useRef(null);
  const videoRefs = useRef([]);

  // Toast auto-clear
  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(''), 2500);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  // Lock body scrolling while Reels page is mounted to prevent outer document scrolling
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  // Isolate wheel and touch events strictly within snap container
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const stopPropagation = (e) => {
      e.stopPropagation();
    };

    container.addEventListener('wheel', stopPropagation, { passive: true });
    container.addEventListener('touchmove', stopPropagation, { passive: true });

    return () => {
      container.removeEventListener('wheel', stopPropagation);
      container.removeEventListener('touchmove', stopPropagation);
    };
  }, []);

  // Handle intersection observer to auto-play active video
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const index = Number(entry.target.getAttribute('data-reel-index'));
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            setActiveReelIndex(index);
            const video = videoRefs.current[index];
            if (video) {
              video.play().catch(() => {});
            }
          } else {
            const video = videoRefs.current[index];
            if (video) {
              video.pause();
            }
          }
        });
      },
      { threshold: [0.6] }
    );

    const items = containerRef.current?.querySelectorAll('.reel-snap-item');
    items?.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [reels]);

  // Independent keyboard navigation (Arrow Up / Down)
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIndex = Math.min(activeReelIndex + 1, reels.length - 1);
        const targetEl = containerRef.current?.querySelector(`[data-reel-index="${nextIndex}"]`);
        targetEl?.scrollIntoView({ behavior: 'smooth' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIndex = Math.max(activeReelIndex - 1, 0);
        const targetEl = containerRef.current?.querySelector(`[data-reel-index="${prevIndex}"]`);
        targetEl?.scrollIntoView({ behavior: 'smooth' });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeReelIndex, reels.length]);

  const handleToggleLike = (reelId) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    setLikedReels((prev) => {
      const isLiked = !prev[reelId];
      const updated = { ...prev, [reelId]: isLiked };
      try {
        localStorage.setItem(getStorageKey('wynkie_liked_reels'), JSON.stringify(updated));
      } catch {}
      return updated;
    });

    socialService.toggleReaction(reelId, 'LIKE').catch(() => {});
  };

  const handleToggleSave = (reelId) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    setSavedReels((prev) => {
      const isSaved = !prev[reelId];
      const updated = { ...prev, [reelId]: isSaved };
      try {
        localStorage.setItem(getStorageKey('wynkie_saved_reels'), JSON.stringify(updated));
      } catch {}
      setToastMessage(isSaved ? 'Reel saved to your bookmarks!' : 'Reel removed from saved');
      return updated;
    });

    socialService.toggleBookmark(reelId).catch(() => {});
  };

  const handleToggleFollow = (creatorHandle) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    setFollowedCreators((prev) => {
      const isFollowing = !prev[creatorHandle];
      const updated = { ...prev, [creatorHandle]: isFollowing };
      try {
        localStorage.setItem(getStorageKey('wynkie_followed_creators'), JSON.stringify(updated));
      } catch {}
      setToastMessage(isFollowing ? `You are now following ${creatorHandle}!` : `Unfollowed ${creatorHandle}`);
      return updated;
    });

    socialService.toggleFollow(creatorHandle).catch(() => {});
  };

  const handleShare = async (reel) => {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: reel.title || 'Check out this Reel on WYNKIE',
          text: reel.caption || 'Watch on WYNKIE',
          url,
        });
        return;
      } catch {}
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(url);
      setToastMessage('Reel link copied to clipboard!');
    }
  };

  const handleAddComment = (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!newCommentText.trim() || !commentReelId) return;

    const commentText = newCommentText.trim();
    const authorName = user?.fullName || 'You';

    setCommentsMap((prev) => ({
      ...prev,
      [commentReelId]: [
        ...(prev[commentReelId] || []),
        { id: `c-${Date.now()}`, user: authorName, text: commentText, time: 'Just now' },
      ],
    }));
    setNewCommentText('');

    socialService.addComment(commentReelId, commentText).catch(() => {});
  };

  // Direct 1-tap cart addition from floating card
  const handleDirectAddToCart = (item, reel) => {
    addToCart({
      id: item.id,
      title: item.title,
      price: item.price,
      vendor: { tradeName: item.vendor || reel.creator, id: item.vendorId || 'vnd_reel' },
      images: [item.image || reel.thumbnail],
    });
    setToastMessage(`Added ${item.title} to cart!`);
  };

  // Open quick view sheet
  const handleOpenQuickView = (item, reel) => {
    setQuickViewProduct({
      ...item,
      vendor: item.vendor || reel.creator,
      image: item.image || reel.thumbnail,
    });
    setIsQuickViewOpen(true);
  };

  return (
    <div className="relative w-full h-[100dvh] bg-[var(--bg-main)] dark:bg-black flex justify-center items-center overflow-hidden select-none">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="absolute top-4 z-50 px-4 py-2 rounded-full bg-neutral-900/95 text-white border border-white/20 text-xs font-semibold backdrop-blur-md shadow-2xl animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

      {/* Ambient Backdrop in Light / Dark mode (Eliminates harsh black bars on wide viewports) */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-20 dark:opacity-25 blur-3xl scale-125 transition-opacity duration-700 hidden sm:block">
        <img
          src={reels[activeReelIndex]?.thumbnail}
          alt="Ambient stage background"
          className="w-full h-full object-cover"
        />
      </div>

      {/* Vertical Snap Scroll Feed: Full 100dvh Container with Native Independent Scrolling */}
      <div
        ref={containerRef}
        className="w-full max-w-[430px] h-[100dvh] overflow-y-scroll snap-y snap-mandatory no-scrollbar bg-black relative z-10 overscroll-y-contain shadow-2xl"
        style={{ scrollSnapType: 'y mandatory', overscrollBehaviorY: 'contain' }}
      >
        {reels.map((reel, index) => {
          const isLiked = Boolean(likedReels[reel.id]);
          const isSaved = Boolean(savedReels[reel.id]);
          const isFollowing = Boolean(followedCreators[reel.creatorHandle]);
          const likeCount = reel.likes + (isLiked ? 1 : 0);
          const commentsList = commentsMap[reel.id] || [];
          const commentCount = reel.comments + commentsList.length;

          // Retrieve tagged product items (array of 1 to 3 items)
          const taggedList = reel.taggedProducts || (reel.shopItem ? [reel.shopItem] : []);

          return (
            <div
              key={reel.id}
              data-reel-index={index}
              className="reel-snap-item relative w-full h-[100dvh] snap-start snap-always shrink-0 flex flex-col justify-between overflow-hidden bg-black select-none"
            >
              {/* Playable Video Stream */}
              <video
                ref={(el) => (videoRefs.current[index] = el)}
                src={reel.videoUrl}
                poster={reel.thumbnail}
                loop
                playsInline
                muted={isMuted}
                className="absolute inset-0 w-full h-full object-cover"
                onClick={() => {
                  const video = videoRefs.current[index];
                  if (video) {
                    if (video.paused) video.play();
                    else video.pause();
                  }
                }}
              />

              {/* Gradient overlays for contrast */}
              <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/85 pointer-events-none" />

              {/* Top Controls: Sound Mute & Badge */}
              <div className="relative z-20 p-4 flex items-center justify-between">
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/50 backdrop-blur-md text-white/95 text-xs font-semibold border border-white/10">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>WYNKIE Reels</span>
                </div>

                <button
                  onClick={() => setIsMuted((m) => !m)}
                  className="p-2 rounded-full bg-black/50 backdrop-blur-md text-white border border-white/10 hover:bg-black/70 transition-colors"
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                >
                  {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
              </div>

              {/* Middle/Bottom Layer: Creator Details & Right Rail */}
              <div className="relative z-20 px-4 pt-2 pb-24 md:pb-8 flex items-end justify-between gap-3">
                {/* Creator Details (Upper area above floating cards) */}
                <div className="space-y-2 flex-1 text-white pr-2">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={reel.creatorAvatar}
                      alt={reel.creator}
                      className="w-10 h-10 rounded-full object-cover border-2 border-[var(--brand-primary)]"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm drop-shadow">{reel.creator}</span>
                        <button
                          onClick={() => handleToggleFollow(reel.creatorHandle)}
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border transition-all ${
                            isFollowing
                              ? 'border-white/40 bg-white/20 text-white'
                              : 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-sm'
                          }`}
                        >
                          {isFollowing ? 'Following' : 'Follow'}
                        </button>
                      </div>
                      <span className="text-[11px] text-white/80">{reel.creatorHandle}</span>
                    </div>
                  </div>

                  {/* Caption */}
                  <p className="text-xs sm:text-sm font-medium leading-relaxed drop-shadow-md line-clamp-2">
                    {reel.title}
                  </p>
                </div>

                {/* Right Side Social Action Rail */}
                <div className="flex flex-col items-center gap-3.5 text-white shrink-0">
                  {/* Like Button */}
                  <button
                    onClick={() => handleToggleLike(reel.id)}
                    className="flex flex-col items-center gap-1 group focus:outline-none"
                    aria-label="Like"
                  >
                    <div
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md transition-all ${
                        isLiked
                          ? 'bg-rose-500 text-white scale-110 shadow-lg shadow-rose-500/30'
                          : 'bg-black/50 border border-white/10 text-white group-hover:bg-black/70'
                      }`}
                    >
                      <Heart className={`w-5 h-5 ${isLiked ? 'fill-white' : ''}`} />
                    </div>
                    <span className="text-[11px] font-semibold">{likeCount}</span>
                  </button>

                  {/* Comment Button */}
                  <button
                    onClick={() => {
                      setCommentReelId(reel.id);
                      setIsCommentOpen(true);
                    }}
                    className="flex flex-col items-center gap-1 group focus:outline-none"
                    aria-label="Comments"
                  >
                    <div className="w-11 h-11 rounded-full bg-black/50 border border-white/10 flex items-center justify-center backdrop-blur-md text-white group-hover:bg-black/70 transition-all">
                      <MessageCircle className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-semibold">{commentCount}</span>
                  </button>

                  {/* Share Button */}
                  <button
                    onClick={() => handleShare(reel)}
                    className="flex flex-col items-center gap-1 group focus:outline-none"
                    aria-label="Share"
                  >
                    <div className="w-11 h-11 rounded-full bg-black/50 border border-white/10 flex items-center justify-center backdrop-blur-md text-white group-hover:bg-black/70 transition-all">
                      <Share2 className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-semibold">Share</span>
                  </button>

                  {/* Save Bookmark Button */}
                  <button
                    onClick={() => handleToggleSave(reel.id)}
                    className="flex flex-col items-center gap-1 group focus:outline-none"
                    aria-label="Bookmark"
                  >
                    <div
                      className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md transition-all ${
                        isSaved
                          ? 'bg-[var(--brand-primary)] text-white scale-110 shadow-lg shadow-orange-500/30'
                          : 'bg-black/50 border border-white/10 text-white group-hover:bg-black/70'
                      }`}
                    >
                      <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-white' : ''}`} />
                    </div>
                    <span className="text-[11px] font-semibold">{isSaved ? 'Saved' : 'Save'}</span>
                  </button>
                </div>
              </div>

              {/* KEY DESIGN DETAIL: LEFT-SIDE EXPANDABLE SQUARE PRODUCT BUNDLE */}
              {taggedList.length > 0 && (
                <div className="absolute bottom-20 md:bottom-6 left-3.5 z-30 pointer-events-auto">
                  {expandedBundleReelId === reel.id ? (
                    /* Expanded spring card stack / popover */
                    <div className="w-72 max-w-[calc(100vw-5rem)] bg-black/90 backdrop-blur-xl border border-[var(--brand-primary)]/40 rounded-2xl p-3 shadow-2xl space-y-2 animate-in zoom-in-95 duration-150">
                      <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                          <ShoppingBag className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          <span>Tagged Products ({taggedList.length})</span>
                        </div>
                        <button
                          onClick={() => setExpandedBundleReelId(null)}
                          className="p-1 rounded-full text-white/60 hover:text-white"
                          aria-label="Collapse bundle"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-2 max-h-48 overflow-y-auto no-scrollbar">
                        {taggedList.map((item) => (
                          <div
                            key={item.id}
                            className="p-2 rounded-xl bg-white/5 border border-white/10 hover:border-[var(--brand-primary)]/50 transition-all flex items-center justify-between gap-2"
                          >
                            <img
                              src={item.image || reel.thumbnail}
                              alt={item.title}
                              className="w-10 h-10 rounded-lg object-cover shrink-0 cursor-pointer"
                              onClick={() => handleOpenQuickView(item, reel)}
                            />
                            <div
                              className="min-w-0 flex-1 cursor-pointer"
                              onClick={() => handleOpenQuickView(item, reel)}
                            >
                              <h5 className="text-xs font-semibold text-white truncate">{item.title}</h5>
                              <span className="text-xs font-bold text-amber-300">₹{item.price}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                onClick={() => handleDirectAddToCart(item, reel)}
                                className="p-1.5 rounded-lg bg-[var(--brand-primary)] text-white hover:opacity-90 active:scale-95 transition-all shadow-sm"
                                title="Add to cart"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleOpenQuickView(item, reel)}
                                className="px-2 py-1 rounded-md text-[10px] font-bold bg-white/15 hover:bg-white/25 text-white transition-colors"
                              >
                                Details
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    /* Collapsed Left-Side Square Bundle */
                    <button
                      onClick={() => setExpandedBundleReelId(reel.id)}
                      className="group flex items-center gap-2.5 p-1.5 pr-3 rounded-2xl bg-black/75 backdrop-blur-md border border-white/20 hover:border-[var(--brand-primary)] text-white transition-all active:scale-95 shadow-xl"
                      aria-label="View tagged products"
                    >
                      {/* Overlapping square thumbnails */}
                      <div className="relative flex items-center h-8">
                        {taggedList.slice(0, 3).map((item, idx) => (
                          <img
                            key={item.id || idx}
                            src={item.image || reel.thumbnail}
                            alt={item.title}
                            className="w-8 h-8 rounded-lg object-cover border-2 border-black/80 shadow-md transition-transform group-hover:scale-105"
                            style={{
                              marginLeft: idx > 0 ? '-12px' : '0',
                              zIndex: 3 - idx,
                            }}
                          />
                        ))}
                      </div>

                      <div className="text-left">
                        <span className="text-[10px] font-extrabold text-[var(--brand-primary)] uppercase tracking-wider block leading-none">
                          {taggedList.length === 1 ? '1 Product' : `${taggedList.length} Products`}
                        </span>
                        <span className="text-[11px] font-bold text-white flex items-center gap-0.5 leading-tight">
                          <span>View</span>
                          <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                        </span>
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Quick View Bottom Sheet */}
      <ReelQuickViewSheet
        product={quickViewProduct}
        isOpen={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onAddToCart={(p) => {
          addToCart(p);
          setToastMessage(`Added ${p.title} to cart!`);
        }}
      />

      {/* Comments Drawer / Modal */}
      {isCommentOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in"
          onClick={() => setIsCommentOpen(false)}
        >
          <div
            className="w-full max-w-md bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col max-h-[75vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
              <h3 className="font-display font-bold text-sm text-[var(--text-main)]">
                Comments ({commentsMap[commentReelId]?.length || 0})
              </h3>
              <button
                onClick={() => setIsCommentOpen(false)}
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto py-3 space-y-3 min-h-[160px]">
              {commentsMap[commentReelId]?.map((c) => (
                <div key={c.id} className="text-xs space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[var(--text-main)]">{c.user}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">{c.time}</span>
                  </div>
                  <p className="text-[var(--text-muted)] leading-relaxed">{c.text}</p>
                </div>
              ))}
            </div>

            {/* Input */}
            <form onSubmit={handleAddComment} className="pt-3 border-t border-[var(--border-line)] flex gap-2">
              <input
                type="text"
                placeholder={isAuthenticated ? 'Add a comment...' : 'Sign in to comment...'}
                value={newCommentText}
                onChange={(e) => setNewCommentText(e.target.value)}
                disabled={!isAuthenticated}
                className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
              <button
                type="submit"
                disabled={!isAuthenticated || !newCommentText.trim()}
                className="p-2 rounded-xl bg-[var(--brand-primary)] text-white disabled:opacity-40 transition-opacity"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReelsPage;
