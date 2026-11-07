import React, { useState } from 'react';
import { Heart, MessageCircle, Share2, Store, Clock, Send } from 'lucide-react';
import { socialService } from '../../../services/api/socialService';
import { useAuth } from '../../../context/AuthContext';

export const SocialPostCard = ({ post }) => {
  const { isAuthenticated, openAuthModal } = useAuth();
  const [likes, setLikes] = useState(post.likeCount || 0);
  const [hasLiked, setHasLiked] = useState(post.hasLiked || false);
  const [isLiking, setIsLiking] = useState(false);

  // Comments state
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState([]);
  const [newComment, setNewComment] = useState('');
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);

  const authorName =
    post.authorVendor?.tradeName ||
    post.authorUser?.fullName ||
    'Local Neighbor';

  const authorAvatar =
    post.authorUser?.avatarUrl ||
    'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

  const isMerchant = Boolean(post.authorVendorId || post.authorVendor);

  const mediaUrl =
    post.mediaItems?.[0]?.mediaAsset?.url ||
    post.mediaItems?.[0]?.mediaAsset?.thumbnailUrl;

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
    setLikes(prevLiked ? prevCount - 1 : prevCount + 1);

    try {
      const res = await socialService.toggleReaction(post.id, 'LIKE');
      setHasLiked(res.isReacted);
      setLikes(res.likeCount);
    } catch {
      // Revert on failure
      setHasLiked(prevLiked);
      setLikes(prevCount);
    } finally {
      setIsLiking(false);
    }
  };

  const handleToggleComments = async () => {
    const nextState = !showComments;
    setShowComments(nextState);
    if (nextState && comments.length === 0) {
      try {
        const list = await socialService.getComments(post.id);
        setComments(list);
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
    try {
      const added = await socialService.addComment(post.id, newComment.trim());
      setComments((prev) => [...prev, added]);
      setNewComment('');
    } catch {
      // ignore
    } finally {
      setIsSubmittingComment(false);
    }
  };

  return (
    <article className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl overflow-hidden shadow-sm hover:border-[var(--brand-primary)]/30 transition-all">
      {/* Post Header */}
      <div className="p-3.5 flex items-center justify-between border-b border-[var(--border-line)]/50">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--bg-secondary)] shrink-0">
            <img src={authorAvatar} alt={authorName} className="w-full h-full object-cover" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h4 className="font-semibold text-xs sm:text-sm text-[var(--text-main)] leading-tight">
                {authorName}
              </h4>
              {isMerchant && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-[var(--brand-glow)] text-[var(--brand-primary)]">
                  <Store className="w-2.5 h-2.5" />
                  MERCHANT
                </span>
              )}
            </div>
            <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
              <Clock className="w-2.5 h-2.5" />
              Recent update
            </span>
          </div>
        </div>

        {post.postType === 'PROMOTION' && (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 border border-amber-500/20">
            PROMO
          </span>
        )}
      </div>

      {/* Caption text */}
      {post.caption && (
        <div className="p-3.5 text-xs sm:text-sm text-[var(--text-main)] leading-relaxed">
          {post.caption}
        </div>
      )}

      {/* Media item preview */}
      {mediaUrl && (
        <div className="relative aspect-video sm:aspect-[16/10] bg-neutral-900 overflow-hidden">
          <img
            src={mediaUrl}
            alt="Community update visual"
            className="w-full h-full object-cover"
            loading="lazy"
          />
        </div>
      )}

      {/* Tagged Listing / Product Link */}
      {post.listingTags && post.listingTags.length > 0 && post.listingTags[0].listing && (
        <div className="p-3 bg-[var(--bg-secondary)] border-y border-[var(--border-line)] flex items-center justify-between">
          <div className="text-xs">
            <span className="text-[10px] text-[var(--text-muted)] block uppercase font-semibold">
              Featured Product
            </span>
            <span className="font-semibold text-[var(--text-main)]">
              {post.listingTags[0].listing.title}
            </span>
          </div>
          {post.listingTags[0].listing.price && (
            <span className="text-xs font-bold text-[var(--brand-primary)]">
              ₹{post.listingTags[0].listing.price}
            </span>
          )}
        </div>
      )}

      {/* Interactions Bar */}
      <div className="px-3.5 py-2.5 flex items-center justify-between text-xs text-[var(--text-muted)] border-t border-[var(--border-line)]/50">
        <div className="flex items-center gap-4">
          <button
            onClick={handleToggleLike}
            className={`flex items-center gap-1.5 font-medium transition-colors ${
              hasLiked ? 'text-red-500' : 'hover:text-[var(--text-main)]'
            }`}
          >
            <Heart className={`w-4 h-4 ${hasLiked ? 'fill-red-500' : ''}`} />
            <span>{likes}</span>
          </button>

          <button
            onClick={handleToggleComments}
            className="flex items-center gap-1.5 font-medium hover:text-[var(--text-main)] transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{post.commentCount || comments.length}</span>
          </button>
        </div>

        <button
          onClick={() => {
            if (navigator.share) {
              navigator.share({
                title: 'WYNKIE Community Post',
                text: post.caption || 'Check out this local post on WYNKIE',
                url: window.location.href,
              });
            }
          }}
          className="flex items-center gap-1 font-medium hover:text-[var(--text-main)] transition-colors"
        >
          <Share2 className="w-4 h-4" />
          <span className="hidden sm:inline">Share</span>
        </button>
      </div>

      {/* Expandable Comments Drawer */}
      {showComments && (
        <div className="p-3.5 bg-[var(--bg-secondary)]/50 border-t border-[var(--border-line)] space-y-3">
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {comments.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] italic text-center py-2">
                No comments yet. Be the first to reply!
              </p>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="text-xs bg-[var(--bg-card)] p-2 rounded-xl border border-[var(--border-line)] space-y-0.5">
                  <div className="flex justify-between items-center text-[10px] font-semibold text-[var(--text-muted)]">
                    <span>{c.authorUser?.fullName || 'Neighbor'}</span>
                    <span>Just now</span>
                  </div>
                  <p className="text-[var(--text-main)]">{c.commentText}</p>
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
              className="flex-1 text-xs bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border-line)] rounded-full px-3 py-1.5 focus:outline-none focus:border-[var(--brand-primary)]"
            />
            <button
              type="submit"
              disabled={isSubmittingComment || !newComment.trim()}
              className="p-1.5 rounded-full bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </article>
  );
};

