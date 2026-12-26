// =========================================================================
// WYNKIE — Social Post Card Component
// Instagram-inspired feed card with real author attribution, follow state,
// owner lifecycle menu (Edit/Archive/Delete), viewer moderation (Report/Block),
// interactive comments (reply/like/pin/delete), and discrete product pill.
// =========================================================================

import React, { useState, useEffect, useRef } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Store,
  Clock,
  ShoppingBag,
  Check,
  MoreHorizontal,
  Copy,
  Flag,
  Info,
  Edit3,
  Archive,
  Trash2,
  ShieldBan,
  Pin,
  CornerDownRight,
  Globe,
  Users,
  Lock,
  Loader2,
  RefreshCw,
  Film,
} from 'lucide-react';
import { socialService } from '../../../services/api/socialService';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';
import { useProfileModal } from '../../../context/ProfileModalContext';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { ReportContentModal } from '../../../components/social/ReportContentModal';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { formatRelativeTime } from '../../../utils/formatRelativeTime';
import {
  extractPostPosterUrl,
  isVideoMediaUrl,
  optimizeImageUrl,
  shouldConserveNetworkData,
} from '../../../utils/mediaTransform';

const VISIBILITY_OPTIONS = [
  { value: 'PUBLIC', label: 'Public', icon: Globe },
  { value: 'FOLLOWERS_ONLY', label: 'Followers only', icon: Users },
  { value: 'RESTRICTED', label: 'Only me', icon: Lock },
];

export const SocialPostCard = ({
  post,
  isPriorityMedia = false,
  onSelectProduct,
  onSelectVendor,
  onPostUpdated,
  onPostRemoved,
}) => {
  const { isAuthenticated, openAuthModal, user } = useAuth();
  const { addToCart } = useCart();
  const { openProfile } = useProfileModal();

  // Core post state (updates cleanly after edits)
  const [captionState, setCaptionState] = useState(post.caption || post.text || post.content || '');
  const [visibilityState, setVisibilityState] = useState(post.visibility || 'PUBLIC');

  // Like state
  const [likes, setLikes] = useState(post.likeCount ?? post.likes ?? 0);
  const [hasLiked, setHasLiked] = useState(Boolean(post.hasLiked ?? post.isLiked));
  const [isLiking, setIsLiking] = useState(false);

  // Bookmark / Save state
  const [isSaved, setIsSaved] = useState(Boolean(post.isSaved ?? post.isBookmarked));
  const [isSaving, setIsSaving] = useState(false);

  // Follow state
  const initialFollowStatus =
    post.followStatus || (post.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING');
  const [followStatus, setFollowStatus] = useState(initialFollowStatus);
  const isFollowing = followStatus === 'FOLLOWING' || followStatus === 'REQUESTED';

  // Menus & moderation / lifecycle modals
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuToast, setMenuToast] = useState('');
  const [menuError, setMenuError] = useState('');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editCaption, setEditCaption] = useState(captionState);
  const [editVisibility, setEditVisibility] = useState(
    visibilityState !== 'ARCHIVED' ? visibilityState : 'PUBLIC'
  );
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmBlockOpen, setConfirmBlockOpen] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);

  // Expandable caption state
  const [isCaptionExpanded, setIsCaptionExpanded] = useState(false);

  // Comments state
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState(post.recentComments || []);
  const [commentCount, setCommentCount] = useState(
    Number(post.commentCount ?? post.comments ?? post.recentComments?.length ?? 0)
  );
  const [newComment, setNewComment] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [commentError, setCommentError] = useState('');

  // Quick Add Feedback
  const [addedProductId, setAddedProductId] = useState(null);

  const { zIndex: menuZIndex } = useBodyScrollLock(isMenuOpen, () => setIsMenuOpen(false));
  const { zIndex: editZIndex } = useBodyScrollLock(isEditOpen, () => setIsEditOpen(false));

  useEffect(() => {
    setCaptionState(post.caption || post.text || post.content || '');
    setVisibilityState(post.visibility || 'PUBLIC');
    setLikes(post.likeCount ?? post.likes ?? 0);
    setHasLiked(Boolean(post.hasLiked ?? post.isLiked));
    setIsSaved(Boolean(post.isSaved ?? post.isBookmarked));
    setFollowStatus(post.followStatus || (post.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'));
    setCommentCount(Number(post.commentCount ?? post.comments ?? post.recentComments?.length ?? 0));
  }, [post]);

  const authorName =
    (typeof post.author === 'string' ? post.author : post.author?.name) ||
    post.authorVendor?.tradeName ||
    post.authorVendor?.name ||
    post.authorUser?.fullName ||
    post.authorUser?.displayName ||
    'Local Neighbor';

  const authorHandle =
    post.author?.handle ||
    (post.authorVendor?.slug ? `@${post.authorVendor.slug}` : null) ||
    (post.authorUser?.username ? `@${post.authorUser.username}` : null) ||
    (authorName ? `@${authorName.toLowerCase().replace(/\s+/g, '')}` : '@neighbor');

  const authorAvatar =
    post.author?.avatar ||
    post.authorUser?.avatarUrl ||
    post.authorVendor?.logoUrl ||
    post.avatar ||
    null;

  const isMerchant = Boolean(post.authorVendorId || post.authorVendor || post.isMerchant);

  const isOwnPost = Boolean(
    post.isOwnPost ||
      post.followStatus === 'SELF' ||
      (user?.id &&
        (post.authorUserId === user.id ||
          post.authorUser?.id === user.id ||
          (post.authorVendorId &&
            (user.vendorId === post.authorVendorId ||
              user.vendorScopes?.some((s) => s.vendorId === post.authorVendorId)))))
  );

  const firstMediaAsset = post.mediaItems?.[0]?.mediaAsset;
  const mediaUrl =
    firstMediaAsset?.url ||
    firstMediaAsset?.thumbnailUrl ||
    post.mediaUrl ||
    post.image ||
    null;

  const isVideo = Boolean(
    post.postType === 'REEL_VIDEO' ||
      firstMediaAsset?.mimeType?.startsWith('video/') ||
      isVideoMediaUrl(mediaUrl)
  );
  const rawPosterUrl = extractPostPosterUrl(post);
  const posterUrl = rawPosterUrl
    ? optimizeImageUrl(rawPosterUrl, { width: 720, quality: 76 })
    : null;

  const mediaContainerRef = useRef(null);
  const [isMediaNearViewport, setIsMediaNearViewport] = useState(
    () => typeof IntersectionObserver === 'undefined' || isPriorityMedia
  );
  const [videoLoadFailed, setVideoLoadFailed] = useState(false);
  const [videoRetryNonce, setVideoRetryNonce] = useState(0);

  useEffect(() => {
    setVideoLoadFailed(false);
  }, [mediaUrl]);

  useEffect(() => {
    if (!isVideo || isMediaNearViewport) return undefined;
    const node = mediaContainerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setIsMediaNearViewport(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsMediaNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isVideo, isMediaNearViewport]);

  const captionText = captionState;
  const shouldTruncate = captionText.length > 120 && !isCaptionExpanded;
  const displayedCaption = shouldTruncate ? `${captionText.slice(0, 120)}...` : captionText;

  const targetEntityId =
    post.authorVendorId ||
    post.authorVendor?.id ||
    post.authorUserId ||
    post.authorUser?.id;

  const handleToggleLike = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (isLiking) return;
    setIsLiking(true);

    const prevLiked = hasLiked;
    const prevCount = likes;
    const optimisticLiked = !prevLiked;
    const optimisticCount = prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1;
    setHasLiked(optimisticLiked);
    setLikes(optimisticCount);

    try {
      if (post.id && typeof socialService.toggleReaction === 'function') {
        const res = await socialService.toggleReaction(post.id, 'LIKE');
        if (res) {
          const isActed = res.isReacted !== undefined ? Boolean(res.isReacted) : res.action === 'ADDED';
          const serverLikes = typeof res.likeCount === 'number' ? res.likeCount : optimisticCount;
          setHasLiked(isActed);
          setLikes(serverLikes);
          onPostUpdated?.({ ...post, hasLiked: isActed, isLiked: isActed, likeCount: serverLikes });
        }
      }
    } catch {
      setHasLiked(prevLiked);
      setLikes(prevCount);
    } finally {
      setIsLiking(false);
    }
  };

  const handleToggleBookmark = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (isSaving) return;
    setIsSaving(true);

    const prevSaved = isSaved;
    setIsSaved(!prevSaved);

    try {
      if (post.id && typeof socialService.toggleBookmark === 'function') {
        const res = await socialService.toggleBookmark(post.id);
        if (res) {
          const bookmarked =
            res.isBookmarked !== undefined
              ? Boolean(res.isBookmarked)
              : res.action !== 'REMOVED';
          setIsSaved(bookmarked);
          onPostUpdated?.({ ...post, isSaved: bookmarked, isBookmarked: bookmarked });
        }
      }
    } catch {
      setIsSaved(prevSaved);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleFollow = async (e) => {
    e.stopPropagation();
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    const prevStatus = followStatus;
    const nextOptimistic =
      prevStatus === 'FOLLOWING' || prevStatus === 'REQUESTED' ? 'NOT_FOLLOWING' : 'FOLLOWING';
    setFollowStatus(nextOptimistic);

    try {
      if (targetEntityId && typeof socialService.toggleFollow === 'function') {
        const res = await socialService.toggleFollow(targetEntityId, isMerchant ? 'VENDOR' : 'USER');
        if (res) {
          const serverStatus =
            res.status === 'PENDING'
              ? 'REQUESTED'
              : res.status === 'ACCEPTED' || res.status === 'FOLLOWING' || res.following
              ? 'FOLLOWING'
              : 'NOT_FOLLOWING';
          setFollowStatus(serverStatus);
        }
      }
    } catch {
      setFollowStatus(prevStatus);
    }
  };

  const handleCopyLink = () => {
    const postUrl = `${window.location.origin}/post/${post.id || 'community'}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(postUrl).catch(() => {});
    }
    setMenuToast('Link copied to clipboard');
    setTimeout(() => {
      setMenuToast('');
      setIsMenuOpen(false);
    }, 1200);
  };

  const handleShare = () => {
    const postUrl = `${window.location.origin}/post/${post.id || 'community'}`;
    if (navigator.share) {
      navigator
        .share({
          title: `Post by ${authorName} on WYNKIE`,
          text: captionText || 'Check out this post on WYNKIE',
          url: postUrl,
        })
        .catch(() => {});
      setIsMenuOpen(false);
    } else {
      handleCopyLink();
    }
  };

  const handleOpenEdit = () => {
    setEditCaption(captionText);
    setEditVisibility(visibilityState !== 'ARCHIVED' ? visibilityState : 'PUBLIC');
    setMenuError('');
    setIsMenuOpen(false);
    setIsEditOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!post.id || typeof socialService.updatePost !== 'function') return;
    setIsActionLoading(true);
    setMenuError('');
    try {
      const updated = await socialService.updatePost(post.id, {
        caption: editCaption.trim(),
        visibility: editVisibility,
      });
      const nextCaption = updated?.caption ?? editCaption.trim();
      const nextVis = updated?.visibility ?? editVisibility;
      setCaptionState(nextCaption);
      setVisibilityState(nextVis);
      setIsEditOpen(false);
      onPostUpdated?.({ ...post, ...updated, caption: nextCaption, visibility: nextVis });
    } catch (err) {
      setMenuError(err?.message || 'Unable to save post updates.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleArchivePost = async () => {
    if (!post.id || typeof socialService.archivePost !== 'function') return;
    setIsActionLoading(true);
    setMenuError('');
    try {
      await socialService.archivePost(post.id);
      setIsMenuOpen(false);
      onPostRemoved?.(post.id, 'ARCHIVED');
    } catch (err) {
      setMenuError(err?.message || 'Unable to archive post.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleDeletePost = async () => {
    if (!post.id || typeof socialService.deletePost !== 'function') return;
    setIsActionLoading(true);
    setMenuError('');
    try {
      await socialService.deletePost(post.id);
      setConfirmDeleteOpen(false);
      setIsMenuOpen(false);
      onPostRemoved?.(post.id, 'DELETED');
    } catch (err) {
      setMenuError(err?.message || 'Unable to delete post.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleBlockCreator = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!targetEntityId || typeof socialService.blockTarget !== 'function') return;
    setIsActionLoading(true);
    setMenuError('');
    try {
      await socialService.blockTarget({
        targetId: targetEntityId,
        targetType: isMerchant ? 'VENDOR' : 'USER',
      });
      setConfirmBlockOpen(false);
      setIsMenuOpen(false);
      onPostRemoved?.(post.id, 'BLOCKED');
    } catch (err) {
      setMenuError(err?.message || 'Unable to block account.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleReportClick = () => {
    if (!isAuthenticated) {
      setIsMenuOpen(false);
      openAuthModal();
      return;
    }
    setIsMenuOpen(false);
    setIsReportOpen(true);
  };

  const handleToggleComments = () => {
    const nextState = !showComments;
    setShowComments(nextState);
    setCommentError('');
    if (nextState && post.id && typeof socialService.getComments === 'function') {
      socialService
        .getComments(post.id)
        .then((list) => {
          if (Array.isArray(list)) setComments(list);
        })
        .catch(() => {});
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (!newComment.trim() || isSubmittingComment) return;

    setIsSubmittingComment(true);
    setCommentError('');
    const text = newComment.trim();

    try {
      const added = await socialService.addComment(post.id, text, replyingTo?.id || undefined);
      if (added) {
        if (replyingTo?.id) {
          setComments((prev) =>
            prev.map((c) =>
              c.id === replyingTo.id
                ? { ...c, replies: [...(c.replies || []), added] }
                : c
            )
          );
        } else {
          setComments((prev) => [...prev, { ...added, replies: added.replies || [] }]);
        }
        const nextCount = commentCount + 1;
        setCommentCount(nextCount);
        onPostUpdated?.({ ...post, commentCount: nextCount });
      }
      setNewComment('');
      setReplyingTo(null);
      setShowComments(true);
    } catch (err) {
      setCommentError(err?.message || 'Failed to add comment.');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleToggleCommentLike = async (commentId) => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (typeof socialService.toggleCommentLike !== 'function') return;
    try {
      const res = await socialService.toggleCommentLike(commentId);
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...c,
                isLiked: Boolean(res?.isLiked),
                likeCount:
                  typeof res?.likeCount === 'number'
                    ? res.likeCount
                    : Math.max(0, (c.likeCount || 0) + (res?.isLiked ? 1 : -1)),
              }
            : c
        )
      );
    } catch (err) {
      setCommentError(err?.message || 'Unable to update comment reaction.');
    }
  };

  const handleTogglePinComment = async (comment) => {
    if (!isOwnPost || typeof socialService.setCommentPinned !== 'function') return;
    try {
      const nextPinned = !comment.isPinned;
      await socialService.setCommentPinned(post.id, comment.id, nextPinned);
      setComments((prev) =>
        [...prev.map((c) => (c.id === comment.id ? { ...c, isPinned: nextPinned } : c))].sort(
          (a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned))
        )
      );
    } catch (err) {
      setCommentError(err?.message || 'Unable to update pinned comment.');
    }
  };

  const handleDeleteComment = async (commentId, parentCommentId = null) => {
    if (typeof socialService.deleteComment !== 'function') return;
    try {
      await socialService.deleteComment(commentId);
      if (parentCommentId) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === parentCommentId
              ? { ...c, replies: (c.replies || []).filter((r) => r.id !== commentId) }
              : c
          )
        );
      } else {
        setComments((prev) => prev.filter((c) => c.id !== commentId));
      }
      const nextCount = Math.max(0, commentCount - 1);
      setCommentCount(nextCount);
      onPostUpdated?.({ ...post, commentCount: nextCount });
    } catch (err) {
      setCommentError(err?.message || 'Unable to delete comment.');
    }
  };

  const handleQuickAddToCart = async (e, product) => {
    e.stopPropagation();
    const variantId =
      product.primaryVariantId ||
      product.variantId ||
      product.variants?.[0]?.id ||
      product.id;
    const branchId =
      product.branchId ||
      product.defaultBranchId ||
      product.branchBalances?.[0]?.branchId;

    if (!variantId) return;
    try {
      await addToCart(variantId, 1, branchId);
      setAddedProductId(product.id || variantId);
      setTimeout(() => setAddedProductId(null), 1800);
    } catch {
      // CartContext surfaces error state where active
    }
  };

  const handleOpenAuthorProfile = () => {
    if (isMerchant || post.authorVendorId || post.authorVendor?.id) {
      const vendorId = post.authorVendorId || post.authorVendor?.id || post.author?.handle || authorName;
      if (onSelectVendor) {
        onSelectVendor(vendorId, authorName);
      } else {
        openProfile(vendorId, 'VENDOR');
      }
    } else {
      const userIdent =
        post.authorUserId ||
        post.authorUser?.id ||
        post.authorUser?.username ||
        (authorHandle ? authorHandle.replace('@', '') : authorName);
      openProfile(userIdent, 'USER');
    }
  };

  const postTimeLabel = post.time || post.timeAgo || formatRelativeTime(post.createdAt, 'Recently');

  return (
    <article className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xs hover:border-[var(--brand-primary)]/20 transition-all select-none">
      {/* 1. CREATOR HEADER */}
      <div className="p-3 sm:p-3.5 flex items-center justify-between">
        <div
          className="flex items-center gap-2.5 cursor-pointer min-w-0"
          onClick={handleOpenAuthorProfile}
        >
          <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--bg-secondary)] ring-1 ring-[var(--border-line)] shrink-0">
            <SafeImage
              src={authorAvatar}
              alt={authorName}
              placeholderType={isMerchant ? 'store' : 'avatar'}
              className="w-full h-full object-cover"
              iconClassName="w-4 h-4"
              targetWidth={96}
              loading={isPriorityMedia ? 'eager' : 'lazy'}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] hover:text-[var(--brand-primary)] transition-colors truncate leading-tight">
                {authorName}
              </h4>
              {isMerchant && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20">
                  <Store className="w-2.5 h-2.5" />
                  SHOP
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <span>{authorHandle}</span>
              <span>•</span>
              <span className="flex items-center gap-0.5">
                <Clock className="w-2.5 h-2.5" />
                {postTimeLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Right Header Actions: Follow Button & Three-Dot Menu */}
        <div className="flex items-center gap-2 shrink-0">
          {!isOwnPost && (
            <button
              type="button"
              onClick={handleToggleFollow}
              className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                followStatus === 'FOLLOWING'
                  ? 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-rose-500 border border-[var(--border-line)]'
                  : followStatus === 'REQUESTED'
                  ? 'bg-amber-500/15 text-amber-600 border border-amber-500/30'
                  : 'text-[var(--brand-primary)] hover:bg-[var(--brand-glow)] active:scale-95'
              }`}
              aria-label={isFollowing ? 'Following creator' : 'Follow creator'}
            >
              {followStatus === 'FOLLOWING'
                ? 'Following'
                : followStatus === 'REQUESTED'
                ? 'Requested'
                : 'Follow'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuError('');
              setConfirmDeleteOpen(false);
              setConfirmBlockOpen(false);
              setIsMenuOpen(true);
            }}
            className="p-1.5 rounded-full hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Post options"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 2. MEDIA PRESENTATION */}
      {mediaUrl && (
        <div
          ref={mediaContainerRef}
          className="relative aspect-square sm:aspect-[4/5] bg-[var(--bg-secondary)] overflow-hidden"
        >
          {isVideo ? (
            videoLoadFailed ? (
              <div className="relative w-full h-full">
                {posterUrl ? (
                  <SafeImage
                    src={posterUrl}
                    alt={captionText || authorName}
                    placeholderType="reel"
                    className="w-full h-full object-cover"
                    targetWidth={720}
                    loading={isPriorityMedia ? 'eager' : 'lazy'}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-neutral-900 text-white/60">
                    <Film className="w-10 h-10" />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/45 flex flex-col items-center justify-center gap-2 p-4 text-center">
                  <p className="text-xs font-semibold text-white">Video preview unavailable</p>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoLoadFailed(false);
                      setVideoRetryNonce((n) => n + 1);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold border border-white/20 backdrop-blur-sm transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry video</span>
                  </button>
                </div>
              </div>
            ) : !isMediaNearViewport ? (
              <div className="relative w-full h-full bg-neutral-900">
                {posterUrl ? (
                  <SafeImage
                    src={posterUrl}
                    alt={captionText || authorName}
                    placeholderType="reel"
                    className="w-full h-full object-cover select-none"
                    iconClassName="w-10 h-10"
                    priority={isPriorityMedia}
                    targetWidth={720}
                    widths={[480, 720]}
                    sizes="(max-width: 640px) 100vw, 600px"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/50">
                    <Film className="w-10 h-10" />
                  </div>
                )}
                <div className="absolute top-3 right-3 p-1.5 rounded-full bg-black/60 text-white backdrop-blur-xs">
                  <Film className="w-3.5 h-3.5" />
                </div>
              </div>
            ) : (
              <video
                key={`${mediaUrl}-${videoRetryNonce}`}
                src={mediaUrl}
                poster={posterUrl || undefined}
                preload={shouldConserveNetworkData() ? 'none' : 'metadata'}
                controls
                playsInline
                onError={() => setVideoLoadFailed(true)}
                className="w-full h-full object-cover"
              />
            )
          ) : (
            <SafeImage
              src={mediaUrl}
              alt={captionText || authorName}
              placeholderType="product"
              className="w-full h-full object-cover select-none"
              iconClassName="w-10 h-10"
              priority={isPriorityMedia}
              targetWidth={720}
              widths={[480, 720, 1080]}
              sizes="(max-width: 640px) 100vw, 600px"
            />
          )}
        </div>
      )}

      {/* 3. ACTION ROW */}
      <div className="p-3 sm:p-3.5 pb-2 flex items-center justify-between text-[var(--text-muted)]">
        <div className="flex items-center gap-4">
          {/* Like */}
          <button
            type="button"
            onClick={handleToggleLike}
            className={`flex items-center gap-1.5 font-semibold transition-all active:scale-90 ${
              hasLiked ? 'text-rose-500 font-bold' : 'hover:text-[var(--text-main)]'
            }`}
            aria-label={hasLiked ? 'Unlike' : 'Like'}
          >
            <Heart
              className={`w-5 h-5 sm:w-6 sm:h-6 transition-transform ${
                hasLiked ? 'fill-rose-500 scale-110' : ''
              }`}
            />
            <span className="text-xs">{likes}</span>
          </button>

          {/* Comment */}
          <button
            type="button"
            onClick={handleToggleComments}
            className="flex items-center gap-1.5 font-semibold hover:text-[var(--text-main)] transition-colors active:scale-95"
            aria-label="Comments"
          >
            <MessageCircle className="w-5 h-5 sm:w-6 sm:h-6" />
            <span className="text-xs">{commentCount}</span>
          </button>

          {/* Share */}
          <button
            type="button"
            onClick={handleShare}
            className="flex items-center gap-1 font-semibold hover:text-[var(--text-main)] transition-colors active:scale-95"
            aria-label="Share post"
          >
            <Share2 className="w-5 h-5 sm:w-6 sm:h-6" />
          </button>
        </div>

        {/* Bookmark / Save */}
        <button
          type="button"
          onClick={handleToggleBookmark}
          className={`p-1.5 rounded-full transition-colors active:scale-90 ${
            isSaved ? 'text-[var(--brand-primary)]' : 'hover:text-[var(--text-main)]'
          }`}
          aria-label={isSaved ? 'Remove Bookmark' : 'Save Bookmark'}
          title={isSaved ? 'Saved' : 'Save Post'}
        >
          <Bookmark className={`w-5 h-5 sm:w-6 sm:h-6 ${isSaved ? 'fill-[var(--brand-primary)]' : ''}`} />
        </button>
      </div>

      {/* 4. CAPTION & EXPANDABLE TEXT */}
      <div className="px-3 sm:px-3.5 pb-2.5 space-y-1">
        {captionText && (
          <p className="text-xs sm:text-sm text-[var(--text-main)] leading-relaxed">
            <span className="font-bold mr-1.5 text-[var(--text-main)]">{authorName}</span>
            <span>{displayedCaption}</span>
            {shouldTruncate && (
              <button
                type="button"
                onClick={() => setIsCaptionExpanded(true)}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)] font-semibold text-xs ml-1 focus:outline-none"
              >
                ... more
              </button>
            )}
          </p>
        )}
      </div>

      {/* 5. TAGGED PRODUCT DISCRETE PILL */}
      {(post.taggedProduct || post.product) && (
        <div className="px-3 sm:px-3.5 pb-2.5">
          {(() => {
            const product = post.taggedProduct || post.product;
            const isAdded = addedProductId === product.id;

            return (
              <div
                onClick={() => onSelectProduct?.(product)}
                className="p-2 sm:p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between gap-3 cursor-pointer hover:border-[var(--brand-primary)]/40 transition-all group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl overflow-hidden bg-[var(--bg-card)] border border-[var(--border-line)] shrink-0">
                    <SafeImage
                      src={product.thumbnailUrl || product.image || posterUrl || (!isVideo ? mediaUrl : null) || null}
                      alt={product.title || 'Tagged product'}
                      placeholderType="product"
                      className="w-full h-full object-cover"
                      iconClassName="w-4 h-4"
                      targetWidth={96}
                    />
                  </div>
                  <div className="min-w-0">
                    <h5 className="font-semibold text-xs text-[var(--text-main)] group-hover:text-[var(--brand-primary)] truncate transition-colors">
                      {product.title}
                    </h5>
                    {product.price != null && (
                      <span className="text-xs font-bold text-[var(--brand-primary)]">
                        ₹{Number(product.price).toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => handleQuickAddToCart(e, product)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all shrink-0 ${
                    isAdded
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[var(--brand-primary)] text-white hover:opacity-90 shadow-xs'
                  }`}
                  aria-label={`Add ${product.title} to cart`}
                >
                  {isAdded ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Added</span>
                    </>
                  ) : (
                    <>
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </>
                  )}
                </button>
              </div>
            );
          })()}
        </div>
      )}

      {/* 6. COMMENT PREVIEW & TOGGLE */}
      <div className="px-3 sm:px-3.5 pb-3">
        {commentCount > 0 && (
          <button
            type="button"
            onClick={handleToggleComments}
            className="text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] font-medium mb-1.5 block focus:outline-none"
          >
            {showComments ? 'Hide comments' : (Number(commentCount) === 1 ? 'View 1 comment' : `View all ${commentCount} comments`)}
          </button>
        )}

        {commentError && (
          <p className="text-[11px] text-rose-500 font-medium mb-1">{commentError}</p>
        )}

        {replyingTo && (
          <div className="flex items-center justify-between text-[11px] text-[var(--brand-primary)] pb-1">
            <span>Replying to {replyingTo.authorName}</span>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Inline Comment Input */}
        <form onSubmit={handleAddComment} className="flex items-center gap-2 pt-1 border-t border-[var(--border-line)]/40">
          <input
            type="text"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder={replyingTo ? `Reply to ${replyingTo.authorName}...` : 'Add a comment...'}
            className="flex-1 text-xs bg-transparent text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none py-1"
          />
          {newComment.trim() && (
            <button
              type="submit"
              disabled={isSubmittingComment}
              className="text-xs font-bold text-[var(--brand-primary)] hover:opacity-80 transition-opacity"
            >
              Post
            </button>
          )}
        </form>
      </div>

      {/* 7. EXPANDABLE COMMENTS THREAD */}
      {showComments && (
        <div className="p-3 sm:p-3.5 bg-[var(--bg-secondary)]/50 border-t border-[var(--border-line)] space-y-2">
          <div className="space-y-2 max-h-60 overflow-y-auto overscroll-contain pr-1">
            {comments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] italic text-center py-2">
                No comments yet. Start the conversation!
              </p>
            ) : (
              comments.map((c, i) => {
                const cName =
                  (typeof c.author === 'string' ? c.author : c.author?.name) ||
                  c.authorUser?.fullName ||
                  c.authorUser?.displayName ||
                  'Neighbor';
                const cId = c.authorUserId || c.userId || c.authorUser?.id;
                const canDelete = Boolean(user?.id && (cId === user.id || isOwnPost));

                return (
                  <div
                    key={c.id || `c-${i}`}
                    className="text-xs bg-[var(--bg-card)] p-2.5 rounded-xl border border-[var(--border-line)] space-y-1.5"
                  >
                    <div className="flex items-start gap-2">
                      <div className="w-6 h-6 rounded-full overflow-hidden bg-[var(--bg-secondary)] shrink-0 mt-0.5">
                        <SafeImage
                          src={c.authorUser?.avatarUrl || null}
                          alt={cName}
                          placeholderType="avatar"
                          className="w-full h-full object-cover"
                          iconClassName="w-3 h-3"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-center text-[10px] font-bold text-[var(--text-muted)] gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="hover:underline cursor-pointer hover:text-[var(--brand-primary)] truncate"
                              onClick={() => openProfile(cId || cName, 'USER')}
                            >
                              {cName}
                            </span>
                            {c.isPinned && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--brand-glow)] text-[var(--brand-primary)] text-[9px] font-bold">
                                <Pin className="w-2.5 h-2.5" />
                                Pinned
                              </span>
                            )}
                          </div>
                          <span className="shrink-0">
                            {formatRelativeTime(c.createdAt, 'Recently')}
                          </span>
                        </div>
                        <p className="text-[var(--text-main)] leading-relaxed mt-0.5">
                          {c.commentText || c.text}
                        </p>
                        {c.id && (
                          <div className="flex items-center gap-3 mt-1 text-[10px] font-semibold text-[var(--text-muted)]">
                            <button
                              type="button"
                              onClick={() => handleToggleCommentLike(c.id)}
                              className={`flex items-center gap-1 ${c.isLiked ? 'text-rose-500' : 'hover:text-[var(--text-main)]'}`}
                              aria-label="Like comment"
                            >
                              <Heart className={`w-3 h-3 ${c.isLiked ? 'fill-rose-500' : ''}`} />
                              <span>{c.likeCount || 0}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyingTo({ id: c.id, authorName: cName })}
                              className="hover:text-[var(--text-main)] flex items-center gap-0.5"
                            >
                              <CornerDownRight className="w-3 h-3" />
                              <span>Reply</span>
                            </button>
                            {isOwnPost && (
                              <button
                                type="button"
                                onClick={() => handleTogglePinComment(c)}
                                className={`hover:text-[var(--brand-primary)] flex items-center gap-0.5 ${c.isPinned ? 'text-[var(--brand-primary)]' : ''}`}
                              >
                                <Pin className="w-3 h-3" />
                                <span>{c.isPinned ? 'Unpin' : 'Pin'}</span>
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteComment(c.id)}
                                className="hover:text-rose-500 flex items-center gap-0.5"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {Array.isArray(c.replies) && c.replies.length > 0 && (
                      <div className="ml-7 pl-2.5 border-l border-[var(--border-line)] space-y-1.5">
                        {c.replies.map((r) => {
                          const rName = r.authorUser?.fullName || r.authorUser?.displayName || 'Neighbor';
                          const rId = r.authorUserId || r.userId || r.authorUser?.id;
                          const canDelReply = Boolean(user?.id && (rId === user.id || isOwnPost));
                          return (
                            <div key={r.id} className="text-[11px] space-y-0.5">
                              <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                                <span
                                  className="font-bold cursor-pointer hover:text-[var(--brand-primary)]"
                                  onClick={() => rId && openProfile(rId, 'USER')}
                                >
                                  {rName}
                                </span>
                                <span>{formatRelativeTime(r.createdAt, 'Recently')}</span>
                              </div>
                              <p className="text-[var(--text-main)]">{r.commentText || r.text}</p>
                              {canDelReply && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(r.id, c.id)}
                                  className="text-[10px] text-[var(--text-muted)] hover:text-rose-500 font-semibold"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 8. OPTIONS MODAL SHEET */}
      {isMenuOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 select-none animate-in fade-in duration-150 overflow-hidden"
            style={{ zIndex: menuZIndex }}
            data-lenis-prevent
            onClick={() => setIsMenuOpen(false)}
          >
            <div
              className="w-full sm:max-w-xs bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[85dvh] overflow-y-auto overscroll-contain divide-y divide-[var(--border-line)]"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label="Post options"
            >
            {menuToast ? (
              <div className="p-5 text-center text-xs font-semibold text-[var(--brand-primary)]">
                {menuToast}
              </div>
            ) : confirmDeleteOpen ? (
              <div className="p-4 space-y-3 text-center">
                <p className="text-xs font-bold text-[var(--text-main)]">Move post to Recently Deleted?</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Hidden immediately and recoverable from your Archive/Trash settings for 30 days.
                </p>
                {menuError && <p className="text-[11px] text-rose-500">{menuError}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(false)}
                    className="flex-1 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold text-[var(--text-muted)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDeletePost}
                    disabled={isActionLoading}
                    className="flex-1 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold"
                  >
                    {isActionLoading ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            ) : confirmBlockOpen ? (
              <div className="p-4 space-y-3 text-center">
                <p className="text-xs font-bold text-[var(--text-main)]">Block {authorName}?</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Posts from {authorName} will be hidden and existing follow ties removed.
                </p>
                {menuError && <p className="text-[11px] text-rose-500">{menuError}</p>}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmBlockOpen(false)}
                    className="flex-1 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold text-[var(--text-muted)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleBlockCreator}
                    disabled={isActionLoading}
                    className="flex-1 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold"
                  >
                    {isActionLoading ? 'Blocking...' : 'Confirm Block'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {menuError && (
                  <div className="p-3 text-center text-[11px] text-rose-500 font-semibold">
                    {menuError}
                  </div>
                )}

                {isOwnPost && (
                  <>
                    <button
                      type="button"
                      onClick={handleOpenEdit}
                      className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
                    >
                      <Edit3 className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span>Edit Caption & Visibility</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleArchivePost}
                      disabled={isActionLoading}
                      className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
                    >
                      <Archive className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span>Archive Post</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpen(true)}
                      className="w-full p-3.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors"
                    >
                      <Trash2 className="w-4 h-4 text-rose-500" />
                      <span>Delete Post</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
                >
                  <Copy className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Copy Link</span>
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
                >
                  <Share2 className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Share to...</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    handleOpenAuthorProfile();
                  }}
                  className="w-full p-3.5 text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center justify-center gap-2 transition-colors"
                >
                  <Info className="w-4 h-4 text-[var(--text-muted)]" />
                  <span>About this account</span>
                </button>

                {!isOwnPost && (
                  <>
                    <button
                      type="button"
                      onClick={handleReportClick}
                      className="w-full p-3.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors"
                    >
                      <Flag className="w-4 h-4 text-rose-500" />
                      <span>Report</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBlockOpen(true)}
                      className="w-full p-3.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors"
                    >
                      <ShieldBan className="w-4 h-4 text-rose-500" />
                      <span>Block {isMerchant ? 'Store' : 'Account'}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setIsMenuOpen(false)}
                  className="w-full p-3.5 text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
                >
                  Cancel
                </button>
              </>
            )}
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* 9. OWNER EDIT MODAL */}
      {isEditOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 overflow-hidden"
            style={{ zIndex: editZIndex }}
            data-lenis-prevent
            onClick={() => setIsEditOpen(false)}
          >
            <form
              onSubmit={handleSaveEdit}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[88dvh] overflow-y-auto overscroll-contain"
              role="dialog"
              aria-modal="true"
              aria-label="Edit post"
            >
            <div className="flex items-center justify-between border-b border-[var(--border-line)] pb-3">
              <div>
                <h3 className="font-display font-bold text-sm text-[var(--text-main)]">Edit Post</h3>
                <p className="text-[11px] text-[var(--text-muted)]">Photos and videos cannot be changed after posting</p>
              </div>
              <button
                type="button"
                onClick={() => setIsEditOpen(false)}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
                aria-label="Close edit post"
              >
                ×
              </button>
            </div>

            <textarea
              rows={4}
              maxLength={2200}
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              placeholder="Write a caption..."
              className="w-full rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] p-3 text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
            />

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-[var(--text-muted)]">Who can see this post</span>
              <div className="flex flex-wrap gap-2">
                {VISIBILITY_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = editVisibility === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setEditVisibility(opt.value)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                        active
                          ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                          : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border-[var(--border-line)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {menuError && <p className="text-xs text-rose-500">{menuError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsEditOpen(false)}
                disabled={isActionLoading}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isActionLoading}
                className="px-5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                {isActionLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Changes</span>
              </button>
            </div>
            </form>
          </div>
        </OverlayPortal>
      )}

      {/* 10. REAL REPORT MODAL */}
      <ReportContentModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        targetType="SOCIAL_POST"
        targetId={post.id}
        targetLabel={`post by ${authorName}`}
      />
    </article>
  );
};

export default SocialPostCard;
