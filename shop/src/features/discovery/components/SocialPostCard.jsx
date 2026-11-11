// =========================================================================
// WYNKIE — Social Post Card Component
// Instagram-inspired feed card with creator header, follow action, options menu,
// clean 4:5/1:1 media, action row, expandable caption, and discrete product pill
// =========================================================================

import React, { useState } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Store,
  Clock,
  Send,
  ShoppingBag,
  Check,
  MoreHorizontal,
  Copy,
  Flag,
  Info,
  X,
} from 'lucide-react';
import { socialService } from '../../../services/api/socialService';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';
import { useProfileModal } from '../../../context/ProfileModalContext';

export const SocialPostCard = ({ post, onSelectProduct, onSelectVendor }) => {
  const { isAuthenticated, openAuthModal, user } = useAuth();
  const { addToCart } = useCart();
  const { openProfile } = useProfileModal();

  // Like state
  const [likes, setLikes] = useState(post.likeCount || post.likes || 0);
  const [hasLiked, setHasLiked] = useState(post.hasLiked || false);
  const [isLiking, setIsLiking] = useState(false);

  // Bookmark / Save state
  const [isSaved, setIsSaved] = useState(post.isSaved || false);
  const [isSaving, setIsSaving] = useState(false);

  // Follow state
  const [isFollowing, setIsFollowing] = useState(post.isFollowing || false);

  // Options menu modal / sheet state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuToast, setMenuToast] = useState('');

  // Expandable caption state
  const [isCaptionExpanded, setIsCaptionExpanded] = useState(false);

  // Comments state
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState(post.recentComments || []);
  const [newComment, setNewComment] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);

  // Quick Add Feedback
  const [addedProductId, setAddedProductId] = useState(null);

  const authorName =
    (typeof post.author === 'string' ? post.author : post.author?.name) ||
    post.authorVendor?.tradeName ||
    post.authorVendor?.name ||
    post.authorUser?.fullName ||
    post.authorUser?.displayName ||
    'Local Neighbor';

  const authorHandle =
    post.author?.handle ||
    post.authorUser?.username ||
    (authorName ? `@${authorName.toLowerCase().replace(/\s+/g, '')}` : '@neighbor');

  const authorAvatar =
    post.author?.avatar ||
    post.authorUser?.avatarUrl ||
    post.authorVendor?.logoUrl ||
    post.avatar ||
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

  const isMerchant = Boolean(post.authorVendorId || post.authorVendor || post.isMerchant);

  const mediaUrl =
    post.mediaItems?.[0]?.mediaAsset?.url ||
    post.mediaItems?.[0]?.mediaAsset?.thumbnailUrl ||
    post.image;

  const captionText = post.caption || post.text || post.content || '';
  const shouldTruncate = captionText.length > 120 && !isCaptionExpanded;
  const displayedCaption = shouldTruncate ? `${captionText.slice(0, 120)}...` : captionText;

  const handleToggleLike = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (isLiking) return;
    setIsLiking(true);

    const prevLiked = hasLiked;
    const prevCount = likes;
    setHasLiked(!prevLiked);
    setLikes(prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1);

    try {
      if (post.id && !post.id.startsWith('post-demo')) {
        const res = await socialService.toggleReaction(post.id, 'LIKE');
        if (res) {
          const isActed = res.isReacted !== undefined ? Boolean(res.isReacted) : res.action === 'ADDED';
          setHasLiked(isActed);
          if (typeof res.likeCount === 'number') {
            setLikes(res.likeCount);
          }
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
      if (post.id && !post.id.startsWith('post-demo')) {
        const res = await socialService.toggleBookmark(post.id);
        if (res) {
          const bookmarked =
            res.isBookmarked !== undefined
              ? Boolean(res.isBookmarked)
              : res.action !== 'REMOVED';
          setIsSaved(bookmarked);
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
    setIsFollowing((prev) => !prev);
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const targetEntityId =
      post.authorVendorId ||
      post.authorVendor?.id ||
      post.authorUserId ||
      post.authorUser?.id;

    try {
      if (targetEntityId) {
        await socialService.toggleFollow(targetEntityId);
      }
    } catch {
      // Non-blocking
    }
  };

  const handleCopyLink = () => {
    const postUrl = `${window.location.origin}/post/${post.id || 'community'}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(postUrl);
      setMenuToast('Link copied to clipboard');
      setTimeout(() => {
        setMenuToast('');
        setIsMenuOpen(false);
      }, 1200);
    }
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator
        .share({
          title: `Post by ${authorName} on WYNKIE`,
          text: captionText || 'Check out this post on WYNKIE',
          url: window.location.href,
        })
        .catch(() => {});
    } else {
      handleCopyLink();
    }
  };

  const handleReport = () => {
    setMenuToast('Thank you for reporting. Our moderators will review this.');
    setTimeout(() => {
      setMenuToast('');
      setIsMenuOpen(false);
    }, 1500);
  };

  const handleToggleComments = () => {
    const nextState = !showComments;
    setShowComments(nextState);
    if (nextState && comments.length === 0 && post.id && !post.id.startsWith('post-demo')) {
      socialService.getComments(post.id).then((list) => {
        if (list) setComments(list);
      }).catch(() => {});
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
    const text = newComment.trim();

    try {
      if (post.id && !post.id.startsWith('post-demo')) {
        const added = await socialService.addComment(post.id, text);
        if (added) {
          setComments((prev) => [...prev, added]);
        }
      } else {
        setComments((prev) => [
          ...prev,
          {
            id: `c_${Date.now()}`,
            commentText: text,
            authorUser: { fullName: user?.fullName || user?.displayName || 'You' },
          },
        ]);
      }
      setNewComment('');
      setShowComments(true);
    } catch {
      // ignore
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleQuickAddToCart = (e, product) => {
    e.stopPropagation();
    addToCart(product.id || 'prod-quick', 1);
    setAddedProductId(product.id);
    setTimeout(() => setAddedProductId(null), 1800);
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

  return (
    <article className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xs hover:border-[var(--brand-primary)]/20 transition-all select-none">
      {/* 1. CREATOR HEADER */}
      <div className="p-3 sm:p-3.5 flex items-center justify-between">
        <div
          className="flex items-center gap-2.5 cursor-pointer min-w-0"
          onClick={handleOpenAuthorProfile}
        >
          <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--bg-secondary)] ring-1 ring-[var(--border-line)] shrink-0">
            <img src={authorAvatar} alt={authorName} className="w-full h-full object-cover" />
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
                {post.time || post.timeAgo || '1h'}
              </span>
            </div>
          </div>
        </div>

        {/* Right Header Actions: Follow Button & Three-Dot Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleFollow}
            className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
              isFollowing
                ? 'bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-rose-500 border border-[var(--border-line)]'
                : 'text-[var(--brand-primary)] hover:bg-[var(--brand-glow)] active:scale-95'
            }`}
            aria-label={isFollowing ? 'Following creator' : 'Follow creator'}
          >
            {isFollowing ? 'Following' : 'Follow'}
          </button>

          <button
            type="button"
            onClick={() => setIsMenuOpen(true)}
            className="p-1.5 rounded-full hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Post options"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 2. MEDIA PRESENTATION */}
      {mediaUrl && (
        <div className="relative aspect-square sm:aspect-[4/5] bg-[var(--bg-secondary)] overflow-hidden">
          <img
            src={mediaUrl}
            alt={captionText || authorName}
            className="w-full h-full object-cover select-none"
            loading="lazy"
          />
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
            <span className="text-xs">{post.commentCount || comments.length || 0}</span>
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
                    <img
                      src={
                        product.thumbnailUrl ||
                        product.image ||
                        mediaUrl ||
                        'https://images.unsplash.com/photo-1549931319-a545dcf3bc73?w=100'
                      }
                      alt={product.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <h5 className="font-semibold text-xs text-[var(--text-main)] group-hover:text-[var(--brand-primary)] truncate transition-colors">
                      {product.title}
                    </h5>
                    <span className="text-xs font-bold text-[var(--brand-primary)]">
                      ₹{product.price}
                    </span>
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
        {(post.commentCount > 0 || comments.length > 0) && (
          <button
            type="button"
            onClick={handleToggleComments}
            className="text-xs text-[var(--text-muted)] hover:text-[var(--text-main)] font-medium mb-1.5 block focus:outline-none"
          >
            {showComments ? 'Hide comments' : `View all ${post.commentCount || comments.length} comments`}
          </button>
        )}

        {/* Inline Comment Input */}
        <form onSubmit={handleAddComment} className="flex items-center gap-2 pt-1 border-t border-[var(--border-line)]/40">
          <input
            type="text"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder="Add a comment..."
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
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {comments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] italic text-center py-2">
                No comments yet. Start the conversation!
              </p>
            ) : (
              comments.map((c, i) => (
                <div
                  key={c.id || `c-${i}`}
                  className="text-xs bg-[var(--bg-card)] p-2 rounded-xl border border-[var(--border-line)] space-y-0.5"
                >
                  <div className="flex justify-between items-center text-[10px] font-bold text-[var(--text-muted)]">
                    <span
                      className="hover:underline cursor-pointer hover:text-[var(--brand-primary)]"
                      onClick={() => {
                        const name =
                          (typeof c.author === 'string' ? c.author : c.author?.name) ||
                          c.authorUser?.fullName ||
                          c.authorUser?.displayName ||
                          'Neighbor';
                        const id = c.authorUserId || c.authorUser?.id || c.authorUser?.username || name;
                        openProfile(id, 'USER');
                      }}
                    >
                      {(typeof c.author === 'string' ? c.author : c.author?.name) ||
                        c.authorUser?.fullName ||
                        c.authorUser?.displayName ||
                        'Neighbor'}
                    </span>
                    <span>Just now</span>
                  </div>
                  <p className="text-[var(--text-main)] leading-relaxed">{c.commentText || c.text}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 8. OPTIONS MODAL SHEET */}
      {isMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 select-none animate-in fade-in duration-150"
          onClick={() => setIsMenuOpen(false)}
        >
          <div
            className="w-full sm:max-w-xs bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden divide-y divide-[var(--border-line)]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Post options"
          >
            {menuToast ? (
              <div className="p-5 text-center text-xs font-semibold text-[var(--brand-primary)] animate-in zoom-in">
                {menuToast}
              </div>
            ) : (
              <>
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
                <button
                  type="button"
                  onClick={handleReport}
                  className="w-full p-3.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center justify-center gap-2 transition-colors"
                >
                  <Flag className="w-4 h-4 text-rose-500" />
                  <span>Report</span>
                </button>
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
      )}
    </article>
  );
};

export default SocialPostCard;
