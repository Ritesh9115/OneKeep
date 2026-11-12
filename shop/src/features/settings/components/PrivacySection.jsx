// =========================================================================
// WYNKIE — Settings Section C: Privacy, Follow Requests & Blocked Accounts
// Persists privacy visibility via /users/me/privacy, manages follow requests,
// and lists/unblocks blocked users & vendor storefronts.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  Lock,
  Unlock,
  Users,
  UserPlus,
  Ban,
  Loader2,
  AlertCircle,
  RefreshCw,
  ShieldOff,
  Eye,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { userService } from '../../../services/api/userService';
import { socialService } from '../../../services/api/socialService';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { FollowRequestsModal } from '../../profile/components/FollowRequestsModal';

export const PrivacySection = ({ onBanner }) => {
  const { user, setUser } = useAuth();

  const [isPrivate, setIsPrivate] = useState(Boolean(user?.isPrivate));
  const [isUpdatingPrivacy, setIsUpdatingPrivacy] = useState(false);

  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [isFollowRequestsOpen, setIsFollowRequestsOpen] = useState(false);

  const [blocks, setBlocks] = useState([]);
  const [isBlocksLoading, setIsBlocksLoading] = useState(true);
  const [blocksError, setBlocksError] = useState('');
  const [unblockingId, setUnblockingId] = useState(null);

  useEffect(() => {
    setIsPrivate(Boolean(user?.isPrivate));
  }, [user?.isPrivate]);

  const loadPrivacyData = useCallback(async () => {
    setIsBlocksLoading(true);
    setBlocksError('');
    try {
      const [blocksList, requestsList] = await Promise.all([
        userService.listBlocks(),
        socialService.getFollowRequests().catch(() => []),
      ]);
      setBlocks(Array.isArray(blocksList) ? blocksList : []);
      const reqArr = Array.isArray(requestsList) ? requestsList : requestsList?.requests || [];
      setPendingRequestsCount(reqArr.length);
    } catch (err) {
      setBlocksError(err?.message || 'Unable to load blocked accounts list.');
    } finally {
      setIsBlocksLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPrivacyData();
  }, [loadPrivacyData]);

  const handleTogglePrivacy = async () => {
    const nextValue = !isPrivate;
    setIsPrivate(nextValue);
    setIsUpdatingPrivacy(true);
    try {
      await userService.updatePrivacy(nextValue);
      if (setUser && user) {
        setUser({ ...user, isPrivate: nextValue });
      }
      onBanner?.({
        type: 'success',
        text: nextValue ? 'Account set to Private.' : 'Account set to Public.',
      });
    } catch (err) {
      setIsPrivate(!nextValue);
      onBanner?.({
        type: 'error',
        text: err?.message || 'Failed to update privacy setting.',
      });
    } finally {
      setIsUpdatingPrivacy(false);
    }
  };

  const handleUnblock = async (entry) => {
    const targetId = entry.targetId || entry.blockedUserId || entry.blockedVendorId;
    const targetType = entry.targetType || (entry.blockedVendorId ? 'VENDOR' : 'USER');
    if (!targetId) return;

    setUnblockingId(targetId);
    setBlocksError('');
    try {
      await userService.unblockTarget(targetId, targetType);
      setBlocks((prev) =>
        prev.filter((item) => {
          const itemId = item.targetId || item.blockedUserId || item.blockedVendorId;
          return itemId !== targetId;
        })
      );
      onBanner?.({
        type: 'success',
        text: `Unblocked ${entry.displayName || entry.tradeName || 'account'}.`,
      });
    } catch (err) {
      setBlocksError(err?.message || 'Unable to unblock account right now.');
    } finally {
      setUnblockingId(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="settings-section-privacy">
      {/* Public / Private Account Toggle */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[var(--brand-primary)]" />
          <span>Account Privacy</span>
        </h3>

        <div className="text-xs flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                isPrivate ? 'bg-rose-500/10 text-rose-500' : 'bg-emerald-500/10 text-emerald-600'
              }`}
            >
              {isPrivate ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
            </div>
            <div>
              <span className="font-semibold block text-[var(--text-main)] text-sm">
                {isPrivate ? 'Private Account' : 'Public Account'}
              </span>
              <p className="text-[var(--text-muted)] leading-relaxed mt-0.5 max-w-md">
                {isPrivate
                  ? 'Only approved followers can view your posts, Wynks, and follower lists. New followers require manual approval.'
                  : 'Anyone on WYNKIE can view your public profile, posts, and Wynks and follow you directly.'}
              </p>
              {isPrivate && (
                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-600 font-medium">
                  <Users className="w-3.5 h-3.5" />
                  <span>Existing approved followers keep their access.</span>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleTogglePrivacy}
            disabled={isUpdatingPrivacy}
            aria-pressed={isPrivate}
            aria-label={isPrivate ? 'Switch to Public account' : 'Switch to Private account'}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-60 ${
              isPrivate ? 'bg-rose-500' : 'bg-emerald-500'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition duration-200 ease-in-out ${
                isPrivate ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Visibility Summary */}
        <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] text-[11px] text-[var(--text-muted)] flex items-start gap-2">
          <Eye className="w-4 h-4 text-[var(--brand-primary)] shrink-0 mt-0.5" />
          <span>
            Orders, saved bookmarks, delivery addresses, email, and phone number remain strictly private regardless of whether your profile is Public or Private.
          </span>
        </div>
      </div>

      {/* Follow Requests Manager */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
            <UserPlus className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
              <span>Follow Requests</span>
              {pendingRequestsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-white text-[10px] font-bold">
                  {pendingRequestsCount}
                </span>
              )}
            </h4>
            <p className="text-xs text-[var(--text-muted)]">
              Approve or decline people waiting to follow your private profile
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsFollowRequestsOpen(true)}
          className="px-3.5 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 shrink-0"
        >
          Manage Requests
        </button>
      </div>

      {/* Blocked Accounts */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Ban className="w-4 h-4 text-rose-500" />
            <h3 className="font-bold text-sm text-[var(--text-main)]">Blocked Accounts</h3>
          </div>
          <span className="text-[11px] text-[var(--text-muted)]">{blocks.length} blocked</span>
        </div>

        {blocksError && (
          <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{blocksError}</span>
            </div>
            <button
              type="button"
              onClick={loadPrivacyData}
              className="px-2.5 py-1 rounded-lg bg-rose-500/15 font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {isBlocksLoading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-primary)]" />
            <span>Loading blocked accounts...</span>
          </div>
        ) : blocks.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-2">
            You haven&apos;t blocked any users or stores. Blocked accounts cannot view your profile or message you.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-line)] text-xs">
            {blocks.map((entry) => {
              const targetId = entry.targetId || entry.blockedUserId || entry.blockedVendorId;
              const targetType = entry.targetType || (entry.blockedVendorId ? 'VENDOR' : 'USER');
              const name = entry.displayName || entry.tradeName || entry.username || entry.slug || 'Blocked Account';
              const handle = entry.username ? `@${entry.username}` : entry.slug ? `Store • @${entry.slug}` : targetType;
              const avatar = entry.avatarUrl || entry.logoUrl || null;
              const isBusy = unblockingId === targetId;

              return (
                <div key={`${targetType}-${targetId}`} className="py-3 flex items-center justify-between gap-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full overflow-hidden border border-[var(--border-line)] bg-[var(--bg-secondary)] shrink-0">
                      <SafeImage
                        src={avatar}
                        alt={name}
                        placeholderType={targetType === 'VENDOR' ? 'store' : 'avatar'}
                        className="w-full h-full object-cover"
                        iconClassName="w-4 h-4"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-[var(--text-main)] truncate">{name}</p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate">{handle}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnblock(entry)}
                    disabled={isBusy}
                    className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] font-bold text-[var(--text-main)] hover:border-emerald-500/40 flex items-center gap-1 shrink-0 disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <ShieldOff className="w-3 h-3" />}
                    <span>Unblock</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <FollowRequestsModal
        isOpen={isFollowRequestsOpen}
        onClose={() => setIsFollowRequestsOpen(false)}
        onRequestCountChange={(count) => setPendingRequestsCount(count)}
      />
    </div>
  );
};

export default PrivacySection;
