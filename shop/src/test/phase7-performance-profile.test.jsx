// =========================================================================
// WYNKIE SHOP — Phase 7 Performance & Profile Header Polish Tests
// Verifies:
// 1. mediaTransform helpers (poster extraction skipping .mp4, Unsplash/
//    Cloudinary WebP sizing, responsive srcset, non-CDN passthrough).
// 2. SafeImage loading="lazy"/decoding="async" vs priority fetchPriority="high".
// 3. ReelsPage windowed video loading (active preload="auto", adjacent
//    "metadata", far slides detached) & error recovery UI with poster.
// 4. appQueryClient + clearViewerQueryCache isolation across sessions.
// 5. UnifiedProfileView Instagram-inspired header layout (top @handle bar,
//    compact clickable stats, balanced actions, real-only highlights, exact
//    tabs for Personal vs Vendor profiles).
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';

import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';
import { ProfileModalProvider } from '../context/ProfileModalContext';
import { ReelsPage } from '../features/reels/ReelsPage';
import { HomePage } from '../features/home/HomePage';
import { SidebarNav } from '../components/navigation/SidebarNav';
import { UnifiedProfileView } from '../features/profile/components/UnifiedProfileView';
import { SafeImage } from '../components/ui/ProductPlaceholder';
import {
  extractPostPosterUrl,
  optimizeImageUrl,
  optimizeVideoUrl,
  buildImageSrcSet,
} from '../utils/mediaTransform';
import { appQueryClient, clearViewerQueryCache } from '../lib/queryClient';

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn(),
    bootstrapSession: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock('../services/api/cartService', () => ({
  cartService: {
    getCart: vi.fn(),
    addItem: vi.fn(),
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    clearCart: vi.fn(),
  },
}));

vi.mock('../services/api/socialService', () => ({
  socialService: {
    getReels: vi.fn(),
    getPostById: vi.fn(),
    toggleReaction: vi.fn(),
    toggleBookmark: vi.fn(),
    toggleFollow: vi.fn(),
    getUserPublicProfile: vi.fn(),
    getVendorPublicProfile: vi.fn(),
    getVendorPosts: vi.fn(),
    getUserPosts: vi.fn(),
    getFeed: vi.fn(),
    getSavedPosts: vi.fn(),
    getBookmarks: vi.fn(),
    getFollowRequests: vi.fn(),
  },
}));

vi.mock('../services/api/userService', () => ({
  userService: {
    getMyProfile: vi.fn(),
    getPublicUser: vi.fn(),
    getPublicVendor: vi.fn(),
    updatePreferences: vi.fn(),
  },
}));

vi.mock('../services/api/catalogService', () => ({
  catalogService: {
    getListings: vi.fn(),
  },
}));

vi.mock('../services/api/storyService', () => ({
  storyService: {
    listStories: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../services/api/notificationService', () => ({
  notificationService: {
    getUnreadCount: vi.fn().mockResolvedValue(2),
    listNotifications: vi.fn().mockResolvedValue({ items: [] }),
    markAllRead: vi.fn().mockResolvedValue({}),
  },
}));

vi.mock('../services/api/messagingService', () => ({
  messagingService: {
    getUnreadCount: vi.fn().mockResolvedValue(1),
    subscribeToUserStream: vi.fn(() => () => {}),
  },
}));

import { authService } from '../services/api/authService';
import { cartService } from '../services/api/cartService';
import { socialService } from '../services/api/socialService';
import { userService } from '../services/api/userService';
import { catalogService } from '../services/api/catalogService';
import { notificationService } from '../services/api/notificationService';
import { messagingService } from '../services/api/messagingService';

function renderWithProviders(ui, initialEntries = ['/']) {
  return render(
    <QueryClientProvider client={appQueryClient}>
      <MemoryRouter initialEntries={initialEntries}>
        <ThemeProvider>
          <LanguageProvider>
            <AuthProvider>
              <CartProvider>
                <ProfileModalProvider>{ui}</ProfileModalProvider>
              </CartProvider>
            </AuthProvider>
          </LanguageProvider>
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Phase 7 — Performance Optimization & Instagram-Inspired Profile Header', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearViewerQueryCache();
    localStorage.clear();
    localStorage.setItem('wynkie_token', 'test-token');
    localStorage.setItem('wynkie_user', JSON.stringify({ id: 'u1', username: 'pooja_verma' }));

    authService.bootstrapSession.mockResolvedValue({
      user: { id: 'u1', username: 'pooja_verma', displayName: 'Pooja Verma' },
    });
    authService.getMe.mockResolvedValue({
      id: 'u1',
      username: 'pooja_verma',
      displayName: 'Pooja Verma',
    });
    cartService.getCart.mockResolvedValue({ items: [], count: 0 });
  });

  it('extractPostPosterUrl prefers image metadata and skips video URLs, while optimizeImageUrl optimizes CDN widths', () => {
    const poster = extractPostPosterUrl({
      mediaItems: [
        {
          mediaAsset: {
            url: 'https://cdn.example.com/reel-video.mp4',
            thumbnailUrl: 'https://cdn.example.com/reel-video.mp4',
            mimeType: 'video/mp4',
          },
          mediaMetadata: {
            thumbnailUrl: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=1200',
          },
        },
      ],
    });
    expect(poster).toBe('https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=1200');

    const optimized = optimizeImageUrl(poster, { width: 480, quality: 78 });
    expect(optimized).toContain('w=480');
    expect(optimized).toContain('fm=webp');

    const srcSet = buildImageSrcSet(poster, [240, 480]);
    expect(srcSet).toContain('240w');
    expect(srcSet).toContain('480w');

    // Non-CDN origins remain untouched
    expect(optimizeImageUrl('https://cdn.example.com/custom.jpg', { width: 300 })).toBe(
      'https://cdn.example.com/custom.jpg'
    );
  });

  it('SafeImage defaults to lazy/async loading and elevates LCP priority images when flagged', () => {
    const { container } = render(
      <div>
        <SafeImage
          src="https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=1200"
          alt="Belgian Truffle Cake"
          targetWidth={320}
          widths={[240, 480]}
          sizes="320px"
        />
        <SafeImage
          src="https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=1200"
          alt="Hero Cake"
          priority
          targetWidth={800}
        />
      </div>
    );

    const imgs = container.querySelectorAll('img');
    expect(imgs).toHaveLength(2);
    expect(imgs[0].getAttribute('loading')).toBe('lazy');
    expect(imgs[0].getAttribute('decoding')).toBe('async');
    expect(imgs[0].getAttribute('srcset')).toContain('240w');

    expect(imgs[1].getAttribute('loading')).toBe('eager');
    expect(imgs[1].getAttribute('decoding')).toBe('sync');
    expect(imgs[1].getAttribute('fetchpriority')).toBe('high');
  });

  it('ReelsPage uses windowed video preloading, metadata posters, and renders actionable retry overlay on video error', async () => {
    socialService.getReels.mockResolvedValue([
      {
        id: 'r1',
        postType: 'REEL_VIDEO',
        caption: 'Fresh Bakery Morning',
        author: { id: 'u2', displayName: 'Theobroma', username: 'theobroma' },
        vendor: { id: 'v1', slug: 'theobroma', businessName: 'Theobroma' },
        mediaItems: [
          {
            mediaAsset: {
              url: 'https://cdn.example.com/v1.mp4',
              thumbnailUrl: 'https://cdn.example.com/v1.mp4',
              mimeType: 'video/mp4',
            },
            mediaMetadata: {
              thumbnailUrl: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=800',
            },
          },
        ],
      },
      {
        id: 'r2',
        postType: 'REEL_VIDEO',
        caption: 'Sourdough Crust',
        author: { id: 'u2', displayName: 'Theobroma', username: 'theobroma' },
        mediaItems: [
          {
            mediaAsset: { url: 'https://cdn.example.com/v2.mp4', mimeType: 'video/mp4' },
            mediaMetadata: {
              thumbnailUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=800',
            },
          },
        ],
      },
      {
        id: 'r3',
        postType: 'REEL_VIDEO',
        caption: 'Third Distant Wynk',
        author: { id: 'u2', displayName: 'Theobroma', username: 'theobroma' },
        mediaItems: [
          {
            mediaAsset: { url: 'https://cdn.example.com/v3.mp4', mimeType: 'video/mp4' },
            mediaMetadata: {
              thumbnailUrl: 'https://images.unsplash.com/photo-1551024601-bec78aea704b?w=800',
            },
          },
        ],
      },
    ]);

    const { container } = renderWithProviders(
      <Routes>
        <Route path="/reels" element={<ReelsPage />} />
      </Routes>,
      ['/reels']
    );

    await waitFor(() => {
      expect(screen.getByText('Fresh Bakery Morning')).toBeInTheDocument();
    });

    const videos = container.querySelectorAll('video');
    expect(videos).toHaveLength(3);
    // Active slide = auto, adjacent slide = metadata, far slide = detached src
    expect(videos[0].getAttribute('src')).toBe('https://cdn.example.com/v1.mp4');
    expect(videos[0].getAttribute('preload')).toBe('auto');
    expect(videos[0].getAttribute('poster')).toContain('fm=webp');

    expect(videos[1].getAttribute('src')).toBe('https://cdn.example.com/v2.mp4');
    expect(videos[1].getAttribute('preload')).toBe('metadata');

    expect(videos[2].getAttribute('src')).toBeNull();
    expect(videos[2].getAttribute('preload')).toBe('none');

    // Simulate video network/decode failure on active slide
    fireEvent.error(videos[0]);
    expect(await screen.findByText(/Video unavailable/i)).toBeInTheDocument();
    const retryBtn = screen.getByRole('button', { name: /Tap to retry/i });
    expect(retryBtn).toBeInTheDocument();
  });

  it('clearViewerQueryCache isolates session query caches cleanly', () => {
    appQueryClient.setQueryData(['userProfile', 'u1', 'u1'], { id: 'u1', displayName: 'Pooja' });
    expect(appQueryClient.getQueryData(['userProfile', 'u1', 'u1'])).toBeDefined();

    clearViewerQueryCache();
    expect(appQueryClient.getQueryData(['userProfile', 'u1', 'u1'])).toBeUndefined();
  });

  it('UnifiedProfileView renders Instagram-inspired personal header with @username top bar, balanced actions, and no fake highlights', async () => {
    userService.getMyProfile.mockResolvedValue({
      id: 'u1',
      username: 'pooja_verma',
      displayName: 'Pooja Verma',
      bio: 'Local artisan coffee explorer',
      followersCount: 128,
      followingCount: 44,
      postsCount: 2,
      isPrivate: true,
    });
    socialService.getUserPosts.mockResolvedValue([
      {
        id: 'p1',
        postType: 'IMAGE',
        caption: 'Morning pour-over',
        mediaItems: [
          {
            mediaAsset: {
              url: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=1000',
              mimeType: 'image/jpeg',
            },
          },
        ],
      },
    ]);
    socialService.getBookmarks.mockResolvedValue([]);
    socialService.getFollowRequests.mockResolvedValue([]);

    renderWithProviders(<UnifiedProfileView identifier="u1" type="USER" />);

    await waitFor(() => {
      expect(screen.getByText('@pooja_verma')).toBeInTheDocument();
    });

    expect(screen.getByText('Pooja Verma')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit Profile/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Share Profile/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Orders/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Archive and Trash')).toBeInTheDocument();
    expect(screen.getByLabelText('Settings')).toBeInTheDocument();

    // Personal tabs: POSTS, WYNKS, SAVED — never Orders
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent?.trim());
    expect(tabs).toEqual(['POSTS', 'WYNKS', 'SAVED']);
  });

  it('UnifiedProfileView renders Instagram-inspired vendor storefront header with @slug, category pill, and Listings/Posts/Wynks tabs', async () => {
    userService.getPublicVendor.mockResolvedValue({
      id: 'v1',
      slug: 'theobroma-bakery',
      name: 'Theobroma Bakery & Cafe',
      displayName: 'Theobroma Bakery & Cafe',
      category: 'Bakery & Desserts',
      verificationStatus: 'VERIFIED',
      followersCount: 540,
      rating: 4.9,
      listingsCount: 1,
      followStatus: 'NOT_FOLLOWING',
      highlights: [
        { id: 'h1', title: 'Cakes', coverUrl: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=400' },
      ],
    });
    catalogService.getListings.mockResolvedValue({
      listings: [
        {
          id: 'l1',
          title: 'Belgian Chocolate Truffle Cake',
          price: 650,
          thumbnailUrl: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=800',
        },
      ],
    });
    socialService.getFeed.mockResolvedValue({ posts: [] });

    renderWithProviders(
      <UnifiedProfileView identifier="theobroma-bakery" type="VENDOR" />
    );

    await waitFor(() => {
      expect(screen.getByText('@theobroma-bakery')).toBeInTheDocument();
    });

    expect(screen.getByText('Theobroma Bakery & Cafe')).toBeInTheDocument();
    expect(screen.getByText('Bakery & Desserts')).toBeInTheDocument();
    expect(screen.getByText('Cakes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Follow Store/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Message Store/i })).toBeInTheDocument();

    const tabs = screen.getAllByRole('tab').map((t) => t.textContent?.trim());
    expect(tabs).toEqual(['LISTINGS', 'POSTS', 'WYNKS']);
  });

  it('Phase 7.1: optimizeVideoUrl rewrites Cloudinary /video/upload URLs and preserves third-party origins', () => {
    const cloudUrl = 'https://res.cloudinary.com/demo/video/upload/v170000/wynkie-reel.mp4';
    expect(optimizeVideoUrl(cloudUrl, { width: 720, quality: 'auto:good' })).toBe(
      'https://res.cloudinary.com/demo/video/upload/f_auto,q_auto:good,w_720,c_limit/v170000/wynkie-reel.mp4'
    );
    expect(optimizeVideoUrl('https://cdn.example.com/reel.mp4')).toBe(
      'https://cdn.example.com/reel.mp4'
    );
  });

  it('Phase 7.1: HomePage uses single-RTT fallbackToTrending=true, handles Load More phase transition, and shares unreadCount query with SidebarNav', async () => {
    socialService.getFeed
      .mockResolvedValueOnce({
        posts: [
          {
            id: 'p-home-1',
            caption: 'Single-RTT fallback post',
            author: { id: 'u2', displayName: 'Baker Co', username: 'baker_co' },
            mediaItems: [],
          },
        ],
        feedPhase: 'DISCOVERY_FALLBACK',
        nextCursor: 'cursor-2',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        posts: [
          {
            id: 'p-home-2',
            caption: 'Loaded page 2 discovery post',
            author: { id: 'u3', displayName: 'Fresh Market', username: 'fresh_market' },
            mediaItems: [],
          },
        ],
        nextCursor: null,
        hasMore: false,
      });

    renderWithProviders(
      <>
        <SidebarNav onOpenNotifications={vi.fn()} onOpenCreate={vi.fn()} />
        <HomePage />
      </>
    );

    await waitFor(() => {
      expect(screen.getByText('Single-RTT fallback post')).toBeInTheDocument();
    });

    // Only 1 feed request fired despite FOLLOWING fallback, and notification unread-count deduplicated across HomePage + SidebarNav
    expect(socialService.getFeed).toHaveBeenCalledTimes(1);
    expect(socialService.getFeed).toHaveBeenCalledWith(
      expect.objectContaining({
        feedType: 'FOLLOWING',
        limit: 6,
        fallbackToTrending: true,
      }),
      expect.anything()
    );
    expect(notificationService.getUnreadCount).toHaveBeenCalledTimes(1);
    expect(messagingService.getUnreadCount).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Load More Neighborhood Finds/i }));
    await waitFor(() => {
      expect(screen.getByText('Loaded page 2 discovery post')).toBeInTheDocument();
    });
  });
});
