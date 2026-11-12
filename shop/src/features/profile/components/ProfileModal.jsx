// =========================================================================
// WYNKIE — Reusable Global Profile Dialog
// Opens any user, creator, or vendor profile in a centered desktop dialog
// or full-screen mobile sheet without destroying previous page context.
// =========================================================================

import React, { useEffect } from 'react';
import { X, ArrowLeft } from 'lucide-react';
import { useProfileModal } from '../../../context/ProfileModalContext';
import { UnifiedProfileView } from './UnifiedProfileView';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';

export const ProfileModal = () => {
  const { isProfileOpen, profileType, profileIdentifier, closeProfile } = useProfileModal();

  const { zIndex } = useBodyScrollLock(isProfileOpen, closeProfile);

  if (!isProfileOpen || !profileIdentifier) return null;

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs select-none animate-in fade-in duration-200 overflow-hidden"
        style={{ zIndex }}
        onClick={closeProfile}
        role="dialog"
        aria-modal="true"
        aria-label="Profile"
        data-lenis-prevent
      >
        <div
          className="w-full sm:max-w-2xl bg-[var(--bg-card)] border-t sm:border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col h-[92dvh] sm:h-[85dvh] transition-all"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mobile Header Bar */}
          <div className="sm:hidden flex items-center justify-between p-3.5 border-b border-[var(--border-line)]">
            <button
              type="button"
              onClick={closeProfile}
              className="p-1 rounded-full text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <span className="font-bold text-sm text-[var(--text-main)]">Profile</span>
            <div className="w-6" />
          </div>

          {/* Scrollable Profile Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain no-scrollbar">
            <UnifiedProfileView
              identifier={profileIdentifier}
              type={profileType}
              isModal={true}
              onClose={closeProfile}
            />
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};

export default ProfileModal;
