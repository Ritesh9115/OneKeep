// =========================================================================
// WYNKIE — Pending Follow Requests Inbox Modal
// Displays incoming follower approval requests for private profile owners
// with instant Accept, Reject, real error handling, and body scroll isolation.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  UserCheck,
  Clock,
  Loader2,
  Check,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { socialService } from '../../../services/api/socialService';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { formatRelativeTime } from '../../../utils/formatRelativeTime';

export const FollowRequestsModal = ({
  isOpen,
  onClose,
  onRequestCountChange,
  onRequestResolved,
}) => {
  const navigate = useNavigate();
  const { zIndex } = useBodyScrollLock(isOpen, onClose);

  const [requests, setRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const [actionSuccessNotice, setActionSuccessNotice] = useState('');

  const fetchRequests = useCallback(() => {
    setIsLoading(true);
    setError('');
    socialService
      .getFollowRequests()
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.requests || [];
        setRequests(list);
        onRequestCountChange?.(list.length);
      })
      .catch((err) => {
        setRequests([]);
        setError(err?.message || 'Unable to load follow requests right now.');
      })
      .finally(() => {
        setIsLoading(false);
      });
  }, [onRequestCountChange]);

  useEffect(() => {
    if (isOpen) {
      fetchRequests();
    } else {
      setError('');
      setActionSuccessNotice('');
    }
  }, [isOpen, fetchRequests]);

  const handleAccept = async (requestId, requesterName) => {
    setProcessingId(requestId);
    setError('');
    try {
      await socialService.acceptFollowRequest(requestId);
      setRequests((prev) => {
        const updated = prev.filter((r) => r.id !== requestId);
        onRequestCountChange?.(updated.length);
        onRequestResolved?.('ACCEPTED', updated.length);
        return updated;
      });
      setActionSuccessNotice(`Accepted follow request from ${requesterName || 'user'}`);
      setTimeout(() => setActionSuccessNotice(''), 2500);
    } catch (err) {
      setError(err?.message || 'Failed to accept follow request.');
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (requestId, requesterName) => {
    setProcessingId(requestId);
    setError('');
    try {
      await socialService.rejectFollowRequest(requestId);
      setRequests((prev) => {
        const updated = prev.filter((r) => r.id !== requestId);
        onRequestCountChange?.(updated.length);
        onRequestResolved?.('REJECTED', updated.length);
        return updated;
      });
      setActionSuccessNotice(`Declined request from ${requesterName || 'user'}`);
      setTimeout(() => setActionSuccessNotice(''), 2500);
    } catch (err) {
      setError(err?.message || 'Failed to decline follow request.');
    } finally {
      setProcessingId(null);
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
        aria-label="Follow requests"
        data-lenis-prevent
      >
      <div
        className="w-full sm:max-w-md bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col max-h-[85vh] sm:max-h-[80vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <h3 className="font-display font-extrabold text-base text-[var(--text-main)]">
              Follow Requests
            </h3>
            {requests.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--brand-primary)] text-white text-[11px] font-bold">
                {requests.length}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notice / Error banners */}
        {actionSuccessNotice && (
          <div className="mt-3 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <Check className="w-4 h-4 shrink-0" />
            <span>{actionSuccessNotice}</span>
          </div>
        )}

        {error && (
          <div className="mt-3 p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchRequests}
              className="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 font-bold shrink-0 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto overscroll-contain py-3 space-y-3 no-scrollbar min-h-[200px]">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-[var(--text-muted)] space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
              <span className="text-xs">Loading requests...</span>
            </div>
          ) : requests.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-[var(--text-muted)] space-y-1">
              <div className="w-12 h-12 rounded-full bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--text-muted)] mb-1">
                <Clock className="w-6 h-6" />
              </div>
              <p className="font-bold text-sm text-[var(--text-main)]">No Pending Requests</p>
              <p>When people request to follow your private account, they will appear here for your review.</p>
            </div>
          ) : (
            requests.map((req) => {
              const nested = req.follower || req.user || {};
              const requesterId = req.followerId || nested.id;
              const requesterName =
                req.displayName || nested.displayName || nested.fullName || nested.name || 'WYNKIE Member';
              const requesterUsername = req.username || nested.username || '';
              const requesterAvatar = req.avatarUrl || nested.avatarUrl || nested.avatar || null;
              const requestedAgo = req.requestedAt ? formatRelativeTime(req.requestedAt, '') : '';
              const isProcessing = processingId === req.id;

              return (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 p-2 rounded-2xl hover:bg-[var(--bg-secondary)]/50 transition-colors"
                >
                  <button
                    type="button"
                    className="flex items-center gap-3 cursor-pointer min-w-0 flex-1 text-left"
                    onClick={() => {
                      onClose();
                      if (requesterUsername) navigate(`/u/${encodeURIComponent(requesterUsername)}`);
                      else if (requesterId) navigate(`/profile/${encodeURIComponent(requesterId)}`);
                    }}
                  >
                    <div className="w-10 h-10 rounded-full overflow-hidden border border-[var(--border-line)] shrink-0 bg-[var(--bg-secondary)]">
                      <SafeImage
                        src={requesterAvatar}
                        alt={requesterName}
                        placeholderType="avatar"
                        className="w-full h-full object-cover"
                        iconClassName="w-4 h-4"
                      />
                    </div>
                    <div className="min-w-0 leading-tight">
                      <div className="font-bold text-xs text-[var(--text-main)] truncate">
                        {requesterName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate flex items-center gap-1">
                        <span>@{requesterUsername || 'member'}</span>
                        {requestedAgo && (
                          <>
                            <span>•</span>
                            <span>{requestedAgo}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAccept(req.id, requesterName)}
                      disabled={isProcessing}
                      className="px-3.5 py-1.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:opacity-95 transition-opacity disabled:opacity-50 flex items-center gap-1"
                    >
                      {isProcessing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5" />
                      )}
                      <span>Confirm</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleReject(req.id, requesterName)}
                      disabled={isProcessing}
                      className="px-3 py-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-rose-500 hover:border-rose-500/30 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      Delete
                    </button>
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

export default FollowRequestsModal;
