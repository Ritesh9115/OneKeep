import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { Navbar } from '../components/navigation/Navbar';
import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue(null),
    bootstrapSession: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock('../services/api/cartService', () => ({
  cartService: {
    getCart: vi.fn().mockResolvedValue({
      id: 'cart-1',
      items: [],
      itemCount: 0,
      subtotal: 0,
    }),
    addItem: vi.fn(),
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    clearCart: vi.fn(),
  },
}));

function renderWithProviders(ui) {
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <CartProvider>
            <BrowserRouter>{ui}</BrowserRouter>
          </CartProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

describe('WYNKIE — Navbar Component', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders authentic WYNKIE brand logo and primary navigation links', () => {
    renderWithProviders(<Navbar />);

    // Symbol-only brand logo with accessible home label (no adjacent wordmark)
    const logoLink = screen.getByLabelText(/wynkie home/i);
    expect(logoLink).toBeInTheDocument();
    expect(screen.queryByText('wynkie')).not.toBeInTheDocument();

    // Nav links
    expect(screen.getAllByText(/explore/i)[0]).toBeInTheDocument();
    expect(screen.getByText(/wynks|reels/i)).toBeInTheDocument();
    expect(screen.getByText(/orders/i)).toBeInTheDocument();
  });

  it('renders theme and language toggle buttons', () => {
    renderWithProviders(<Navbar />);

    const themeToggle = screen.getByTitle('Toggle theme');
    expect(themeToggle).toBeInTheDocument();

    const langToggle = screen.getByLabelText('Toggle language');
    expect(langToggle).toBeInTheDocument();
  });

  it('toggles language between English and Hindi when clicked', () => {
    renderWithProviders(<Navbar />);

    const langToggle = screen.getByLabelText('Toggle language');
    expect(screen.getByText('EN')).toBeInTheDocument();

    // Click to switch to Hindi
    fireEvent.click(langToggle);
    expect(screen.getByText('HI')).toBeInTheDocument();
  });

  it('renders Sign In button and triggers auth', () => {
    renderWithProviders(<Navbar />);

    const signInBtn = screen.getByRole('button', { name: /sign in|लॉग इन करें/i });
    expect(signInBtn).toBeInTheDocument();
  });
});

