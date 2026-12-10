import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Loader2, AlertCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { consumeOAuthReturnTo } from '../../services/api/authService';
import { setAuthToken } from '../../services/api/apiClient';
import { getSupabaseClient, clearSupabaseEphemeralStorage } from '../../lib/supabaseClient';
import { Logo } from '../../components/common/Logo';

// Deduplicates concurrent callback/StrictMode executions for the same authorization code
const inFlightCallbacks = new Map();

export function formatCallbackErrorMessage(err) {
  const raw = String(err?.message || '').trim();
  if (!raw) {
    return 'Failed to finalize authentication. Please sign in again.';
  }
  if (/access_denied|user denied|cancelled/i.test(raw)) {
    return 'Google sign-in was cancelled. Please try again whenever you are ready.';
  }
  if (/pkce code verifier not found|code verifier/i.test(raw)) {
    return 'Your sign-in verification state could not be found in this browser tab. Please return to Sign In and try Google login again in the same tab.';
  }
  if (/expired|invalid grant|already been used|flow state|bad_oauth_callback/i.test(raw)) {
    return 'Your Google sign-in session expired or was already used. Please return to Sign In and try again.';
  }
  if (/failed to fetch|networkerror|network request failed|timed out|econn/i.test(raw)) {
    return 'Unable to reach authentication servers right now. Please check your connection and try again.';
  }
  if (/email.*already exists|identifier already exists on field\(s\): email|account with this email/i.test(raw)) {
    return 'An account with this email address already exists. Please sign in using your existing account credentials.';
  }
  if (/phone.*already exists|identifier already exists on field\(s\): phone/i.test(raw)) {
    return 'An account with this phone number already exists. Please sign in using your existing account credentials.';
  }
  if (/already exists|duplicate|identifier already exists/i.test(raw)) {
    return 'An account conflict occurred while signing in. Please sign in using your existing account credentials.';
  }
  return raw;
}

async function cleanupFailedOAuthState(supabase) {
  setAuthToken(null);
  if (supabase) {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // ignore local signout errors
    }
  }
  clearSupabaseEphemeralStorage();
}

function runCallbackSingleFlight(flightKey, taskFn) {
  if (inFlightCallbacks.has(flightKey)) {
    return inFlightCallbacks.get(flightKey);
  }
  const promise = Promise.resolve()
    .then(taskFn)
    .finally(() => {
      inFlightCallbacks.delete(flightKey);
    });
  inFlightCallbacks.set(flightKey, promise);
  return promise;
}

export const AuthCallbackPage = () => {
  const { login } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const loginRef = useRef(login);
  const navigateRef = useRef(navigate);
  loginRef.current = login;
  navigateRef.current = navigate;

  const queryString = searchParams.toString();

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(queryString);
    const hash = window.location.hash || '';
    const code = params.get('code');
    const flightKey = code ? `pkce:${code}` : `callback:${queryString}#${hash}`;

    const executeCallback = async () => {
      const supabase = getSupabaseClient();
      try {
        const hashParams = hash ? new URLSearchParams(hash.replace(/^#/, '')) : null;
        const oauthError =
          params.get('error_description') ||
          params.get('error') ||
          hashParams?.get('error_description') ||
          hashParams?.get('error');

        if (oauthError) {
          throw new Error(decodeURIComponent(oauthError.replace(/\+/g, ' ')));
        }

        const authType = params.get('type') || hashParams?.get('type');

        // 1. Single-flight PKCE authorization code exchange + backend session bootstrap
        if (code) {
          if (!supabase) {
            throw new Error(
              'Unable to complete sign-in callback because Supabase client configuration is missing.'
            );
          }

          const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeError) {
            throw exchangeError;
          }

          if (authType === 'recovery') {
            return { destination: '/reset-password?mode=recovery' };
          }

          if (!data?.session?.access_token) {
            throw new Error('Authentication code exchange did not return a valid session token.');
          }

          await loginRef.current(data.session.access_token, data.session.refresh_token || null);
          return { destination: consumeOAuthReturnTo(params.get('returnTo')) };
        }

        // 2. Handle implicit hash or query tokens (#access_token=...&refresh_token=...)
        let accessToken = hashParams ? hashParams.get('access_token') : null;
        let refreshToken = hashParams ? hashParams.get('refresh_token') : null;

        if (!accessToken) {
          accessToken = params.get('token') || params.get('access_token');
        }

        if (accessToken && supabase && refreshToken && authType === 'recovery') {
          await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
        }

        if (authType === 'recovery' && accessToken) {
          return { destination: '/reset-password?mode=recovery' };
        }

        // 3. Fallback: inspect session stored in ephemeral memory by Supabase client
        if (!accessToken && supabase) {
          const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
          if (sessionErr) {
            throw sessionErr;
          }
          if (sessionData?.session?.access_token) {
            accessToken = sessionData.session.access_token;
            refreshToken = sessionData.session.refresh_token || null;
          }
        }

        if (accessToken) {
          const bootstrapped = await loginRef.current(accessToken, refreshToken || null);
          const returnTo = consumeOAuthReturnTo(params.get('returnTo'));
          if (bootstrapped?.user?.requiresPasswordSetup) {
            return { destination: '/setup-password', state: { from: returnTo } };
          }
          return { destination: returnTo };
        }

        throw new Error('Authentication callback did not contain a valid session or authorization code.');
      } catch (err) {
        await cleanupFailedOAuthState(supabase);
        throw err;
      }
    };

    runCallbackSingleFlight(flightKey, executeCallback)
      .then((outcome) => {
        if (active && outcome?.destination) {
          navigateRef.current(outcome.destination, { replace: true, state: outcome.state });
        }
      })
      .catch((err) => {
        if (active) {
          setError(formatCallbackErrorMessage(err));
        }
      });

    return () => {
      active = false;
    };
  }, [queryString]);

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
