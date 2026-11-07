import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AuthModal } from '../features/auth/AuthModal';
import { AuthContext } from '../context/AuthContext';
import { ThemeProvider } from '../context/ThemeContext';
import { BrowserRouter } from 'react-router-dom';

describe('WYNKIE — Authentication Modal', () => {
  const mockClose = vi.fn();
  const mockLogin = vi.fn().mockResolvedValue({
    id: 'user-1',
    displayName: 'Pooja Verma',
  });

  const renderModal = (isOpen = true) => {
    return render(
      <ThemeProvider>
        <AuthContext.Provider
          value={{
            user: null,
            isAuthenticated: false,
            isLoading: false,
            isAuthModalOpen: isOpen,
            login: mockLogin,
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

  it('renders modal with Phone OTP and Demo login tabs when open', () => {
    renderModal(true);

    expect(screen.getByText('Welcome to WYNKIE')).toBeInTheDocument();
    expect(screen.getByText('Phone OTP')).toBeInTheDocument();
    expect(screen.getByText('Quick Demo Login')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('98765 43210')).toBeInTheDocument();
  });

  it('switches to Quick Demo Login tab and displays quick login options', () => {
    renderModal(true);

    fireEvent.click(screen.getByText('Quick Demo Login'));

    expect(screen.getByText(/Pooja Verma \(Shopper\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Sharma Electronics \(Merchant\)/i)).toBeInTheDocument();
  });

  it('does not render anything when isAuthModalOpen is false', () => {
    renderModal(false);
    expect(screen.queryByText('Welcome to WYNKIE')).not.toBeInTheDocument();
  });
});

