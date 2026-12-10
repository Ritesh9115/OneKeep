import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';
import { VendorCenteredLoader } from '../components/VendorCenteredLoader';
import { vendorService } from '../services/api/vendorService';
import {
  clearPendingVendorRegistrationDraft,
  consumePendingOAuthIntent,
  peekPendingOAuthIntent,
  readPendingVendorRegistrationDraft,
  sanitizeVendorReturnTo,
} from '../lib/vendorRegistrationDraft';

// Module-level single-flight deduplication so authorization codes are never exchanged twice
const inFlightVendorCallbacks = new Map();

function formatVendorCallbackError(err) {
  const raw = String(err?.message || '').trim();
  if (!raw) return 'Failed to complete sign-in.';
  if (/pkce code verifier not found|code verifier/i.test(raw)) {
    return 'Your Google sign-in verification state expired or was already used. Please click Back to Sign In and try Continue with Google again.';
  }
  if (/access_denied|user denied|cancelled/i.test(raw)) {
    return 'Google sign-in was cancelled. Please try again when ready.';
  }
  if (/expired|invalid grant|already been used|flow state|bad_oauth_callback/i.test(raw)) {
    return 'This Google sign-in link has expired or was already used. Please return to Sign In and try again.';
  }
  return raw;
}

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { handleOAuthCallback, handleEmailConfirmationCallback, isAuthenticated } = useAuth();
  const [error, setError] = useState(null);
  const startedRef = useRef(false);

  const resolvePostOAuthRoute = useCallback(async () => {
    const intent = consumePendingOAuthIntent() || { returnTo: '/', flow: 'SIGNIN' };
    const hasDraft = Boolean(readPendingVendorRegistrationDraft());
    const wantsVendorOnboarding =
      intent.flow === 'VENDOR_REGISTER' || intent.returnTo === '/onboarding' || hasDraft;

    const apps = await vendorService.listMyApplications().catch(() => []);
    if (Array.isArray(apps) && apps.length > 0) {
      const approved = apps.find((app) => app.isApproved || (app.status === 'ACTIVE' && app.isVerified));
      const underReview = apps.find(
        (app) =>
          !app.isApproved &&
          (app.status === 'PENDING_VERIFICATION' ||
            app.isUnderReview ||
            ['SUBMITTED', 'UNDER_REVIEW'].includes(String(app.verificationStatus || '').toUpperCase()))
      );
      if (approved || underReview) {
        clearPendingVendorRegistrationDraft();
        return '/';
      }
      const changesRequested = apps.find((app) => app.status === 'CHANGES_REQUESTED' || app.isChangesRequested);
      const incomplete = apps.find((app) => app.status === 'DRAFT');
      const resumeApp = changesRequested || incomplete;
      if (resumeApp && wantsVendorOnboarding) {
        return `/onboarding/${resumeApp.id}`;
      }
      return '/';
    }

    if (wantsVendorOnboarding) {
      return '/onboarding';
    }
    return sanitizeVendorReturnTo(intent.returnTo, '/');
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      if (peekPendingOAuthIntent() || readPendingVendorRegistrationDraft()) {
        resolvePostOAuthRoute().then((target) => navigate(target, { replace: true }));
      } else {
        navigate('/', { replace: true });
      }
      return;
    }

    if (startedRef.current) return;
    startedRef.current = true;

    const code = searchParams.get('code');
    const tokenHash = searchParams.get('token_hash');
    const callbackType = searchParams.get('type') || 'signup';
    const rawHash = typeof window !== 'undefined' ? window.location.hash || '' : '';
    const hashParams = rawHash ? new URLSearchParams(rawHash.replace(/^#/, '')) : null;
    const hashAccessToken = hashParams?.get('access_token') || null;
    const errorDescription =
      searchParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams?.get('error_description') ||
      hashParams?.get('error');

    if (errorDescription) {
      setError(errorDescription);
      return;
    }

    if (hashAccessToken && typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }

    if (!code && !tokenHash && !hashAccessToken) {
      setError('Missing authorization code or verification token in callback URL.');
      return;
    }

    const flightKey = code ? `pkce:${code}` : `cb:${tokenHash || hashAccessToken}`;
    let completeCallback = inFlightVendorCallbacks.get(flightKey);
    if (!completeCallback) {
      completeCallback = (
        code
          ? handleOAuthCallback(code)
          : handleEmailConfirmationCallback({
              tokenHash,
              type: callbackType,
              accessToken: hashAccessToken,
            })
      ).finally(() => {
        inFlightVendorCallbacks.delete(flightKey);
      });
      inFlightVendorCallbacks.set(flightKey, completeCallback);
    }

    completeCallback
      .then(() => resolvePostOAuthRoute())
      .then((target) => {
        navigate(target, { replace: true });
      })
      .catch((err) => {
        setError(formatVendorCallbackError(err));
      });
  }, [searchParams, handleOAuthCallback, handleEmailConfirmationCallback, isAuthenticated, navigate, resolvePostOAuthRoute]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center shadow-lg">
        <div className="flex justify-center">
          <Logo size="lg" />
        </div>
        {error ? (
          <div className="mt-5 space-y-4">
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center justify-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#FF5722] text-white text-sm font-bold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Sign In</span>
            </button>
          </div>
        ) : (
          <VendorCenteredLoader
            title="Completing Sign-In..."
            subtitle="Verifying your WYNKIE session securely."
            fullscreen={false}
          />
        )}
      </div>
    </div>
  );
}
