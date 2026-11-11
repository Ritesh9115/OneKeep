// =========================================================================
// WYNKIE — Pending Follow Requests Inbox Modal (Phase 1)
// Displays incoming follower approval requests for private profile owners
// with instant Accept, Reject, and body scroll isolation.
// =========================================================================

import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X,
  UserCheck,
  UserX,
  Clock,
  Loader2,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { socialService } from '../../../services/api/socialService';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';

export const FollowRequestsModal = ({
  isOpen,
  onClose,
  onRequestCountChange,
}) => {
  const navigate = useNavigate();
  useBodyScrollLock(isOpen, onClose);

  const [requests, setRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingId, setProcessingId] = useState(null);
  const [actionSuccessNotice, setActionSuccessNotice] = useState('');

  const fetchRequests = () => {
    setIsLoading(true);
    socialService
      .getFollowRequests()
      .then((data) => {
        const list = Array.isArray(data) ? data : data?.requests || [];
        setRequests(list);
        if (onRequestCountChange) {
          onRequestCountChange(list.length);
        }
      })
      .catch(() => {
        setRequests([]);
      })
      .finally(() => {
        setIsLoading(false);
      });
  };

  useEffect(() => {
    if (isOpen) {
      fetchRequests();
    }
  }, [isOpen]);

  const handleAccept = async (requestId, requesterName) => {
    setProcessingId(requestId);
    try {
      await socialService.acceptFollowRequest(requestId);
      setRequests((prev) => {
        const updated = prev.filter((r) => r.id !== requestId);
        if (onRequestCountChange) onRequestCountChange(updated.length);
        return updated;
      });
      setActionSuccessNotice(`Accepted follow request from ${requesterName || 'user'}`);
      setTimeout(() => setActionSuccessNotice(''), 2500);
    } catch (err) {
      // error notice
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (requestId, requesterName) => {
    setProcessingId(requestId);
    try {
      await socialService.rejectFollowRequest(requestId);
      setRequests((prev) => {
        const updated = prev.filter((r) => r.id !== requestId);
        if (onRequestCountChange) onRequestCountChange(updated.length);
        return updated;
      });
      setActionSuccessNotice(`Declined request from ${requesterName || 'user'}`);
      setTimeout(() => setActionSuccessNotice(''), 2500);
    } catch (err) {
      // error notice
    } finally {
      setProcessingId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center animate-in fade-in"
      onClick={onClose}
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
            onClick={onClose}
            className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notice */}
        {actionSuccessNotice && (
          <div className="mt-3 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <Check className="w-4 h-4 shrink-0" />
            <span>{actionSuccessNotice}</span>
          </div>
        )}

        {/* List */}
        <div className="flex-1 overflow-y-auto py-3 space-y-3 no-scrollbar min-h-[200px]">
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
              const follower = req.follower || req.user || {};
              const followerName = follower.fullName || follower.name || 'Anonymous User';
              const isProcessing = processingId === req.id;

              return (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 p-2 rounded-2xl hover:bg-[var(--bg-secondary)]/50 transition-colors"
                >
                  <div
                    className="flex items-center gap-3 cursor-pointer min-w-0 flex-1"
                    onClick={() => {
                      onClose();
                      if (follower.username) navigate(`/u/${follower.username}`);
                      else if (follower.id) navigate(`/profile/${follower.id}`);
                    }}
                  >
                    <img
                      src={
                        follower.avatar ||
                        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100'
                      }
                      alt={followerName}
                      className="w-10 h-10 rounded-full object-cover border border-[var(--border-line)] shrink-0"
                    />
                    <div className="min-w-0 leading-tight">
                      <div className="font-bold text-xs text-[var(--text-main)] truncate">
                        {followerName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        @{follower.username || 'user'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleAccept(req.id, followerName)}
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
                      onClick={() => handleReject(req.id, followerName)}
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
  );
};

export default FollowRequestsModal;

