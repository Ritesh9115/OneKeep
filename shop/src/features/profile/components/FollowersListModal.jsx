// =========================================================================
// WYNKIE — Followers & Following List Modal
// Privacy-protected social graph list with search, entity-type support
// (USER & VENDOR), real error/retry states, and strict body scroll isolation.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  Search,
  UserCheck,
  UserPlus,
  Clock,
  ShieldAlert,
  Loader2,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { socialService } from '../../../services/api/socialService';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';

function normalizeFollowStatus(rawStatus, isFollowingFlag = false) {
  const s = String(rawStatus || '').toUpperCase();
  if (s === 'SELF') return 'SELF';
  if (s === 'FOLLOWING' || s === 'ACCEPTED') return 'FOLLOWING';
  if (s === 'REQUESTED' || s === 'PENDING') return 'REQUESTED';
  if (isFollowingFlag) return 'FOLLOWING';
  return 'NOT_FOLLOWING';
}

export const FollowersListModal = ({
  isOpen,
  onClose,
  targetUserId,
  mode = 'FOLLOWERS', // 'FOLLOWERS' | 'FOLLOWING'
  accountOwnerName = '',
  onFollowChanged,
  onFollowerRemoved,
}) => {
  const navigate = useNavigate();
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const currentUserId = user?.id || null;

  const { zIndex } = useBodyScrollLock(isOpen, onClose);

  const [searchQuery, setSearchQuery] = useState('');
  const [users, setUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isLockedPrivate, setIsLockedPrivate] = useState(false);
  const [followStateMap, setFollowStateMap] = useState({});
  const [confirmRemoveKey, setConfirmRemoveKey] = useState(null);
  const isOwnFollowers = mode === 'FOLLOWERS' && Boolean(currentUserId) && currentUserId === targetUserId;
  const [togglingId, setTogglingId] = useState(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery('');
      setError(null);
      setIsLockedPrivate(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !targetUserId) return;

    let isMounted = true;
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    setIsLockedPrivate(false);

    const fetchList =
      mode === 'FOLLOWERS'
        ? socialService.getFollowers(targetUserId, { search: searchQuery || undefined }, controller.signal)
        : socialService.getFollowing(targetUserId, { search: searchQuery || undefined }, controller.signal);

    fetchList
      .then((data) => {
        if (!isMounted) return;
        const rawList = Array.isArray(data) ? data : data?.users || data?.items || [];
        const normalizedList = rawList.map((item) => {
          const entityType = item.entityType === 'VENDOR' ? 'VENDOR' : 'USER';
          const entityId = item.entityId || item.userId || item.id;
          return {
            ...item,
            entityId,
            entityType,
            resolvedName:
              item.displayName ||
              item.tradeName ||
              item.fullName ||
              item.name ||
              (entityType === 'VENDOR' ? 'Neighborhood Store' : item.username ? `@${item.username}` : 'WYNKIE Member'),
            resolvedAvatar: item.avatarUrl || item.logoUrl || item.avatar || null,
            resolvedStatus: normalizeFollowStatus(item.followStatus, item.isFollowing),
          };
        });

        setUsers(normalizedList);

        const stateMap = {};
        normalizedList.forEach((item) => {
          if (item.entityId) {
            stateMap[`${item.entityType}:${item.entityId}`] = item.resolvedStatus;
          }
        });
        setFollowStateMap(stateMap);
      })
      .catch((err) => {
        if (!isMounted || err?.name === 'AbortError') return;
        if (err?.statusCode === 403 || err?.message?.toLowerCase().includes('private')) {
          setIsLockedPrivate(true);
          setUsers([]);
        } else {
          setError(err?.message || `Unable to load ${mode.toLowerCase()} list.`);
          setUsers([]);
        }
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isOpen, targetUserId, mode, searchQuery, retryNonce]);

  const handleToggleFollow = useCallback(
    async (itemUser) => {
      if (!isAuthenticated) {
        openAuthModal();
        return;
      }

      const entityId = itemUser.entityId;
      const entityType = itemUser.entityType || 'USER';
      const key = `${entityType}:${entityId}`;
      const prevStatus = followStateMap[key] || 'NOT_FOLLOWING';
      const isCurrentlyActive = prevStatus === 'FOLLOWING' || prevStatus === 'REQUESTED';
      const optimisticStatus = isCurrentlyActive ? 'NOT_FOLLOWING' : 'FOLLOWING';

      setFollowStateMap((prev) => ({ ...prev, [key]: optimisticStatus }));
      setTogglingId(key);

      try {
        const res = await socialService.toggleFollow(entityId, entityType);
        const actualStatus = normalizeFollowStatus(res?.status || res?.followStatus, res?.following);
        setFollowStateMap((prev) => ({ ...prev, [key]: actualStatus }));
        onFollowChanged?.(entityId, entityType, actualStatus);
      } catch (err) {
        setFollowStateMap((prev) => ({ ...prev, [key]: prevStatus }));
        setError(err?.message || 'Could not update follow status.');
      } finally {
        setTogglingId(null);
      }
    },
    [isAuthenticated, openAuthModal, followStateMap, onFollowChanged]
  );

  const handleRemoveFollower = async (itemUser) => {
    const key = `${itemUser.entityType}:${itemUser.entityId}`;
    setTogglingId(key);
    setError(null);
    try {
      await socialService.removeFollower(itemUser.entityId);
      setUsers((prev) => prev.filter((u) => `${u.entityType}:${u.entityId}` !== key));
      onFollowerRemoved?.();
    } catch (err) {
      setError(err?.message || 'Could not remove this follower. Please try again.');
    } finally {
      setTogglingId(null);
      setConfirmRemoveKey(null);
    }
  };

  const handleUserClick = (itemUser) => {
    onClose();
    if (itemUser.entityType === 'VENDOR') {
      navigate(`/v/${encodeURIComponent(itemUser.slug || itemUser.entityId)}`);
    } else if (itemUser?.username) {
      navigate(`/u/${encodeURIComponent(itemUser.username)}`);
    } else if (itemUser?.entityId) {
      navigate(`/profile/${encodeURIComponent(itemUser.entityId)}`);
    }
  };

  if (!isOpen) return null;

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center animate-in fade-in overflow-hidden"
        style={{ zIndex }}
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'FOLLOWERS' ? 'Followers list' : 'Following list'}
        data-lenis-prevent
      >
      <div
        className="w-full sm:max-w-md bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col max-h-[85vh] sm:max-h-[80vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
          <h3 className="font-display font-extrabold text-base text-[var(--text-main)]">
            {mode === 'FOLLOWERS' ? 'Followers' : 'Following'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search input */}
        <div className="pt-3 pb-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
            />
          </div>
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto overscroll-contain py-2 space-y-2 no-scrollbar min-h-[220px]">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-[var(--text-muted)] space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
              <span className="text-xs">Loading {mode.toLowerCase()}...</span>
            </div>
          ) : isLockedPrivate ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-[var(--text-muted)] space-y-2 px-6">
              <div className="w-12 h-12 rounded-full bg-neutral-500/10 flex items-center justify-center text-neutral-400">
                <Lock className="w-6 h-6" />
              </div>
              <p className="font-bold text-sm text-[var(--text-main)]">Private Account</p>
              <p>Only people who follow this account can see this list.</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-rose-500 space-y-3 px-6">
              <ShieldAlert className="w-6 h-6" />
              <p>{error}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="px-4 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] font-semibold flex items-center gap-1.5 hover:border-[var(--brand-primary)]/40"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          ) : users.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-[var(--text-muted)] space-y-1">
              <p className="font-bold text-sm text-[var(--text-main)]">
                {searchQuery ? 'No results found' : `No ${mode.toLowerCase()} yet`}
              </p>
              <p>
                {searchQuery
                  ? 'Try searching for another username or name.'
                  : `When accounts appear in ${accountOwnerName ? `${accountOwnerName}'s` : 'this'} ${mode.toLowerCase()} list, you'll see them here.`}
              </p>
            </div>
          ) : (
            users.map((itemUser) => {
              const key = `${itemUser.entityType}:${itemUser.entityId}`;
              const status = followStateMap[key] || 'NOT_FOLLOWING';
              const isSelf =
                status === 'SELF' ||
                (itemUser.entityType === 'USER' && currentUserId && currentUserId === itemUser.entityId);
              const isFollowing = status === 'FOLLOWING';
              const isRequested = status === 'REQUESTED';
              const isBusy = togglingId === key;

              return (
                <div
                  key={itemUser.id || key}
                  className="flex items-center justify-between gap-3 p-2 rounded-2xl hover:bg-[var(--bg-secondary)]/50 transition-colors"
                >
                  <button
                    type="button"
                    className="flex items-center gap-3 cursor-pointer min-w-0 flex-1 text-left"
                    onClick={() => handleUserClick(itemUser)}
                  >
                    <div className="w-10 h-10 rounded-full overflow-hidden border border-[var(--border-line)] shrink-0 bg-[var(--bg-secondary)]">
                      <SafeImage
                        src={itemUser.resolvedAvatar}
                        alt={itemUser.resolvedName}
                        placeholderType={itemUser.entityType === 'VENDOR' ? 'store' : 'avatar'}
                        className="w-full h-full object-cover"
                        iconClassName="w-4 h-4"
                      />
                    </div>
                    <div className="min-w-0 leading-tight">
                      <div className="font-bold text-xs text-[var(--text-main)] truncate">
                        {itemUser.resolvedName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {itemUser.entityType === 'VENDOR'
                          ? `@${itemUser.slug || 'store'}`
                          : `@${itemUser.username || 'user'}`}
                      </div>
                    </div>
                  </button>

                  {!isSelf && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleFollow(itemUser)}
                      className={`text-xs font-bold px-3 py-1.5 rounded-full border transition-all shrink-0 flex items-center gap-1 disabled:opacity-60 ${
                        isFollowing
                          ? 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)] hover:bg-rose-500/10 hover:text-rose-500 hover:border-rose-500/30'
                          : isRequested
                          ? 'border-amber-400/50 bg-amber-500/15 text-amber-500'
                          : 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-xs hover:opacity-95'
                      }`}
                    >
                      {isFollowing && <UserCheck className="w-3.5 h-3.5" />}
                      {isRequested && <Clock className="w-3.5 h-3.5" />}
                      {!isFollowing && !isRequested && <UserPlus className="w-3.5 h-3.5" />}
                      <span>{isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'}</span>
                    </button>
                  )}
                  {isOwnFollowers && !isSelf && itemUser.entityType === 'USER' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => (confirmRemoveKey === key ? handleRemoveFollower(itemUser) : setConfirmRemoveKey(key))}
                      aria-label={confirmRemoveKey === key ? `Yes, remove ${itemUser.resolvedName}` : `Remove ${itemUser.resolvedName} from your followers`}
                      className={`text-xs font-bold px-3 py-1.5 rounded-full border shrink-0 disabled:opacity-60 ${
                        confirmRemoveKey === key
                          ? 'border-rose-500 bg-rose-500 text-white'
                          : 'border-[var(--border-line)] text-[var(--text-muted)] hover:text-rose-500'
                      }`}
                    >
                      {confirmRemoveKey === key ? 'Sure?' : 'Remove'}
                    </button>
                  )}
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

export default FollowersListModal;
