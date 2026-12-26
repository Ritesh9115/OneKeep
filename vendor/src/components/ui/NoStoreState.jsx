import React from 'react';
import { Link } from 'react-router-dom';
import { Store } from 'lucide-react';

/** Shown on store-only pages when the signed-in vendor has no active verified store yet */
export function NoStoreState({ purpose }) {
  return (
    <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center space-y-3">
      <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center">
        <Store className="w-6 h-6" />
      </div>
      <h2 className="font-display font-bold text-lg text-[var(--text-main)]">No active store yet</h2>
      <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
        Select an active verified store to {purpose}.
      </p>
      <Link
        to="/onboarding"
        className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-sm font-bold transition-colors"
      >
        Set up your store
      </Link>
    </div>
  );
}

export default NoStoreState;
