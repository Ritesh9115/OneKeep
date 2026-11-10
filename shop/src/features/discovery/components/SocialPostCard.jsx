// =========================================================================
// WYNKIE — Social Post Card Component
// Instagram-inspired feed card with likes, comments, bookmarking, and tagged products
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
} from 'lucide-react';
import { socialService } from '../../../services/api/socialService';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';

export const SocialPostCard = ({ post, onSelectProduct, onSelectVendor }) => {
  const { isAuthenticated, openAuthModal, user } = useAuth();
  const { addToCart } = useCart();

  const [likes, setLikes] = useState(post.likeCount || post.likes || 0);
  const [hasLiked, setHasLiked] = useState(post.hasLiked || false);
  const [isLiking, setIsLiking] = useState(false);

  // Bookmark / Save state
  const [isSaved, setIsSaved] = useState(post.isSaved || false);
  const [isSaving, setIsSaving] = useState(false);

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

  const handleToggleLike = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (isLiking) return;
    setIsLiking(true);

    const prevLiked = hasLiked;
    const prevCount = likes;
    // Optimistic update
    setHasLiked(!prevLiked);
    setLikes(prevLiked ? Math.max(0, prevCount - 1) : prevCount + 1);

    try {
      if (post.id && !post.id.startsWith('post-demo')) {
        const res = await socialService.toggleReaction(post.id, 'LIKE');
        if (res) {
          setHasLiked(Boolean(res.isReacted));
          setLikes(res.likeCount ?? (prevLiked ? prevCount - 1 : prevCount + 1));
        }
      }
    } catch {
      // Revert on failure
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
        if (res && typeof res.isBookmarked === 'boolean') {
          setIsSaved(res.isBookmarked);
        }
      }
    } catch {
      setIsSaved(prevSaved);
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleComments = async () => {
    const nextState = !showComments;
    setShowComments(nextState);
    if (nextState && comments.length === 0 && post.id && !post.id.startsWith('post-demo')) {
      try {
        const list = await socialService.getComments(post.id);
        setComments(list || []);
      } catch {
        // ignore
      }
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
    const commentText = newComment.trim();

    try {
      if (post.id && !post.id.startsWith('post-demo')) {
        const added = await socialService.addComment(post.id, commentText);
        setComments((prev) => [...prev, added]);
      } else {
        // Local state for demo posts
        setComments((prev) => [
          ...prev,
          {
            id: `c_${Date.now()}`,
            commentText,
            authorUser: { fullName: user?.fullName || 'You' },
          },
        ]);
      }
      setNewComment('');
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

  return (
    <article className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-xs hover:border-[var(--brand-primary)]/30 transition-all select-none">
      {/* 1. Header: Author identity and Timestamp */}
      <div className="p-3.5 sm:p-4 flex items-center justify-between border-b border-[var(--border-line)]/50">
        <div
          className="flex items-center gap-2.5 cursor-pointer"
          onClick={() => onSelectVendor?.(post.authorVendorId || post.authorVendor?.id, authorName)}
        >
          <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border-line)] shrink-0">
            <img src={authorAvatar} alt={authorName} className="w-full h-full object-cover" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] hover:text-[var(--brand-primary)] transition-colors leading-tight">
                {authorName}
              </h4>
              {isMerchant && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20">
                  <Store className="w-2.5 h-2.5" />
                  SHOP
                </span>
              )}
            </div>
            <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              <Clock className="w-2.5 h-2.5" />
              {post.time || post.timeAgo || 'Neighborhood post'}
            </span>
          </div>
        </div>
      </div>

      {/* 2. Visual Media (Image or Video Thumbnail) */}
      {mediaUrl && (
        <div className="relative aspect-square sm:aspect-[4/3] bg-[var(--bg-secondary)] overflow-hidden">
          <img
            src={mediaUrl}
            alt={post.caption || authorName}
            className="w-full h-full object-cover select-none"
            loading="lazy"
          />
        </div>
      )}

      {/* 3. Interaction Bar: Like, Comment, Share, Bookmark */}
      <div className="p-3.5 sm:p-4 pb-2 flex items-center justify-between text-xs text-[var(--text-muted)]">
        <div className="flex items-center gap-4">
          {/* Like */}
          <button
            onClick={handleToggleLike}
            className={`flex items-center gap-1.5 font-semibold transition-all active:scale-90 ${
              hasLiked ? 'text-rose-500 font-bold' : 'hover:text-[var(--text-main)]'
            }`}
            aria-label={hasLiked ? 'Unlike' : 'Like'}
          >
            <Heart
              className={`w-5 h-5 transition-transform ${
                hasLiked ? 'fill-rose-500 scale-110' : ''
              }`}
            />
            <span className="text-xs">{likes}</span>
          </button>

          {/* Comment */}
          <button
            onClick={handleToggleComments}
            className="flex items-center gap-1.5 font-semibold hover:text-[var(--text-main)] transition-colors active:scale-95"
            aria-label="Comments"
          >
            <MessageCircle className="w-5 h-5" />
            <span className="text-xs">{post.commentCount || comments.length || 0}</span>
          </button>

          {/* Share */}
          <button
            onClick={() => {
              if (navigator.share) {
                navigator.share({
                  title: `Post by ${authorName} on WYNKIE`,
                  text: post.caption || post.text || post.content || 'Check out this post on WYNKIE',
                  url: window.location.href,
                }).catch(() => {});
              }
            }}
            className="flex items-center gap-1 font-semibold hover:text-[var(--text-main)] transition-colors active:scale-95"
            aria-label="Share post"
          >
            <Share2 className="w-5 h-5" />
          </button>
        </div>

        {/* Bookmark / Save */}
        <button
          onClick={handleToggleBookmark}
          className={`p-1.5 rounded-full transition-colors active:scale-90 ${
            isSaved
              ? 'text-[var(--brand-primary)]'
              : 'hover:text-[var(--text-main)]'
          }`}
          aria-label={isSaved ? 'Remove Bookmark' : 'Save Bookmark'}
          title={isSaved ? 'Saved' : 'Save Post'}
        >
          <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-[var(--brand-primary)]' : ''}`} />
        </button>
      </div>

      {/* 4. Text Caption */}
      <div className="px-3.5 sm:px-4 pb-3 space-y-1">
        <p className="text-xs sm:text-sm text-[var(--text-main)] leading-relaxed">
          <span className="font-bold mr-1.5">{authorName}</span>
          {post.caption || post.text || post.content}
        </p>
      </div>

      {/* 5. Tagged Product Card (if linked) */}
      {(post.taggedProduct || post.product) && (
        <div className="px-3.5 sm:px-4 pb-3">
          {(() => {
            const product = post.taggedProduct || post.product;
            const isAdded = addedProductId === product.id;

            return (
              <div
                onClick={() => onSelectProduct?.(product)}
                className="p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between gap-3 cursor-pointer hover:border-[var(--brand-primary)]/40 transition-all group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl overflow-hidden bg-[var(--bg-card)] border border-[var(--border-line)] shrink-0">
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
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all ${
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

      {/* 6. Expandable Comments Drawer */}
      {showComments && (
        <div className="p-3.5 sm:p-4 bg-[var(--bg-secondary)]/60 border-t border-[var(--border-line)] space-y-3">
          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {comments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] italic text-center py-2">
                No comments yet. Start the conversation!
              </p>
            ) : (
              comments.map((c, i) => (
                <div
                  key={c.id || `c-${i}`}
                  className="text-xs bg-[var(--bg-card)] p-2.5 rounded-2xl border border-[var(--border-line)] space-y-0.5"
                >
                  <div className="flex justify-between items-center text-[10px] font-bold text-[var(--text-muted)]">
                    <span>{(typeof c.author === 'string' ? c.author : c.author?.name) || c.authorUser?.fullName || c.authorUser?.displayName || 'Neighbor'}</span>
                    <span>Just now</span>
                  </div>
                  <p className="text-[var(--text-main)] leading-relaxed">{c.commentText || c.text}</p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddComment} className="flex items-center gap-2">
            <input
              type="text"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder="Write a comment..."
              className="flex-1 text-xs bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border-line)] rounded-full px-3.5 py-2 focus:outline-none focus:border-[var(--brand-primary)] font-medium"
            />
            <button
              type="submit"
              disabled={isSubmittingComment || !newComment.trim()}
              className="p-2 rounded-full bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-40 transition-opacity"
              aria-label="Send comment"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </article>
  );
};

export default SocialPostCard;
