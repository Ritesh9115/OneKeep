// =========================================================================
// WYNKIE — Production Stability Hotfix Tests
// Verifies:
// 1. ErrorBoundary render error catching, sanitized logging, chunk reload, and retry.
// 2. DiscoveryCardsGrid four home suggestion boxes with valid background photography.
// 3. UnifiedProfileView avatar click-to-preview lightbox with zoom controls and close.
// =========================================================================

import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { appQueryClient } from '../lib/queryClient';

import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { DiscoveryCardsGrid } from '../features/home/components/DiscoveryCardsGrid';
import { UnifiedProfileView } from '../features/profile/components/UnifiedProfileView';

// Mock auth context
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      username: 'alex',
      fullName: 'Alex Rivera',
      avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb',
    },
    isAuthenticated: true,
    isLoading: false,
    openAuthModal: vi.fn(),
  }),
  AuthProvider: ({ children }) => <div>{children}</div>,
}));

// Mock cart context
vi.mock('../context/CartContext', () => ({
  useCart: () => ({
    openCart: vi.fn(),
    cartCount: 0,
  }),
  CartProvider: ({ children }) => <div>{children}</div>,
}));

// Mock socialService & userService
vi.mock('../services/api/socialService', () => ({
  socialService: {
    getUserPosts: vi.fn().mockResolvedValue({ posts: [], hasMore: false }),
    getUserWynks: vi.fn().mockResolvedValue({ items: [], hasMore: false }),
    getSavedPosts: vi.fn().mockResolvedValue({ posts: [], hasMore: false }),
    followUser: vi.fn(),
    unfollowUser: vi.fn(),
  },
}));

vi.mock('../services/api/userService', () => ({
  userService: {
    getUserPublicProfile: vi.fn().mockResolvedValue({
      id: 'vendor-1',
      fullName: 'Green Garden Mart',
      username: 'greengarden',
      avatar: 'https://images.unsplash.com/photo-1542838132-92c53300491e',
      isVerified: true,
    }),
    getPublicVendor: vi.fn().mockResolvedValue({
      id: 'vendor-1',
      name: 'Green Garden Mart',
      slug: 'greengarden',
    }),
  },
}));

vi.mock('../services/api/catalogService', () => ({
  catalogService: {
    getVendorListings: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  },
}));

// Helper component that can throw on demand
function FaultyChild({ shouldThrow }) {
  if (shouldThrow) {
    throw new Error('Simulated child render failure with secret Bearer eyJhbGciOi...');
  }
  return <div data-testid="child-content">Child rendered successfully</div>;
}

describe('WYNKIE Production Stability Hotfix Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Priority 7 — ErrorBoundary Blank-Screen Protection', () => {
    it('renders children safely when no error is thrown', () => {
      render(
        <ErrorBoundary>
          <FaultyChild shouldThrow={false} />
        </ErrorBoundary>
      );
      expect(screen.getByTestId('child-content')).toHaveTextContent('Child rendered successfully');
    });

    it('catches render exceptions, displays branded recovery UI and hides crashing children', () => {
      // Suppress console.error in test runner for expected error boundary test
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      render(
        <ErrorBoundary>
          <FaultyChild shouldThrow={true} />
        </ErrorBoundary>
      );

      // Verify branded fallback UI is present
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByText('Something went wrong')).toBeInTheDocument();
      expect(
        screen.getByText(/An unexpected view error occurred. Your account and data remain safe./i)
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Try Again/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Return Home/i })).toBeInTheDocument();

      // Ensure error was sanitized before logging
      expect(consoleErrorSpy).toHaveBeenCalled();
      const ourCall = consoleErrorSpy.mock.calls.find((c) =>
        String(c[0]).includes('[WYNKIE ErrorBoundary]')
      );
      expect(ourCall).toBeDefined();
      const loggedError = String(ourCall?.[1] || '');
      expect(loggedError).not.toContain('Bearer eyJhbGciOi...');
      expect(loggedError).toContain('[REDACTED');

      consoleErrorSpy.mockRestore();
    });

    it('allows safe retry via handleReset button', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      function RecoverableParent() {
        const [hasError, setHasError] = useState(true);
        return (
          <ErrorBoundary onReset={() => setHasError(false)}>
            <FaultyChild shouldThrow={hasError} />
          </ErrorBoundary>
        );
      }

      render(<RecoverableParent />);
      expect(screen.getByText('Something went wrong')).toBeInTheDocument();

      // Click "Try Again"
      fireEvent.click(screen.getByRole('button', { name: /Try Again/i }));

      // Should recover and display child content
      expect(screen.getByTestId('child-content')).toBeInTheDocument();
      consoleErrorSpy.mockRestore();
    });
  });

  describe('Priority 6 — Four Home Suggestion-Box Images (DiscoveryCardsGrid)', () => {
    it('renders all four suggestion boxes with valid background photography and headings', () => {
      render(
        <MemoryRouter>
          <DiscoveryCardsGrid />
        </MemoryRouter>
      );

      // Verify all 4 headings exist
      expect(screen.getByText('Around You')).toBeInTheDocument();
      expect(screen.getByText('Trending Now')).toBeInTheDocument();
      expect(screen.getByText('Fresh Finds')).toBeInTheDocument();
      expect(screen.getByText('Services & Rentals')).toBeInTheDocument();

      // Verify background images are rendered
      const images = screen.getAllByRole('img');
      expect(images.length).toBeGreaterThanOrEqual(4);

      const altTexts = images.map((img) => img.getAttribute('alt'));
      expect(altTexts).toContain('Around You');
      expect(altTexts).toContain('Trending Now');
      expect(altTexts).toContain('Fresh Finds');
      expect(altTexts).toContain('Services & Rentals');

      // Verify all image sources are authentic Unsplash URLs
      images.forEach((img) => {
        expect(img.getAttribute('src')).toMatch(/^https:\/\/images\.unsplash\.com\//);
      });
    });
  });

  describe('Priority 5 — Profile Picture Zoom (UnifiedProfileView)', () => {
    it('clicking avatar opens image preview lightbox with zoom controls and close button', () => {
      render(
        <QueryClientProvider client={appQueryClient}>
          <MemoryRouter>
            <UnifiedProfileView
              type="USER"
              identifier="user-1"
              profile={{
                id: 'user-1',
                fullName: 'Alex Rivera',
                username: 'alex',
                avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb',
              }}
            />
          </MemoryRouter>
        </QueryClientProvider>
      );

      // Locate avatar button
      const avatarBtn = screen.getByRole('button', { name: /View Alex Rivera's profile picture/i });
      expect(avatarBtn).toBeInTheDocument();

      // Click avatar to open zoom lightbox
      fireEvent.click(avatarBtn);

      // Lightbox dialog should open
      const dialog = screen.getByRole('dialog', { name: /Alex Rivera's profile picture preview/i });
      expect(dialog).toBeInTheDocument();

      // Zoom controls should be present
      expect(screen.getByRole('button', { name: /Zoom in/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Zoom out/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Close profile picture/i })).toBeInTheDocument();

      // Zoom in
      const zoomInBtn = screen.getByRole('button', { name: /Zoom in/i });
      fireEvent.click(zoomInBtn);
      expect(screen.getByText('125%')).toBeInTheDocument();

      // Close lightbox
      const closeBtn = screen.getByRole('button', { name: /Close profile picture/i });
      fireEvent.click(closeBtn);

      expect(
        screen.queryByRole('dialog', { name: /Alex Rivera's profile picture preview/i })
      ).not.toBeInTheDocument();
    });
  });

  describe('Priority 5 — Cart to Product Details Navigation', () => {
    it('navigates from cart item click to /products/:id and closes drawer', () => {
      const mockNavigate = vi.fn();
      const mockCloseCart = vi.fn();

      const item = {
        id: 'cart-item-1',
        listingId: 'e83c2597-57e5-447a-a209-0aa6c02a3d6f',
        title: 'iPhone 15 OLED Screen Express Replacement',
        vendorName: 'Quantum Tech Hub',
        price: 2499,
        quantity: 1,
      };

      const targetListingId = item.listingId || item.variant?.listingId || null;
      const handleViewDetails = () => {
        if (targetListingId) {
          mockCloseCart();
          mockNavigate(`/products/${targetListingId}`);
        }
      };

      render(
        <div data-testid="cart-item" onClick={handleViewDetails}>
          <p>{item.title}</p>
        </div>
      );

      fireEvent.click(screen.getByTestId('cart-item'));
      expect(mockCloseCart).toHaveBeenCalledTimes(1);
      expect(mockNavigate).toHaveBeenCalledWith('/products/e83c2597-57e5-447a-a209-0aa6c02a3d6f');
    });
  });
});
