import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { consumeOAuthReturnTo } from '../../services/api/authService';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { Logo } from '../../components/common/Logo';

export const AuthCallbackPage = () => {
  const { login } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const processedRef = useRef(false);

  useEffect(() => {
    if (processedRef.current) return;
    processedRef.current = true;

    const handleAuthCallback = async () => {
      try {
        const hash = window.location.hash || '';
        const hashParams = hash ? new URLSearchParams(hash.replace(/^#/, '')) : null;
        const oauthError =
          searchParams.get('error_description') ||
          searchParams.get('error') ||
          hashParams?.get('error_description') ||
          hashParams?.get('error');

        if (oauthError) {
          throw new Error(decodeURIComponent(oauthError.replace(/\+/g, ' ')));
        }

        const authType = searchParams.get('type') || hashParams?.get('type');
        const code = searchParams.get('code');
        const supabase = getSupabaseClient();

        // 1. Handle PKCE authorization code exchange via official Supabase browser client
        if (code) {
          if (!supabase) {
            throw new Error(
              'Unable to complete sign-in callback because Supabase client configuration is missing.'
            );
          }
          const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) {
            throw new Error(exchangeError.message || 'Authentication code exchange failed or expired.');
          }
          if (authType === 'recovery') {
            navigate('/reset-password?mode=recovery', { replace: true });
            return;
          }
          if (data?.session?.access_token) {
            await login(data.session.access_token, data.session.refresh_token || null);
            navigate(consumeOAuthReturnTo(searchParams.get('returnTo')), { replace: true });
            return;
          }
        }

        // 2. Handle implicit hash or query tokens (#access_token=...&refresh_token=...)
        let accessToken = hashParams ? hashParams.get('access_token') : null;
        let refreshToken = hashParams ? hashParams.get('refresh_token') : null;

        if (!accessToken) {
          accessToken = searchParams.get('token') || searchParams.get('access_token');
        }

        if (accessToken && supabase && refreshToken && authType === 'recovery') {
          await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
        }

        if (authType === 'recovery' && accessToken) {
          navigate('/reset-password?mode=recovery', { replace: true });
          return;
        }

        // 3. Fallback: inspect session automatically detected by Supabase browser client
        if (!accessToken && supabase) {
          const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
          if (sessionErr) {
            throw new Error(sessionErr.message || 'Failed to restore authentication session.');
          }
          if (sessionData?.session?.access_token) {
            accessToken = sessionData.session.access_token;
            refreshToken = sessionData.session.refresh_token || null;
          }
        }

        if (accessToken) {
          await login(accessToken, refreshToken || null);
          navigate(consumeOAuthReturnTo(searchParams.get('returnTo')), { replace: true });
          return;
        }

        throw new Error('Authentication callback did not contain a valid session or authorization code.');
      } catch (err) {
        setError(err.message || 'Failed to finalize authentication. Please sign in again.');
      }
    };

    handleAuthCallback();
  }, [login, navigate, searchParams]);

  return (
    <div className="min-h-screen w-full bg-[var(--bg-main)] dark:bg-black text-[var(--text-main)] dark:text-white flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-sm bg-[var(--bg-card)] dark:bg-neutral-900 border border-[var(--border-line)] dark:border-neutral-800 rounded-3xl p-8 text-center shadow-2xl space-y-6">
        <div className="flex justify-center">
          <Logo size="lg" />
        </div>

        {error ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex flex-col items-center gap-2">
              <AlertCircle className="w-6 h-6 shrink-0" />
              <p className="font-medium leading-relaxed">{error}</p>
            </div>
            <Link
              to="/login"
              replace
              className="block w-full py-3 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm text-center"
            >
              Return to Sign In
            </Link>
          </div>
        ) : (
          <div className="space-y-4 py-4">
            <Loader2 className="w-10 h-10 text-[var(--brand-primary)] animate-spin mx-auto" />
            <div className="space-y-1">
              <h2 className="text-lg font-bold">Signing you in...</h2>
              <p className="text-xs text-[var(--text-muted)] dark:text-neutral-400">
                Verifying your WYNKIE session safely
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AuthCallbackPage;
