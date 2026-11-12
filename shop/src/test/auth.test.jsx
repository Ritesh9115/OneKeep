import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { AuthModal } from '../features/auth/AuthModal';
import { LoginPage } from '../features/auth/LoginPage';
import { SignupPage } from '../features/auth/SignupPage';
import { AuthCallbackPage } from '../features/auth/AuthCallbackPage';
import { AuthContext } from '../context/AuthContext';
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
