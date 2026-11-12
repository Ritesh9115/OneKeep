// =========================================================================
// WYNKIE SHOP — Phase 6 Gate G (#27) Running Mascot Loader & Branding Tests
// Verifies light/dark transparent mascot sprites, progressive pace ramp,
// rapid exit on readiness without artificial delay, reduced-motion fallback,
// W logo aspect-ratio fallbacks (#28), and navbar/sidebar avatar sync (#18).
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WynkieLoader } from '../components/ui/WynkieLoader';
import { SidebarNav } from '../components/navigation/SidebarNav';
import { MobileBottomNav } from '../components/navigation/MobileBottomNav';
import { Logo } from '../components/common/Logo';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { AuthContext } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';
import { BRAND_CONFIG, getLogoAsset, getMascotAssets } from '../config/branding';

vi.mock('../services/api/cartService', () => ({
  cartService: {
    getCart: vi.fn().mockResolvedValue({ id: '', items: [], itemCount: 0, subtotal: 0 }),
  },
}));

vi.mock('../services/api/messagingService', () => ({
  messagingService: {
    getUnreadCount: vi.fn().mockResolvedValue(0),
    subscribeToUserStream: vi.fn(() => () => {}),
  },
}));

vi.mock('../services/api/notificationService', () => ({
  notificationService: {
    getUnreadCount: vi.fn().mockResolvedValue(0),
  },
}));

function mockMatchMedia({ reducedMotion = false, dark = false } = {}) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches:
        query === '(prefers-reduced-motion: reduce)'
          ? reducedMotion
          : query === '(prefers-color-scheme: dark)'
            ? dark
            : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function ThemeSwitchHarness({ children }) {
  const { toggleTheme, theme } = useTheme();
  return (
    <div>
      <button type="button" data-testid="toggle-theme-btn" onClick={toggleTheme}>
        Theme: {theme}
      </button>
      {children}
    </div>
  );
}

describe('Phase 6 Gate G — Running Mascot Loader & Branding Fallbacks', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.classList.remove('dark');
    mockMatchMedia({ reducedMotion: false, dark: false });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders transparent mascot runner sprite in light & dark themes with progressive speed ramp', () => {
    localStorage.setItem('wynkie-theme', 'light');
    render(
      <ThemeProvider>
        <ThemeSwitchHarness>
          <WynkieLoader size="lg" message="Loading local shops..." />
        </ThemeSwitchHarness>
      </ThemeProvider>
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('data-theme', 'light');
    expect(status).toHaveAttribute('data-phase', 'running');
    expect(status).toHaveAttribute('data-reduced-motion', 'false');

    const img = screen.getByAltText('WYNKIE Mascot Running');
    expect(img).toHaveAttribute('src', getMascotAssets('light').spriteSrc);

    const stage = screen.getByTestId('wynkie-mascot-stage');
    expect(stage).toHaveAttribute('data-pace', 'normal');

    // Pace increases progressively while waiting
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(stage).toHaveAttribute('data-pace', 'brisk');

    act(() => {
      vi.advanceTimersByTime(750);
    });
    expect(stage).toHaveAttribute('data-pace', 'sprint');

    // Toggle to dark theme dynamically swaps mascot sprite variant
    fireEvent.click(screen.getByTestId('toggle-theme-btn'));
    expect(screen.getByRole('status')).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByAltText('WYNKIE Mascot Running')).toHaveAttribute(
      'src',
      getMascotAssets('dark').spriteSrc
    );
  });

  it('accelerates, sprints across viewport, exits quickly on readiness, and reveals content immediately', () => {
    const handleExited = vi.fn();
    const { rerender } = render(
      <WynkieLoader isReady={false} onExited={handleExited} size="fullscreen" message="Preparing WYNKIE...">
        <main data-testid="real-app-content">Ready Application View</main>
      </WynkieLoader>
    );

    expect(screen.queryByTestId('real-app-content')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('data-phase', 'running');

    // Real readiness flips true -> accelerate -> exit sprint -> revealed
    rerender(
      <WynkieLoader isReady={true} onExited={handleExited} size="fullscreen" message="Preparing WYNKIE...">
        <main data-testid="real-app-content">Ready Application View</main>
      </WynkieLoader>
    );

    expect(screen.getByRole('status')).toHaveAttribute('data-phase', 'accelerating');

    act(() => {
      vi.advanceTimersByTime(130);
    });
    expect(screen.getByRole('status')).toHaveAttribute('data-phase', 'exiting');

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(handleExited).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('real-app-content')).toBeInTheDocument();
  });

  it('does not delay an already-ready page when mounted with isReady=true', () => {
    const handleExited = vi.fn();
    render(
      <WynkieLoader isReady={true} onExited={handleExited} size="fullscreen">
        <div data-testid="instant-page">Immediate Content</div>
      </WynkieLoader>
    );

    expect(screen.getByTestId('instant-page')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(handleExited).toHaveBeenCalledTimes(1);
  });

  it('respects prefers-reduced-motion with clean static transparent mascot PNG fallback', () => {
    mockMatchMedia({ reducedMotion: true, dark: true });
    localStorage.setItem('wynkie-theme', 'dark');

    render(
      <ThemeProvider>
        <WynkieLoader size="lg" message="Loading..." />
      </ThemeProvider>
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('data-reduced-motion', 'true');
    const img = screen.getByAltText(/reduced motion/i);
    expect(img).toHaveAttribute('src', getMascotAssets('dark').staticSrc);
  });

  it('falls back to static transparent PNG if runner sprite image fails to load', () => {
    render(<WynkieLoader size="md" message="Loading..." />);
    const spriteImg = screen.getByAltText('WYNKIE Mascot Running');
    fireEvent.error(spriteImg);

    const fallbackImg = screen.getByAltText('WYNKIE Mascot');
    expect(fallbackImg).toHaveAttribute('src', BRAND_CONFIG.logo.mascotFallbackSrc);
  });

  it('renders theme-aware transparent W logo without stretching and synchronizes avatar updates across nav bars (#18 & #28)', () => {
    localStorage.setItem('wynkie-theme', 'dark');

    const noAvatarAuth = {
      isAuthenticated: true,
      user: { id: 'u1', fullName: 'Riya Kapoor', avatarUrl: null },
      openAuthModal: vi.fn(),
    };

    const { rerender } = render(
      <MemoryRouter>
        <ThemeProvider>
          <AuthContext.Provider value={noAvatarAuth}>
            <CartProvider>
              <Logo size="md" />
              <SidebarNav onOpenNotifications={vi.fn()} onOpenCreate={vi.fn()} />
              <MobileBottomNav />
            </CartProvider>
          </AuthContext.Provider>
        </ThemeProvider>
      </MemoryRouter>
    );

    // Light/dark theme logo asset + exact aspect ratio preserved
    const logoImgs = screen.getAllByAltText('WYNKIE');
    expect(logoImgs.some((img) => img.getAttribute('src') === getLogoAsset('dark'))).toBe(true);
    logoImgs.forEach((img) => {
      expect(img.style.aspectRatio).toBe(BRAND_CONFIG.logo.aspectRatio);
    });

    // Transparent W emblem rendered inside profile placeholder when user has no avatar
    expect(screen.getAllByLabelText('Riya Kapoor WYNKIE avatar').length).toBe(2);

    // When user avatar changes via upload, SidebarNav and MobileBottomNav update live using user.avatarUrl
    const withAvatarAuth = {
      ...noAvatarAuth,
      user: { id: 'u1', fullName: 'Riya Kapoor', avatarUrl: 'https://cdn.example.com/riya-new.jpg' },
    };

    rerender(
      <MemoryRouter>
        <ThemeProvider>
          <AuthContext.Provider value={withAvatarAuth}>
            <CartProvider>
              <Logo size="md" />
              <SidebarNav onOpenNotifications={vi.fn()} onOpenCreate={vi.fn()} />
              <MobileBottomNav />
            </CartProvider>
          </AuthContext.Provider>
        </ThemeProvider>
      </MemoryRouter>
    );

    const updatedAvatars = screen.getAllByAltText('Riya Kapoor');
    expect(updatedAvatars).toHaveLength(2);
    updatedAvatars.forEach((img) => {
      expect(img).toHaveAttribute('src', 'https://cdn.example.com/riya-new.jpg');
    });
  });
});
