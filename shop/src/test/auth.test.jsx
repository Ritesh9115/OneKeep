import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthModal } from '../features/auth/AuthModal';
import { LoginPage } from '../features/auth/LoginPage';
import { SignupPage } from '../features/auth/SignupPage';
import { AuthCallbackPage, formatCallbackErrorMessage } from '../features/auth/AuthCallbackPage';
import { AuthContext, AuthProvider } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { authService, sanitizeReturnTo } from '../services/api/authService';
import {
  apiRequest,
  setAuthToken,
  getAuthToken,
  setSessionRefreshHandler,
} from '../services/api/apiClient';
import {
  createPkceEphemeralStorage,
  clearSupabaseEphemeralStorage,
  getSupabaseClient,
  _resetSupabaseClientForTests,
} from '../lib/supabaseClient';

describe('WYNKIE — Authentication UI, Security & 7-Day Persistence', () => {
  const mockClose = vi.fn();
  const mockLoginToken = vi.fn().mockResolvedValue({ id: 'user-1', displayName: 'Customer One' });
  const mockLoginPwd = vi.fn().mockResolvedValue({ user: { id: 'user-1', displayName: 'Customer One' } });
  const mockSignupPwd = vi.fn().mockResolvedValue({
    requiresEmailVerification: true,
    email: 'customer@example.com',
    message: 'Verification email sent.',
  });
  const mockGoogleSignIn = vi.fn().mockResolvedValue({});

  const baseAuthValue = {
    user: null,
    isAuthenticated: false,
    isLoading: false,
    isAuthModalOpen: false,
    login: mockLoginToken,
    loginWithPassword: mockLoginPwd,
    signupWithPassword: mockSignupPwd,
    signInWithGoogle: mockGoogleSignIn,
    refreshSession: vi.fn(),
    refreshUser: vi.fn(),
    logout: vi.fn(),
    openAuthModal: vi.fn(),
    closeAuthModal: mockClose,
  };

  const renderWithAuth = (ui, { isAuthModalOpen = false, initialEntries = ['/'] } = {}) => {
    return render(
      <ThemeProvider>
        <AuthContext.Provider value={{ ...baseAuthValue, isAuthModalOpen }}>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </AuthContext.Provider>
      </ThemeProvider>
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    setAuthToken(null);
    setSessionRefreshHandler(null);
    localStorage.clear();
    sessionStorage.clear();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        success: true,
        data: {
          google: { enabled: false, authorizeUrlBase: null, reason: 'GOOGLE_PROVIDER_DISABLED_IN_SUPABASE' },
          emailPassword: { enabled: true },
          phoneOtp: { enabled: false, reason: 'SMS_PROVIDER_NOT_CONFIGURED' },
        },
      }),
    });
  });

  it('LoginPage removes Phone OTP completely and renders only Google and Email+Password', async () => {
    renderWithAuth(<LoginPage />, { initialEntries: ['/login'] });

    expect(screen.getByRole('button', { name: /Continue with Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue with Email/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter your password')).toBeInTheDocument();
    expect(screen.getByText(/Forgot password\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Create Account/i)).toBeInTheDocument();

    // Phone OTP and broken email OTP toggles must be absent
    expect(screen.queryByText(/Phone OTP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mobile OTP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Send OTP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/1-time Email Code/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('98765 43210')).not.toBeInTheDocument();
    expect(screen.queryByText(/being enabled/i)).not.toBeInTheDocument();
  });

  it('SignupPage removes Phone OTP completely and supports Email+Password & Google signup', () => {
    renderWithAuth(<SignupPage />, { initialEntries: ['/signup'] });

    expect(screen.getByRole('button', { name: /Continue with Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create Account/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('e.g. Rahul Sharma')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Min 8 characters')).toBeInTheDocument();

    expect(screen.queryByText(/Mobile OTP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Phone OTP/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('98765 43210')).not.toBeInTheDocument();
  });

  it('AuthModal renders Google and Email+Password without Phone OTP controls', () => {
    renderWithAuth(<AuthModal />, { isAuthModalOpen: true });

    expect(screen.getByText('Welcome to WYNKIE')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue with Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Continue with Email/i })).toBeInTheDocument();
    expect(screen.queryByText(/Phone OTP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Send OTP/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('98765 43210')).not.toBeInTheDocument();
  });

  it('does not render AuthModal when isAuthModalOpen is false', () => {
    renderWithAuth(<AuthModal />, { isAuthModalOpen: false });
    expect(screen.queryByText('Welcome to WYNKIE')).not.toBeInTheDocument();
  });

  it('sanitizes returnTo paths and rejects open redirects or auth redirect loops', () => {
    expect(sanitizeReturnTo('/cart?coupon=SAVE10#summary')).toBe('/cart?coupon=SAVE10#summary');
    expect(sanitizeReturnTo('//evil.example.com/phish')).toBe('/');
    expect(sanitizeReturnTo('https://evil.example.com')).toBe('/');
    expect(sanitizeReturnTo('/\\evil.example.com')).toBe('/');
    expect(sanitizeReturnTo('/login')).toBe('/');
    expect(sanitizeReturnTo('/auth/callback?code=abc')).toBe('/');
  });

  it('never stores custom long-lived bearer credentials in localStorage and refreshes cleanly on 401', async () => {
    localStorage.setItem('wynkie_auth_token', 'stale.legacy.jwt');
    setAuthToken('header.expired.sig');

    expect(getAuthToken()).toBe('header.expired.sig');
    expect(localStorage.getItem('wynkie_auth_token')).toBeNull();

    setSessionRefreshHandler(async () => 'header.refreshed.sig');

    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ error: { code: 'TOKEN_EXPIRED', message: 'Token has expired' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ success: true, data: { id: 'user-1' } }),
      });

    globalThis.fetch = mockFetch;

    const result = await apiRequest('/auth/me');
    expect(result.data).toEqual({ id: 'user-1' });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(getAuthToken()).toBe('header.refreshed.sig');
    expect(localStorage.getItem('wynkie_auth_token')).toBeNull();
  });

  it('AuthCallbackPage processes token callback and navigates to sanitized returnTo', async () => {
    render(
      <ThemeProvider>
        <AuthContext.Provider value={baseAuthValue}>
          <MemoryRouter initialEntries={['/auth/callback?token=h.p.s&returnTo=%2Forders']}>
            <Routes>
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
              <Route path="/orders" element={<div>Orders Protected View</div>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(mockLoginToken).toHaveBeenCalledWith('h.p.s', null);
      expect(screen.getByText('Orders Protected View')).toBeInTheDocument();
    });
  });

  it('gates Google OAuth strictly by backend provider readiness', () => {
    const disabled = authService.resolveGoogleAuthorizeConfig({
      google: { enabled: false, authorizeUrlBase: null, reason: 'GOOGLE_PROVIDER_DISABLED_IN_SUPABASE' },
    });
    expect(disabled.enabled).toBe(false);
    expect(disabled.authorizeUrlBase).toBeNull();

    const enabled = authService.resolveGoogleAuthorizeConfig({
      google: { enabled: true, authorizeUrlBase: 'https://demo.supabase.co/', reason: null },
    });
    expect(enabled.enabled).toBe(true);
    expect(enabled.authorizeUrlBase).toBe('https://demo.supabase.co');
  });

  it('keeps Supabase session tokens out of localStorage/sessionStorage while storing only PKCE code-verifier in sessionStorage', () => {
    clearSupabaseEphemeralStorage();
    localStorage.setItem('sb-demo-auth-token', '{"access_token":"stale"}');

    const storage = createPkceEphemeralStorage();
    storage.setItem('sb-demo-auth-token', JSON.stringify({ access_token: 'jwt', refresh_token: 'rt' }));
    storage.setItem('sb-demo-auth-token-code-verifier', 'pkce-verifier-123');

    // Session token resides in memory only, never persisted to localStorage or sessionStorage
    expect(storage.getItem('sb-demo-auth-token')).toContain('jwt');
    expect(localStorage.getItem('sb-demo-auth-token')).toBe('{"access_token":"stale"}');
    expect(sessionStorage.getItem('sb-demo-auth-token')).toBeNull();
    expect(sessionStorage.getItem('sb-demo-auth-token-code-verifier')).toBe('pkce-verifier-123');

    clearSupabaseEphemeralStorage();
    expect(storage.getItem('sb-demo-auth-token')).toBeNull();
    expect(localStorage.getItem('sb-demo-auth-token')).toBeNull();
    expect(sessionStorage.getItem('sb-demo-auth-token-code-verifier')).toBeNull();
  });

  it('uses backend /auth/refresh as single authoritative refresh endpoint without calling browser Supabase refresh', async () => {
    setAuthToken(null);
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        success: true,
        data: {
          token: 'head.rotated.sig',
          user: { id: 'u-1', displayName: 'Buyer' },
        },
      }),
    });
    globalThis.fetch = mockFetch;

    const refreshed = await authService.refreshSession();
    expect(refreshed.token).toBe('head.rotated.sig');
    expect(getAuthToken()).toBe('head.rotated.sig');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String(mockFetch.mock.calls[0][0])).toContain('/auth/refresh');
  });
});

describe('WYNKIE — Google OAuth PKCE Storage & Callback Exchange', () => {
  const TEST_SUPABASE_URL = 'https://urzdpqitwtliccgjrufh.supabase.co';
  const TEST_VERIFIER_KEY = 'sb-urzdpqitwtliccgjrufh-auth-token-code-verifier';

  beforeEach(() => {
    vi.clearAllMocks();
    _resetSupabaseClientForTests();
    clearSupabaseEphemeralStorage();
    setAuthToken(null);
    setSessionRefreshHandler(null);
    localStorage.clear();
    sessionStorage.clear();
    vi.stubEnv('VITE_SUPABASE_URL', TEST_SUPABASE_URL);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon.sig');
  });

  afterEach(() => {
    _resetSupabaseClientForTests();
    clearSupabaseEphemeralStorage();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('persists real Supabase PKCE code verifier across simulated full-page redirect, AuthContext init, single-flight callback exchange, and backend bootstrap cleanup', async () => {
    const supabaseBefore = getSupabaseClient();
    expect(supabaseBefore).not.toBeNull();

    // 1 & 2. Initiate OAuth (generates real @supabase/supabase-js PKCE verifier & code challenge)
    const { data: oauthData, error: oauthErr } = await supabaseBefore.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback?returnTo=%2Forders`,
        skipBrowserRedirect: true,
      },
    });
    expect(oauthErr).toBeNull();
    expect(oauthData?.url).toContain('code_challenge=');
    expect(oauthData?.url).toContain('code_challenge_method=s256');

    const persistedVerifier = sessionStorage.getItem(TEST_VERIFIER_KEY);
    expect(persistedVerifier).toBeTruthy();

    // 3 & 4. Simulate full-page browser redirect returning from Google + module reload
    _resetSupabaseClientForTests();
    expect(sessionStorage.getItem(TEST_VERIFIER_KEY)).toBe(persistedVerifier);

    // 5. Application startup / AuthContext initialization runs unauthenticated /auth/me + /auth/refresh (401)
    let tokenExchangeCount = 0;
    let bootstrapCount = 0;
    let seenCodeVerifier = null;
    let verifierClearedBeforeBootstrap = null;

    globalThis.fetch = vi.fn(async (url, init = {}) => {
      const target = String(url);
      if (target.includes('/auth/v1/token?grant_type=pkce')) {
        tokenExchangeCount += 1;
        const body = JSON.parse(init.body || '{}');
        seenCodeVerifier = body.code_verifier;
        expect(body.auth_code).toBe('google-pkce-code-123');
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            access_token: 'sb.access.jwt',
            refresh_token: 'sb.refresh.tok',
            token_type: 'bearer',
            expires_in: 3600,
            user: {
              id: 'supa-user-1',
              email: 'buyer@wynkie.in',
              app_metadata: { provider: 'google' },
            },
          }),
        };
      }

      if (target.includes('/api/v1/auth/session/bootstrap') || target.endsWith('/auth/session/bootstrap')) {
        bootstrapCount += 1;
        // Supabase removes its verifier during exchange, while ephemeral session remains until bootstrap clears all state
        verifierClearedBeforeBootstrap = sessionStorage.getItem(TEST_VERIFIER_KEY);
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            success: true,
            data: {
              user: { id: 'usr-1', email: 'buyer@wynkie.in', displayName: 'Buyer One' },
            },
          }),
        };
      }

      if (target.includes('/auth/me')) {
        const authHeader = new Headers(init.headers || {}).get('authorization');
        if (authHeader === 'Bearer sb.access.jwt') {
          return {
            ok: true,
            status: 200,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
              success: true,
              data: { id: 'usr-1', email: 'buyer@wynkie.in', displayName: 'Buyer One' },
            }),
          };
        }
        return {
          ok: false,
          status: 401,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ success: false, error: { code: 'AUTH_REQUIRED' } }),
        };
      }

      if (target.includes('/auth/refresh')) {
        return {
          ok: false,
          status: 401,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ success: false, error: { code: 'AUTH_REQUIRED' } }),
        };
      }

      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ success: true, data: {} }),
      };
    });

    // 6, 7 & 9. Render inside React.StrictMode + AuthProvider to verify no double exchange and clean bootstrap
    render(
      <React.StrictMode>
        <ThemeProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={['/auth/callback?code=google-pkce-code-123&returnTo=%2Forders']}>
              <Routes>
                <Route path="/auth/callback" element={<AuthCallbackPage />} />
                <Route path="/orders" element={<div>Authenticated Orders View</div>} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </ThemeProvider>
      </React.StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByText('Authenticated Orders View')).toBeInTheDocument();
    });

    expect(tokenExchangeCount).toBe(1);
    expect(bootstrapCount).toBe(1);
    expect(seenCodeVerifier).toBe(JSON.parse(persistedVerifier));
    expect(verifierClearedBeforeBootstrap).toBeNull();
    expect(sessionStorage.getItem(TEST_VERIFIER_KEY)).toBeNull();
    expect(getAuthToken()).toBe('sb.access.jwt');
  });

  it('deduplicates concurrent callback mounts with the same authorization code into one exchange request', async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback?returnTo=%2F`,
        skipBrowserRedirect: true,
      },
    });
    _resetSupabaseClientForTests();

    let exchangeCalls = 0;
    let resolveExchange;
    const deferredExchange = new Promise((resolve) => {
      resolveExchange = resolve;
    });

    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url);
      if (target.includes('/auth/v1/token?grant_type=pkce')) {
        exchangeCalls += 1;
        return deferredExchange;
      }
      if (target.includes('/auth/session/bootstrap')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ success: true, data: { user: { id: 'usr-2' } } }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ success: true, data: {} }),
      };
    });

    const mockLogin = vi.fn().mockResolvedValue({ id: 'usr-2' });
    const testAuthValue = {
      user: null,
      isAuthenticated: false,
      isLoading: false,
      isAuthModalOpen: false,
      login: mockLogin,
      loginWithPassword: vi.fn(),
      signupWithPassword: vi.fn(),
      signInWithGoogle: vi.fn(),
      refreshSession: vi.fn(),
      refreshUser: vi.fn(),
      logout: vi.fn(),
      openAuthModal: vi.fn(),
      closeAuthModal: vi.fn(),
    };
    const renderCallback = () =>
      render(
        <ThemeProvider>
          <AuthContext.Provider value={testAuthValue}>
            <MemoryRouter initialEntries={['/auth/callback?code=shared-concurrent-code']}>
              <Routes>
                <Route path="/auth/callback" element={<AuthCallbackPage />} />
                <Route path="/" element={<div>Shop Home</div>} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ThemeProvider>
      );

    renderCallback();
    renderCallback();

    await waitFor(() => {
      expect(exchangeCalls).toBe(1);
    });

    resolveExchange({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        access_token: 'sb.shared.jwt',
        refresh_token: 'sb.shared.rt',
        token_type: 'bearer',
        expires_in: 3600,
        user: { id: 'supa-user-2', email: 'concurrent@wynkie.in' },
      }),
    });

    await waitFor(() => {
      expect(screen.getAllByText('Shop Home').length).toBeGreaterThanOrEqual(1);
    });
    expect(exchangeCalls).toBe(1);
  });

  it('renders an actionable error and never creates a guest session when PKCE verifier is missing or exchange fails', async () => {
    setAuthToken(null);
    sessionStorage.clear();
    _resetSupabaseClientForTests();
    const mockLogin = vi.fn();

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ error: 'invalid_grant', error_description: 'Code expired' }),
    });

    render(
      <ThemeProvider>
        <AuthContext.Provider
          value={{
            user: null,
            isAuthenticated: false,
            isLoading: false,
            isAuthModalOpen: false,
            login: mockLogin,
            refreshSession: vi.fn(),
            refreshUser: vi.fn(),
            logout: vi.fn(),
            openAuthModal: vi.fn(),
            closeAuthModal: vi.fn(),
          }}
        >
          <MemoryRouter initialEntries={['/auth/callback?code=missing-verifier-code']}>
            <Routes>
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/sign-in verification state could not be found/i)).toBeInTheDocument();
    });
    expect(mockLogin).not.toHaveBeenCalled();
    expect(getAuthToken()).toBeNull();
    expect(sessionStorage.getItem(TEST_VERIFIER_KEY)).toBeNull();
  });

  it('clears temporary PKCE/session state and avoids guest fallback on consent denial', async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        skipBrowserRedirect: true,
      },
    });
    expect(sessionStorage.getItem(TEST_VERIFIER_KEY)).toBeTruthy();

    render(
      <ThemeProvider>
        <AuthContext.Provider
          value={{
            user: null,
            isAuthenticated: false,
            isLoading: false,
            isAuthModalOpen: false,
            login: vi.fn(),
            refreshSession: vi.fn(),
            refreshUser: vi.fn(),
            logout: vi.fn(),
            openAuthModal: vi.fn(),
            closeAuthModal: vi.fn(),
          }}
        >
          <MemoryRouter initialEntries={['/auth/callback?error=access_denied&error_description=User+denied']}>
            <Routes>
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Please return to Sign In|Please try again|denied/i)).toBeInTheDocument();
    });
    expect(sessionStorage.getItem(TEST_VERIFIER_KEY)).toBeNull();
    expect(getAuthToken()).toBeNull();
  });

  it('clears in-memory tokens and temporary Supabase session if backend bootstrap fails after PKCE exchange', async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        skipBrowserRedirect: true,
      },
    });
    _resetSupabaseClientForTests();

    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url);
      if (target.includes('/auth/v1/token?grant_type=pkce')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            access_token: 'sb.temp.jwt',
            refresh_token: 'sb.temp.rt',
            token_type: 'bearer',
            expires_in: 3600,
            user: { id: 'supa-user-3', email: 'failboot@wynkie.in' },
          }),
        };
      }
      if (target.includes('/auth/session/bootstrap')) {
        return {
          ok: false,
          status: 500,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({ success: false, error: { code: 'BOOTSTRAP_FAILED', message: 'Backend session creation failed.' } }),
        };
      }
      return {
        ok: false,
        status: 401,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ success: false, error: { code: 'AUTH_REQUIRED' } }),
      };
    });

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/auth/callback?code=boot-fail-code']}>
            <Routes>
              <Route path="/auth/callback" element={<AuthCallbackPage />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Backend session creation failed\./i)).toBeInTheDocument();
    });
    expect(getAuthToken()).toBeNull();
    expect(sessionStorage.getItem(TEST_VERIFIER_KEY)).toBeNull();
  });

  it('keeps PKCE verifier intact in sessionStorage during startup legacy-token scrubbing', async () => {
    sessionStorage.setItem(TEST_VERIFIER_KEY, 'active-pkce-verifier-value');
    localStorage.setItem('sb-urzdpqitwtliccgjrufh-auth-token', '{"access_token":"legacy"}');
    localStorage.setItem('wynkie_auth_token', 'legacy.token.val');

    setAuthToken(null);
    expect(localStorage.getItem('wynkie_auth_token')).toBeNull();
    expect(localStorage.getItem('sb-urzdpqitwtliccgjrufh-auth-token')).toBeNull();
    expect(sessionStorage.getItem(TEST_VERIFIER_KEY)).toBe('active-pkce-verifier-value');
  });

  describe('formatCallbackErrorMessage', () => {
    it('distinguishes email conflict from other unique constraint / identifier conflicts', () => {
      // Email-specific conflict
      expect(
        formatCallbackErrorMessage({ message: 'A record with this identifier already exists on field(s): email' })
      ).toBe('An account with this email address already exists. Please sign in using your existing account credentials.');

      expect(
        formatCallbackErrorMessage({ message: 'An account with this email already exists' })
      ).toBe('An account with this email address already exists. Please sign in using your existing account credentials.');

      // Phone-specific conflict
      expect(
        formatCallbackErrorMessage({ message: 'A record with this identifier already exists on field(s): phone_number' })
      ).toBe('An account with this phone number already exists. Please sign in using your existing account credentials.');

      // Other conflicts (e.g. session id, duplicate pkey) do NOT misreport as email conflict
      expect(
        formatCallbackErrorMessage({ message: 'duplicate key value violates unique constraint auth_sessions_pkey' })
      ).toBe('An account conflict occurred while signing in. Please sign in using your existing account credentials.');

      expect(
        formatCallbackErrorMessage({ message: 'A record with this identifier already exists on field(s): supabase_session_id' })
      ).toBe('An account conflict occurred while signing in. Please sign in using your existing account credentials.');
    });
  });
});
