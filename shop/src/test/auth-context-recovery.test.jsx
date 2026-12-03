// =========================================================================
// WYNKIE SHOP — AuthContext Session Recovery & Resilience Tests
// Verifies:
// 1. Successful refreshSession restores user with zero redundant getMe calls
// 2. HTTP 401 / 403 refresh rejection logs user out cleanly without getMe fallback
// 3. Network TypeError never triggers unauthenticated getMe and preserves existing user state
// 4. HTTP 500 never triggers unauthenticated getMe and preserves existing user state
// 5. Legacy authService without refreshSession falls back to getMe cleanly
// 6. Repeated initialization (React StrictMode / concurrent mounts) prevents duplicate requests
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

class MockApiError extends Error {
  constructor(message, code = 'API_ERROR', statusCode = 500) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const { mockAuthService } = vi.hoisted(() => ({
  mockAuthService: {
    getMe: vi.fn(),
    refreshSession: vi.fn(),
    bootstrapSession: vi.fn(),
    loginWithPassword: vi.fn(),
    signupWithPassword: vi.fn(),
    signInWithGoogle: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
  },
}));

vi.mock('../services/api/authService', () => ({
  authService: mockAuthService,
  default: mockAuthService,
}));

import { AuthProvider, useAuth } from '../context/AuthContext';
import { setAuthToken, getAuthToken } from '../services/api/apiClient';
import { clearViewerQueryCache } from '../lib/queryClient';

function AuthStateProbe() {
  const { user, isAuthenticated, isLoading } = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(isLoading)}</span>
      <span data-testid="authenticated">{String(isAuthenticated)}</span>
      <span data-testid="user-id">{user?.id || 'none'}</span>
    </div>
  );
}

describe('AuthContext session recovery lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearViewerQueryCache();
    setAuthToken(null);
    mockAuthService.refreshSession = vi.fn();
  });

  it('1. restores session via refreshSession without calling getMe', async () => {
    mockAuthService.refreshSession.mockResolvedValueOnce({
      token: 'header.payload.sig',
      user: { id: 'user-1', displayName: 'Riya' },
    });

    render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('authenticated')).toHaveTextContent('true');
    expect(screen.getByTestId('user-id')).toHaveTextContent('user-1');
    expect(mockAuthService.refreshSession).toHaveBeenCalledTimes(1);
    expect(mockAuthService.getMe).not.toHaveBeenCalled();
  });

  it('2. clears session on HTTP 401 refresh rejection without fallback getMe', async () => {
    setAuthToken('stale.jwt.tok');
    mockAuthService.getMe.mockResolvedValueOnce(null);
    mockAuthService.refreshSession.mockRejectedValueOnce(
      new MockApiError('Session expired', 'SESSION_EXPIRED', 401)
    );

    render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    expect(screen.getByTestId('user-id')).toHaveTextContent('none');
    expect(getAuthToken()).toBeNull();
    expect(mockAuthService.refreshSession).toHaveBeenCalledTimes(1);
    // getMe was called only once because an initial in-memory token existed; never as a fallback after 401
    expect(mockAuthService.getMe).toHaveBeenCalledTimes(1);
  });

  it('3a. never falls back to unauthenticated getMe on cold network TypeError', async () => {
    mockAuthService.refreshSession.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    expect(screen.getByTestId('user-id')).toHaveTextContent('none');
    expect(mockAuthService.refreshSession).toHaveBeenCalledTimes(1);
    expect(mockAuthService.getMe).not.toHaveBeenCalled();
  });

  it('3b. preserves active in-memory token state on transient network TypeError during /auth/me check', async () => {
    setAuthToken('valid.jwt.token');
    mockAuthService.getMe.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(getAuthToken()).toBe('valid.jwt.token');
    expect(mockAuthService.refreshSession).not.toHaveBeenCalled();
    expect(mockAuthService.getMe).toHaveBeenCalledTimes(1);
  });

  it('4. never falls back to unauthenticated getMe on HTTP 500 error', async () => {
    mockAuthService.refreshSession.mockRejectedValueOnce(
      new MockApiError('Internal server error', 'INTERNAL_ERROR', 500)
    );

    render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    expect(mockAuthService.refreshSession).toHaveBeenCalledTimes(1);
    expect(mockAuthService.getMe).not.toHaveBeenCalled();
  });

  it('5. allows legacy getMe fallback ONLY when authService.refreshSession is not a function', async () => {
    mockAuthService.refreshSession = undefined;
    mockAuthService.getMe.mockResolvedValueOnce({ id: 'legacy-user', displayName: 'Legacy' });

    render(
      <AuthProvider>
        <AuthStateProbe />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('authenticated')).toHaveTextContent('true');
    expect(screen.getByTestId('user-id')).toHaveTextContent('legacy-user');
    expect(mockAuthService.getMe).toHaveBeenCalledWith(undefined, { skipAuthRefresh: true });
    expect(mockAuthService.getMe).toHaveBeenCalledTimes(1);
  });

  it('6. deduplicates repeated initialization across React StrictMode and concurrent mounts', async () => {
    let resolveRefresh;
    mockAuthService.refreshSession.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        })
    );

    render(
      <React.StrictMode>
        <AuthProvider>
          <AuthStateProbe />
        </AuthProvider>
      </React.StrictMode>
    );

    expect(mockAuthService.refreshSession).toHaveBeenCalledTimes(1);
    resolveRefresh({
      token: 'strict.jwt.tok',
      user: { id: 'strict-user', displayName: 'StrictMode' },
    });

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    expect(screen.getByTestId('user-id')).toHaveTextContent('strict-user');
    expect(mockAuthService.refreshSession).toHaveBeenCalledTimes(1);
    expect(mockAuthService.getMe).not.toHaveBeenCalled();
  });
});
