import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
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
  Clock,
  Loader2,
  Play,
  Pause,
  Pin,
  PinOff,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { DEMO_REELS } from '../../config/demoData';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useProfileModal } from '../../context/ProfileModalContext';
import { socialService } from '../../services/api/socialService';
import { ProductDetailModal } from '../discovery/components/ProductDetailModal';
import { ReelQuickViewSheet } from './components/ReelQuickViewSheet';

export const ReelsPage = () => {
  const navigate = useNavigate();
  const { cart, openCart, addToCart } = useCart();
  const { openProfile } = useProfileModal();
  const { isAuthenticated, user, openAuthModal } = useAuth();
  const userId = user?.id || null;
  const [reels, setReels] = useState(DEMO_REELS);
  const [activeReelIndex, setActiveReelIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [showSoundIndicator, setShowSoundIndicator] = useState(false);
  const soundTimerRef = useRef(null);
  const [isAddingMap, setIsAddingMap] = useState({});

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

  // Wynk Playback & Pause Interaction Refinements (Phase 5.1)
  const [isPausedMap, setIsPausedMap] = useState({});
  const [isHoldingToPause, setIsHoldingToPause] = useState(false);
  const [showPauseIndicator, setShowPauseIndicator] = useState(false);
  const holdTimeoutRef = useRef(null);

  // Description expansion state per reel
  const [expandedDescReelId, setExpandedDescReelId] = useState(null);

  // Comment Drawer State with real like and pin persistence
  const [isCommentOpen, setIsCommentOpen] = useState(false);
  const [commentReelId, setCommentReelId] = useState(null);
  const [commentsMap, setCommentsMap] = useState({
    'reel-1': [
      { id: 'c-1', userId: 'usr-amit', user: 'Chef Amit', text: 'Crisp naan perfection right there! 🔥', time: '25m ago', likeCount: 14, isLiked: false, isPinned: true },
      { id: 'c-2', userId: 'usr-pooja', user: 'Pooja V.', text: 'The paneer tikka looks so juicy! Ordering for dinner right now! 🤤', time: '10m ago', likeCount: 5, isLiked: false, isPinned: false },
    ],
    'reel-2': [
      { id: 'c-3', userId: 'usr-rahul', user: 'Rahul S.', text: 'Can confirm! Got my screen fixed yesterday in 20 mins!', time: '1h ago', likeCount: 8, isLiked: false, isPinned: false },
    ],
  });
  const [newCommentText, setNewCommentText] = useState('');
  const [isLoadingComments, setIsLoadingComments] = useState(false);

  // Fetch comments from backend when drawer opens
  useEffect(() => {
    if (isCommentOpen && commentReelId) {
      setIsLoadingComments(true);
      socialService
        .getComments(commentReelId)
        .then((items) => {
          if (Array.isArray(items) && items.length > 0) {
            setCommentsMap((prev) => ({
              ...prev,
              [commentReelId]: items.map((it) => ({
                id: it.id,
                userId: it.userId || it.authorUserId,
                user: it.user?.displayName || it.user?.fullName || 'User',
                avatar: it.user?.avatarUrl,
                text: it.commentText || it.text,
                time: 'Recently',
                likeCount: it.likeCount || 0,
                isLiked: Boolean(it.isLiked),
                isPinned: Boolean(it.isPinned),
              })),
            }));
          }
        })
        .catch(() => {})
        .finally(() => {
          setIsLoadingComments(false);
        });
    }
  }, [isCommentOpen, commentReelId]);

  // Selected Product for authentic Product Detail Modal (Phase 6)
  const [selectedProductForModal, setSelectedProductForModal] = useState(null);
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

  // Handle intersection observer to auto-play active video and reset transient states per reel
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const index = Number(entry.target.getAttribute('data-reel-index'));
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            setActiveReelIndex(index);
            // Reset transient states on scroll to new reel
            setExpandedDescReelId(null);
            setExpandedBundleReelId(null);
            setIsHoldingToPause(false);

            const video = videoRefs.current[index];
            const currentReel = reels[index];
            const isManuallyPaused = Boolean(isPausedMap[currentReel?.id]);
            if (video && !isManuallyPaused) {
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

  // Independent keyboard navigation (Arrow Up / Down) and Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setExpandedBundleReelId(null);
      } else if (e.key === 'ArrowDown') {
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

  // Follow action using real backend API with optimistic rollback
  const handleToggleFollow = (creatorKey) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    const prevStatus = followedCreators[creatorKey] || 'NOT_FOLLOWING';
    const optimisticStatus = prevStatus === 'NOT_FOLLOWING' ? 'FOLLOWING' : 'NOT_FOLLOWING';

    setFollowedCreators((prev) => ({ ...prev, [creatorKey]: optimisticStatus }));

    socialService.toggleFollow(creatorKey)
      .then((res) => {
        let authoritativeStatus = 'NOT_FOLLOWING';
        if (res?.status === 'PENDING' || res?.requested) {
          authoritativeStatus = 'REQUESTED';
          setToastMessage(`Follow request sent to ${creatorKey}`);
        } else if (res?.status === 'ACCEPTED' || res?.following) {
          authoritativeStatus = 'FOLLOWING';
          setToastMessage(`Following ${creatorKey}`);
        } else {
          authoritativeStatus = 'NOT_FOLLOWING';
          setToastMessage(`Unfollowed ${creatorKey}`);
        }

        setFollowedCreators((prev) => {
          const updated = { ...prev, [creatorKey]: authoritativeStatus };
          try {
            localStorage.setItem(getStorageKey('wynkie_followed_creators'), JSON.stringify(updated));
          } catch {}
          return updated;
        });
      })
      .catch((err) => {
        // Rollback on error
        setFollowedCreators((prev) => {
          const rolledBack = { ...prev, [creatorKey]: prevStatus };
          try {
            localStorage.setItem(getStorageKey('wynkie_followed_creators'), JSON.stringify(rolledBack));
          } catch {}
          return rolledBack;
        });
        setToastMessage(err?.message || 'Failed to update follow relationship');
      });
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
    const tempId = `c-${Date.now()}`;

    setCommentsMap((prev) => ({
      ...prev,
      [commentReelId]: [
        ...(prev[commentReelId] || []),
        {
          id: tempId,
          userId: userId,
          user: authorName,
          text: commentText,
          time: 'Just now',
          likeCount: 0,
          isLiked: false,
          isPinned: false,
        },
      ],
    }));
    setNewCommentText('');

    socialService
      .addComment(commentReelId, commentText)
      .then((created) => {
        if (created?.id) {
          setCommentsMap((prev) => ({
            ...prev,
            [commentReelId]: (prev[commentReelId] || []).map((c) =>
              c.id === tempId ? { ...c, id: created.id } : c
            ),
          }));
        }
      })
      .catch(() => {});
  };

  // Toggle Comment Like with optimistic update & rollback
  const handleToggleCommentLike = (commentId) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!commentReelId) return;

    const currentComments = commentsMap[commentReelId] || [];
    const target = currentComments.find((c) => c.id === commentId);
    if (!target) return;

    const prevLiked = Boolean(target.isLiked);
    const prevCount = target.likeCount || 0;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

    // Optimistic update
    setCommentsMap((prev) => ({
      ...prev,
      [commentReelId]: (prev[commentReelId] || []).map((c) =>
        c.id === commentId ? { ...c, isLiked: nextLiked, likeCount: nextCount } : c
      ),
    }));

    socialService
      .toggleCommentLike(commentId)
      .then((res) => {
        if (typeof res?.likeCount === 'number') {
          setCommentsMap((prev) => ({
            ...prev,
            [commentReelId]: (prev[commentReelId] || []).map((c) =>
              c.id === commentId
                ? { ...c, isLiked: res.liked, likeCount: res.likeCount }
                : c
            ),
          }));
        }
      })
      .catch(() => {
        // Rollback
        setCommentsMap((prev) => ({
          ...prev,
          [commentReelId]: (prev[commentReelId] || []).map((c) =>
            c.id === commentId ? { ...c, isLiked: prevLiked, likeCount: prevCount } : c
          ),
        }));
      });
  };

  // Pin / Unpin Comment (Creator Action)
  const handleTogglePinComment = (commentId) => {
    if (!isAuthenticated || !commentReelId) return;
    const currentComments = commentsMap[commentReelId] || [];
    const target = currentComments.find((c) => c.id === commentId);
    if (!target) return;

    const nextPinned = !target.isPinned;
    const pinnedCount = currentComments.filter((c) => c.isPinned).length;
    if (nextPinned && pinnedCount >= 3) {
      setToastMessage('You can pin up to 3 comments only');
      return;
    }

    // Optimistic update
    setCommentsMap((prev) => ({
      ...prev,
      [commentReelId]: (prev[commentReelId] || []).map((c) =>
        c.id === commentId ? { ...c, isPinned: nextPinned } : c
      ),
    }));

    socialService
      .setCommentPinned(commentReelId, commentId, nextPinned)
      .then((res) => {
        setToastMessage(res?.isPinned ? 'Comment pinned!' : 'Comment unpinned');
      })
      .catch((err) => {
        // Rollback
        setCommentsMap((prev) => ({
          ...prev,
          [commentReelId]: (prev[commentReelId] || []).map((c) =>
            c.id === commentId ? { ...c, isPinned: !nextPinned } : c
          ),
        }));
        setToastMessage(err?.message || 'Failed to pin comment');
      });
  };

  // Direct 1-tap cart addition from floating card with rapid-tap debounce
  const handleDirectAddToCart = (item, reel) => {
    if (isAddingMap[item.id]) return;
    setIsAddingMap((prev) => ({ ...prev, [item.id]: true }));

    try {
      addToCart({
        id: item.id,
        title: item.title,
        price: item.price,
        vendor: { tradeName: item.vendor || reel.creator, id: item.vendorId || 'vnd_reel' },
        images: [item.image || reel.thumbnail],
      });
      setToastMessage(`Added ${item.title} to cart!`);
    } catch (err) {
      setToastMessage(err?.message || 'Could not add to cart');
    } finally {
      setTimeout(() => {
        setIsAddingMap((prev) => ({ ...prev, [item.id]: false }));
      }, 500);
    }
  };

  // Open authentic Product Detail Modal (Phase 6)
  const handleOpenProductDetails = (item, reel) => {
    setSelectedProductForModal({
      id: item.id,
      title: item.title,
      price: item.price,
      currency: 'INR',
      description: item.description || `Freshly crafted ${item.title} available on WYNKIE.`,
      vendor: {
        id: item.vendorId || 'vnd_reel',
        tradeName: item.vendor || reel.creator,
        verificationStatus: 'VERIFIED',
      },
      images: [item.image || reel.thumbnail],
      variants: item.variants || [
        { id: `${item.id}-std`, name: 'Standard', price: item.price, inventory: { availableQty: 25 } },
      ],
      specifications: item.specifications || null,
      foodMeta: item.foodMeta || (item.title?.toLowerCase().includes('paneer') || item.title?.toLowerCase().includes('naan') ? {
        dietary: 'VEG',
        ingredients: ['Fresh Cottage Cheese (Paneer)', 'Yogurt Marinade', 'Kashmiri Chili', 'Garam Masala', 'Bell Peppers'],
        allergens: ['Dairy (Milk)', 'Traces of mustard'],
        shelfLife: 'Best consumed within 3 hours of preparation',
      } : null),
    });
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
              {/* Playable Video Stream with Hold-to-Pause (Mobile) & Click Toggle (Desktop) */}
              <video
                ref={(el) => (videoRefs.current[index] = el)}
                src={reel.videoUrl}
                poster={reel.thumbnail}
                loop
                playsInline
                muted={isMuted}
                className="absolute inset-0 w-full h-full object-cover cursor-pointer select-none"
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => {
                  // Desktop click toggle play/pause
                  const video = videoRefs.current[index];
                  if (!video) return;
                  const currentlyPaused = Boolean(isPausedMap[reel.id]);
                  if (currentlyPaused) {
                    video.play().catch(() => {});
                    setIsPausedMap((prev) => ({ ...prev, [reel.id]: false }));
                    setShowPauseIndicator(false);
                  } else {
                    video.pause();
                    setIsPausedMap((prev) => ({ ...prev, [reel.id]: true }));
                    setShowPauseIndicator(true);
                  }
                }}
                onTouchStart={(e) => {
                  // Mobile press & hold to pause
                  if (holdTimeoutRef.current) clearTimeout(holdTimeoutRef.current);
                  holdTimeoutRef.current = setTimeout(() => {
                    const video = videoRefs.current[index];
                    if (video && !video.paused) {
                      video.pause();
                      setIsHoldingToPause(true);
                      setShowPauseIndicator(true);
                    }
                  }, 200);
                }}
                onTouchEnd={(e) => {
                  if (holdTimeoutRef.current) clearTimeout(holdTimeoutRef.current);
                  if (isHoldingToPause) {
                    setIsHoldingToPause(false);
                    setShowPauseIndicator(false);
                    const video = videoRefs.current[index];
                    const isExplicitlyPaused = Boolean(isPausedMap[reel.id]);
                    if (video && !isExplicitlyPaused) {
                      video.play().catch(() => {});
                    }
                  }
                }}
                onTouchCancel={() => {
                  if (holdTimeoutRef.current) clearTimeout(holdTimeoutRef.current);
                  if (isHoldingToPause) {
                    setIsHoldingToPause(false);
                    setShowPauseIndicator(false);
                    const video = videoRefs.current[index];
                    const isExplicitlyPaused = Boolean(isPausedMap[reel.id]);
                    if (video && !isExplicitlyPaused) {
                      video.play().catch(() => {});
                    }
                  }
                }}
              />

              {/* Centered Subtle Pause Indicator */}
              {(showPauseIndicator || Boolean(isPausedMap[reel.id]) || isHoldingToPause) && (
                <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none animate-in zoom-in-75 fade-in duration-150">
                  <div className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white border border-white/20 shadow-2xl">
                    <Pause className="w-7 h-7 fill-white text-white" />
                  </div>
                </div>
              )}

              {/* Temporary Sound State Indicator Overlay */}
              {showSoundIndicator && (
                <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none animate-in zoom-in-75 fade-in duration-150">
                  <div className="w-16 h-16 rounded-full bg-black/75 backdrop-blur-md flex items-center justify-center text-white border border-white/20 shadow-2xl">
                    {isMuted ? <VolumeX className="w-8 h-8 text-rose-400" /> : <Volume2 className="w-8 h-8 text-emerald-400" />}
                  </div>
                </div>
              )}

              {/* Gradient overlays for contrast */}
              <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/90 pointer-events-none" />

              {/* UPPER SECTION: Top Controls & Upper Creator Row */}
              <div className="relative z-20 p-3.5 space-y-2.5">
                {/* Top Control Bar: Brand Badge REMOVED per section 4, Mute & Top-Right Cart Action */}
                <div className="flex items-center justify-end gap-2">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsMuted((m) => {
                        const next = !m;
                        setShowSoundIndicator(true);
                        if (soundTimerRef.current) clearTimeout(soundTimerRef.current);
                        soundTimerRef.current = setTimeout(() => setShowSoundIndicator(false), 850);
                        return next;
                      });
                    }}
                    className="p-2 rounded-full bg-black/60 backdrop-blur-md text-white border border-white/15 hover:bg-black/80 transition-colors shadow-sm"
                    aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
                  >
                    {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openCart();
                    }}
                    className="relative p-2 rounded-full bg-black/60 backdrop-blur-md text-white border border-white/15 hover:bg-black/80 transition-colors shadow-sm"
                    aria-label="Open Shopping Cart"
                  >
                    <ShoppingBag className="w-4 h-4 text-white" />
                    {cart?.itemCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] rounded-full bg-[var(--brand-primary)] text-white text-[10px] font-extrabold flex items-center justify-center px-1 shadow-md">
                        {cart.itemCount}
                      </span>
                    )}
                  </button>
                </div>

                {/* PHASE 5: UPPER CREATOR ROW WITH LIVE FOLLOW ACTION */}
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 w-fit max-w-[calc(100%-2rem)] shadow-lg">
                  <div
                    className="flex items-center gap-2 cursor-pointer min-w-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      openProfile(reel.creatorId || reel.creatorHandle, 'USER');
                    }}
                  >
                    <img
                      src={reel.creatorAvatar}
                      alt={reel.creator}
                      className="w-7 h-7 rounded-full object-cover border border-white/40 shrink-0"
                    />
                    <div className="min-w-0 leading-tight">
                      <div className="font-bold text-xs text-white truncate drop-shadow">{reel.creator}</div>
                      <div className="text-[10px] text-white/70 truncate">@{reel.creatorHandle}</div>
                    </div>
                  </div>

                  {/* Follow / Requested / Following button */}
                  {(() => {
                    const status = followedCreators[reel.creatorHandle] || 'NOT_FOLLOWING';
                    const isFollowing = status === 'FOLLOWING';
                    const isRequested = status === 'REQUESTED';

                    return (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFollow(reel.creatorHandle);
                        }}
                        className={`text-[11px] font-bold px-3 py-1 rounded-full border transition-all flex items-center gap-1 shrink-0 ${
                          isFollowing
                            ? 'border-white/30 bg-white/20 text-white'
                            : isRequested
                            ? 'border-amber-400/40 bg-amber-500/20 text-amber-300'
                            : 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-sm hover:opacity-95'
                        }`}
                      >
                        {isFollowing && <Check className="w-3 h-3 text-white" />}
                        {isRequested && <Clock className="w-3 h-3 text-amber-300" />}
                        {!isFollowing && !isRequested && <Plus className="w-3 h-3 text-white" />}
                        <span>{isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'}</span>
                      </button>
                    );
                  })()}
                </div>
              </div>

              {/* LOWER SECTION: Caption, Right Action Rail, and Floating Product Stack */}
              <div className="relative z-20 px-3.5 pt-2 pb-24 md:pb-8 flex items-end justify-between gap-3">
                {/* Left side: Caption and tags with expandable text */}
                <div className="space-y-1.5 flex-1 text-white pr-2 max-w-[calc(100%-4.25rem)] pointer-events-auto">
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedDescReelId((curr) => (curr === reel.id ? null : reel.id));
                    }}
                    className="cursor-pointer group"
                  >
                    <p
                      className={`text-xs sm:text-sm font-medium leading-relaxed drop-shadow-md transition-all ${
                        expandedDescReelId === reel.id ? 'line-clamp-none bg-black/40 p-2 rounded-xl backdrop-blur-sm' : 'line-clamp-2'
                      }`}
                    >
                      {reel.title}
                      {reel.caption && expandedDescReelId === reel.id && (
                        <span className="block mt-1 text-white/80 font-normal">{reel.caption}</span>
                      )}
                    </p>
                    <button
                      type="button"
                      className="text-[11px] font-bold text-amber-300 hover:text-amber-200 mt-0.5 inline-flex items-center gap-0.5"
                    >
                      {expandedDescReelId === reel.id ? (
                        <>less <ChevronUp className="w-3 h-3 inline" /></>
                      ) : (
                        <>more <ChevronDown className="w-3 h-3 inline" /></>
                      )}
                    </button>
                  </div>
                </div>

                {/* Right Side Social Action Rail */}
                <div
                  className="flex flex-col items-center gap-3.5 text-white shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Like Button */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleLike(reel.id);
                    }}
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
                    onClick={(e) => {
                      e.stopPropagation();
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
                    onClick={(e) => {
                      e.stopPropagation();
                      handleShare(reel);
                    }}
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
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleSave(reel.id);
                    }}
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

              {/* PHASE 5: BOTTOM-LEFT FLOATING PRODUCT RECOMMENDATION BUNDLE WITH SPREAD ANIMATION */}
              {/* Automatically hidden when paused or when description is expanded */}
              {taggedList.length > 0 && !Boolean(isPausedMap[reel.id]) && !isHoldingToPause && expandedDescReelId !== reel.id && (
                <div
                  className="absolute bottom-36 sm:bottom-32 left-3 z-30 pointer-events-auto transition-opacity duration-300"
                  onClick={(e) => e.stopPropagation()}
                >
                  <AnimatePresence mode="wait">
                    {expandedBundleReelId === reel.id ? (
                      /* Expanded spring spread card stack */
                      <motion.div
                        key="expanded-bundle"
                        initial={{ opacity: 0, scale: 0.9, y: 15 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.9, y: 15 }}
                        transition={{ type: 'spring', damping: 22, stiffness: 280 }}
                        className="w-72 max-w-[calc(100vw-5rem)] bg-neutral-950/95 backdrop-blur-xl border border-[var(--brand-primary)]/50 rounded-2xl p-3 shadow-2xl space-y-2.5"
                      >
                        <div className="flex items-center justify-between pb-1.5 border-b border-white/15">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <ShoppingBag className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                            <span>Featured Products ({taggedList.length})</span>
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedBundleReelId(null);
                            }}
                            className="p-1 rounded-full text-white/60 hover:text-white transition-colors"
                            aria-label="Collapse bundle"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="space-y-2 max-h-52 overflow-y-auto no-scrollbar">
                          {taggedList.map((item, idx) => (
                            <motion.div
                              key={item.id || idx}
                              initial={{ opacity: 0, x: -12 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: idx * 0.05, type: 'spring', damping: 20 }}
                              className="p-2 rounded-xl bg-white/5 border border-white/10 hover:border-[var(--brand-primary)]/60 transition-all flex items-center justify-between gap-2.5 shadow-sm"
                            >
                              <img
                                src={item.image || reel.thumbnail}
                                alt={item.title}
                                className="w-12 h-12 rounded-xl object-cover shrink-0 cursor-pointer border border-white/10"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenProductDetails(item, reel);
                                }}
                              />
                              <div
                                className="min-w-0 flex-1 cursor-pointer"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenProductDetails(item, reel);
                                }}
                              >
                                <h5 className="text-xs font-semibold text-white truncate drop-shadow">{item.title}</h5>
                                <span className="text-xs font-bold text-amber-300">₹{item.price}</span>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDirectAddToCart(item, reel);
                                  }}
                                  disabled={Boolean(isAddingMap[item.id])}
                                  className="p-2 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-90 active:scale-95 transition-all shadow-md disabled:opacity-50"
                                  title="1-Tap Add to Cart"
                                >
                                  {isAddingMap[item.id] ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Plus className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenProductDetails(item, reel);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg text-[10px] font-bold bg-white/15 hover:bg-white/25 text-white transition-colors border border-white/10"
                                >
                                  Details
                                </button>
                              </div>
                            </motion.div>
                          ))}
                        </div>
                      </motion.div>
                    ) : (
                      /* Collapsed Floating Square Product Tiles: matches exact HTML demo design with staggered positions [[8, 88, -5], [52, 60, 3], [90, 8, -2], [34, 10, 4]] */
                      <div className="relative w-[210px] h-[160px] pointer-events-none select-none">
                        {taggedList.slice(0, 4).map((item, k) => {
                          const staggeredOffsets = [
                            { left: 8, bottom: 68, rotate: -5 },
                            { left: 44, bottom: 44, rotate: 3 },
                            { left: 78, bottom: 8, rotate: -2 },
                            { left: 26, bottom: 10, rotate: 4 },
                          ];
                          const offset = staggeredOffsets[k] || staggeredOffsets[0];

                          return (
                            <button
                              key={item.id || k}
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedBundleReelId(reel.id);
                              }}
                              className="wynkie-bob-card absolute w-[74px] h-[74px] rounded-[18px] border-[1.5px] border-white/85 bg-black/60 backdrop-blur-md overflow-hidden pointer-events-auto shadow-2xl transition-transform hover:scale-110 active:scale-95 group focus:outline-none"
                              style={{
                                left: `${offset.left}px`,
                                bottom: `${offset.bottom}px`,
                                transform: `rotate(${offset.rotate}deg)`,
                                animationDelay: `${-k * 1.1}s`,
                                zIndex: k + 1,
                              }}
                              aria-label={`Featured product: ${item.title}`}
                            >
                              <img
                                src={item.image || reel.thumbnail}
                                alt={item.title}
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                              {/* Shopping bag badge in bottom corner matching HTML demo */}
                              <div className="absolute right-1.5 bottom-1.5 w-5 h-5 rounded-full bg-black/75 backdrop-blur-sm border border-white/40 flex items-center justify-center text-white shadow-md">
                                <ShoppingBag className="w-3 h-3 text-[var(--brand-primary)]" />
                              </div>
                              {/* Discrete price badge */}
                              <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-xs text-[9px] font-bold text-amber-300 border border-white/20 leading-none">
                                ₹{item.price}
                              </div>
                            </button>
                          );
                        })}

                        {/* Discrete bundle count pill & expand trigger */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedBundleReelId(reel.id);
                          }}
                          className="absolute left-2 -bottom-2 pointer-events-auto px-2.5 py-1 rounded-full bg-black/85 backdrop-blur-md border border-white/25 text-white text-[10px] font-bold flex items-center gap-1 shadow-lg hover:border-[var(--brand-primary)] transition-all"
                        >
                          <ShoppingBag className="w-3 h-3 text-[var(--brand-primary)]" />
                          <span>{taggedList.length} items</span>
                          <ArrowRight className="w-2.5 h-2.5 text-white/70" />
                        </button>
                      </div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Authentic Universal Product Detail Modal (Phase 6) */}
      {selectedProductForModal && (
        <ProductDetailModal
          item={selectedProductForModal}
          onClose={() => setSelectedProductForModal(null)}
          onOpenVendor={(vendor) => {
            setSelectedProductForModal(null);
            navigate(`/shops/${vendor?.id || 'vnd_reel'}`);
          }}
        />
      )}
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

            {/* List of comments with Pin, Like, and Creator badge */}
            <div className="flex-1 overflow-y-auto py-3 space-y-3 min-h-[160px]">
              {(() => {
                const rawComments = commentsMap[commentReelId] || [];
                // Sort pinned comments to the top
                const sortedComments = [...rawComments].sort((a, b) => {
                  if (a.isPinned && !b.isPinned) return -1;
                  if (!a.isPinned && b.isPinned) return 1;
                  return 0;
                });

                const activeReel = reels.find((r) => r.id === commentReelId);
                const isReelCreator = Boolean(
                  user && (user.id === activeReel?.creatorId || user.handle === activeReel?.creatorHandle)
                );

                if (sortedComments.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No comments yet. Start the conversation!
                    </div>
                  );
                }

                return sortedComments.map((c) => {
                  const isCommentAuthor = c.userId === user?.id;
                  const isCreatorOfReel =
                    c.userId === activeReel?.creatorId ||
                    c.user === activeReel?.creator ||
                    c.user === activeReel?.creatorHandle;

                  return (
                    <div
                      key={c.id}
                      className={`text-xs space-y-1 p-2 rounded-xl transition-colors ${
                        c.isPinned ? 'bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/25' : ''
                      }`}
                    >
                      {/* Pinned badge */}
                      {c.isPinned && (
                        <div className="flex items-center gap-1 text-[10px] font-bold text-[var(--brand-primary)]">
                          <Pin className="w-3 h-3 fill-current rotate-45" />
                          <span>Pinned by creator</span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-[var(--text-main)] truncate">{c.user}</span>
                          {/* Creator Badge */}
                          {isCreatorOfReel && (
                            <span className="px-1.5 py-0.2 rounded-full bg-[var(--brand-primary)] text-white text-[9px] font-extrabold uppercase tracking-wider">
                              Creator
                            </span>
                          )}
                          <span className="text-[10px] text-[var(--text-muted)] shrink-0">{c.time}</span>
                        </div>

                        {/* Action buttons: Like and Pin (if creator) */}
                        <div className="flex items-center gap-2 shrink-0">
                          {/* Pin Toggle for Creator */}
                          {isReelCreator && (
                            <button
                              onClick={() => handleTogglePinComment(c.id)}
                              className={`p-1 rounded-full transition-colors ${
                                c.isPinned
                                  ? 'text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/20'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-white/10'
                              }`}
                              title={c.isPinned ? 'Unpin comment' : 'Pin comment (max 3)'}
                            >
                              {c.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                            </button>
                          )}

                          {/* Like Button */}
                          <button
                            onClick={() => handleToggleCommentLike(c.id)}
                            className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-rose-500 transition-colors"
                            aria-label="Like comment"
                          >
                            <Heart
                              className={`w-3.5 h-3.5 ${
                                c.isLiked ? 'fill-rose-500 text-rose-500' : 'text-current'
                              }`}
                            />
                            {c.likeCount > 0 && <span className="font-semibold text-[10px]">{c.likeCount}</span>}
                          </button>
                        </div>
                      </div>

                      <p className="text-[var(--text-main)]/90 leading-relaxed break-words">{c.text}</p>
                    </div>
                  );
                });
              })()}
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
