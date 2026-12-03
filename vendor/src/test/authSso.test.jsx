import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { authService } from '../services/api/authService';
import { getAccessToken } from '../services/api/apiClient';

function AuthProbe() {
  const { user, isAuthenticated, isBootstrapping, authError, ssoTargetVendorId } = useAuth();
  if (isBootstrapping) return <div>bootstrapping</div>;
  if (authError) return <div role="alert">{authError}</div>;
  return (
    <div>
      <span data-testid="auth-state">{isAuthenticated ? 'AUTHENTICATED' : 'ANON'}</span>
      <span data-testid="user-email">{user?.email || ''}</span>
      <span data-testid="sso-vendor">{ssoTargetVendorId || ''}</span>
    </div>
  );
}

describe('Vendor AuthContext & SSO Handoff', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('strips #sso_token fragment immediately and exchanges token once under React StrictMode', async () => {
    window.history.replaceState(null, '', '/#sso_token=one-time-sso-jwt');

    const exchangeSpy = vi.spyOn(authService, 'exchangeSsoToken').mockResolvedValue({
      success: true,
      token: 'memory-access-jwt',
      activeVendorId: 'vendor-123',
    });
    vi.spyOn(authService, 'getMe').mockResolvedValue({
      id: 'user-1',
      email: 'merchant@wynkie.in',
      vendorScopes: [
        {
          vendorId: 'vendor-123',
          vendorName: 'Gupta Sweets',
          vendorStatus: 'ACTIVE',
          isVerified: true,
        },
      ],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <React.StrictMode>
        <QueryClientProvider client={qc}>
          <AuthProvider>
            <AuthProbe />
          </AuthProvider>
        </QueryClientProvider>
      </React.StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-state')).toHaveTextContent('AUTHENTICATED');
    });

    expect(window.location.hash).toBe('');
    expect(exchangeSpy).toHaveBeenCalledTimes(1);
    expect(exchangeSpy).toHaveBeenCalledWith('one-time-sso-jwt', 'VENDOR');
    expect(screen.getByTestId('sso-vendor')).toHaveTextContent('vendor-123');
    // Access/refresh tokens must never be persisted to localStorage
    expect(window.localStorage.length).toBe(0);
  });

  it('handles expired or rejected SSO token gracefully without authenticating', async () => {
    window.history.replaceState(null, '', '/#sso_token=expired-sso-jwt');
    vi.spyOn(authService, 'exchangeSsoToken').mockRejectedValue(
      new Error('SSO handoff token has expired')
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('SSO handoff token has expired');
    });
    expect(getAccessToken()).toBeNull();
    expect(window.location.hash).toBe('');
  });
});
