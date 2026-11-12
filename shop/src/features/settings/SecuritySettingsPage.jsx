// =========================================================================
// WYNKIE — Dedicated Security & Active Sessions Route (/settings/security)
// Wraps SecuritySection powered by live /auth/sessions & /auth/password/* APIs.
// =========================================================================

import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, AlertCircle } from 'lucide-react';
import { SecuritySection } from './components/SecuritySection';

export const SecuritySettingsPage = () => {
  const [banner, setBanner] = useState(null);

  useEffect(() => {
    if (!banner?.text) return undefined;
    const timer = setTimeout(() => setBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [banner]);

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
        <Link
          to="/settings?section=security"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--brand-primary)] font-medium transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to All Settings</span>
        </Link>

        <div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)]">
            Security &amp; Sessions
          </h1>
          <p className="text-xs text-[var(--text-muted)] pt-1">
            Strengthen your account password and manage authenticated device logins
          </p>
        </div>

        {banner?.text && (
          <div
            role="status"
            className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
              banner.type === 'error'
                ? 'bg-rose-500/10 border border-rose-500/20 text-rose-500'
                : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600'
            }`}
          >
            {banner.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        <SecuritySection onBanner={setBanner} />
      </div>
    </div>
  );
};

export default SecuritySettingsPage;
