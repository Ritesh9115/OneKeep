import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LoginPage } from '../pages/LoginPage';
import { AuthCallbackPage } from '../pages/AuthCallbackPage';
import { OnboardingWizardPage } from '../pages/OnboardingWizardPage';
import { authService, resolveVendorOAuthRedirectTo } from '../services/api/authService';
import { vendorService } from '../services/api/vendorService';
import { complianceService } from '../services/api/complianceService';
import { savePendingOAuthIntent, savePendingVendorRegistrationDraft } from '../lib/vendorRegistrationDraft';
import { vendorSupabaseStorage } from '../lib/supabaseStorage';

const mockAuthState = {
  isAuthenticated: false,
  isBootstrapping: false,
  authError: null,
  user: null,
  loginWithPassword: vi.fn(),
  signupWithPassword: vi.fn(),
  sendOtp: vi.fn(),
  verifyOtp: vi.fn(),
  signInWithGoogle: vi.fn(),
  handleOAuthCallback: vi.fn(),
  handleEmailConfirmationCallback: vi.fn(),
  refreshProfile: vi.fn().mockResolvedValue({}),
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../context/VendorContext', () => ({
  useVendor: () => ({
    refetchApplications: vi.fn().mockResolvedValue([]),
    refetchBranches: vi.fn(),
  }),
}));

vi.mock('../lib/supabaseClient', () => ({
  isSupabaseConfigured: () => true,
  getSupabaseClient: () => null,
}));

function renderWithRouter(ui, initialEntries = ['/login']) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Vendor Registration, Shop Account Linking & Google OAuth Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
    mockAuthState.isAuthenticated = false;
    mockAuthState.isBootstrapping = false;
    mockAuthState.authError = null;
    mockAuthState.user = null;
  });

  it('resolves Vendor OAuth redirectTo to current vendor origin /auth/callback and never shop.wynkie.in', () => {
    const resolved = resolveVendorOAuthRedirectTo();
    expect(resolved).toMatch(/\/auth\/callback$/);
    expect(resolved).not.toContain('shop.wynkie.in');
  });

  it('handles neutral signup response for existing Shop email/password user, preserves non-sensitive Vendor details without storing password, and continues to /onboarding', async () => {
    mockAuthState.signupWithPassword.mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: true,
      message: 'If this email is eligible for registration, follow the instructions in your inbox. If you already have a WYNKIE account, sign in or reset your password to continue.',
    });
    mockAuthState.loginWithPassword.mockResolvedValueOnce({ id: 'shop-user-1', email: 'shopper@wynkie.in' });
    vi.spyOn(vendorService, 'listMyApplications').mockResolvedValueOnce([]);

    renderWithRouter(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/onboarding" element={<div>Vendor Onboarding Wizard</div>} />
      </Routes>
    );

    fireEvent.click(screen.getByRole('button', { name: /Register as Vendor/i }));
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Ramesh Gupta' } });
    fireEvent.change(screen.getByLabelText(/Registered business name/i), { target: { value: 'Gupta Retail Pvt Ltd' } });
    fireEvent.change(screen.getByLabelText(/Shop name/i), { target: { value: 'Gupta Fresh Mart' } });
    fireEvent.change(screen.getByLabelText(/City/i), { target: { value: 'Noida' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'shopper@wynkie.in' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'SecretPass123!' } });

    fireEvent.click(screen.getByRole('button', { name: /Create WYNKIE Vendor Account/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/If this email is eligible for registration, follow the instructions in your inbox/i)
      ).toBeInTheDocument();
    });

    // Non-sensitive draft preserved; password NEVER stored in storage
    const storedDraft = window.sessionStorage.getItem('wynkie_vendor_registration_draft');
    expect(storedDraft).toContain('Gupta Retail Pvt Ltd');
    expect(storedDraft).toContain('Gupta Fresh Mart');
    expect(storedDraft).not.toContain('SecretPass123!');
    expect(window.localStorage.length).toBe(0);

    // Sign in with existing Shop credentials -> continues directly to /onboarding
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'SecretPass123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In & Continue Vendor Registration/i }));

    await waitFor(() => {
      expect(mockAuthState.loginWithPassword).toHaveBeenCalledWith({
        email: 'shopper@wynkie.in',
        password: 'SecretPass123!',
      });
      expect(screen.getByText('Vendor Onboarding Wizard')).toBeInTheDocument();
    });
  });

  it('launches Google OAuth from Vendor registration with VENDOR_REGISTER intent and routes callback to /onboarding', async () => {
    mockAuthState.signInWithGoogle.mockResolvedValueOnce({ url: 'https://accounts.google.com/o/oauth2/v2/auth' });

    renderWithRouter(
      <Routes>
        <Route path="/login" element={<LoginPage initialMode="SIGNUP" />} />
      </Routes>
    );

    fireEvent.change(screen.getByLabelText(/Shop name/i), { target: { value: 'OAuth Fresh Mart' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/i }));

    await waitFor(() => {
      expect(mockAuthState.signInWithGoogle).toHaveBeenCalledWith({
        returnTo: '/onboarding',
        flow: 'VENDOR_REGISTER',
      });
    });
  });

  it('AuthCallbackPage exchanges code and routes Shop-only Google user with registration intent to /onboarding', async () => {
    savePendingOAuthIntent({ returnTo: '/onboarding', flow: 'VENDOR_REGISTER' });
    savePendingVendorRegistrationDraft({ tradeName: 'OAuth Fresh Mart', legalName: 'OAuth Pvt Ltd' });
    mockAuthState.handleOAuthCallback.mockResolvedValueOnce({ id: 'shop-user-2' });
    vi.spyOn(vendorService, 'listMyApplications').mockResolvedValueOnce([]);

    renderWithRouter(
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/onboarding" element={<div>Onboarding Route</div>} />
      </Routes>,
      ['/auth/callback?code=oauth-code-123']
    );

    await waitFor(() => {
      expect(mockAuthState.handleOAuthCallback).toHaveBeenCalledWith('oauth-code-123');
      expect(screen.getByText('Onboarding Route')).toBeInTheDocument();
    });
  });

  it('shows VENDOR_ALREADY_EXISTS notice and resume link when existing Vendor attempts duplicate registration', async () => {
    mockAuthState.signupWithPassword.mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: true,
      message: 'If this email is eligible for registration, follow the instructions in your inbox.',
    });
    mockAuthState.loginWithPassword.mockResolvedValueOnce({ id: 'vendor-user-1' });
    vi.spyOn(vendorService, 'listMyApplications').mockResolvedValueOnce([
      { id: 'v-existing-1', status: 'DRAFT', tradeName: 'Existing Store' },
    ]);

    renderWithRouter(
      <Routes>
        <Route path="/login" element={<LoginPage initialMode="SIGNUP" />} />
        <Route path="/onboarding/:vendorId" element={<div>Resume Existing Draft</div>} />
      </Routes>
    );

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Existing Owner' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'vendor@wynkie.in' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'StrongPass1!' } });
    fireEvent.click(screen.getByRole('button', { name: /Create WYNKIE Vendor Account/i }));

    await waitFor(() => {
      expect(screen.getByText(/If this email is eligible for registration/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'StrongPass1!' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign In & Continue Vendor Registration/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/A Vendor account already exists for this WYNKIE account\. Please sign in to continue\./i)
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Resume Vendor Application/i }));
    await waitFor(() => {
      expect(screen.getByText('Resume Existing Draft')).toBeInTheDocument();
    });
  });

  it('handles repeated/refreshed AuthCallbackPage idempotently when already authenticated', async () => {
    mockAuthState.isAuthenticated = true;
    savePendingOAuthIntent({ returnTo: '/onboarding', flow: 'VENDOR_REGISTER' });
    vi.spyOn(vendorService, 'listMyApplications').mockResolvedValueOnce([]);

    renderWithRouter(
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/onboarding" element={<div>Onboarding Ready</div>} />
      </Routes>,
      ['/auth/callback?code=already-used-code']
    );

    await waitFor(() => {
      expect(screen.getByText('Onboarding Ready')).toBeInTheDocument();
    });
    expect(mockAuthState.handleOAuthCallback).not.toHaveBeenCalled();
  });

  it('pre-fills OnboardingWizardPage from saved non-sensitive registration draft', async () => {
    mockAuthState.user = { id: 'u-shop-1', displayName: 'Shopper', email: 'shop@wynkie.in', phoneNumber: '+919876543210' };
    savePendingVendorRegistrationDraft({
      businessType: 'FOOD_BEVERAGE',
      legalName: 'Prefilled Foods Pvt Ltd',
      tradeName: 'Prefilled Kitchen',
    });
    vi.spyOn(complianceService, 'listRules').mockResolvedValue([]);

    renderWithRouter(
      <Routes>
        <Route path="/onboarding" element={<OnboardingWizardPage />} />
      </Routes>,
      ['/onboarding']
    );

    fireEvent.click(screen.getByText('2. Shop'));
    expect(screen.getByLabelText('Registered business name *').value).toBe('Prefilled Foods Pvt Ltd');
    expect(screen.getByLabelText('Shop name customers see *').value).toBe('Prefilled Kitchen');
  });

  it('completes new Vendor email confirmation callback (?token_hash=...&type=signup) and routes to /onboarding', async () => {
    savePendingOAuthIntent({ returnTo: '/onboarding', flow: 'VENDOR_REGISTER' });
    mockAuthState.handleEmailConfirmationCallback.mockResolvedValueOnce({ id: 'new-vendor-user-1' });
    vi.spyOn(vendorService, 'listMyApplications').mockResolvedValueOnce([]);

    renderWithRouter(
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/onboarding" element={<div>Confirmed Vendor Onboarding</div>} />
      </Routes>,
      ['/auth/callback?token_hash=confirm-hash-999&type=signup']
    );

    await waitFor(() => {
      expect(mockAuthState.handleEmailConfirmationCallback).toHaveBeenCalledWith({
        tokenHash: 'confirm-hash-999',
        type: 'signup',
        accessToken: null,
      });
      expect(screen.getByText('Confirmed Vendor Onboarding')).toBeInTheDocument();
    });
  });

  it('OnboardingWizardPage blocks moving to next step when required fields are blank', () => {
    mockAuthState.user = { id: 'u-1', displayName: 'Ramesh', email: 'ramesh@wynkie.in', phoneNumber: '+919876543210' };
    vi.spyOn(complianceService, 'listRules').mockResolvedValue([]);

    renderWithRouter(
      <Routes>
        <Route path="/onboarding" element={<OnboardingWizardPage />} />
      </Routes>,
      ['/onboarding']
    );

    // Move from Step 1 (default RETAIL) -> Step 2 (Store Identity)
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByLabelText('Registered business name *')).toBeInTheDocument();

    // Legal Name and Trade Name are blank -> clicking Next must NOT advance to Step 3
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Please complete required fields in Step 2/i);
    expect(screen.getByLabelText('Registered business name *')).toBeInTheDocument();
  });

  it('Google-only Shop user sees passwordless Continue with Google & Use Email Code without mandatory password', async () => {
    mockAuthState.signupWithPassword.mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: true,
      message: 'If this email is eligible for registration, follow the instructions in your inbox.',
    });
    mockAuthState.signInWithGoogle.mockResolvedValueOnce({ url: 'https://accounts.google.com/o/oauth2/v2/auth' });

    renderWithRouter(
      <Routes>
        <Route path="/login" element={<LoginPage initialMode="SIGNUP" />} />
      </Routes>
    );

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Google Shopper' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'google.shop@wynkie.in' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'TempPass123!' } });
    fireEvent.click(screen.getByRole('button', { name: /Create WYNKIE Vendor Account/i }));

    await waitFor(() => {
      expect(screen.getByText(/Signed up with Google on WYNKIE Shop\? No password needed\./i)).toBeInTheDocument();
    });

    const googleBtns = screen.getAllByRole('button', { name: /Continue with Google/i });
    fireEvent.click(googleBtns[0]);
    expect(mockAuthState.signInWithGoogle).toHaveBeenCalledWith({
      returnTo: '/onboarding',
      flow: 'VENDOR_REGISTER',
    });
  });

  it('vendorSupabaseStorage recovers PKCE code-verifier even if sessionStorage is cleared, keeps tokens memory-only, and cleans up on removeItem', () => {
    const verifierKey = 'sb-urzdpqitwtliccgjrufh-auth-token-code-verifier';
    const tokenKey = 'sb-urzdpqitwtliccgjrufh-auth-token';

    vendorSupabaseStorage.setItem(verifierKey, '"pkce-verifier-value/oauth"');
    vendorSupabaseStorage.setItem(tokenKey, '{"access_token":"secret-jwt"}');

    // Tokens must NEVER touch sessionStorage/localStorage
    expect(window.sessionStorage.getItem(tokenKey)).toBeNull();
    expect(window.localStorage.getItem(tokenKey)).toBeNull();

    // Simulate opening in another tab / cleared sessionStorage + cold memoryStore by clearing sessionStorage and memory
    window.sessionStorage.clear();
    // Bypass memoryStore for token check (cannot simulate separate module memory directly here without wiping sessionStorage; verify fallback storage holds verifier)
    expect(window.localStorage.getItem(`wynkie_pkce_tmp:${verifierKey}`)).toContain('pkce-verifier-value');

    vendorSupabaseStorage.removeItem(verifierKey);
    expect(vendorSupabaseStorage.getItem(verifierKey)).toBeNull();
    expect(window.localStorage.getItem(`wynkie_pkce_tmp:${verifierKey}`)).toBeNull();

    vendorSupabaseStorage.removeItem(tokenKey);
  });

  it('AuthCallbackPage renders friendly recovery message instead of SSR framework instructions on missing PKCE verifier', async () => {
    mockAuthState.handleOAuthCallback.mockRejectedValueOnce(
      new Error('PKCE code verifier not found in storage. For SSR frameworks (Next.js, SvelteKit, etc.), use @supabase/ssr')
    );

    renderWithRouter(
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
      </Routes>,
      ['/auth/callback?code=stale-code-123']
    );

    await waitFor(() => {
      expect(screen.getByText(/Please click Back to Sign In and try Continue with Google again/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Next\.js/i)).toBeNull();
  });
});
