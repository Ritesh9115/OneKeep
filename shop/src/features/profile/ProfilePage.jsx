// =========================================================================
// WYNKIE — Customer & Creator Profile Standalone Page
// Wraps UnifiedProfileView for canonical routes: /u/:username, /profile/:userId, /profile
// =========================================================================

import React from 'react';
import { useParams } from 'react-router-dom';
import { UnifiedProfileView } from './components/UnifiedProfileView';

export const ProfilePage = () => {
  const { userId, username } = useParams();
  const identifier = username || userId || null;

  return (
    <div className="w-full min-h-[100dvh] bg-[var(--bg-main)]">
      <UnifiedProfileView
        identifier={identifier}
        type="USER"
        isModal={false}
      />
    </div>
  );
};

export default ProfilePage;
