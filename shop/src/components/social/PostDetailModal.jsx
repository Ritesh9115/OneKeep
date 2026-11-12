// =========================================================================
// WYNKIE — Post Detail View & Modal
// Full interactive detail dialog & standalone page route for viewing posts,
// managing comments (add/reply/like/pin/delete), tagged shopping items,
// and post lifecycle actions (Edit caption/visibility, Archive, Restore, Delete, Recover).
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Heart,
  MessageCircle,
  Bookmark,
  Share2,
  Copy,
  Flag,
  ShieldBan,
  Edit3,
  Archive,
  RotateCcw,
  Trash2,
  Pin,
  CornerDownRight,
  ShoppingBag,
  Check,
  Store,
  Clock,
  Globe,
  Users,
  Lock,
  Loader2,
  AlertCircle,
  Send,
} from 'lucide-react';
import { socialService } from '../../services/api/socialService';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useProfileModal } from '../../context/ProfileModalContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { SafeImage } from '../ui/ProductPlaceholder';
import { OverlayPortal } from '../ui/OverlayPortal';
import { ReportContentModal } from './ReportContentModal';
import { formatRelativeTime } from '../../utils/formatRelativeTime';

const VISIBILITY_OPTIONS = [
  { value: 'PUBLIC', label: 'Public', icon: Globe },
  { value: 'FOLLOWERS_ONLY', label: 'Followers only', icon: Users },
  { value: 'RESTRICTED', label: 'Private (Only me)', icon: Lock },
];

export const PostDetailContent = ({
  initialPost = null,
  postId = null,
  onClose,
  onPostUpdated,
  onPostRemoved,
  onSelectProduct,
}) => {
  const { isAuthenticated, openAuthModal, user } = useAuth();
  const { addToCart } = useCart();
  const { openProfile } = useProfileModal();

  const effectiveId = postId || initialPost?.id;

  const [post, setPost] = useState(initialPost);
  const [isLoadingPost, setIsLoadingPost] = useState(!initialPost && Boolean(effectiveId));
  const [loadError, setLoadError] = useState('');

  // Engagement state
  const [hasLiked, setHasLiked] = useState(Boolean(initialPost?.hasLiked || initialPost?.isLiked));
  const [likesCount, setLikesCount] = useState(Number(initialPost?.likeCount ?? initialPost?.likes ?? 0));
  const [isSaved, setIsSaved] = useState(Boolean(initialPost?.isSaved || initialPost?.isBookmarked));
  const [followStatus, setFollowStatus] = useState(
    initialPost?.followStatus || (initialPost?.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING')
  );
  const [addedProductId, setAddedProductId] = useState(null);

  // Comments
  const [comments, setComments] = useState([]);
  const [isLoadingComments, setIsLoadingComments] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [commentError, setCommentError] = useState('');

  // Lifecycle management
  const [isEditing, setIsEditing] = useState(false);
  const [editCaption, setEditCaption] = useState(initialPost?.caption || '');
  const [editVisibility, setEditVisibility] = useState(
    initialPost?.visibility && initialPost.visibility !== 'ARCHIVED' ? initialPost.visibility : 'PUBLIC'
  );
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmBlockOpen, setConfirmBlockOpen] = useState(false);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [isReportOpen, setIsReportOpen] = useState(false);

  const syncPostState = useCallback((p) => {
    if (!p) return;
    setPost(p);
    setHasLiked(Boolean(p.hasLiked ?? p.isLiked));
    setLikesCount(Number(p.likeCount ?? p.likes ?? 0));
    setIsSaved(Boolean(p.isSaved ?? p.isBookmarked));
    setFollowStatus(p.followStatus || (p.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING'));
    setEditCaption(p.caption || '');
    if (p.visibility && p.visibility !== 'ARCHIVED') {
      setEditVisibility(p.visibility);
    }
  }, []);

  useEffect(() => {
    if (!effectiveId) return;
    let mounted = true;
    const controller = new AbortController();

    if (!initialPost) setIsLoadingPost(true);
    setLoadError('');

    socialService
      .getPostById(effectiveId, controller.signal)
      .then((fetched) => {
        if (!mounted || !fetched) return;
        syncPostState(fetched);
      })
      .catch((err) => {
        if (!mounted || err?.name === 'AbortError') return;
        if (!initialPost) {
          setLoadError(err?.message || 'Unable to load this post.');
        }
      })
      .finally(() => {
        if (mounted) setIsLoadingPost(false);
      });

    setIsLoadingComments(true);
    socialService
      .getComments(effectiveId, controller.signal)
      .then((list) => {
        if (mounted && Array.isArray(list)) {
          setComments(list);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setIsLoadingComments(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [effectiveId, initialPost, syncPostState]);

  const showNotice = (msg) => {
    setFeedbackNotice(msg);
    setTimeout(() => setFeedbackNotice(''), 2500);
  };

  if (isLoadingPost) {
    return (
      <div className="p-10 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
        <span className="text-xs font-medium">Loading post details...</span>
      </div>
    );
  }

  if (loadError || !post) {
    return (
      <div className="p-8 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
        <h3 className="font-bold text-sm text-[var(--text-main)]">Post Unavailable</h3>
        <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto">
          {loadError || 'This post may have been deleted, archived, or restricted.'}
        </p>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold text-[var(--text-main)]"
          >
            Close
          </button>
        )}
      </div>
    );
  }

  const isMerchant = Boolean(post.authorVendorId || post.authorVendor);
  const isOwnPost = Boolean(
    post.isOwnPost ||
      post.followStatus === 'SELF' ||
      (user?.id &&
        (post.authorUserId === user.id ||
          (post.authorVendorId &&
            (user.vendorId === post.authorVendorId ||
              user.vendorScopes?.some((s) => s.vendorId === post.authorVendorId)))))
  );
  const isArchived = Boolean(post.archivedAt || post.visibility === 'ARCHIVED');
  const isDeleted = Boolean(post.deletedAt);

  const authorName =
    post.authorVendor?.tradeName ||
    post.authorVendor?.name ||
    post.authorUser?.fullName ||
    post.authorUser?.displayName ||
    post.author?.name ||
    'Local Neighbor';

  const authorHandle =
    post.authorVendor?.slug
      ? `@${post.authorVendor.slug}`
      : post.authorUser?.username
      ? `@${post.authorUser.username}`
      : post.author?.handle || '';

  const authorAvatar =
    post.authorVendor?.logoUrl ||
    post.authorUser?.avatarUrl ||
    post.author?.avatar ||
    null;

  const firstMedia = post.mediaItems?.[0]?.mediaAsset;
  const mediaUrl = firstMedia?.url || firstMedia?.thumbnailUrl || post.mediaUrl || post.image || null;
  const isVideo = Boolean(
    post.postType === 'REEL_VIDEO' ||
      firstMedia?.mimeType?.startsWith('video/') ||
      (typeof mediaUrl === 'string' && mediaUrl.includes('.mp4'))
  );

  const taggedProducts = Array.isArray(post.taggedProducts) && post.taggedProducts.length > 0
    ? post.taggedProducts
    : post.taggedProduct
    ? [post.taggedProduct]
    : [];

  const handleOpenAuthor = () => {
    onClose?.();
    if (isMerchant) {
      openProfile(post.authorVendorId || post.authorVendor?.id || post.authorVendor?.slug, 'VENDOR');
    } else {
      openProfile(post.authorUserId || post.authorUser?.id || post.authorUser?.username, 'USER');
    }
  };

  const handleToggleLike = async () => {
    if (!isAuthenticated) { openAuthModal(); return; }
    const prevLiked = hasLiked;
    const prevLikes = likesCount;
    setHasLiked(!prevLiked);
    setLikesCount(prevLiked ? Math.max(0, prevLikes - 1) : prevLikes + 1);
    try {
      const res = await socialService.toggleReaction(post.id, 'LIKE');
      const nextLiked = res?.isReacted !== undefined ? Boolean(res.isReacted) : res?.action === 'ADDED';
      const nextLikes = typeof res?.likeCount === 'number' ? res.likeCount : likesCount;
      setHasLiked(nextLiked);
      setLikesCount(nextLikes);
      onPostUpdated?.({ ...post, hasLiked: nextLiked, isLiked: nextLiked, likeCount: nextLikes });
    } catch {
      setHasLiked(prevLiked);
      setLikesCount(prevLikes);
    }
  };

  const handleToggleBookmark = async () => {
    if (!isAuthenticated) { openAuthModal(); return; }
    const prevSaved = isSaved;
    setIsSaved(!prevSaved);
    try {
      const res = await socialService.toggleBookmark(post.id);
      const nextSaved = res?.isBookmarked !== undefined ? Boolean(res.isBookmarked) : res?.action !== 'REMOVED';
      setIsSaved(nextSaved);
      if (!nextSaved) {
        onPostRemoved?.(post.id, 'UNBOOKMARKED');
      } else {
        onPostUpdated?.({ ...post, isSaved: nextSaved, isBookmarked: nextSaved });
      }
    } catch {
      setIsSaved(prevSaved);
    }
  };

  const handleToggleFollow = async () => {
    if (!isAuthenticated) { openAuthModal(); return; }
    const targetEntityId = isMerchant
      ? (post.authorVendorId || post.authorVendor?.id)
      : (post.authorUserId || post.authorUser?.id);
    if (!targetEntityId) return;

    const prevStatus = followStatus;
    const isCurrentlyFollowing = prevStatus === 'FOLLOWING' || prevStatus === 'REQUESTED';
    setFollowStatus(isCurrentlyFollowing ? 'NOT_FOLLOWING' : 'FOLLOWING');

    try {
      const res = await socialService.toggleFollow(targetEntityId, isMerchant ? 'VENDOR' : 'USER');
      const nextStatus =
        res?.status === 'PENDING'
          ? 'REQUESTED'
          : res?.status === 'ACCEPTED' || res?.following
          ? 'FOLLOWING'
          : 'NOT_FOLLOWING';
      setFollowStatus(nextStatus);
    } catch {
      setFollowStatus(prevStatus);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setIsActionLoading(true);
    setActionError('');
    try {
      const updated = await socialService.updatePost(post.id, {
        caption: editCaption.trim(),
        visibility: editVisibility,
      });
      syncPostState(updated);
      setIsEditing(false);
      showNotice('Post updated');
      onPostUpdated?.(updated);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to update post.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleArchiveToggle = async () => {
    setIsActionLoading(true);
    setActionError('');
    try {
      const updated = isArchived
        ? await socialService.restorePost(post.id)
        : await socialService.archivePost(post.id);
      syncPostState(updated);
      showNotice(isArchived ? 'Post restored to profile' : 'Post archived');
      if (isArchived) {
        onPostUpdated?.(updated);
      } else {
        onPostRemoved?.(post.id, 'ARCHIVED');
        onClose?.();
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to update archive status.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleSoftDelete = async () => {
    setIsActionLoading(true);
    setActionError('');
    try {
      await socialService.deletePost(post.id);
      setConfirmDeleteOpen(false);
      onPostRemoved?.(post.id, 'DELETED');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      }
      onClose?.();
    } catch (err) {
      setActionError(err?.message || 'Failed to delete post.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleRecover = async () => {
    setIsActionLoading(true);
    setActionError('');
    try {
      const restored = await socialService.recoverPost(post.id);
      syncPostState(restored);
      showNotice('Post recovered successfully');
      onPostUpdated?.(restored);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      }
    } catch (err) {
      setActionError(err?.message || 'Failed to recover post.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleBlockCreator = async () => {
    if (!isAuthenticated) { openAuthModal(); return; }
    const targetId = isMerchant
      ? (post.authorVendorId || post.authorVendor?.id)
      : (post.authorUserId || post.authorUser?.id);
    if (!targetId) return;

    setIsActionLoading(true);
    setActionError('');
    try {
      await socialService.blockTarget({
        targetId,
        targetType: isMerchant ? 'VENDOR' : 'USER',
      });
      setConfirmBlockOpen(false);
      onPostRemoved?.(post.id, 'BLOCKED');
      onClose?.();
    } catch (err) {
      setActionError(err?.message || 'Unable to block this account.');
    } finally {
      setIsActionLoading(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) { openAuthModal(); return; }
    const trimmed = commentText.trim();
    if (!trimmed || isSubmittingComment) return;

    setIsSubmittingComment(true);
    setCommentError('');
    try {
      const added = await socialService.addComment(post.id, trimmed, replyingTo?.id || undefined);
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
        const nextCount = Number(post.commentCount ?? comments.length) + 1;
        setPost((prev) => ({ ...prev, commentCount: nextCount }));
        onPostUpdated?.({ ...post, commentCount: nextCount });
      }
      setCommentText('');
      setReplyingTo(null);
    } catch (err) {
      setCommentError(err?.message || 'Failed to post comment.');
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleToggleCommentLike = async (commentId) => {
    if (!isAuthenticated) { openAuthModal(); return; }
    try {
      const res = await socialService.toggleCommentLike(commentId);
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...c,
                isLiked: Boolean(res?.isLiked),
                likeCount: typeof res?.likeCount === 'number' ? res.likeCount : (c.likeCount || 0) + (res?.isLiked ? 1 : -1),
              }
            : c
        )
      );
    } catch (err) {
      setCommentError(err?.message || 'Unable to update comment reaction.');
    }
  };

  const handlePinComment = async (comment) => {
    try {
      const nextPinned = !comment.isPinned;
      await socialService.setCommentPinned(post.id, comment.id, nextPinned);
      setComments((prev) =>
        [...prev.map((c) => (c.id === comment.id ? { ...c, isPinned: nextPinned } : c))].sort(
          (a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned))
        )
      );
    } catch (err) {
      setCommentError(err?.message || 'Unable to update pin state.');
    }
  };

  const handleDeleteComment = async (commentId, parentCommentId = null) => {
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
      const nextCount = Math.max(0, Number(post.commentCount ?? comments.length) - 1);
      setPost((prev) => ({ ...prev, commentCount: nextCount }));
      onPostUpdated?.({ ...post, commentCount: nextCount });
    } catch (err) {
      setCommentError(err?.message || 'Unable to delete comment.');
    }
  };

  const handleCopyLink = () => {
    const url = `${window.location.origin}/post/${post.id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    showNotice('Post link copied');
  };

  const handleShare = () => {
    const url = `${window.location.origin}/post/${post.id}`;
    if (navigator.share) {
      navigator.share({ title: `${authorName} on WYNKIE`, text: post.caption || '', url }).catch(() => {});
    } else {
      handleCopyLink();
    }
  };

  const handleQuickAddProduct = async (product) => {
    const variantId =
      product.primaryVariantId || product.variantId || product.variants?.[0]?.id || product.id;
    const branchId =
      product.branchId || product.defaultBranchId || product.branchBalances?.[0]?.branchId;
    if (!variantId) return;
    try {
      setActionError('');
      await addToCart(variantId, 1, branchId);
      setAddedProductId(product.id);
      setTimeout(() => setAddedProductId(null), 1600);
    } catch (err) {
      setActionError(err?.message || 'Unable to add item to cart.');
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="p-4 border-b border-[var(--border-line)] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleOpenAuthor}
          className="flex items-center gap-2.5 min-w-0 text-left group"
        >
          <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border-line)] shrink-0">
            <SafeImage
              src={authorAvatar}
              alt={authorName}
              placeholderType={isMerchant ? 'store' : 'avatar'}
              className="w-full h-full object-cover"
              iconClassName="w-4 h-4"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-sm text-[var(--text-main)] group-hover:text-[var(--brand-primary)] truncate">
                {authorName}
              </span>
              {isMerchant && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-[var(--brand-glow)] text-[var(--brand-primary)]">
                  <Store className="w-2.5 h-2.5" />
                  SHOP
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              {authorHandle && <span>{authorHandle}</span>}
              {authorHandle && <span>•</span>}
              <span>{formatRelativeTime(post.createdAt, post.timeAgo || 'Recently')}</span>
              {post.visibility && post.visibility !== 'PUBLIC' && (
                <>
                  <span>•</span>
                  <span className="capitalize">{post.visibility.toLowerCase().replace(/_/g, ' ')}</span>
                </>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          {!isOwnPost && (
            <button
              type="button"
              onClick={handleToggleFollow}
              className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all ${
                followStatus === 'FOLLOWING'
                  ? 'bg-[var(--bg-secondary)] text-[var(--text-main)] border border-[var(--border-line)]'
                  : followStatus === 'REQUESTED'
                  ? 'bg-amber-500/15 text-amber-600 border border-amber-500/30'
                  : 'bg-[var(--brand-primary)] text-white'
              }`}
            >
              {followStatus === 'FOLLOWING'
                ? 'Following'
                : followStatus === 'REQUESTED'
                ? 'Requested'
                : 'Follow'}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
              aria-label="Close post details"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
        {feedbackNotice && (
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold text-center">
            {feedbackNotice}
          </div>
        )}

        {actionError && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {/* Media */}
        {mediaUrl && (
          <div className="rounded-2xl overflow-hidden bg-black border border-[var(--border-line)] max-h-[420px] flex items-center justify-center">
            {isVideo ? (
              <video
                src={mediaUrl}
                controls
                playsInline
                className="w-full max-h-[420px] object-contain"
              />
            ) : (
              <SafeImage
                src={mediaUrl}
                alt={post.caption || authorName}
                placeholderType="product"
                className="w-full max-h-[420px] object-contain"
                iconClassName="w-10 h-10"
              />
            )}
          </div>
        )}

        {/* Action Bar */}
        <div className="flex items-center justify-between border-b border-[var(--border-line)] pb-3">
          <div className="flex items-center gap-4 text-[var(--text-muted)]">
            <button
              type="button"
              onClick={handleToggleLike}
              className={`flex items-center gap-1.5 text-xs font-bold transition-colors ${
                hasLiked ? 'text-rose-500' : 'hover:text-[var(--text-main)]'
              }`}
              aria-label={hasLiked ? 'Unlike post' : 'Like post'}
            >
              <Heart className={`w-5 h-5 ${hasLiked ? 'fill-rose-500' : ''}`} />
              <span>{likesCount}</span>
            </button>

            <span className="flex items-center gap-1.5 text-xs font-bold">
              <MessageCircle className="w-5 h-5" />
              <span>{post.commentCount ?? comments.length}</span>
            </span>

            <button
              type="button"
              onClick={handleShare}
              className="hover:text-[var(--text-main)]"
              aria-label="Share post"
            >
              <Share2 className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="hover:text-[var(--text-main)]"
              aria-label="Copy link"
            >
              <Copy className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleToggleBookmark}
            className={`p-1.5 rounded-full transition-colors ${
              isSaved ? 'text-[var(--brand-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
            aria-label={isSaved ? 'Remove Bookmark' : 'Save Bookmark'}
          >
            <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-[var(--brand-primary)]' : ''}`} />
          </button>
        </div>

        {/* Owner Edit Form OR Caption */}
        {isEditing ? (
          <form onSubmit={handleSaveEdit} className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text-main)]">Edit Post Details</span>
              <span className="text-[10px] text-[var(--text-muted)]">Media cannot be replaced</span>
            </div>
            <textarea
              rows={3}
              maxLength={2200}
              value={editCaption}
              onChange={(e) => setEditCaption(e.target.value)}
              placeholder="Write a caption..."
              className="w-full rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] p-2.5 text-xs text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)] resize-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {VISIBILITY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = editVisibility === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setEditVisibility(opt.value)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 border transition-colors ${
                      active
                        ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                        : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-line)]'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                disabled={isActionLoading}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isActionLoading}
                className="px-4 py-1.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold disabled:opacity-50"
              >
                {isActionLoading ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        ) : (
          post.caption && (
            <p className="text-sm text-[var(--text-main)] leading-relaxed whitespace-pre-line">
              <span className="font-bold mr-1.5">{authorName}</span>
              {post.caption}
            </p>
          )
        )}

        {/* Owner Lifecycle Controls / Viewer Moderation Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {isOwnPost ? (
            <>
              {!isDeleted && (
                <button
                  type="button"
                  onClick={() => setIsEditing((v) => !v)}
                  disabled={isActionLoading}
                  className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              )}
              {!isDeleted && (
                <button
                  type="button"
                  onClick={handleArchiveToggle}
                  disabled={isActionLoading}
                  className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 flex items-center gap-1.5"
                >
                  {isArchived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                  <span>{isArchived ? 'Restore to Profile' : 'Archive'}</span>
                </button>
              )}
              {isDeleted ? (
                <button
                  type="button"
                  onClick={handleRecover}
                  disabled={isActionLoading}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Recover Post</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  disabled={isActionLoading}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs font-bold text-rose-500 hover:bg-rose-500/20 flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => (isAuthenticated ? setIsReportOpen(true) : openAuthModal())}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5"
              >
                <Flag className="w-3.5 h-3.5" />
                <span>Report</span>
              </button>
              <button
                type="button"
                onClick={() => (isAuthenticated ? setConfirmBlockOpen(true) : openAuthModal())}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-muted)] hover:text-rose-500 flex items-center gap-1.5"
              >
                <ShieldBan className="w-3.5 h-3.5" />
                <span>Block {isMerchant ? 'Store' : 'Account'}</span>
              </button>
            </>
          )}
        </div>

        {/* Inline Confirm Delete */}
        {confirmDeleteOpen && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2">
            <p className="text-xs font-bold text-[var(--text-main)]">Move post to Recently Deleted?</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              This post will be removed from feeds immediately and can be recovered from Settings/Archive within 30 days.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSoftDelete}
                disabled={isActionLoading}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold"
              >
                {isActionLoading ? 'Deleting...' : 'Move to Trash'}
              </button>
            </div>
          </div>
        )}

        {/* Inline Confirm Block */}
        {confirmBlockOpen && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2">
            <p className="text-xs font-bold text-[var(--text-main)]">Block {authorName}?</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              You will stop seeing posts from {authorName}, existing follows will be removed, and they cannot message or interact with your posts.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setConfirmBlockOpen(false)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBlockCreator}
                disabled={isActionLoading}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold"
              >
                {isActionLoading ? 'Blocking...' : 'Confirm Block'}
              </button>
            </div>
          </div>
        )}

        {/* Tagged Products */}
        {taggedProducts.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Featured Products
            </h4>
            {taggedProducts.map((product) => {
              const isAdded = addedProductId === product.id;
              return (
                <div
                  key={product.id}
                  onClick={() => onSelectProduct?.(product)}
                  className="p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between gap-3 cursor-pointer hover:border-[var(--brand-primary)]/40"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl overflow-hidden bg-[var(--bg-card)] shrink-0">
                      <SafeImage
                        src={product.thumbnailUrl || product.image || null}
                        alt={product.title || 'Product'}
                        placeholderType="product"
                        className="w-full h-full object-cover"
                        iconClassName="w-4 h-4"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--text-main)] truncate">
                        {product.title}
                      </div>
                      {product.price != null && (
                        <div className="text-xs font-bold text-[var(--brand-primary)]">
                          ₹{Number(product.price).toLocaleString('en-IN')}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleQuickAddProduct(product);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 ${
                      isAdded ? 'bg-emerald-600 text-white' : 'bg-[var(--brand-primary)] text-white'
                    }`}
                  >
                    {isAdded ? <Check className="w-3.5 h-3.5" /> : <ShoppingBag className="w-3.5 h-3.5" />}
                    <span>{isAdded ? 'Added' : 'Add'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Comments Section */}
        <div className="space-y-3 pt-2 border-t border-[var(--border-line)]">
          <h4 className="text-xs font-bold text-[var(--text-main)]">
            Comments ({comments.length})
          </h4>

          {commentError && (
            <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs">
              {commentError}
            </div>
          )}

          {isLoadingComments ? (
            <div className="py-4 flex justify-center text-[var(--text-muted)]">
              <Loader2 className="w-4 h-4 animate-spin" />
            </div>
          ) : comments.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] italic">
              No comments yet. Start the conversation!
            </p>
          ) : (
            <div className="space-y-2.5">
              {comments.map((c) => {
                const cName = c.authorUser?.fullName || c.authorUser?.displayName || 'Neighbor';
                const cId = c.authorUserId || c.userId || c.authorUser?.id;
                const canDelete = Boolean(user?.id && (cId === user.id || isOwnPost));
                return (
                  <div
                    key={c.id}
                    className="p-2.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] space-y-1.5"
                  >
                    <div className="flex items-start gap-2">
                      <div className="w-7 h-7 rounded-full overflow-hidden bg-[var(--bg-card)] shrink-0">
                        <SafeImage
                          src={c.authorUser?.avatarUrl || null}
                          alt={cName}
                          placeholderType="avatar"
                          className="w-full h-full object-cover"
                          iconClassName="w-3.5 h-3.5"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => cId && openProfile(cId, 'USER')}
                              className="font-bold text-[var(--text-main)] hover:text-[var(--brand-primary)] truncate"
                            >
                              {cName}
                            </button>
                            {c.isPinned && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--brand-glow)] text-[var(--brand-primary)] text-[9px] font-bold">
                                <Pin className="w-2.5 h-2.5" />
                                Pinned
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                            {formatRelativeTime(c.createdAt, 'Recently')}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-main)] mt-0.5 leading-relaxed">
                          {c.commentText || c.text}
                        </p>
                        <div className="flex items-center gap-3 mt-1.5 text-[11px] font-semibold text-[var(--text-muted)]">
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
                            className="hover:text-[var(--text-main)] flex items-center gap-1"
                          >
                            <CornerDownRight className="w-3 h-3" />
                            <span>Reply</span>
                          </button>
                          {isOwnPost && (
                            <button
                              type="button"
                              onClick={() => handlePinComment(c)}
                              className={`hover:text-[var(--brand-primary)] flex items-center gap-1 ${c.isPinned ? 'text-[var(--brand-primary)]' : ''}`}
                            >
                              <Pin className="w-3 h-3" />
                              <span>{c.isPinned ? 'Unpin' : 'Pin'}</span>
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => handleDeleteComment(c.id)}
                              className="hover:text-rose-500 flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Replies */}
                    {Array.isArray(c.replies) && c.replies.length > 0 && (
                      <div className="ml-8 pl-3 border-l-2 border-[var(--border-line)] space-y-2 pt-1">
                        {c.replies.map((r) => {
                          const rName = r.authorUser?.fullName || r.authorUser?.displayName || 'Neighbor';
                          const rId = r.authorUserId || r.userId || r.authorUser?.id;
                          const canDelReply = Boolean(user?.id && (rId === user.id || isOwnPost));
                          return (
                            <div key={r.id} className="text-xs space-y-0.5">
                              <div className="flex items-center justify-between gap-2 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => rId && openProfile(rId, 'USER')}
                                  className="font-bold text-[var(--text-main)] hover:text-[var(--brand-primary)]"
                                >
                                  {rName}
                                </button>
                                <span className="text-[var(--text-muted)]">
                                  {formatRelativeTime(r.createdAt, 'Recently')}
                                </span>
                              </div>
                              <p className="text-[var(--text-main)]">{r.commentText || r.text}</p>
                              {canDelReply && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(r.id, c.id)}
                                  className="text-[10px] font-semibold text-[var(--text-muted)] hover:text-rose-500"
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
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add Comment Bar */}
      <form onSubmit={handleAddComment} className="p-3 border-t border-[var(--border-line)] bg-[var(--bg-card)] space-y-1.5">
        {replyingTo && (
          <div className="flex items-center justify-between text-[11px] text-[var(--brand-primary)] px-1">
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
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder={replyingTo ? `Reply to ${replyingTo.authorName}...` : 'Add a comment...'}
            className="flex-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] px-3 py-2 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
          />
          <button
            type="submit"
            disabled={!commentText.trim() || isSubmittingComment}
            className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold disabled:opacity-40 flex items-center gap-1"
          >
            {isSubmittingComment ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Post</span>
          </button>
        </div>
      </form>

      <ReportContentModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        targetType="SOCIAL_POST"
        targetId={post.id}
        targetLabel={`post by ${authorName}`}
      />
    </div>
  );
};

export const PostDetailModal = ({
  isOpen,
  onClose,
  post,
  postId,
  onPostUpdated,
  onPostRemoved,
  onSelectProduct,
}) => {
  const { zIndex } = useBodyScrollLock(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150 overflow-hidden"
        style={{ zIndex }}
        onClick={onClose}
        data-lenis-prevent
      >
        <div
          className="w-full sm:max-w-xl bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden overscroll-contain"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-label="Post details"
        >
          <PostDetailContent
            initialPost={post}
            postId={postId}
            onClose={onClose}
            onPostUpdated={onPostUpdated}
            onPostRemoved={onPostRemoved}
            onSelectProduct={onSelectProduct}
          />
        </div>
      </div>
    </OverlayPortal>
  );
};

export default PostDetailModal;
