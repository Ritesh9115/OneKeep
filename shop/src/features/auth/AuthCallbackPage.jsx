import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Logo } from '../../components/common/Logo';

export const AuthCallbackPage = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [error, setError] = useState(null);

  useEffect(() => {
    const handleAuthCallback = async () => {
      try {
        // 1. Check URL hash (Supabase default OAuth return fragment: #access_token=...&refresh_token=...)
        const hash = window.location.hash;
        const search = window.location.search;
        const hashParams = hash ? new URLSearchParams(hash.replace(/^#/, '')) : null;
        let accessToken = hashParams ? hashParams.get('access_token') : null;

        // 2. Fallback to query params if configured via code exchange
        if (!accessToken && search) {
          accessToken = searchParams.get('token') || searchParams.get('access_token');
        }

        const returnTo = searchParams.get('returnTo') || '/';

        if (accessToken) {
          await login(accessToken);
          navigate(returnTo, { replace: true });
        } else {
          // Check both query params and URL hash fragments for OAuth error details
          const errorDesc =
            searchParams.get('error_description') ||
            hashParams?.get('error_description') ||
            searchParams.get('error') ||
            hashParams?.get('error') ||
            'Authentication response missing access token.';
          setError(errorDesc);
        }
      } catch (err) {
        setError(err.message || 'Failed to complete authentication exchange.');
      }
    };

    handleAuthCallback();
  }, [login, navigate, searchParams]);

  return (
    <div className="min-h-screen w-full bg-[var(--bg-main)] dark:bg-black text-[var(--text-main)] dark:text-white flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-sm text-center space-y-4">
        <div className="flex justify-center">
          <Logo size="lg" />
        </div>

        {error ? (
          <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs space-y-3">
            <AlertCircle className="w-6 h-6 mx-auto text-rose-500" />
            <p className="font-semibold">{error}</p>
            <button
              onClick={() => navigate('/login', { replace: true })}
              className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold text-xs"
            >
              Return to Login
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <Loader2 className="w-8 h-8 mx-auto animate-spin text-[var(--brand-primary)]" />
            <p className="text-sm font-semibold text-[var(--text-muted)] dark:text-neutral-400">
              Verifying session and connecting to WYNKIE...
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

export default AuthCallbackPage;

