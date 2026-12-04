import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppRoutes } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { VendorProvider } from '../context/VendorContext';
import { authService } from '../services/api/authService';

vi.mock('../services/api/authService', () => ({
  authService: {
    refreshSession: vi.fn().mockRejectedValue(new Error('No session')),
    getMe: vi.fn(),
    exchangeSsoToken: vi.fn(),
    loginWithPassword: vi.fn(),
    signupWithPassword: vi.fn(),
    sendOtp: vi.fn(),
    verifyOtp: vi.fn(),
    signInWithGoogle: vi.fn(),
    requestPasswordReset: vi.fn().mockResolvedValue({ message: 'If an account exists with this email, a verification code and recovery link have been sent.' }),
    confirmPasswordReset: vi.fn().mockResolvedValue({ message: 'Password updated' }),
    logout: vi.fn(),
  },
}));

describe('Vendor Hub Phase 6A — Login Forgot Password, Recovery & Reset Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderVendorAt(path) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <AuthProvider>
            <VendorProvider>
              <AppRoutes theme="light" toggleTheme={() => {}} />
            </VendorProvider>
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  it('renders Forgot Password link on Vendor LoginPage', async () => {
    renderVendorAt('/login');
    const link = await screen.findByText(/Forgot Password\?/i);
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe('/forgot-password');
  });

  it('submits ForgotPasswordPage and displays generic confirmation', async () => {
    renderVendorAt('/forgot-password');
    fireEvent.change(screen.getByLabelText(/Registered Email/i), { target: { value: 'merchant@wynkie.in' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Recovery Link & Code/i }));
    await waitFor(() => {
      expect(authService.requestPasswordReset).toHaveBeenCalledWith({ email: 'merchant@wynkie.in' });
      expect(screen.getByRole('status')).toBeTruthy();
    });
  });

  it('validates password policy and completes reset via link token on ResetPasswordPage', async () => {
    renderVendorAt('/reset-password?token=tok123&email=merchant@wynkie.in');
    fireEvent.change(screen.getByLabelText(/New Password/i), { target: { value: 'StrongPass1' } });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), { target: { value: 'StrongPass1' } });
    fireEvent.click(screen.getByRole('button', { name: /Reset Password/i }));
    await waitFor(() => {
      expect(authService.confirmPasswordReset).toHaveBeenCalledWith({
        email: 'merchant@wynkie.in',
        otp: null,
        token: 'tok123',
        newPassword: 'StrongPass1',
      });
      expect(screen.getByRole('status')).toBeTruthy();
    });
  });
});
