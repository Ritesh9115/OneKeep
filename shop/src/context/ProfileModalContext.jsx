// =========================================================================
// WYNKIE — Unified Profile Dialog Context
// Enables seamless profile opening from any card, comment, reel, or search
// without destroying the previous screen context, with browser Back support.
// =========================================================================

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

const ProfileModalContext = createContext(undefined);

export function ProfileModalProvider({ children }) {
  const [profileModal, setProfileModal] = useState({
    isOpen: false,
    type: 'USER', // 'USER' | 'VENDOR'
    identifier: null, // userId, username, vendorId, or slug
  });

  const [searchParams, setSearchParams] = useSearchParams();

  // Open profile modal
  const openProfile = useCallback((identifier, type = 'USER') => {
    if (!identifier) return;
    setProfileModal({
      isOpen: true,
      type: type || (identifier.startsWith?.('vnd_') || identifier.startsWith?.('ven_') ? 'VENDOR' : 'USER'),
      identifier,
    });
  }, []);

  // Close profile modal
  const closeProfile = useCallback(() => {
    setProfileModal((prev) => ({
      ...prev,
      isOpen: false,
    }));
  }, []);

  return (
    <ProfileModalContext.Provider
      value={{
        isProfileOpen: profileModal.isOpen,
        profileType: profileModal.type,
        profileIdentifier: profileModal.identifier,
        openProfile,
        closeProfile,
      }}
    >
      {children}
    </ProfileModalContext.Provider>
  );
}

export function useProfileModal() {
  const context = useContext(ProfileModalContext);
  if (!context) {
    // Graceful fallback if invoked outside provider
    return {
      isProfileOpen: false,
      profileType: 'USER',
      profileIdentifier: null,
      openProfile: (id) => {
        if (typeof window !== 'undefined' && id) {
          window.location.href = `/profile/${id}`;
        }
      },
      closeProfile: () => {},
    };
  }
  return context;
}

export default ProfileModalContext;
