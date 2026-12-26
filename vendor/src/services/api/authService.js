import {
  apiRequest,
  restoreAccessToken,
  setAccessToken,
  clearAccessToken,
  setVendorScopeHeaders,
} from './apiClient';
import { getSupabaseClient, isSupabaseConfigured } from '../../lib/supabaseClient';
import { savePendingOAuthIntent } from '../../lib/vendorRegistrationDraft';

const DEFAULT_VENDOR_CALLBACK_URL = 'https://vendor.wynkie.in/auth/callback';
const ALLOWED_VENDOR_ORIGINS = new Set([
  'https://vendor.wynkie.in',
  'https://staging.vendor.wynkie.in',
]);

export function resolveVendorOAuthRedirectTo() {
  if (typeof window === 'undefined' || !window.location?.origin) {
    return DEFAULT_VENDOR_CALLBACK_URL;
  }
  const origin = String(window.location.origin).trim().replace(/\/+$/, '');
  const lower = origin.toLowerCase();
  if (ALLOWED_VENDOR_ORIGINS.has(lower)) {
    return `${origin}/auth/callback`;
  }
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(lower)) {
    return `${origin}/auth/callback`;
  }
  return DEFAULT_VENDOR_CALLBACK_URL;
}

export const authService = {
  async loginWithPassword({ email, password }) {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      body: { email, password, portal: 'VENDOR', deviceType: 'WEB' },
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    const data = res?.data || res;
    if (data?.token) {
      setAccessToken(data.token);
    }
    return data;
  },

  async signupWithPassword({ email, password, displayName, phoneNumber }) {
    const res = await apiRequest('/auth/signup', {
      method: 'POST',
      body: { email, password, displayName, phoneNumber, portal: 'VENDOR', deviceType: 'WEB' },
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    const data = res?.data || res;
    if (data?.token) {
      setAccessToken(data.token);
    }
    return data;
  },

  async sendOtp({ identifier, type = 'EMAIL', purpose = 'LOGIN', existingAccountOnly = false }) {
    const res = await apiRequest('/auth/otp/send', {
      method: 'POST',
      body: { identifier, type, purpose, existingAccountOnly: Boolean(existingAccountOnly) },
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async verifyOtp({ identifier, type = 'EMAIL', otp, purpose = 'LOGIN', displayName, existingAccountOnly = false }) {
    const res = await apiRequest('/auth/otp/verify', {
      method: 'POST',
      body: { identifier, type, otp, purpose, displayName, existingAccountOnly: Boolean(existingAccountOnly) },
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    const data = res?.data || res;
    if (data?.token) {
      setAccessToken(data.token);
    }
    return data;
  },

  async bootstrapSession(accessToken, { deviceType = 'WEB', refreshToken = null } = {}) {
    if (accessToken) {
      setAccessToken(accessToken);
    }
    const res = await apiRequest('/auth/session/bootstrap', {
      method: 'POST',
      body: { deviceType, portal: 'VENDOR', ...(refreshToken ? { refreshToken } : {}) },
      tokenOverride: accessToken || undefined,
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async refreshSession() {
    return restoreAccessToken();
  },

  async getMe({ signal } = {}) {
    const res = await apiRequest('/auth/me', {
      method: 'GET',
      signal,
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async exchangeSsoToken(token, targetPortal = 'VENDOR') {
    const res = await apiRequest('/auth/sso-exchange', {
      method: 'POST',
      body: { token, targetPortal, deviceType: 'WEB' },
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    const data = res?.data || res;
    if (data?.token) {
      setAccessToken(data.token);
    }
    return data;
  },

  async signInWithGoogle({ returnTo = '/', flow = 'SIGNIN' } = {}) {
    if (!isSupabaseConfigured()) {
      throw new Error('Google Sign-In is not configured in this environment. Use Email & Password.');
    }
    const supabase = await getSupabaseClient();
    savePendingOAuthIntent({ returnTo, flow });
    const redirectTo = resolveVendorOAuthRedirectTo();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: true,
        queryParams: {
          access_type: 'offline',
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      throw error;
    }
    if (data?.url && typeof window !== 'undefined' && window.location?.assign) {
      window.location.assign(data.url);
    }
    return data;
  },

  async exchangeOAuthCode(code) {
    const supabase = await getSupabaseClient();
    if (!supabase) {
      throw new Error('Supabase client is not configured');
    }
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      throw error;
    }
    const accessToken = data?.session?.access_token;
    const refreshToken = data?.session?.refresh_token || null;
    if (!accessToken) {
      throw new Error('No access token received from OAuth callback');
    }
    setAccessToken(accessToken);
    return this.bootstrapSession(accessToken, { refreshToken });
  },

  async verifyEmailConfirmationToken({ tokenHash, type = 'signup' }) {
    const supabase = await getSupabaseClient();
    if (!supabase) {
      throw new Error('Supabase client is not configured');
    }
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) {
      throw error;
    }
    const accessToken = data?.session?.access_token;
    const refreshToken = data?.session?.refresh_token || null;
    if (!accessToken) {
      throw new Error('Email verified. Please sign in to continue.');
    }
    setAccessToken(accessToken);
    return this.bootstrapSession(accessToken, { refreshToken });
  },

  async logout() {
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        body: {},
        skipAuthRefresh: true,
        omitVendorScope: true,
      });
    } finally {
      clearAccessToken();
      setVendorScopeHeaders({ vendorId: null, branchId: null });
    }
  },

  async requestPasswordReset({ email }) {
    const res = await apiRequest('/auth/password/reset-request', {
      method: 'POST',
      body: { email, portal: 'VENDOR' },
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async confirmPasswordReset({ email, otp = null, token = null, newPassword }) {
    const res = await apiRequest('/auth/password/reset-confirm', {
      method: 'POST',
      body: { email, otp, token, newPassword, portal: 'VENDOR' },
      skipAuthRefresh: true,
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async listSessions() {
    const res = await apiRequest('/auth/sessions', { method: 'GET', omitVendorScope: true });
    return res?.data?.sessions || res?.sessions || [];
  },

  async revokeSession(sessionId) {
    const res = await apiRequest(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async revokeOtherSessions() {
    const res = await apiRequest('/auth/sessions/revoke-others', {
      method: 'POST',
      body: {},
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async logoutAll() {
    const res = await apiRequest('/auth/logout-all', {
      method: 'POST',
      body: {},
      omitVendorScope: true,
    });
    clearAccessToken();
    return res?.data || res;
  },

  async getSecurityOverview() {
    const res = await apiRequest('/auth/security/overview?portal=VENDOR', {
      method: 'GET',
      omitVendorScope: true,
    });
    return res?.data || res;
  },

  async setupInitialPassword({ newPassword, confirmPassword }) {
    const res = await apiRequest('/auth/password/setup', {
      method: 'POST',
      body: { newPassword, confirmPassword },
      omitVendorScope: true,
    });
    return res?.data || res;
  },
};
