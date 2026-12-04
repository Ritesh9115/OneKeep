import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminRoutes } from '../App';
import { AdminAuthProvider } from '../context/AdminAuthContext';
import { adminKycService } from '../services/api/adminKycService';

vi.mock('../services/api/adminKycService', () => ({
  adminKycService: {
    refreshSession: vi.fn().mockRejectedValue(new Error('No session')),
    getMe: vi.fn(),
    loginWithPassword: vi.fn(),
    requestPasswordReset: vi.fn().mockResolvedValue({ message: 'Generic recovery confirmation' }),
    confirmPasswordReset: vi.fn().mockResolvedValue({ message: 'Admin password updated' }),
    logout: vi.fn(),
  },
}));

describe('Admin Console Phase 6A — Forgot Password & Reset Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderAdminAt(path) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <AdminAuthProvider>
            <AdminRoutes />
          </AdminAuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
  }

  it('shows Forgot Password link on AdminLoginPage', async () => {
    renderAdminAt('/login');
    const link = await screen.findByText(/Forgot Password\?/i);
    expect(link).toBeTruthy();
    expect(link.getAttribute('href')).toBe('/forgot-password');
  });

  it('submits AdminForgotPasswordPage and AdminResetPasswordPage with policy enforcement', async () => {
    renderAdminAt('/forgot-password');
    fireEvent.change(screen.getByLabelText(/Admin Email/i), { target: { value: 'ops@wynkie.in' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Recovery Link & Code/i }));
    await waitFor(() => {
      expect(adminKycService.requestPasswordReset).toHaveBeenCalledWith({ email: 'ops@wynkie.in' });
    });

    renderAdminAt('/reset-password?token=admTok&email=ops@wynkie.in');
    fireEvent.change(screen.getByLabelText(/New Password/i), { target: { value: 'AdminStrong1' } });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), { target: { value: 'AdminStrong1' } });
    fireEvent.click(screen.getByRole('button', { name: /Reset Admin Password/i }));
    await waitFor(() => {
      expect(adminKycService.confirmPasswordReset).toHaveBeenCalledWith({
        email: 'ops@wynkie.in',
        otp: null,
        token: 'admTok',
        newPassword: 'AdminStrong1',
      });
    });
  });
});
