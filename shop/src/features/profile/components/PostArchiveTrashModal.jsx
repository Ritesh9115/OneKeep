// =========================================================================
// WYNKIE — Post Archive & Recently Deleted Management Modal (Owner-only)
// Lets authenticated owners view Archived posts (restore/delete) and
// Recently Deleted posts within the 30-day recovery window (recover).
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Archive,
  Trash2,
  RotateCcw,
  Loader2,
  AlertCircle,
  Clock,
  Film,
  RefreshCw,
} from 'lucide-react';
import { socialService } from '../../../services/api/socialService';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { formatRelativeTime } from '../../../utils/formatRelativeTime';

export const PostArchiveTrashModal = ({
  isOpen,
  onClose,
  initialTab = 'ARCHIVED', // 'ARCHIVED' | 'DELETED'
  onPostRestored,
  onOpenPostDetail,
}) => {
  const { zIndex } = useBodyScrollLock(isOpen, onClose);

  const [tab, setTab] = useState(initialTab);
  const [archivedItems, setArchivedItems] = useState([]);
  const [deletedItems, setDeletedItems] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const loadTabData = useCallback(async (targetTab) => {
    setIsLoading(true);
    setError('');
    try {
      if (targetTab === 'ARCHIVED') {
        const res = await socialService.getArchivedPosts({ limit: 30 });
        setArchivedItems(Array.isArray(res?.items) ? res.items : []);
      } else {
        const res = await socialService.getDeletedPosts({ limit: 30 });
        setDeletedItems(Array.isArray(res?.items) ? res.items : []);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load posts right now.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadTabData(tab);
    } else {
      setError('');
      setNotice('');
    }
  }, [isOpen, tab, loadTabData]);

  const flashNotice = (msg) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 2500);
  };

  const handleRestoreArchived = async (post) => {
    setBusyId(post.id);
    setError('');
    try {
      const restored = await socialService.restorePost(post.id);
      setArchivedItems((prev) => prev.filter((item) => item.id !== post.id));
      onPostRestored?.(restored || post);
      flashNotice('Post restored to your profile');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      }
    } catch (err) {
      setError(err?.message || 'Could not restore post.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMoveArchivedToTrash = async (post) => {
    setBusyId(post.id);
    setError('');
    try {
      await socialService.deletePost(post.id);
      setArchivedItems((prev) => prev.filter((item) => item.id !== post.id));
      flashNotice('Moved to Recently Deleted (recoverable for 30 days)');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      }
    } catch (err) {
      setError(err?.message || 'Could not delete post.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRecoverDeleted = async (post) => {
    setBusyId(post.id);
    setError('');
    try {
      const recovered = await socialService.recoverPost(post.id);
      setDeletedItems((prev) => prev.filter((item) => item.id !== post.id));
      onPostRestored?.(recovered || post);
      flashNotice('Post recovered and restored to your profile');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wynkie:posts-updated'));
      }
    } catch (err) {
      setError(err?.message || 'Could not recover post.');
    } finally {
      setBusyId(null);
    }
  };

  if (!isOpen) return null;

  const items = tab === 'ARCHIVED' ? archivedItems : deletedItems;

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in overflow-hidden"
        style={{ zIndex }}
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label="Manage archived and recently deleted posts"
        data-lenis-prevent
      >
      <div
        className="w-full sm:max-w-lg bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 border-b border-[var(--border-line)] flex items-center justify-between">
          <div>
            <h3 className="font-display font-extrabold text-base text-[var(--text-main)]">
              Manage Posts
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              Private archive &amp; 30-day recently deleted recovery
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div className="flex border-b border-[var(--border-line)] px-4">
          <button
            type="button"
            onClick={() => setTab('ARCHIVED')}
            className={`flex-1 py-2.5 text-xs font-bold border-b-2 flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'ARCHIVED'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Archived</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('DELETED')}
            className={`flex-1 py-2.5 text-xs font-bold border-b-2 flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'DELETED'
                ? 'border-rose-500 text-rose-500'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Recently Deleted</span>
          </button>
        </div>

        {/* Feedback */}
        {notice && (
          <div className="mx-4 mt-3 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold text-center">
            {notice}
          </div>
        )}

        {error && (
          <div className="mx-4 mt-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => loadTabData(tab)}
              className="px-2 py-1 rounded-lg bg-rose-500/15 font-bold flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3 min-h-[240px]">
          {tab === 'DELETED' && (
            <div className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[11px] text-[var(--text-muted)] flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-500 shrink-0" />
              <span>
                Deleted posts remain recoverable here for 30 days before permanent removal.
              </span>
            </div>
          )}

          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)]">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
              <span className="text-xs">Loading {tab === 'ARCHIVED' ? 'archive' : 'recently deleted'}...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center space-y-1.5 text-[var(--text-muted)]">
              <div className="w-11 h-11 rounded-full bg-[var(--bg-secondary)] flex items-center justify-center mx-auto">
                {tab === 'ARCHIVED' ? <Archive className="w-5 h-5" /> : <Trash2 className="w-5 h-5" />}
              </div>
              <p className="text-xs font-bold text-[var(--text-main)]">
                {tab === 'ARCHIVED' ? 'No archived posts' : 'Recently Deleted is empty'}
              </p>
              <p className="text-[11px] max-w-xs mx-auto">
                {tab === 'ARCHIVED'
                  ? 'Posts you archive are hidden from others and saved privately here.'
                  : 'Deleted posts will stay recoverable here for 30 days.'}
              </p>
            </div>
          ) : (
            items.map((post) => {
              const thumb =
                post.mediaItems?.[0]?.mediaAsset?.thumbnailUrl ||
                post.mediaItems?.[0]?.mediaAsset?.url ||
                post.mediaUrl ||
                post.image ||
                null;
              const isBusy = busyId === post.id;

              return (
                <div
                  key={post.id}
                  className="p-2.5 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/30 flex items-center gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onOpenPostDetail?.(post)}
                    className="relative w-14 h-14 rounded-xl overflow-hidden bg-[var(--bg-secondary)] shrink-0"
                  >
                    <SafeImage
                      src={thumb}
                      alt={post.caption || 'Post'}
                      placeholderType={post.postType === 'REEL_VIDEO' ? 'reel' : 'product'}
                      className="w-full h-full object-cover"
                      iconClassName="w-5 h-5"
                    />
                    {post.postType === 'REEL_VIDEO' && (
                      <div className="absolute bottom-1 right-1 p-0.5 rounded bg-black/70 text-white">
                        <Film className="w-3 h-3" />
                      </div>
                    )}
                  </button>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-main)] line-clamp-2">
                      {post.caption || 'Untitled post'}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                      {tab === 'ARCHIVED'
                        ? `Archived • ${formatRelativeTime(post.archivedAt || post.createdAt, 'Recently')}`
                        : `${post.daysRemaining ?? 30} days left to recover`}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {tab === 'ARCHIVED' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRestoreArchived(post)}
                          className="px-2.5 py-1.5 rounded-xl bg-[var(--brand-primary)] text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RotateCcw className="w-3 h-3" />
                          )}
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMoveArchivedToTrash(post)}
                          className="p-1.5 rounded-xl bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 disabled:opacity-50"
                          title="Move to Recently Deleted"
                          aria-label="Move post to trash"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRecoverDeleted(post)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        <span>Recover</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      </div>
    </OverlayPortal>
  );
};

export default PostArchiveTrashModal;
