import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AuthModal } from '../features/auth/AuthModal';
import { AuthContext } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { BrowserRouter } from 'react-router-dom';
import { authService } from '../services/api/authService';

describe('WYNKIE — Authentication Modal', () => {
  const mockClose = vi.fn();
  const mockLoginOtp = vi.fn().mockResolvedValue({ user: { id: 'user-1', displayName: 'Customer One' } });
  const mockLoginPwd = vi.fn().mockResolvedValue({ user: { id: 'user-1', displayName: 'Customer One' } });

  const renderModal = (isOpen = true) => {
    return render(
      <ThemeProvider>
        <AuthContext.Provider
          value={{
            user: null,
            isAuthenticated: false,
            isLoading: false,
            isAuthModalOpen: isOpen,
            login: vi.fn(),
            loginWithOtp: mockLoginOtp,
            loginWithPassword: mockLoginPwd,
            logout: vi.fn(),
            openAuthModal: vi.fn(),
            closeAuthModal: mockClose,
          }}
        >
          <BrowserRouter>
            <AuthModal />
          </BrowserRouter>
        </AuthContext.Provider>
      </ThemeProvider>
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders modal with Phone OTP and Email tabs without demo bypass controls', () => {
    renderModal(true);

    expect(screen.getByText('Welcome to WYNKIE')).toBeInTheDocument();
    expect(screen.getByText('Phone OTP')).toBeInTheDocument();
    expect(screen.getByText('Email')).toBeInTheDocument();
    expect(screen.queryByText(/Quick Demo Login/i)).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('98765 43210')).toBeInTheDocument();
  });

  it('switches to Email tab and displays password and OTP recovery options', () => {
    renderModal(true);

    fireEvent.click(screen.getByText('Email'));

    expect(screen.getByPlaceholderText('you@example.com')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter your password')).toBeInTheDocument();
    expect(screen.getByText(/Or sign in with 1-time Email Code/i)).toBeInTheDocument();
  });

  it('does not render anything when isAuthModalOpen is false', () => {
    renderModal(false);
    expect(screen.queryByText('Welcome to WYNKIE')).not.toBeInTheDocument();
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
});
