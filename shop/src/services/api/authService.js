// =========================================================================
// WYNKIE — Authentication & Session API Service
// Manages real OTP, email/password, password management, Supabase token
// bootstrap, active device sessions, and authorized cross-portal SSO.
// =========================================================================

import { apiRequest, setAuthToken, ApiError } from './apiClient';

export const authService = {
  /**
   * Send OTP code to phone number or email address
   */
  async sendOtp(identifier, type = null, purpose = 'LOGIN') {
    const res = await apiRequest('/auth/otp/send', {
      method: 'POST',
      body: JSON.stringify({ identifier, type, purpose }),
    });
    return res.data;
  },

  /**
   * Verify OTP and establish authenticated session
   */
  async verifyOtp({ identifier, type = null, otp, purpose = 'LOGIN', displayName = null }) {
    const res = await apiRequest('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ identifier, type, otp, purpose, displayName }),
    });
    if (res.data?.token) {
      setAuthToken(res.data.token);
    }
    return res.data;
  },

  /**
   * Sign in with email and password via Supabase Auth backend verification
   */
  async loginWithPassword({ email, password, deviceType = 'WEB', deviceLabel = null }) {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, deviceType, deviceLabel }),
    });
    if (res.data?.token) {
      setAuthToken(res.data.token);
    }
    return res.data;
  },

  /**
   * Register account with email and password via Supabase Auth backend
   */
  async signupWithPassword({ email, password, displayName = null, phoneNumber = null, deviceType = 'WEB' }) {
    const res = await apiRequest('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName, phoneNumber, deviceType }),
    });
    if (res.data?.token) {
      setAuthToken(res.data.token);
    }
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

  /**
   * Request password reset code
   */
  async requestPasswordReset(email) {
    const res = await apiRequest('/auth/password/reset-request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    return res.data;
  },

  /**
   * Confirm password reset
   */
  async confirmPasswordReset(email, otp, newPassword) {
    const res = await apiRequest('/auth/password/reset-confirm', {
      method: 'POST',
      body: JSON.stringify({ email, otp, newPassword }),
    });
    return res.data;
  },

  /**
   * Exchange Supabase access token for backend application session
   */
  async bootstrapSession(supabaseToken) {
    setAuthToken(supabaseToken);
    try {
      const res = await apiRequest('/auth/session/bootstrap', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${supabaseToken}`,
        },
      });
      return res.data;
    } catch (err) {
      setAuthToken(null);
      throw err;
    }
  },

  /**
   * Fetch current authenticated user profile
   */
  async getMe(signal) {
    try {
      const res = await apiRequest('/auth/me', {
        method: 'GET',
        signal,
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
   * Terminate current session
   */
  async logout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } finally {
      setAuthToken(null);
    }
  },

  /**
   * Terminate all device sessions including current
   */
  async logoutAll() {
    try {
      const res = await apiRequest('/auth/logout-all', { method: 'POST' });
      return res.data;
    } finally {
      setAuthToken(null);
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
      const res = await apiRequest('/auth/providers', { method: 'GET' });
      return res.data || null;
    } catch {
      return null;
    }
  },

  /**
   * Resolve Google OAuth authorize URL only when provider is genuinely enabled.
   */
  resolveGoogleAuthorizeConfig(providerInfo = null) {
    const backendEnabled = Boolean(
      providerInfo?.google?.enabled && providerInfo?.google?.authorizeUrlBase
    );
    const envEnabled = Boolean(
      import.meta.env.VITE_ENABLE_GOOGLE_AUTH === 'true' &&
      import.meta.env.VITE_SUPABASE_URL
    );

    const baseUrl = providerInfo?.google?.authorizeUrlBase || (envEnabled ? import.meta.env.VITE_SUPABASE_URL : null);
    const enabled = backendEnabled || (providerInfo == null && envEnabled);
    return {
      enabled: Boolean(enabled && baseUrl),
      authorizeUrlBase: baseUrl ? String(baseUrl).replace(/\/+$/, '') : null,
      reason: providerInfo?.google?.reason || (!baseUrl ? 'SUPABASE_URL_NOT_CONFIGURED' : null),
    };
  },
};

export default authService;
