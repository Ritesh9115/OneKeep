// =========================================================================
// WYNKIE — Authentication & Session API Service
// Manages Google OAuth (Supabase PKCE), Email/Password sign-in & signup,
// password recovery, 7+ day persistent rotating session refresh, and SSO.
// =========================================================================

import {
  apiRequest,
  setAuthToken,
  ApiError,
  runSerializedSessionRefresh,
  broadcastAuthSync,
} from './apiClient';
import {
  isSupabaseConfigured,
  getSupabasePublicUrl,
  clearSupabaseEphemeralStorage,
} from '../../lib/supabaseStorage';

async function loadSupabaseClient() {
  const mod = await import('../../lib/supabaseClient');
  return mod.getSupabaseClient();
}

const OAUTH_RETURN_TO_STORAGE_KEY = 'wynkie_oauth_return_to';
const AUTH_LOOP_PREFIXES = ['/login', '/signup', '/forgot-password', '/reset-password', '/auth/callback'];

export function sanitizeReturnTo(raw, fallback = '/') {
  let candidate = '';
  if (typeof raw === 'string') {
    candidate = raw.trim();
  } else if (raw && typeof raw === 'object' && typeof raw.pathname === 'string') {
    candidate = `${raw.pathname}${raw.search || ''}${raw.hash || ''}`.trim();
  }

  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, 'http://localhost');
    if (parsed.origin !== 'http://localhost') {
      return fallback;
    }
    const normalizedPath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (AUTH_LOOP_PREFIXES.some((prefix) => parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`))) {
      return fallback;
    }
    return normalizedPath || fallback;
  } catch {
    return fallback;
  }
}

export function consumeOAuthReturnTo(queryReturnTo = null) {
  let stored = null;
  try {
    stored = sessionStorage.getItem(OAUTH_RETURN_TO_STORAGE_KEY);
    sessionStorage.removeItem(OAUTH_RETURN_TO_STORAGE_KEY);
  } catch {
    // ignore storage unavailability
  }
  return sanitizeReturnTo(queryReturnTo || stored || '/', '/');
}

export const authService = {
  sanitizeReturnTo,
  consumeOAuthReturnTo,

  /**
   * Sign in with email and password via Supabase Auth backend verification
   */
  async loginWithPassword({ email, password, deviceType = 'WEB', deviceLabel = null }) {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify({ email, password, deviceType, deviceLabel }),
    });
    clearSupabaseEphemeralStorage();
    if (res.data?.token) {
      setAuthToken(res.data.token);
      broadcastAuthSync({
        type: 'TOKEN_REFRESHED',
        token: res.data.token,
        user: res.data.user || null,
      });
    }
    return res.data;
  },

  /**
   * Register account with email and password via Supabase Auth backend
   */
  async signupWithPassword({ email, password, displayName = null, phoneNumber = null, deviceType = 'WEB' }) {
    const res = await apiRequest('/auth/signup', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify({ email, password, displayName, phoneNumber, deviceType }),
    });
    clearSupabaseEphemeralStorage();
    if (res.data?.token) {
      setAuthToken(res.data.token);
      broadcastAuthSync({
        type: 'TOKEN_REFRESHED',
        token: res.data.token,
        user: res.data.user || null,
      });
    }
    return res.data;
  },

  /**
   * Resend signup confirmation link for unverified email accounts
   */
  async resendVerificationEmail(email) {
    const res = await apiRequest('/auth/resend-verification', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify({ email }),
    });
    return res.data;
  },

  /**
   * Change password for authenticated user (verifies current password)
   */
  async changePassword({ currentPassword, newPassword, revokeOtherSessions = true }) {
    const res = await apiRequest('/auth/password/change', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword, revokeOtherSessions }),
    });
    return res.data;
  },

  async setupInitialPassword({ newPassword, confirmPassword }) {
    const res = await apiRequest('/auth/password/setup', {
      method: 'POST',
      body: JSON.stringify({ newPassword, confirmPassword }),
    });
    return res.data;
  },

  /**
   * Request password reset instructions via email
   */
  async requestPasswordReset(email) {
    const res = await apiRequest('/auth/password/reset-request', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify({ email, portal: 'SHOP' }),
    });
    return res.data;
  },

  /**
   * Confirm password reset using 6-digit email verification code or single-use recovery token
   */
  async confirmPasswordReset(email, otp, newPassword, token = null) {
    const res = await apiRequest('/auth/password/reset-confirm', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify({ email, otp, token, newPassword, portal: 'SHOP' }),
    });
    return res.data;
  },

  /**
   * Complete password reset directly from an active Supabase recovery session
   */
  async completeSupabasePasswordRecovery(newPassword) {
    const supabase = await loadSupabaseClient();
    if (!supabase) {
      throw new ApiError('This reset link is not working right now. Please use the email code.', 'CONFIG_ERROR', 500);
    }
    const { data, error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new ApiError(error.message || 'Unable to update password', 'VALIDATION_ERROR', 400);
    }
    try {
      await supabase.auth.signOut({ scope: 'global' });
    } catch {}
    clearSupabaseEphemeralStorage();
    setAuthToken(null);
    return {
      success: true,
      user: data?.user || null,
      message: 'Password updated successfully. Please sign in with your new password.',
    };
  },

  /**
   * Exchange Supabase OAuth/recovery access token for backend application session &
   * encrypted HttpOnly refresh cookie (`wynkie_rt`), then purge ephemeral browser Supabase state.
   */
  async bootstrapSession(supabaseToken, refreshToken = null) {
    setAuthToken(supabaseToken);
    try {
      const res = await apiRequest('/auth/session/bootstrap', {
        method: 'POST',
        skipAuthRefresh: true,
        headers: {
          Authorization: `Bearer ${supabaseToken}`,
        },
        body: JSON.stringify({
          deviceType: 'WEB',
          ...(refreshToken ? { refreshToken } : {}),
        }),
      });
      // Note: We do NOT call supabase.auth.signOut({ scope: 'local' }) here because GoTrue
      // treats signOut as a server-side session revocation, which invalidates the refresh token
      // that the backend session depends on for subsequent silent cookie refreshes.
      clearSupabaseEphemeralStorage();
      broadcastAuthSync({
        type: 'TOKEN_REFRESHED',
        token: supabaseToken,
        user: res.data?.user || null,
      });
      return res.data;
    } catch (err) {
      setAuthToken(null);
      throw err;
    }
  },

  /**
   * Single authoritative session refresh endpoint (`POST /api/v1/auth/refresh`),
   * backed exclusively by the HttpOnly encrypted cookie (`wynkie_rt`) and serialized
   * across browser tabs via Web Locks + BroadcastChannel to prevent rotation races.
   */
  async refreshSession() {
    const result = await runSerializedSessionRefresh(async () => {
      const res = await apiRequest('/auth/refresh', {
        method: 'POST',
        skipAuthRefresh: true,
        // Refresh tokens are single-use. Abandoning this request after the server rotated the token
        // loses the replacement and the session gets revoked, so outlast a sleeping backend waking up
        // and let the browser finish it (and store the cookie) even if the tab is closed.
        timeoutMs: 75000,
        keepalive: true,
      });
      if (res.data?.token) {
        setAuthToken(res.data.token);
        broadcastAuthSync({
          type: 'TOKEN_REFRESHED',
          token: res.data.token,
          user: res.data.user || null,
        });
      }
      return res.data;
    });

    if (result?.adoptedFromPeerTab) {
      const me = await this.getMe(undefined, { skipAuthRefresh: true });
      return {
        success: true,
        token: result.token,
        user: me,
      };
    }

    return result;
  },

  /**
   * Fetch current authenticated user profile
   */
  async getMe(signal, options = {}) {
    try {
      const res = await apiRequest('/auth/me', {
        method: 'GET',
        signal,
        ...options,
      });
      return res.data;
    } catch (err) {
      if (err instanceof ApiError && (err.statusCode === 401 || err.statusCode === 403)) {
        return null;
      }
      throw err;
    }
  },

  /**
   * List active device sessions for the authenticated user
   */
  async listSessions(signal) {
    const res = await apiRequest('/auth/sessions', {
      method: 'GET',
      signal,
    });
    return res.data?.sessions || [];
  },

  /**
   * Revoke an individual device session
   */
  async revokeSession(sessionId) {
    const res = await apiRequest(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
    return res.data;
  },

  /**
   * Revoke all other active device sessions except current
   */
  async revokeOtherSessions() {
    const res = await apiRequest('/auth/sessions/revoke-others', {
      method: 'POST',
    });
    return res.data;
  },

  /**
   * Terminate current session (backend + Supabase browser client)
   */
  async logout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } catch {
      // Proceed to clear local client session even if token already expired
    } finally {
      const supabase = await loadSupabaseClient();
      if (supabase) {
        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch {}
      }
      try {
        sessionStorage.removeItem(OAUTH_RETURN_TO_STORAGE_KEY);
      } catch {}
      clearSupabaseEphemeralStorage();
      setAuthToken(null);
      broadcastAuthSync({ type: 'LOGOUT' });
    }
  },

  /**
   * Terminate all device sessions including current
   */
  async logoutAll() {
    try {
      const res = await apiRequest('/auth/logout-all', { method: 'POST', skipAuthRefresh: true });
      return res.data;
    } finally {
      const supabase = await loadSupabaseClient();
      if (supabase) {
        try {
          await supabase.auth.signOut({ scope: 'global' });
        } catch {}
      }
      try {
        sessionStorage.removeItem(OAUTH_RETURN_TO_STORAGE_KEY);
      } catch {}
      clearSupabaseEphemeralStorage();
      setAuthToken(null);
      broadcastAuthSync({ type: 'LOGOUT' });
    }
  },

  /**
   * Issue short-lived portal SSO handoff token & destination URL for verified
   * vendor or approved delivery partner accounts.
   */
  async issuePortalSsoHandoff(targetPortal = 'VENDOR') {
    const res = await apiRequest('/auth/sso-handoff', {
      method: 'POST',
      body: JSON.stringify({ targetPortal }),
    });
    return res.data;
  },

  /**
   * Query backend for live public auth provider readiness (e.g. Google OAuth on Supabase)
   * Fails closed safely so client never hardcodes secrets or navigates blindly.
   */
  async getAuthProviders() {
    try {
      const res = await apiRequest('/auth/providers', {
        method: 'GET',
        skipAuthRefresh: true,
      });
      return res.data || null;
    } catch {
      return null;
    }
  },

  /**
   * Resolve Google OAuth readiness without relying on premature or misleading fallbacks.
   */
  resolveGoogleAuthorizeConfig(providerInfo = null) {
    const backendEnabled = Boolean(
      providerInfo?.google?.enabled && providerInfo?.google?.authorizeUrlBase
    );
    const supabaseUrl = getSupabasePublicUrl() || (import.meta.env.VITE_SUPABASE_URL || null);
    const envEnabled = Boolean(
      import.meta.env.VITE_ENABLE_GOOGLE_AUTH === 'true' &&
      isSupabaseConfigured()
    );

    const baseUrl = providerInfo?.google?.authorizeUrlBase || (envEnabled ? supabaseUrl : null);
    const enabled = backendEnabled || (providerInfo == null && envEnabled);
    return {
      enabled: Boolean(enabled && baseUrl),
      authorizeUrlBase: baseUrl ? String(baseUrl).replace(/\/+$/, '') : null,
      clientConfigured: isSupabaseConfigured(),
      reason: providerInfo?.google?.reason || (!baseUrl ? 'GOOGLE_PROVIDER_NOT_CONFIGURED' : null),
    };
  },

  /**
   * Initiate real Google OAuth login using official @supabase/supabase-js PKCE flow.
   */
  async signInWithGoogle({ returnTo = '/', providerInfo = null } = {}) {
    const info = providerInfo || (await this.getAuthProviders());
    const config = this.resolveGoogleAuthorizeConfig(info);

    if (!config.enabled) {
      const reasonMsg =
        config.reason === 'GOOGLE_PROVIDER_DISABLED_IN_SUPABASE'
          ? 'Google sign-in is not ready yet. Please use your email and password.'
          : config.reason === 'SUPABASE_SETTINGS_UNREACHABLE' || config.reason === 'SUPABASE_SETTINGS_UNAVAILABLE'
          ? 'Google sign-in is not working right now. Please use your email and password.'
          : 'Google sign-in is not ready yet. Please use your email and password.';
      throw new ApiError(reasonMsg, config.reason || 'GOOGLE_DISABLED', 400);
    }

    const safeReturnTo = sanitizeReturnTo(returnTo, '/');
    try {
      sessionStorage.setItem(OAUTH_RETURN_TO_STORAGE_KEY, safeReturnTo);
    } catch {}

    const callbackUrl = `${window.location.origin}/auth/callback?returnTo=${encodeURIComponent(safeReturnTo)}`;
    const supabase = await loadSupabaseClient();

    if (supabase) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: callbackUrl,
          skipBrowserRedirect: true,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (error) {
        throw new ApiError(error.message || 'Unable to start Google Sign-In.', 'OAUTH_ERROR', 400);
      }
      if (data?.url && typeof window !== 'undefined') {
        window.location.assign(data.url);
      }
      return data;
    }

    // Standard authorize redirect only if browser client env vars weren't supplied at build time
    if (config.authorizeUrlBase) {
      window.location.assign(
        `${config.authorizeUrlBase}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(callbackUrl)}`
      );
      return { url: config.authorizeUrlBase };
    }

    throw new ApiError(
      'Google sign-in is not ready yet. Please use your email and password.',
      'SUPABASE_CLIENT_NOT_CONFIGURED',
      500
    );
  },

  async getSecurityOverview() {
    const res = await apiRequest('/auth/security/overview?portal=SHOP', { method: 'GET' });
    return res.data;
  },

  async issueStepUpChallenge({ action, targetId = null, verificationMethod = 'PASSWORD' }) {
    const res = await apiRequest('/auth/step-up/challenge', {
      method: 'POST',
      body: JSON.stringify({ action, targetId, verificationMethod, portal: 'SHOP' }),
    });
    return res.data;
  },

  async verifyStepUpChallenge({ challengeId, password = null, otp = null }) {
    const res = await apiRequest('/auth/step-up/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeId, password, otp, portal: 'SHOP' }),
    });
    return res.data;
  },
};

export default authService;
