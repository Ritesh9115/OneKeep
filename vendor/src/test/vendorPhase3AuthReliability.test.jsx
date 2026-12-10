import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ApiError, apiRequest, setAccessToken, getAccessToken } from '../services/api/apiClient';
import { requestBrowserLocation } from '../lib/geolocation';
import { LoginPage } from '../pages/LoginPage';

const mockAuthState = {
  isAuthenticated: false,
  isBootstrapping: false,
  authError: null,
  loginWithPassword: vi.fn(),
  signupWithPassword: vi.fn(),
  sendOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signInWithGoogle: vi.fn(),
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../lib/supabaseClient', () => ({
  isSupabaseConfigured: () => true,
}));

describe('Vendor Phase 3 Auth Reliability (503 handling & Show/Hide password)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAccessToken(null);
  });

  it('normalizes HTTP 503 non-JSON response into transient ApiError without clearing access token', async () => {
    setAccessToken('valid-token-keep');
    const origFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 503,
      headers: { get: () => 'text/html' },
      text: async () => 'Service Unavailable',
    });

    await expect(apiRequest('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      isTransient: true,
    });
    expect(getAccessToken()).toBe('valid-token-keep');
    global.fetch = origFetch;
  });

  it('toggles Show/Hide password on Vendor LoginPage and shows retry guidance on HTTP 503', async () => {
    mockAuthState.loginWithPassword.mockRejectedValueOnce(
      new ApiError('WYNKIE backend is waking up or temporarily unavailable (HTTP 503).', {
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
      })
    );

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    const pwInput = screen.getByLabelText('Password');
    fireEvent.change(pwInput, { target: { value: 'VendorPass@123' } });
    expect(pwInput.type).toBe('password');

    fireEvent.click(screen.getByRole('button', { name: 'Show field' }));
    expect(pwInput.type).toBe('text');
    expect(pwInput.value).toBe('VendorPass@123');

    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'vendor@wynkie.in' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In to Vendor Hub/i }));

    await waitFor(() => {
      expect(screen.getByText(/Temporary service interruption detected/i)).toBeInTheDocument();
    });
  });

  it('resolves Vendor browser geolocation on explicit user action and handles permission denial', async () => {
    const origGeo = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (success) =>
          success({ coords: { latitude: 30.901, longitude: 75.8573, accuracy: 25 } }),
      },
    });

    const coords = await requestBrowserLocation();
    expect(coords.latitude).toBe('30.901000');
    expect(coords.longitude).toBe('75.857300');

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_s, err) => err({ code: 1 }),
      },
    });
    await expect(requestBrowserLocation()).rejects.toThrow(/Location permission was denied/i);

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: origGeo,
    });
  });
});
