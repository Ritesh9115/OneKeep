// =========================================================================
// WYNKIE — Wynks / Reels Commerce Feed
// Production-integrated vertical short-video shopping feed backed by
// GET /api/v1/community/posts?postType=REEL_VIDEO, CartService,
// ModerationService, UserService preferences, and ProductDetailModal.
// =========================================================================

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Volume2,
  VolumeX,
  ShoppingBag,
  Check,
  X,
  Send,
  Plus,
  Clock,
  Loader2,
  Pause,
  Pin,
  PinOff,
  ChevronDown,
  ChevronUp,
  MoreVertical,
  Copy,
  Flag,
  ShieldBan,
  EyeOff,
  Eye,
  Trash2,
  BadgeCheck,
  Film,
  AlertCircle,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useProfileModal } from '../../context/ProfileModalContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { socialService } from '../../services/api/socialService';
import { userService } from '../../services/api/userService';
import { catalogService } from '../../services/api/catalogService';
import { ProductDetailModal } from '../discovery/components/ProductDetailModal';
import { ReelQuickViewSheet } from './components/ReelQuickViewSheet';
import { ReportContentModal } from '../../components/social/ReportContentModal';
import { SafeImage } from '../../components/ui/ProductPlaceholder';
import { OverlayPortal } from '../../components/ui/OverlayPortal';
import { WynkieLoader } from '../../components/ui/WynkieLoader';
import { formatRelativeTime } from '../../utils/formatRelativeTime';
import { useSafeQuery } from '../../lib/queryClient';
import {
  extractPostPosterUrl,
  isVideoMediaUrl,
  optimizeImageUrl,
  optimizeVideoUrl,
  prefersReducedMotion,
  shouldConserveNetworkData,
} from '../../utils/mediaTransform';

function normalizeListingItem(rawListing, isPrimary = false) {
  if (!rawListing) return null;
  const variants = Array.isArray(rawListing.variants) ? rawListing.variants : [];
  const activeVariant =
    variants.find((v) => v?.isActive !== false && v?.inStock !== false) || variants[0] || null;
  const rawPrice = activeVariant?.sellingPrice ?? activeVariant?.price ?? rawListing.price ?? null;
  const price =
    rawPrice !== null && rawPrice !== undefined && Number.isFinite(Number(rawPrice))
      ? Number(rawPrice)
      : null;

  const images = [];
  const pushImg = (u) => {
    if (typeof u === 'string' && u.trim() && !isVideoMediaUrl(u.trim()) && !images.includes(u.trim())) {
      images.push(u.trim());
    }
  };
  if (Array.isArray(rawListing.images)) rawListing.images.forEach(pushImg);
  if (Array.isArray(rawListing.media)) {
    rawListing.media.forEach((m) => pushImg(m?.mediaAsset?.thumbnailUrl || m?.mediaAsset?.url || m?.url));
  }
  pushImg(rawListing.thumbnailUrl);
  pushImg(rawListing.imageUrl);
  pushImg(rawListing.image);

  const availableQty =
    activeVariant?.availableQty !== undefined && activeVariant?.availableQty !== null
      ? Number(activeVariant.availableQty)
      : rawListing.availableQty !== undefined && rawListing.availableQty !== null
      ? Number(rawListing.availableQty)
      : null;

  const inStock =
    activeVariant?.inStock !== undefined
      ? Boolean(activeVariant.inStock)
      : availableQty !== null
      ? availableQty > 0
      : rawListing.inStock !== false;

  return {
    ...rawListing,
    id: rawListing.id || rawListing.listingId,
    listingId: rawListing.id || rawListing.listingId,
    isPrimary: Boolean(isPrimary || rawListing.isPrimary),
    primaryVariantId: rawListing.primaryVariantId || activeVariant?.id || null,
    branchId:
      activeVariant?.branchId ||
      rawListing.branchId ||
      rawListing.defaultBranchId ||
      rawListing.vendor?.branches?.[0]?.id ||
      null,
    price,
    availableQty,
    inStock,
    images,
    thumbnailUrl: images[0] || null,
    image: images[0] || null,
  };
}

function normalizeReelPost(post, currentUser) {
  if (!post) return null;

  const isVendorPost = Boolean(post.authorVendorId || post.authorVendor?.id);
  const creatorEntityId = isVendorPost
    ? post.authorVendorId || post.authorVendor?.id
    : post.authorUserId || post.authorUser?.id || null;
  const creatorEntityType = isVendorPost ? 'VENDOR' : 'USER';

  const creatorName = isVendorPost
    ? post.authorVendor?.tradeName || post.authorVendor?.name || post.creator || 'Store'
    : post.authorUser?.fullName || post.authorUser?.displayName || post.creator || 'Creator';

  const rawHandle =
    post.authorVendor?.slug ||
    post.authorUser?.username ||
    post.creatorHandle ||
    creatorName.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') ||
    'wynkie';
  const creatorHandle = String(rawHandle).replace(/^@/, '');

  const creatorAvatar = isVendorPost
    ? post.authorVendor?.logoUrl || post.authorVendor?.avatar || post.creatorAvatar || null
    : post.authorUser?.avatarUrl || post.creatorAvatar || null;

  const isVerified = Boolean(
    post.authorVendor?.isVerified ||
      post.authorVendor?.verificationStatus === 'APPROVED' ||
      post.authorVendor?.verificationStatus === 'VERIFIED' ||
      post.authorUser?.isVerified
  );

  const isOwnPost = Boolean(
    post.isOwnPost ||
      post.followStatus === 'SELF' ||
      (currentUser?.id &&
        (post.authorUserId === currentUser.id ||
          post.authorUser?.id === currentUser.id ||
          (post.authorVendorId &&
            (currentUser.vendorId === post.authorVendorId ||
              currentUser.vendorScopes?.some((s) => s.vendorId === post.authorVendorId)))))
  );

  const mediaItems = Array.isArray(post.mediaItems) ? post.mediaItems : [];
  let videoUrl = post.videoUrl || null;
  const rawPosterUrl = extractPostPosterUrl(post);
  let posterUrl = rawPosterUrl
    ? optimizeImageUrl(rawPosterUrl, { width: 720, quality: 76 })
    : null;

  for (const item of mediaItems) {
    const asset = item?.mediaAsset || item;
    const url = asset?.url || null;
    const mime = String(asset?.mimeType || '');
    if (!videoUrl && url && (mime.startsWith('video/') || isVideoMediaUrl(url))) {
      videoUrl = url;
    }
  }
  if (!videoUrl && post.mediaUrl && isVideoMediaUrl(post.mediaUrl)) {
    videoUrl = post.mediaUrl;
  }

  let taggedProducts = [];
  if (Array.isArray(post.listingTags) && post.listingTags.length > 0) {
    taggedProducts = post.listingTags
      .map((tag, idx) =>
        tag?.listing ? normalizeListingItem(tag.listing, idx === 0 || tag.isPrimary) : null
      )
      .filter(Boolean);
  } else if (Array.isArray(post.taggedProducts) && post.taggedProducts.length > 0) {
    taggedProducts = post.taggedProducts
      .map((item, idx) => normalizeListingItem(item, idx === 0 || item.isPrimary))
      .filter(Boolean);
  } else if (post.taggedProduct || post.shopItem) {
    const single = normalizeListingItem(post.taggedProduct || post.shopItem, true);
    if (single) taggedProducts = [single];
  }

  return {
    ...post,
    id: post.id,
    isVendorPost,
    creatorEntityId,
    creatorEntityType,
    followKey: creatorEntityId ? `${creatorEntityType}:${creatorEntityId}` : null,
    creatorName,
    creatorHandle,
    creatorAvatar,
    isVerified,
    isOwnPost,
    videoUrl: videoUrl ? optimizeVideoUrl(videoUrl, { width: 720, quality: 'auto:good' }) : null,
    posterUrl,
    caption: post.caption || post.title || '',
    likeCount: Number(post.likeCount ?? post.likes ?? 0),
    hasLiked: Boolean(post.hasLiked ?? post.isLiked),
    commentCount: Number(post.commentCount ?? post.comments ?? 0),
    isSaved: Boolean(post.isSaved ?? post.isBookmarked),
    followStatus: post.followStatus || (post.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'),
    taggedProducts,
  };
}

function resolvePrimaryTaggedProduct(reel) {
  const list = reel?.taggedProducts;
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.find((item) => item?.isPrimary) || list[0];
}

export const ReelsPage = () => {
  const navigate = useNavigate();
  const { id: routeReelId } = useParams();
  const [searchParams] = useSearchParams();
  const targetReelId = routeReelId || searchParams.get('reelId') || null;

  const { cart, addToCart } = useCart();
  const { isAuthenticated, user, setUser, openAuthModal } = useAuth();
  const { openProfile } = useProfileModal();
  const userId = user?.id || null;

  const [reelsOverrideMap, setReelsOverrideMap] = useState({});
  const [removedReelIds, setRemovedReelIds] = useState(() => new Set());
  const [extraReels, setExtraReels] = useState([]);
  const [overrideNextCursor, setOverrideNextCursor] = useState(undefined);
  const [overrideHasMore, setOverrideHasMore] = useState(undefined);
  const [isLoadingMoreReels, setIsLoadingMoreReels] = useState(false);
  const [activeReelIndex, setActiveReelIndex] = useState(0);
  const [videoReadyMap, setVideoReadyMap] = useState({});
  const [videoErrorMap, setVideoErrorMap] = useState({});
  const [videoRetryMap, setVideoRetryMap] = useState({});
  const conserveData = useMemo(() => shouldConserveNetworkData(), []);
  const reduceMotion = useMemo(() => prefersReducedMotion(), []);

  const [isMuted, setIsMuted] = useState(true);
  const [showSoundIndicator, setShowSoundIndicator] = useState(false);
  const soundTimerRef = useRef(null);

  const [toastMessage, setToastMessage] = useState('');
  const [isAddingMap, setIsAddingMap] = useState({});
  const addingLockRef = useRef(new Set());

  // Playback & hold-to-pause states
  const [isPausedMap, setIsPausedMap] = useState({});
  const [isHoldingToPause, setIsHoldingToPause] = useState(false);
  const [showPauseIndicator, setShowPauseIndicator] = useState(false);
  const holdTimeoutRef = useRef(null);
  const suppressNextClickRef = useRef(false);

  // Per-reel UI states (reset when scrolling between Wynks)
  const [expandedDescReelId, setExpandedDescReelId] = useState(null);
  const [expandedBundleReelId, setExpandedBundleReelId] = useState(null);

  // Follow map keyed by `${entityType}:${entityId}` so following a creator updates all their Wynks
  const [followStatusMap, setFollowStatusMap] = useState({});

  // Three-dot menu & moderation states
  const [menuReelId, setMenuReelId] = useState(null);
  const [isUpdatingSuggestionPref, setIsUpdatingSuggestionPref] = useState(false);
  const [reportReel, setReportReel] = useState(null);
  const [blockConfirmReel, setBlockConfirmReel] = useState(null);
  const [isBlocking, setIsBlocking] = useState(false);

  // Comment Drawer State
  const [isCommentOpen, setIsCommentOpen] = useState(false);
  const [commentReelId, setCommentReelId] = useState(null);
  const [commentsByReel, setCommentsByReel] = useState({});
  const [commentsError, setCommentsError] = useState('');
  const [isLoadingComments, setIsLoadingComments] = useState(false);
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [newCommentText, setNewCommentText] = useState('');

  // Product inspection overlays
  const [selectedProductForModal, setSelectedProductForModal] = useState(null);
  const [quickViewProduct, setQuickViewProduct] = useState(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  const containerRef = useRef(null);
  const videoRefs = useRef([]);

  const hideProductSuggestions = Boolean(user?.hideWynksProductSuggestions);

  // Auto-clear toast
  useEffect(() => {
    if (!toastMessage) return undefined;
    const timer = setTimeout(() => setToastMessage(''), 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Fetch authoritative REEL_VIDEO feed via cached TanStack Query (page 1 = 8 reels)
  const {
    data: initialReelsData,
    isLoading: isLoadingFeed,
    error: reelsQueryError,
    refetch: refetchReels,
  } = useSafeQuery({
    queryKey: ['reelsFeed', userId || 'guest', targetReelId || 'all'],
    queryFn: async ({ signal }) => {
      const rawList = await socialService.getReels(
        { feedType: 'TRENDING', postType: 'REEL_VIDEO', limit: 8 },
        signal
      );
      let posts = Array.isArray(rawList)
        ? rawList
        : Array.isArray(rawList?.items)
          ? rawList.items
          : [];
      const pageMeta = rawList?._pageMeta || (!Array.isArray(rawList) ? rawList : null) || {};
      const nextCursor = pageMeta.nextCursor || null;
      const hasMore = Boolean(pageMeta.hasMore && nextCursor);

      if (targetReelId && !posts.some((p) => p?.id === targetReelId)) {
        try {
          const directPost = await socialService.getPostById(targetReelId, signal);
          if (directPost && directPost.id) {
            posts = [directPost, ...posts];
          }
        } catch {
          // Post might be removed/private/inaccessible; feed continues honestly
        }
      }

      return {
        items: posts.map((p) => normalizeReelPost(p, user)).filter(Boolean),
        nextCursor,
        hasMore,
      };
    },
    staleTime: 1000 * 90,
  });

  const feedError = reelsQueryError ? reelsQueryError?.message || 'Unable to load Wynks right now.' : '';

  const baseReels = useMemo(() => initialReelsData?.items || [], [initialReelsData]);
  const nextCursor = overrideNextCursor !== undefined ? overrideNextCursor : (initialReelsData?.nextCursor || null);
  const hasMoreReels = overrideHasMore !== undefined ? overrideHasMore : Boolean(initialReelsData?.hasMore);

  const reels = useMemo(() => {
    const seen = new Set();
    const merged = [];
    for (const r of [...baseReels, ...extraReels]) {
      if (!r?.id || seen.has(r.id) || removedReelIds.has(r.id)) continue;
      seen.add(r.id);
      merged.push(reelsOverrideMap[r.id] ? { ...r, ...reelsOverrideMap[r.id] } : r);
    }
    return merged;
  }, [baseReels, extraReels, removedReelIds, reelsOverrideMap]);

  const loadMoreReels = useCallback(async () => {
    if (isLoadingMoreReels || !hasMoreReels || !nextCursor) return;
    setIsLoadingMoreReels(true);
    try {
      const rawList = await socialService.getReels({
        feedType: 'TRENDING',
        postType: 'REEL_VIDEO',
        cursor: nextCursor,
        limit: 8,
      });
      const incoming = Array.isArray(rawList)
        ? rawList
        : Array.isArray(rawList?.items)
          ? rawList.items
          : [];
      const pageMeta = rawList?._pageMeta || (!Array.isArray(rawList) ? rawList : null) || {};
      const normalized = incoming.map((p) => normalizeReelPost(p, user)).filter(Boolean);
      setExtraReels((prev) => {
        const existingIds = new Set([...baseReels, ...prev].map((r) => r?.id));
        return [...prev, ...normalized.filter((r) => r?.id && !existingIds.has(r.id))];
      });
      setOverrideNextCursor(pageMeta.nextCursor || null);
      setOverrideHasMore(Boolean(pageMeta.hasMore && pageMeta.nextCursor));
    } catch {
      setOverrideHasMore(false);
    } finally {
      setIsLoadingMoreReels(false);
    }
  }, [baseReels, hasMoreReels, isLoadingMoreReels, nextCursor, user]);

  useEffect(() => {
    if (hasMoreReels && reels.length > 0 && activeReelIndex >= reels.length - 2) {
      loadMoreReels();
    }
  }, [activeReelIndex, hasMoreReels, loadMoreReels, reels.length]);

  const menuReel = useMemo(
    () => reels.find((r) => r.id === menuReelId) || null,
    [reels, menuReelId]
  );

  // Lock background document scroll + support LIFO Escape for each Wynks modal/sheet
  const { zIndex: menuZIndex } = useBodyScrollLock(Boolean(menuReel), () => setMenuReelId(null));
  const { zIndex: blockConfirmZIndex } = useBodyScrollLock(Boolean(blockConfirmReel), () => {
    if (!isBlocking) setBlockConfirmReel(null);
  });
  const { zIndex: commentZIndex } = useBodyScrollLock(Boolean(isCommentOpen), () =>
    setIsCommentOpen(false)
  );

  const setReels = useCallback(
    (updater) => {
      if (typeof updater !== 'function') return;
      const nextList = updater(reels);
      const nextIds = new Set(nextList.map((r) => r?.id).filter(Boolean));
      const newlyRemoved = reels.filter((r) => r?.id && !nextIds.has(r.id)).map((r) => r.id);
      if (newlyRemoved.length > 0) {
        setRemovedReelIds((prev) => {
          const next = new Set(prev);
          newlyRemoved.forEach((id) => next.add(id));
          return next;
        });
      }
      const nextOverrides = {};
      nextList.forEach((r) => {
        if (r?.id) nextOverrides[r.id] = r;
      });
      setReelsOverrideMap((prev) => ({ ...prev, ...nextOverrides }));
    },
    [reels]
  );

  const loadReelsFeed = useCallback(() => {
    setExtraReels([]);
    setOverrideNextCursor(undefined);
    setOverrideHasMore(undefined);
    return refetchReels();
  }, [refetchReels]);

  // Synchronize follow statuses & deep-linked target reel position when baseReels settle
  useEffect(() => {
    if (!baseReels || baseReels.length === 0) return;
    setFollowStatusMap((prev) => {
      const next = { ...prev };
      [...baseReels, ...extraReels].forEach((r) => {
        if (r.followKey && r.followStatus && !next[r.followKey]) {
          next[r.followKey] = r.followStatus;
        }
      });
      return next;
    });

    if (targetReelId) {
      const targetIdx = baseReels.findIndex((r) => r.id === targetReelId);
      if (targetIdx >= 0) {
        setActiveReelIndex(targetIdx);
        requestAnimationFrame(() => {
          const targetEl = containerRef.current?.querySelector(
            `[data-reel-index="${targetIdx}"]`
          );
          targetEl?.scrollIntoView({ behavior: 'auto' });
        });
        return;
      }
    }
    setActiveReelIndex((prev) => (prev < reels.length ? prev : 0));
  }, [baseReels, extraReels, reels.length, targetReelId]);

  // Pause & release far offscreen video decoders (>1 slide away) cleanly
  useEffect(() => {
    videoRefs.current.forEach((vid, idx) => {
      if (!vid) return;
      if (Math.abs(idx - activeReelIndex) > 1) {
        vid.pause?.();
        if (vid.hasAttribute?.('src')) {
          vid.removeAttribute('src');
          vid.load?.();
        }
      }
    });
  }, [activeReelIndex, reels.length]);

  // Keep DOM video muted attribute synchronized cleanly across browsers
  useEffect(() => {
    videoRefs.current.forEach((vid) => {
      if (vid) vid.muted = isMuted;
    });
  }, [isMuted, reels, activeReelIndex]);

  // Fetch comments from backend when drawer opens
  useEffect(() => {
    if (!isCommentOpen || !commentReelId) return undefined;
    let mounted = true;
    const controller = new AbortController();
    setIsLoadingComments(true);
    setCommentsError('');

    socialService
      .getComments(commentReelId, controller.signal)
      .then((items) => {
        if (!mounted) return;
        const list = Array.isArray(items) ? items : [];
        setCommentsByReel((prev) => ({
          ...prev,
          [commentReelId]: list.map((it) => ({
            id: it.id,
            userId: it.userId || it.authorUserId || it.authorUser?.id || null,
            user:
              it.authorUser?.fullName ||
              it.authorUser?.displayName ||
              it.user?.fullName ||
              it.user?.displayName ||
              'Neighbor',
            avatar: it.authorUser?.avatarUrl || it.user?.avatarUrl || null,
            text: it.commentText || it.text || '',
            createdAt: it.createdAt || null,
            likeCount: Number(it.likeCount || 0),
            isLiked: Boolean(it.isLiked),
            isPinned: Boolean(it.isPinned),
          })),
        }));
      })
      .catch((err) => {
        if (!mounted || err?.name === 'AbortError') return;
        setCommentsError(err?.message || 'Unable to load comments.');
      })
      .finally(() => {
        if (mounted) setIsLoadingComments(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [isCommentOpen, commentReelId]);

  // IntersectionObserver to auto-play active video & reset transient states on scroll
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const index = Number(entry.target.getAttribute('data-reel-index'));
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            setActiveReelIndex(index);
            setExpandedDescReelId(null);
            setExpandedBundleReelId(null);
            setIsHoldingToPause(false);
            setShowPauseIndicator(false);

            const video = videoRefs.current[index];
            const currentReel = reels[index];
            const manuallyPaused = Boolean(isPausedMap[currentReel?.id]);
            if (video && !manuallyPaused) {
              video.muted = isMuted;
              video.play?.()?.catch?.(() => {});
            }
          } else {
            const video = videoRefs.current[index];
            video?.pause?.();
          }
        });
      },
      { threshold: [0.6] }
    );

    const items = containerRef.current?.querySelectorAll('.reel-snap-item');
    items?.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, [reels, isMuted, isPausedMap]);

  // Keyboard navigation (ArrowUp/Down) + Escape to collapse expanded product stack when no modal open
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (isCommentOpen || menuReelId || blockConfirmReel || reportReel || selectedProductForModal || isQuickViewOpen) {
        return;
      }
      if (e.key === 'Escape' && expandedBundleReelId) {
        setExpandedBundleReelId(null);
      } else if (e.key === 'ArrowDown' && reels.length > 0) {
        e.preventDefault();
        const nextIndex = Math.min(activeReelIndex + 1, reels.length - 1);
        containerRef.current
          ?.querySelector(`[data-reel-index="${nextIndex}"]`)
          ?.scrollIntoView({ behavior: 'smooth' });
      } else if (e.key === 'ArrowUp' && reels.length > 0) {
        e.preventDefault();
        const prevIndex = Math.max(activeReelIndex - 1, 0);
        containerRef.current
          ?.querySelector(`[data-reel-index="${prevIndex}"]`)
          ?.scrollIntoView({ behavior: 'smooth' });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeReelIndex,
    reels.length,
    expandedBundleReelId,
    isCommentOpen,
    menuReelId,
    blockConfirmReel,
    reportReel,
    selectedProductForModal,
    isQuickViewOpen,
  ]);

  const toggleManualPlayPause = (reelId, index) => {
    const video = videoRefs.current[index];
    const currentlyPaused = Boolean(isPausedMap[reelId]);
    const nextPaused = !currentlyPaused;

    if (video) {
      if (nextPaused) {
        video.pause?.();
      } else {
        video.play?.()?.catch?.(() => {});
      }
    }
    setIsPausedMap((prev) => ({ ...prev, [reelId]: nextPaused }));
    setShowPauseIndicator(nextPaused);
  };

  const handleToggleLike = async (reel) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    const prevLiked = Boolean(reel.hasLiked);
    const prevCount = Number(reel.likeCount || 0);
    const optimisticLiked = !prevLiked;
    const optimisticCount = Math.max(0, prevCount + (optimisticLiked ? 1 : -1));

    setReels((prev) =>
      prev.map((r) =>
        r.id === reel.id ? { ...r, hasLiked: optimisticLiked, likeCount: optimisticCount } : r
      )
    );

    try {
      const res = await socialService.toggleReaction(reel.id, 'LIKE');
      const serverLiked =
        res?.isReacted !== undefined ? Boolean(res.isReacted) : res?.action === 'ADDED';
      const serverCount =
        typeof res?.likeCount === 'number' ? res.likeCount : optimisticCount;
      setReels((prev) =>
        prev.map((r) =>
          r.id === reel.id ? { ...r, hasLiked: serverLiked, likeCount: serverCount } : r
        )
      );
    } catch (err) {
      setReels((prev) =>
        prev.map((r) =>
          r.id === reel.id ? { ...r, hasLiked: prevLiked, likeCount: prevCount } : r
        )
      );
      setToastMessage(err?.message || 'Unable to update like right now');
    }
  };

  const handleToggleSave = async (reel) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    const prevSaved = Boolean(reel.isSaved);
    const optimisticSaved = !prevSaved;

    setReels((prev) =>
      prev.map((r) => (r.id === reel.id ? { ...r, isSaved: optimisticSaved } : r))
    );

    try {
      const res = await socialService.toggleBookmark(reel.id);
      const serverSaved =
        res?.isBookmarked !== undefined ? Boolean(res.isBookmarked) : res?.action !== 'REMOVED';
      setReels((prev) =>
        prev.map((r) => (r.id === reel.id ? { ...r, isSaved: serverSaved } : r))
      );
      setToastMessage(serverSaved ? 'Wynk saved to your bookmarks' : 'Removed from saved');
    } catch (err) {
      setReels((prev) =>
        prev.map((r) => (r.id === reel.id ? { ...r, isSaved: prevSaved } : r))
      );
      setToastMessage(err?.message || 'Unable to update bookmark');
    }
  };

  const handleToggleFollow = async (reel) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!reel.creatorEntityId || reel.isOwnPost) return;

    const key = reel.followKey;
    const prevStatus = followStatusMap[key] || reel.followStatus || 'NOT_FOLLOWING';
    const nextOptimistic =
      prevStatus === 'FOLLOWING' || prevStatus === 'REQUESTED' ? 'NOT_FOLLOWING' : 'FOLLOWING';

    setFollowStatusMap((prev) => ({ ...prev, [key]: nextOptimistic }));

    try {
      const res = await socialService.toggleFollow(reel.creatorEntityId, reel.creatorEntityType);
      const authoritativeStatus =
        res?.status === 'PENDING' || res?.requested
          ? 'REQUESTED'
          : res?.status === 'ACCEPTED' || res?.following || res?.status === 'FOLLOWING'
          ? 'FOLLOWING'
          : 'NOT_FOLLOWING';

      setFollowStatusMap((prev) => ({ ...prev, [key]: authoritativeStatus }));
      if (authoritativeStatus === 'REQUESTED') {
        setToastMessage(`Follow request sent to ${reel.creatorName}`);
      } else if (authoritativeStatus === 'FOLLOWING') {
        setToastMessage(`Following ${reel.creatorName}`);
      } else {
        setToastMessage(`Unfollowed ${reel.creatorName}`);
      }
    } catch (err) {
      setFollowStatusMap((prev) => ({ ...prev, [key]: prevStatus }));
      setToastMessage(err?.message || 'Failed to update follow status');
    }
  };

  const buildReelPermalink = (reel) => `${window.location.origin}/wynks/${reel.id}`;

  const handleCopyLink = async (reel) => {
    const url = buildReelPermalink(reel);
    try {
      await navigator.clipboard?.writeText(url);
      setToastMessage('Wynk link copied to clipboard');
    } catch {
      setToastMessage('Unable to copy link automatically');
    }
  };

  const handleShare = async (reel) => {
    const url = buildReelPermalink(reel);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${reel.creatorName} on WYNKIE`,
          text: reel.caption || 'Watch this Wynk on WYNKIE',
          url,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopyLink(reel);
  };

  const handleToggleHideProductSuggestions = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (isUpdatingSuggestionPref) return;
    const nextVal = !hideProductSuggestions;
    setIsUpdatingSuggestionPref(true);
    try {
      const updated = await userService.updateMyProfile({
        hideWynksProductSuggestions: nextVal,
      });
      setUser?.((prev) =>
        prev
          ? {
              ...prev,
              ...(updated || {}),
              hideWynksProductSuggestions: nextVal,
            }
          : prev
      );
      if (nextVal) {
        setExpandedBundleReelId(null);
      }
      setMenuReelId(null);
      setToastMessage(
        nextVal
          ? 'Product suggestions hidden across Wynks'
          : 'Product suggestions enabled on Wynks'
      );
    } catch (err) {
      setToastMessage(err?.message || 'Unable to update Wynks preference');
    } finally {
      setIsUpdatingSuggestionPref(false);
    }
  };

  const handleConfirmBlockCreator = async () => {
    if (!blockConfirmReel || !blockConfirmReel.creatorEntityId || isBlocking) return;
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    setIsBlocking(true);
    try {
      await socialService.blockTarget({
        targetId: blockConfirmReel.creatorEntityId,
        targetType: blockConfirmReel.creatorEntityType,
      });
      const blockedKey = blockConfirmReel.followKey;
      const blockedName = blockConfirmReel.creatorName;
      setReels((prev) => {
        const remaining = prev.filter((r) => r.followKey !== blockedKey);
        setActiveReelIndex((curr) => Math.max(0, Math.min(curr, remaining.length - 1)));
        return remaining;
      });
      setBlockConfirmReel(null);
      setMenuReelId(null);
      setToastMessage(`Blocked ${blockedName}`);
    } catch (err) {
      setToastMessage(err?.message || 'Unable to block creator right now');
    } finally {
      setIsBlocking(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const text = newCommentText.trim();
    if (!text || !commentReelId || isSubmittingComment) return;

    setIsSubmittingComment(true);
    setCommentsError('');
    try {
      const created = await socialService.addComment(commentReelId, text);
      if (!created?.id) {
        throw new Error('Comment could not be saved.');
      }
      const formattedComment = {
        id: created.id,
        userId: created.userId || created.authorUserId || userId,
        user:
          created.authorUser?.fullName ||
          created.authorUser?.displayName ||
          created.user?.fullName ||
          user?.fullName ||
          user?.displayName ||
          'You',
        avatar: created.authorUser?.avatarUrl || user?.avatarUrl || null,
        text: created.commentText || text,
        createdAt: created.createdAt || new Date().toISOString(),
        likeCount: 0,
        isLiked: false,
        isPinned: false,
      };
      setCommentsByReel((prev) => ({
        ...prev,
        [commentReelId]: [...(prev[commentReelId] || []), formattedComment],
      }));
      setReels((prev) =>
        prev.map((r) =>
          r.id === commentReelId ? { ...r, commentCount: Number(r.commentCount || 0) + 1 } : r
        )
      );
      setNewCommentText('');
    } catch (err) {
      setCommentsError(err?.message || 'Failed to post comment');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleToggleCommentLike = async (commentId) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!commentReelId) return;

    const currentComments = commentsByReel[commentReelId] || [];
    const target = currentComments.find((c) => c.id === commentId);
    if (!target) return;

    const prevLiked = Boolean(target.isLiked);
    const prevCount = target.likeCount || 0;
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

    setCommentsByReel((prev) => ({
      ...prev,
      [commentReelId]: (prev[commentReelId] || []).map((c) =>
        c.id === commentId ? { ...c, isLiked: nextLiked, likeCount: nextCount } : c
      ),
    }));

    try {
      const res = await socialService.toggleCommentLike(commentId);
      setCommentsByReel((prev) => ({
        ...prev,
        [commentReelId]: (prev[commentReelId] || []).map((c) =>
          c.id === commentId
            ? {
                ...c,
                isLiked: res?.isLiked ?? res?.liked ?? nextLiked,
                likeCount: typeof res?.likeCount === 'number' ? res.likeCount : nextCount,
              }
            : c
        ),
      }));
    } catch {
      setCommentsByReel((prev) => ({
        ...prev,
        [commentReelId]: (prev[commentReelId] || []).map((c) =>
          c.id === commentId ? { ...c, isLiked: prevLiked, likeCount: prevCount } : c
        ),
      }));
    }
  };

  const handleTogglePinComment = async (commentId) => {
    if (!isAuthenticated || !commentReelId) return;
    const currentComments = commentsByReel[commentReelId] || [];
    const target = currentComments.find((c) => c.id === commentId);
    if (!target) return;

    const nextPinned = !target.isPinned;
    if (nextPinned && currentComments.filter((c) => c.isPinned).length >= 3) {
      setCommentsError('You can pin up to 3 comments only');
      return;
    }

    try {
      const res = await socialService.setCommentPinned(commentReelId, commentId, nextPinned);
      setCommentsByReel((prev) => ({
        ...prev,
        [commentReelId]: (prev[commentReelId] || []).map((c) =>
          c.id === commentId ? { ...c, isPinned: Boolean(res?.isPinned ?? nextPinned) } : c
        ),
      }));
      setToastMessage(res?.isPinned ? 'Comment pinned' : 'Comment unpinned');
    } catch (err) {
      setCommentsError(err?.message || 'Unable to update pinned status');
    }
  };

  const handleDeleteComment = async (commentId) => {
    if (!isAuthenticated || !commentReelId) return;
    try {
      await socialService.deleteComment(commentId);
      setCommentsByReel((prev) => ({
        ...prev,
        [commentReelId]: (prev[commentReelId] || []).filter((c) => c.id !== commentId),
      }));
      setReels((prev) =>
        prev.map((r) =>
          r.id === commentReelId
            ? { ...r, commentCount: Math.max(0, Number(r.commentCount || 1) - 1) }
            : r
        )
      );
    } catch (err) {
      setCommentsError(err?.message || 'Unable to delete comment');
    }
  };

  // Validate active listing variant & stock with backend before adding to Cart without sliding drawer
  const handleDirectAddToCart = async (rawItem, reel, lockKeySuffix = 'card') => {
    if (!rawItem) {
      setToastMessage('This Wynk has no linked product');
      return;
    }
    const lockKey = `${reel.id}:${rawItem.id || rawItem.listingId}:${lockKeySuffix}`;
    if (addingLockRef.current.has(lockKey)) return;

    addingLockRef.current.add(lockKey);
    setIsAddingMap((prev) => ({ ...prev, [lockKey]: true }));

    try {
      let resolved = rawItem;
      let variantId =
        rawItem.primaryVariantId ||
        rawItem.variantId ||
        rawItem.variants?.find((v) => v?.isActive !== false && v?.inStock !== false)?.id ||
        rawItem.variants?.[0]?.id ||
        null;
      let branchId =
        rawItem.branchId ||
        rawItem.defaultBranchId ||
        rawItem.variants?.[0]?.branchId ||
        rawItem.vendor?.branches?.[0]?.id ||
        undefined;

      // Always verify listing details/stock from backend if variantId is missing
      if ((!variantId || variantId === rawItem.id) && (rawItem.id || rawItem.slug)) {
        const fresh = await catalogService.getListingById(rawItem.id || rawItem.slug);
        if (fresh) {
          resolved = normalizeListingItem(fresh, rawItem.isPrimary);
          const freshVar =
            resolved?.variants?.find((v) => v?.isActive !== false && v?.inStock !== false) ||
            resolved?.variants?.[0];
          variantId = freshVar?.id || resolved?.primaryVariantId || null;
          branchId = freshVar?.branchId || resolved?.branchId || branchId;
        }
      }

      if (!variantId) {
        throw new Error('This product does not have an active purchasable option');
      }
      if (resolved?.inStock === false || resolved?.availableQty === 0) {
        throw new Error(`${resolved.title || 'Product'} is currently out of stock`);
      }

      await addToCart(variantId, 1, branchId, undefined, { openDrawer: false });
      setToastMessage(`Added ${resolved.title || rawItem.title} to cart`);
    } catch (err) {
      setToastMessage(err?.message || 'Could not add product to cart');
    } finally {
      addingLockRef.current.delete(lockKey);
      setIsAddingMap((prev) => ({ ...prev, [lockKey]: false }));
    }
  };

  const handleOpenProductDetails = (item) => {
    if (!item) return;
    setSelectedProductForModal(item);
  };

  const currentBackdropThumb = reels[activeReelIndex]?.posterUrl || null;

  return (
    <div className="relative w-full h-[100dvh] bg-[var(--bg-main)] dark:bg-black flex justify-center items-center overflow-hidden select-none overscroll-none">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full bg-neutral-900/95 text-white border border-white/20 text-xs font-semibold backdrop-blur-md shadow-2xl max-w-[90vw] truncate"
        >
          {toastMessage}
        </div>
      )}

      {/* Ambient Desktop Backdrop */}
      {currentBackdropThumb && (
        <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-20 dark:opacity-25 blur-3xl scale-125 transition-opacity duration-700 hidden sm:block">
          <img
            src={currentBackdropThumb}
            alt=""
            className="w-full h-full object-cover"
          />
        </div>
      )}

      {/* Stage Container */}
      <div
        ref={containerRef}
        className="w-full max-w-[430px] h-[100dvh] overflow-y-scroll snap-y snap-mandatory no-scrollbar bg-neutral-950 relative z-10 overscroll-y-contain sm:border-x sm:border-[var(--border-line)]/60 shadow-2xl"
        style={{ scrollSnapType: 'y mandatory', overscrollBehaviorY: 'contain' }}
      >
        {isLoadingFeed ? (
          <div className="w-full h-[100dvh] flex items-center justify-center bg-[var(--bg-main)] text-[var(--text-main)] p-6">
            <WynkieLoader size="md" message="Loading Wynks..." />
          </div>
        ) : feedError ? (
          <div className="w-full h-[100dvh] flex flex-col items-center justify-center bg-[var(--bg-main)] text-[var(--text-main)] p-6 text-center space-y-3">
            <AlertCircle className="w-9 h-9 text-rose-500" />
            <div className="space-y-1">
              <h2 className="font-display font-bold text-base">Couldn't load Wynks</h2>
              <p className="text-xs text-[var(--text-muted)] max-w-xs">{feedError}</p>
            </div>
            <button
              type="button"
              onClick={() => loadReelsFeed()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        ) : reels.length === 0 ? (
          <div className="w-full h-[100dvh] flex flex-col items-center justify-center bg-[var(--bg-main)] text-[var(--text-main)] p-6 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-center">
              <Film className="w-7 h-7 text-[var(--brand-primary)]" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display font-bold text-base">No Wynks available</h2>
              <p className="text-xs text-[var(--text-muted)] max-w-xs">
                Short videos shared by local creators and neighborhood shops will appear here.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/discover')}
              className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95"
            >
              Explore local shops
            </button>
          </div>
        ) : (
          reels.map((reel, index) => {
            const isLiked = Boolean(reel.hasLiked);
            const isSaved = Boolean(reel.isSaved);
            const followStatus =
              (reel.followKey && followStatusMap[reel.followKey]) || reel.followStatus || 'NOT_FOLLOWING';
            const isFollowing = followStatus === 'FOLLOWING';
            const isRequested = followStatus === 'REQUESTED';

            const distanceFromActive = Math.abs(index - activeReelIndex);
            const isActiveSlide = distanceFromActive === 0;
            const isAdjacentSlide = distanceFromActive === 1;
            const shouldAttachVideoSrc = Boolean(
              reel.videoUrl && (isActiveSlide || (isAdjacentSlide && !conserveData))
            );
            const videoPreloadMode = isActiveSlide
              ? 'auto'
              : isAdjacentSlide && !conserveData
                ? 'metadata'
                : 'none';
            const hasVideoFailed = Boolean(videoErrorMap[reel.id]);
            const isVideoReady = Boolean(videoReadyMap[reel.id]);

            const isManuallyPaused = Boolean(isPausedMap[reel.id]);
            const isVideoPaused = isManuallyPaused || isHoldingToPause || (reduceMotion && isPausedMap[reel.id] !== false);
            const isDescExpanded = expandedDescReelId === reel.id;
            const isBundleExpanded = expandedBundleReelId === reel.id;

            const taggedList = reel.taggedProducts || [];
            const primaryProduct = resolvePrimaryTaggedProduct(reel);
            const primaryCartLockKey = `${reel.id}:${primaryProduct?.id || 'none'}:top`;
            const isAddingTopPrimary = Boolean(isAddingMap[primaryCartLockKey]);

            const shouldShowProductSuggestions =
              taggedList.length > 0 &&
              !hideProductSuggestions &&
              !isVideoPaused &&
              !isDescExpanded;

            return (
              <div
                key={reel.id}
                data-reel-index={index}
                data-reel-id={reel.id}
                className="reel-snap-item relative w-full h-[100dvh] snap-start snap-always shrink-0 flex flex-col justify-between overflow-hidden bg-black select-none"
              >
                {/* Poster / Instant Thumbnail Layer (visible while buffering or on video error) */}
                {reel.posterUrl && (!isVideoReady || hasVideoFailed || !shouldAttachVideoSrc) && (
                  <div className="absolute inset-0 w-full h-full pointer-events-none">
                    <SafeImage
                      src={reel.posterUrl}
                      alt={reel.caption || reel.creatorName}
                      placeholderType="reel"
                      className="w-full h-full object-cover"
                      iconClassName="w-12 h-12"
                      priority={isActiveSlide}
                      targetWidth={720}
                      widths={[480, 720]}
                      sizes="(max-width: 640px) 100vw, 430px"
                    />
                  </div>
                )}

                {/* Media Layer (Controlled Windowed Video or Fallback Poster Image) */}
                {reel.videoUrl && !hasVideoFailed ? (
                  <video
                    key={`${reel.id}-${videoRetryMap[reel.id] || 0}`}
                    ref={(el) => {
                      videoRefs.current[index] = el;
                    }}
                    src={shouldAttachVideoSrc ? reel.videoUrl : undefined}
                    poster={reel.posterUrl || undefined}
                    preload={videoPreloadMode}
                    autoPlay={isActiveSlide && !isVideoPaused}
                    loop
                    playsInline
                    muted={isMuted}
                    onLoadedData={() => {
                      setVideoReadyMap((prev) => ({ ...prev, [reel.id]: true }));
                      if (isActiveSlide && !isVideoPaused) {
                        const vid = videoRefs.current[index];
                        vid?.play?.()?.catch?.(() => {});
                      }
                    }}
                    onCanPlay={() => {
                      setVideoReadyMap((prev) => ({ ...prev, [reel.id]: true }));
                      if (isActiveSlide && !isVideoPaused) {
                        const vid = videoRefs.current[index];
                        if (vid && vid.paused) vid.play?.()?.catch?.(() => {});
                      }
                    }}
                    onError={() => {
                      setVideoErrorMap((prev) => ({ ...prev, [reel.id]: true }));
                    }}
                    className="absolute inset-0 w-full h-full object-cover cursor-pointer select-none"
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      if (suppressNextClickRef.current) {
                        suppressNextClickRef.current = false;
                        return;
                      }
                      toggleManualPlayPause(reel.id, index);
                    }}
                    onTouchStart={() => {
                      if (holdTimeoutRef.current) clearTimeout(holdTimeoutRef.current);
                      holdTimeoutRef.current = setTimeout(() => {
                        const video = videoRefs.current[index];
                        if (video && !video.paused) {
                          video.pause?.();
                        }
                        suppressNextClickRef.current = true;
                        setIsHoldingToPause(true);
                        setShowPauseIndicator(true);
                      }, 200);
                    }}
                    onTouchEnd={() => {
                      if (holdTimeoutRef.current) clearTimeout(holdTimeoutRef.current);
                      if (isHoldingToPause) {
                        setIsHoldingToPause(false);
                        setShowPauseIndicator(false);
                        const video = videoRefs.current[index];
                        if (video && !Boolean(isPausedMap[reel.id])) {
                          video.play?.()?.catch?.(() => {});
                        }
                        setTimeout(() => {
                          suppressNextClickRef.current = false;
                        }, 300);
                      }
                    }}
                    onTouchCancel={() => {
                      if (holdTimeoutRef.current) clearTimeout(holdTimeoutRef.current);
                      if (isHoldingToPause) {
                        setIsHoldingToPause(false);
                        setShowPauseIndicator(false);
                        suppressNextClickRef.current = false;
                        const video = videoRefs.current[index];
                        if (video && !Boolean(isPausedMap[reel.id])) {
                          video.play?.()?.catch?.(() => {});
                        }
                      }
                    }}
                  />
                ) : (
                  <div
                    className="absolute inset-0 w-full h-full cursor-pointer"
                    onClick={() => toggleManualPlayPause(reel.id, index)}
                  >
                    <SafeImage
                      src={reel.posterUrl}
                      alt={reel.caption || reel.creatorName}
                      placeholderType="reel"
                      className="w-full h-full object-cover"
                      iconClassName="w-12 h-12"
                      priority={isActiveSlide}
                      targetWidth={720}
                      widths={[480, 720]}
                      sizes="(max-width: 640px) 100vw, 430px"
                    />
                  </div>
                )}

                {/* Actionable Video Error Retry Control (keeps commerce & actions intact) */}
                {reel.videoUrl && hasVideoFailed && (
                  <div
                    className="absolute top-16 left-1/2 -translate-x-1/2 z-20"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setVideoErrorMap((prev) => ({ ...prev, [reel.id]: false }));
                        setVideoReadyMap((prev) => ({ ...prev, [reel.id]: false }));
                        setVideoRetryMap((prev) => ({
                          ...prev,
                          [reel.id]: (prev[reel.id] || 0) + 1,
                        }));
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/75 hover:bg-black/90 text-white border border-white/25 backdrop-blur-md text-[11px] font-semibold shadow-lg transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Video unavailable · Tap to retry</span>
                    </button>
                  </div>
                )}

                {/* Scrims for legibility over bright or dark videos */}
                <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-transparent to-black/90 pointer-events-none" />

                {/* Centered Subtle Pause Indicator */}
                {(isVideoPaused || (showPauseIndicator && activeReelIndex === index)) && (
                  <div className="absolute inset-0 z-25 flex items-center justify-center pointer-events-none animate-in zoom-in-75 fade-in duration-150">
                    <div className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white border border-white/20 shadow-2xl">
                      <Pause className="w-7 h-7 fill-white text-white" />
                    </div>
                  </div>
                )}

                {/* Temporary Sound State Indicator */}
                {showSoundIndicator && activeReelIndex === index && (
                  <div className="absolute inset-0 z-25 flex items-center justify-center pointer-events-none animate-in zoom-in-75 fade-in duration-150">
                    <div className="w-16 h-16 rounded-full bg-black/75 backdrop-blur-md flex items-center justify-center text-white border border-white/20 shadow-2xl">
                      {isMuted ? (
                        <VolumeX className="w-8 h-8 text-rose-400" />
                      ) : (
                        <Volume2 className="w-8 h-8 text-emerald-400" />
                      )}
                    </div>
                  </div>
                )}

                {/* UPPER ROW (#1): Cohesive Creator Identity + Right Controls with Safe-Area Spacing */}
                <div
                  className="relative z-20 px-3 flex items-center justify-between gap-2"
                  style={{ paddingTop: 'max(env(safe-area-inset-top), 0.75rem)' }}
                  onClick={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onTouchEnd={(e) => e.stopPropagation()}
                >
                  {/* Creator Pill: Avatar + Display Name + @Username + Follow */}
                  <div className="flex items-center gap-1.5 sm:gap-2 pl-1.5 pr-2 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/15 min-w-0 max-w-full shadow-lg">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (reel.creatorEntityId) {
                          openProfile(reel.creatorEntityId, reel.creatorEntityType);
                        }
                      }}
                      className="flex items-center gap-2 min-w-0 text-left focus:outline-none"
                    >
                      <div className="w-7 h-7 rounded-full overflow-hidden border border-white/40 shrink-0 bg-neutral-900">
                        <SafeImage
                          src={reel.creatorAvatar}
                          alt={reel.creatorName}
                          placeholderType={reel.isVendorPost ? 'store' : 'avatar'}
                          className="w-full h-full object-cover"
                          iconClassName="w-3.5 h-3.5"
                          targetWidth={96}
                        />
                      </div>
                      <div className="min-w-0 leading-tight max-w-[100px] sm:max-w-[140px]">
                        <div className="flex items-center gap-1">
                          <span className="font-bold text-xs text-white truncate drop-shadow">
                            {reel.creatorName}
                          </span>
                          {reel.isVerified && (
                            <BadgeCheck className="w-3 h-3 text-amber-400 shrink-0" />
                          )}
                        </div>
                        <div className="text-[10px] text-white/75 truncate">
                          @{reel.creatorHandle}
                        </div>
                      </div>
                    </button>

                    {!reel.isOwnPost && reel.creatorEntityId && followStatus !== 'SELF' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFollow(reel);
                        }}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-full border transition-all flex items-center gap-1 shrink-0 ${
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
                    )}
                  </div>

                  {/* Right Upper Controls: Sound Mute, Direct Primary Cart Add (#6), Three-Dot Menu (#2) */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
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
                      className="w-9 h-9 rounded-full bg-black/60 backdrop-blur-md text-white border border-white/15 hover:bg-black/80 transition-colors flex items-center justify-center shadow-sm"
                      aria-label={isMuted ? 'Unmute sound' : 'Mute sound'}
                    >
                      {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                    </button>

                    <button
                      type="button"
                      disabled={isAddingTopPrimary}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDirectAddToCart(primaryProduct, reel, 'top');
                      }}
                      className={`relative w-9 h-9 rounded-full backdrop-blur-md text-white border transition-colors flex items-center justify-center shadow-sm disabled:opacity-60 ${
                        primaryProduct
                          ? 'bg-black/60 border-white/15 hover:bg-black/80'
                          : 'bg-black/40 border-white/10 opacity-70'
                      }`}
                      title={
                        primaryProduct
                          ? `Quick add primary product: ${primaryProduct.title}`
                          : 'No linked product on this Wynk'
                      }
                      aria-label={
                        primaryProduct
                          ? `Add ${primaryProduct.title} to cart`
                          : 'No linked product to add to cart'
                      }
                    >
                      {isAddingTopPrimary ? (
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                      ) : (
                        <ShoppingBag className="w-4 h-4 text-white" />
                      )}
                      {primaryProduct && (
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-0.5 -right-0.5 min-w-[16px] h-4 rounded-full bg-[var(--brand-primary)] text-white text-[10px] font-extrabold flex items-center justify-center px-1 shadow"
                        >
                          +
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuReelId(reel.id);
                      }}
                      className="w-9 h-9 rounded-full bg-black/60 backdrop-blur-md text-white border border-white/15 hover:bg-black/80 transition-colors flex items-center justify-center shadow-sm"
                      aria-label="Wynk options"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* LOWER SECTION (#3, #4, #5): Strictly Non-Overlapping Column + Action Rail */}
                <div
                  className="relative z-20 px-3 pt-2 pb-[5.75rem] md:pb-6 flex items-end justify-between gap-2.5 pointer-events-none"
                  onClick={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onTouchEnd={(e) => e.stopPropagation()}
                >
                  {/* Bottom-Left Column: Floating Product Bundle strictly ABOVE Caption Block */}
                  <div className="flex-1 min-w-0 max-w-[calc(100%-4.25rem)] flex flex-col items-start gap-2.5">
                    {/* Single Product Bundle Slot (#3 & #4) */}
                    {shouldShowProductSuggestions && (
                      <div className="pointer-events-auto max-w-full">
                        <AnimatePresence mode="wait">
                          {isBundleExpanded ? (
                            <motion.div
                              key="expanded-bundle"
                              initial={{ opacity: 0, scale: 0.92, y: 12 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.92, y: 12 }}
                              transition={{ type: 'spring', damping: 24, stiffness: 300 }}
                              onWheel={(e) => e.stopPropagation()}
                              onTouchMove={(e) => e.stopPropagation()}
                              className="w-[min(17.5rem,100%)] max-h-[42dvh] flex flex-col bg-neutral-950/95 backdrop-blur-xl border border-[var(--brand-primary)]/50 rounded-2xl p-2.5 shadow-2xl space-y-2"
                            >
                              <div className="flex items-center justify-between pb-1.5 border-b border-white/15 shrink-0">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                                  <ShoppingBag className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                                  <span>Linked Products ({taggedList.length})</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExpandedBundleReelId(null);
                                  }}
                                  className="p-1 rounded-full text-white/70 hover:text-white transition-colors"
                                  aria-label="Collapse product bundle"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>

                              <div className="space-y-2 overflow-y-auto overscroll-contain pr-0.5 no-scrollbar">
                                {taggedList.map((item, idx) => {
                                  const isItemPrimary = primaryProduct?.id === item.id;
                                  const cardLockKey = `${reel.id}:${item.id}:card`;
                                  const isAddingCard = Boolean(isAddingMap[cardLockKey]);
                                  const cardOutOfStock =
                                    item.inStock === false || item.availableQty === 0;

                                  return (
                                    <motion.div
                                      key={item.id || idx}
                                      initial={{ opacity: 0, x: -10 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{ delay: idx * 0.04, type: 'spring', damping: 20 }}
                                      className="p-2 rounded-xl bg-white/5 border border-white/10 hover:border-[var(--brand-primary)]/60 transition-all flex items-center justify-between gap-2 shadow-sm"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => handleOpenProductDetails(item)}
                                        className="w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-white/10 bg-neutral-900"
                                      >
                                        <SafeImage
                                          src={item.image}
                                          alt={item.title}
                                          placeholderType="product"
                                          className="w-full h-full object-cover"
                                          iconClassName="w-4 h-4"
                                          targetWidth={128}
                                        />
                                      </button>

                                      <div
                                        className="min-w-0 flex-1 cursor-pointer"
                                        onClick={() => handleOpenProductDetails(item)}
                                      >
                                        <div className="flex items-center gap-1">
                                          <h5 className="text-xs font-semibold text-white truncate">
                                            {item.title}
                                          </h5>
                                          {isItemPrimary && taggedList.length > 1 && (
                                            <span className="px-1.5 py-0.5 rounded bg-[var(--brand-primary)]/20 border border-[var(--brand-primary)]/40 text-[9px] font-bold text-amber-300 shrink-0">
                                              Primary
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-1.5 text-[11px]">
                                          {item.price !== null ? (
                                            <span className="font-bold text-amber-300">
                                              ₹{item.price}
                                            </span>
                                          ) : (
                                            <span className="text-white/60">Price unavailable</span>
                                          )}
                                          {cardOutOfStock && (
                                            <span className="text-rose-400 font-semibold text-[10px]">
                                              Out of stock
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          disabled={isAddingCard || cardOutOfStock}
                                          onClick={() => handleDirectAddToCart(item, reel, 'card')}
                                          className="p-2 rounded-xl bg-[var(--brand-primary)] text-white hover:opacity-90 active:scale-95 transition-all shadow-md disabled:opacity-40"
                                          aria-label={`Add ${item.title} to cart`}
                                          title="Quick Add to Cart"
                                        >
                                          {isAddingCard ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                            <Plus className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenProductDetails(item)}
                                          className="px-2 py-1.5 rounded-lg text-[10px] font-bold bg-white/15 hover:bg-white/25 text-white transition-colors border border-white/10"
                                        >
                                          Details
                                        </button>
                                      </div>
                                    </motion.div>
                                  );
                                })}
                              </div>
                            </motion.div>
                          ) : (
                            /* Collapsed State (#3): ONLY floating square product tiles act as trigger — zero duplicate CTA button */
                            <motion.div
                              key="collapsed-bundle"
                              initial={{ opacity: 0, scale: 0.94 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.94 }}
                              className="relative w-[196px] sm:w-[214px] h-[142px] sm:h-[154px] pointer-events-none select-none"
                            >
                              {taggedList.slice(0, 4).map((item, k) => {
                                const staggeredOffsets = [
                                  { left: 4, bottom: 68, rotate: -5 },
                                  { left: 44, bottom: 44, rotate: 3 },
                                  { left: 82, bottom: 6, rotate: -2 },
                                  { left: 26, bottom: 8, rotate: 4 },
                                ];
                                const offset = staggeredOffsets[k] || staggeredOffsets[0];
                                const isTilePrimary = primaryProduct?.id === item.id;

                                return (
                                  <button
                                    key={item.id || k}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setExpandedBundleReelId(reel.id);
                                    }}
                                    className="wynkie-bob-card absolute w-[66px] h-[66px] sm:w-[74px] sm:h-[74px] rounded-[18px] border-[1.5px] border-white/85 bg-black/60 backdrop-blur-md overflow-hidden pointer-events-auto shadow-2xl transition-transform hover:scale-110 active:scale-95 group focus:outline-none"
                                    style={{
                                      left: `${offset.left}px`,
                                      bottom: `${offset.bottom}px`,
                                      transform: `rotate(${offset.rotate}deg)`,
                                      animationDelay: `${-k * 1.1}s`,
                                      zIndex: k + 1,
                                    }}
                                    aria-label={`Open linked product bundle (${item.title})`}
                                  >
                                    <SafeImage
                                      src={item.image}
                                      alt={item.title}
                                      placeholderType="product"
                                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                      iconClassName="w-5 h-5"
                                      targetWidth={160}
                                    />
                                    <div className="absolute right-1 bottom-1 w-5 h-5 rounded-full bg-black/75 backdrop-blur-sm border border-white/40 flex items-center justify-center text-white shadow-md">
                                      <ShoppingBag className="w-3 h-3 text-[var(--brand-primary)]" />
                                    </div>
                                    {item.price !== null && (
                                      <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-black/80 text-[9px] font-bold text-amber-300 border border-white/20 leading-none">
                                        ₹{item.price}
                                      </div>
                                    )}
                                    {isTilePrimary && taggedList.length > 1 && (
                                      <span
                                        className="sr-only"
                                      >
                                        Primary product
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )}

                    {/* Caption / Description Block (#5) — Strictly BELOW tiles */}
                    <div className="w-full pointer-events-auto text-white">
                      {isDescExpanded ? (
                        <div
                          onWheel={(e) => e.stopPropagation()}
                          onTouchMove={(e) => e.stopPropagation()}
                          className="max-h-[34dvh] overflow-y-auto overscroll-contain bg-black/75 backdrop-blur-md border border-white/15 rounded-2xl p-3 space-y-1.5 shadow-xl"
                        >
                          <p className="text-xs sm:text-sm font-medium leading-relaxed text-white break-words">
                            {reel.caption || 'No description'}
                          </p>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedDescReelId(null);
                            }}
                            className="text-[11px] font-bold text-amber-300 hover:text-amber-200 inline-flex items-center gap-0.5"
                          >
                            <span>Less</span>
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {reel.caption && (
                            <p className="text-xs sm:text-sm font-medium leading-snug drop-shadow-md line-clamp-2 break-words">
                              {reel.caption}
                            </p>
                          )}
                          {reel.caption && reel.caption.length >= 25 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedBundleReelId(null);
                                setExpandedDescReelId(reel.id);
                              }}
                              className="text-[11px] font-bold text-amber-300 hover:text-amber-200 inline-flex items-center gap-0.5"
                            >
                              <span>More</span>
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Side Social Action Rail */}
                  <div className="flex flex-col items-center gap-3 text-white shrink-0 pointer-events-auto">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleLike(reel);
                      }}
                      className="flex flex-col items-center gap-1 group focus:outline-none"
                      aria-label={isLiked ? 'Unlike' : 'Like'}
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
                      <span className="text-[11px] font-semibold">{reel.likeCount}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCommentReelId(reel.id);
                        setCommentsError('');
                        setIsCommentOpen(true);
                      }}
                      className="flex flex-col items-center gap-1 group focus:outline-none"
                      aria-label="Comments"
                    >
                      <div className="w-11 h-11 rounded-full bg-black/50 border border-white/10 flex items-center justify-center backdrop-blur-md text-white group-hover:bg-black/70 transition-all">
                        <MessageCircle className="w-5 h-5" />
                      </div>
                      <span className="text-[11px] font-semibold">{reel.commentCount}</span>
                    </button>

                    <button
                      type="button"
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

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleSave(reel);
                      }}
                      className="flex flex-col items-center gap-1 group focus:outline-none"
                      aria-label={isSaved ? 'Remove bookmark' : 'Bookmark'}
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
                      <span className="text-[11px] font-semibold">
                        {isSaved ? 'Saved' : 'Save'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Three-Dot Wynk Action Menu (#2) */}
      {menuReel && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150 overflow-hidden"
            style={{ zIndex: menuZIndex }}
            data-lenis-prevent
            onClick={() => setMenuReelId(null)}
          >
            <div
              className="w-full sm:max-w-xs bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl divide-y divide-[var(--border-line)] max-h-[82dvh] overflow-y-auto overscroll-contain"
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Wynk options"
            >
            <button
              type="button"
              onClick={() => {
                setMenuReelId(null);
                handleShare(menuReel);
              }}
              className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
            >
              <Share2 className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuReelId(null);
                handleCopyLink(menuReel);
              }}
              className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
            >
              <Copy className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>Copy link</span>
            </button>

            <button
              type="button"
              disabled={isUpdatingSuggestionPref}
              onClick={handleToggleHideProductSuggestions}
              className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {hideProductSuggestions ? (
                <>
                  <Eye className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Show product suggestions</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Hide product suggestions</span>
                </>
              )}
            </button>

            {menuReel.isOwnPost ? (
              <button
                type="button"
                onClick={() => {
                  const postId = menuReel.id;
                  setMenuReelId(null);
                  navigate(`/post/${postId}`);
                }}
                className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
              >
                <SlidersHorizontal className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>Manage post</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const target = menuReel;
                    setMenuReelId(null);
                    setReportReel(target);
                  }}
                  className="w-full p-3.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors"
                >
                  <Flag className="w-4 h-4 text-rose-500" />
                  <span>Report</span>
                </button>

                {menuReel.creatorEntityId && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = menuReel;
                      setMenuReelId(null);
                      setBlockConfirmReel(target);
                    }}
                    className="w-full p-3.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors"
                  >
                    <ShieldBan className="w-4 h-4 text-rose-500" />
                    <span>Block creator</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => setMenuReelId(null)}
              className="w-full p-3.5 text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
            >
              Cancel
            </button>
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Block Creator Confirmation Modal */}
      {blockConfirmReel && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4 overflow-hidden"
            style={{ zIndex: blockConfirmZIndex }}
            data-lenis-prevent
            onClick={() => {
              if (!isBlocking) setBlockConfirmReel(null);
            }}
          >
            <div
              className="w-full sm:max-w-sm bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3 text-center max-h-[85dvh] overflow-y-auto overscroll-contain"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Block creator confirmation"
            >
              <div className="w-10 h-10 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
                <ShieldBan className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-sm text-[var(--text-main)]">
                Block {blockConfirmReel.creatorName}?
              </h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                You will no longer see Wynks, posts, or updates from @{blockConfirmReel.creatorHandle},
                and any existing follow relationship will be removed.
              </p>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  disabled={isBlocking}
                  onClick={() => setBlockConfirmReel(null)}
                  className="flex-1 py-2.5 rounded-xl border border-[var(--border-line)] text-xs font-bold text-[var(--text-muted)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isBlocking}
                  onClick={handleConfirmBlockCreator}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  {isBlocking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm Block</span>
                </button>
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Real Report Moderation Dialog */}
      <ReportContentModal
        isOpen={Boolean(reportReel)}
        onClose={() => setReportReel(null)}
        targetType="SOCIAL_POST"
        targetId={reportReel?.id}
        targetLabel={reportReel ? `Wynk by ${reportReel.creatorName}` : 'this Wynk'}
        onReported={() => {
          setToastMessage('Thank you. Our team will check it');
        }}
      />

      {/* Authentic Product Detail Modal */}
      {selectedProductForModal && (
        <ProductDetailModal
          item={selectedProductForModal}
          onClose={() => setSelectedProductForModal(null)}
          onOpenVendor={(vendor) => {
            setSelectedProductForModal(null);
            if (vendor?.id || vendor?.slug) {
              navigate(`/shops/${vendor.slug || vendor.id}`);
            }
          }}
        />
      )}

      {/* Quick View Sheet */}
      <ReelQuickViewSheet
        product={quickViewProduct}
        isOpen={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onAddToCart={async (p) => {
          await addToCart(
            p.listingVariantId || p.variantId || p.id,
            p.quantity || 1,
            p.branchId,
            undefined,
            { openDrawer: false }
          );
          setToastMessage(`Added ${p.title} to cart`);
        }}
      />

      {/* Comments Drawer / Modal */}
      {isCommentOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm animate-in fade-in overflow-hidden"
            style={{ zIndex: commentZIndex }}
            data-lenis-prevent
            onClick={() => setIsCommentOpen(false)}
          >
            <div
              className="w-full max-w-md bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col max-h-[75dvh] overflow-hidden"
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Wynk comments"
            >
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)] shrink-0">
              <h3 className="font-display font-bold text-sm text-[var(--text-main)]">
                Comments ({(commentsByReel[commentReelId] || []).length})
              </h3>
              <button
                type="button"
                onClick={() => setIsCommentOpen(false)}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
                aria-label="Close comments"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain py-3 space-y-3 min-h-[160px]">
              {isLoadingComments ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-primary)]" />
                  <span>Loading comments...</span>
                </div>
              ) : (() => {
                const rawComments = commentsByReel[commentReelId] || [];
                const sortedComments = [...rawComments].sort((a, b) => {
                  if (a.isPinned && !b.isPinned) return -1;
                  if (!a.isPinned && b.isPinned) return 1;
                  return 0;
                });

                const activeReel = reels.find((r) => r.id === commentReelId);
                const isReelOwner = Boolean(activeReel?.isOwnPost);

                if (sortedComments.length === 0) {
                  return (
                    <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                      No comments yet. Start the conversation!
                    </div>
                  );
                }

                return sortedComments.map((c) => {
                  const isCreatorOfReel = Boolean(
                    activeReel &&
                      c.userId &&
                      (c.userId === activeReel.authorUserId || c.userId === activeReel.creatorEntityId)
                  );
                  const canDeleteComment = Boolean(
                    userId && (c.userId === userId || isReelOwner)
                  );

                  return (
                    <div
                      key={c.id}
                      className={`text-xs space-y-1 p-2.5 rounded-xl transition-colors ${
                        c.isPinned
                          ? 'bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/25'
                          : 'hover:bg-[var(--bg-secondary)]/50'
                      }`}
                    >
                      {c.isPinned && (
                        <div className="flex items-center gap-1 text-[10px] font-bold text-[var(--brand-primary)]">
                          <Pin className="w-3 h-3 fill-current rotate-45" />
                          <span>Pinned by creator</span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (c.userId) openProfile(c.userId, 'USER');
                            }}
                            className="font-bold text-[var(--text-main)] hover:text-[var(--brand-primary)] truncate"
                          >
                            {c.user}
                          </button>
                          {isCreatorOfReel && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[var(--brand-primary)] text-white text-[9px] font-extrabold uppercase tracking-wider shrink-0">
                              Creator
                            </span>
                          )}
                          <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                            {formatRelativeTime(c.createdAt, 'Recently')}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isReelOwner && (
                            <button
                              type="button"
                              onClick={() => handleTogglePinComment(c.id)}
                              className={`p-1 rounded-full transition-colors ${
                                c.isPinned
                                  ? 'text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/20'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                              }`}
                              title={c.isPinned ? 'Unpin comment' : 'Pin comment (max 3)'}
                              aria-label={c.isPinned ? 'Unpin comment' : 'Pin comment'}
                            >
                              {c.isPinned ? (
                                <PinOff className="w-3.5 h-3.5" />
                              ) : (
                                <Pin className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}

                          {canDeleteComment && (
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(c.id)}
                              className="p-1 rounded-full text-[var(--text-muted)] hover:text-rose-500 transition-colors"
                              aria-label="Delete comment"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleToggleCommentLike(c.id)}
                            className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-rose-500 transition-colors"
                            aria-label="Like comment"
                          >
                            <Heart
                              className={`w-3.5 h-3.5 ${
                                c.isLiked ? 'fill-rose-500 text-rose-500' : 'text-current'
                              }`}
                            />
                            {c.likeCount > 0 && (
                              <span className="font-semibold text-[10px]">{c.likeCount}</span>
                            )}
                          </button>
                        </div>
                      </div>

                      <p className="text-[var(--text-main)]/90 leading-relaxed break-words">
                        {c.text}
                      </p>
                    </div>
                  );
                });
              })()}
            </div>

            {commentsError && (
              <p className="text-[11px] text-rose-500 font-semibold pb-2">{commentsError}</p>
            )}

            <form
              onSubmit={handleAddComment}
              className="pt-3 border-t border-[var(--border-line)] flex gap-2 shrink-0"
            >
              <input
                type="text"
                placeholder={isAuthenticated ? 'Add a comment...' : 'Sign in to comment...'}
                value={newCommentText}
                onChange={(e) => setNewCommentText(e.target.value)}
                disabled={!isAuthenticated || isSubmittingComment}
                className="flex-1 px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
              <button
                type="submit"
                disabled={!isAuthenticated || !newCommentText.trim() || isSubmittingComment}
                className="p-2 rounded-xl bg-[var(--brand-primary)] text-white disabled:opacity-40 transition-opacity"
                aria-label="Post comment"
              >
                {isSubmittingComment ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </button>
            </form>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};

export default ReelsPage;
