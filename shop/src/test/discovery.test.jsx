import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { DiscoveryPage } from '../features/discovery/DiscoveryPage';
import { LanguageProvider } from '../context/LanguageContext';
import { ThemeProvider } from '../context/ThemeContext';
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

vi.mock('../services/api/searchService', () => ({
  searchService: {
    autocomplete: vi.fn().mockResolvedValue([]),
    search: vi.fn().mockResolvedValue({
      query: '',
      results: [],
      total: 0,
    }),
  },
}));

vi.mock('../services/api/storyService', () => ({
  storyService: {
    listStories: vi.fn().mockResolvedValue([
      {
        id: 'story-party',
        name: 'Party Palace',
        avatar: null,
        hasUnseen: true,
        caption: 'Weekend celebration hampers ready!',
      },
    ]),
    recordView: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock('../services/api/userService', () => ({
  userService: {
    listPublicVendors: vi.fn().mockResolvedValue({
      vendors: [
        {
          id: 'vnd-party',
          tradeName: 'Party Palace',
          businessType: 'Local Bakery',
          city: 'Noida',
          rating: 4.7,
          branches: [{ id: 'br-1', isActive: true, isTemporarilyClosed: false }],
        },
      ],
      total: 1,
    }),
  },
}));

vi.mock('../services/api/socialService', () => ({
  socialService: {
    getFeed: vi.fn().mockResolvedValue({
      posts: [
        {
          id: 'post-1',
          authorUserId: 'u-1',
          postType: 'STANDARD',
          caption: 'Fresh organic vegetables arrived today at Sector 62 market!',
          likeCount: 14,
          commentCount: 3,
          shareCount: 2,
          createdAt: new Date().toISOString(),
          authorUser: { fullName: 'Pooja Verma' },
        },
      ],
      nextCursor: undefined,
    }),
    getReels: vi.fn().mockResolvedValue([
      {
        id: 'reel-1',
        postType: 'REEL_VIDEO',
        caption: 'Fresh bakes right out of the oven',
        likeCount: 12,
        authorVendor: { id: 'vnd-party', tradeName: 'Party Palace' },
      },
    ]),
    toggleReaction: vi.fn(),
    getComments: vi.fn().mockResolvedValue([]),
    addComment: vi.fn(),
  },
}));

describe('WYNKIE — Discovery Page Layout & Feed', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders 3-region discovery layout with stories, channels, and mini-cart', async () => {
    render(
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <CartProvider>
              <BrowserRouter>
                <DiscoveryPage />
              </BrowserRouter>
            </CartProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    );

    // Left sidebar discovery channels
    expect(screen.getByText('Discovery Channels')).toBeInTheDocument();
    expect(screen.getByText('For You (Discover)')).toBeInTheDocument();
    expect(screen.getByText('Following Vendors')).toBeInTheDocument();

    // Center stories and reels
    await waitFor(() => {
      expect(screen.getAllByText('Party Palace').length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText('Local Reels')).toBeInTheDocument();

    // Right rail mini-cart & nearby shops
    expect(screen.getByText('Your Cart')).toBeInTheDocument();
    expect(screen.getByText('Nearby Shops')).toBeInTheDocument();

    // Community post loaded
    await waitFor(() => {
      expect(
        screen.getByText(/Fresh organic vegetables arrived today at Sector 62 market!/i)
      ).toBeInTheDocument();
    });
  });
});

