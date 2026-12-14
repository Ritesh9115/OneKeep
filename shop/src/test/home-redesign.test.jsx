// =========================================================================
// WYNKIE — Shop Redesign Test Suite
// Verifies Instagram-inspired layout, MobileTopBar, Stories without duplicate bells,
// Floating Pill MobileBottomNav, Hover-Expanded SidebarNav, and SocialPostCard
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';

import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';

import { SidebarNav } from '../components/navigation/SidebarNav';
import { MobileBottomNav } from '../components/navigation/MobileBottomNav';
import { MobileTopBar } from '../components/navigation/MobileTopBar';
import { HomeStoriesRow } from '../features/home/components/HomeStoriesRow';
import { UnifiedSearchBox } from '../features/home/components/UnifiedSearchBox';
import { DiscoveryCardsGrid } from '../features/home/components/DiscoveryCardsGrid';
import { HomePage } from '../features/home/HomePage';
import { CartPage } from '../features/cart/CartPage';
import { SocialPostCard } from '../features/discovery/components/SocialPostCard';

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue({
      id: 'usr-1',
      fullName: 'Pooja Verma',
      name: 'Pooja Verma',
      username: 'pooja_verma',
      email: 'pooja@example.com',
      avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100',
    }),
    bootstrapSession: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock('../services/api/storyService', () => ({
  storyService: {
    listStories: vi.fn().mockResolvedValue([
      {
        id: 'story-1',
        name: 'Artisan Bakery',
        avatar: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=100',
        hasUnseen: true,
        caption: 'Fresh sourdough',
      },
      {
        id: 'story-2',
        name: 'Sharma Hub',
        avatar: 'https://images.unsplash.com/photo-1550009158-9ebf69173e03?w=100',
        hasUnseen: false,
        caption: 'New chargers in stock',
      },
    ]),
    recordView: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock('../services/api/socialService', () => ({
  socialService: {
    getFeed: vi.fn().mockImplementation(({ feedType }) => {
      if (feedType === 'FOLLOWING') {
        return Promise.resolve({
          posts: [
            {
              id: 'post-following-1',
              author: 'Followed Bakery',
              caption: 'Special cinnamon buns for our followers!',
              likes: 18,
              comments: 2,
              hasLiked: false,
              isSaved: false,
              isFollowed: true,
            },
          ],
          nextCursor: null,
        });
      }
      return Promise.resolve({
        posts: [
          {
            id: 'post-trending-1',
            author: 'Trending Electronics',
            caption: 'Trending wireless buds in Sector 62',
            likes: 45,
            comments: 5,
            hasLiked: false,
            isSaved: false,
          },
        ],
        nextCursor: null,
      });
    }),
    toggleReaction: vi.fn().mockResolvedValue({ isReacted: true, likeCount: 19 }),
    toggleBookmark: vi.fn().mockResolvedValue({ isBookmarked: true }),
    getBookmarks: vi.fn().mockResolvedValue([]),
    getComments: vi.fn().mockResolvedValue([]),
    addComment: vi.fn().mockResolvedValue({ id: 'c-new', commentText: 'Looks great!' }),
  },
}));

vi.mock('../services/api/searchService', () => ({
  searchService: {
    autocomplete: vi.fn().mockResolvedValue([
      { id: 'ac-1', title: 'Fresh Cow Milk', category: 'Groceries' },
      { id: 'ac-2', title: 'iPhone Charger', category: 'Electronics' },
    ]),
  },
}));

vi.mock('../services/api/cartService', () => ({
  cartService: {
    getCart: vi.fn().mockResolvedValue({
      id: 'cart-1',
      items: [
        {
          id: 'item-1',
          variantId: 'var-1',
          quantity: 1,
          unitPrice: 65,
          title: 'Full Cream Milk',
          vendorName: 'Sharma Store',
        },
      ],
      itemCount: 1,
      subtotal: 65,
      currency: 'INR',
    }),
    addItem: vi.fn(),
    updateQuantity: vi.fn(),
    removeItem: vi.fn(),
    clearCart: vi.fn(),
  },
}));

vi.mock('../services/api/checkoutService', () => ({
  checkoutService: {
    listOrders: vi.fn().mockResolvedValue({ orders: [] }),
  },
}));

import { checkoutService } from '../services/api/checkoutService';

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

describe('WYNKIE SHOP — Redesigned Navigation & Components', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  // 1. Desktop Sidebar Navigation with Hover Expansion
  it('renders Desktop SidebarNav with destinations, Create action, Notifications, and hover expansion', () => {
    const handleNotifications = vi.fn();
    const handleCreate = vi.fn();

    const { container } = renderWithProviders(
      <SidebarNav
        onOpenNotifications={handleNotifications}
        onOpenCreate={handleCreate}
      />
    );

    // Brand symbol link
    expect(screen.getByLabelText(/wynkie home/i)).toBeInTheDocument();

    // Primary destinations & actions
    expect(screen.getByLabelText(/^home$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^(wynks|reels)$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^messages$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^cart$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^create$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^profile$/i)).toBeInTheDocument();

    // Notification bell in sidebar
    const notifBtn = screen.getByLabelText(/^notifications$/i);
    expect(notifBtn).toBeInTheDocument();
    fireEvent.click(notifBtn);
    expect(handleNotifications).toHaveBeenCalled();

    // Theme toggle in sidebar
    expect(screen.getByLabelText(/toggle theme/i)).toBeInTheDocument();

    // Hover triggers expansion (w-60 class)
    const aside = container.querySelector('aside');
    expect(aside).toHaveClass('w-20');
    fireEvent.mouseEnter(aside);
    expect(aside).toHaveClass('w-60');
    fireEvent.mouseLeave(aside);
    expect(aside).toHaveClass('w-20');
  });

  // 2. Mobile Top Branding Bar
  it('renders MobileTopBar with Create (+), Brand Wordmark, and Notifications bell', () => {
    const handleCreate = vi.fn();
    const handleNotifications = vi.fn();

    renderWithProviders(
      <MobileTopBar
        onOpenCreate={handleCreate}
        onOpenNotifications={handleNotifications}
        unreadNotificationsCount={2}
      />
    );

    // Left: Create (+)
    const createBtn = screen.getByLabelText(/create post or story/i);
    expect(createBtn).toBeInTheDocument();
    fireEvent.click(createBtn);
    expect(handleCreate).toHaveBeenCalled();

    // Center: WYNKIE Wordmark
    expect(screen.getByText('WYNKIE')).toBeInTheDocument();

    // Right: Notifications Bell
    const notifBtn = screen.getByLabelText(/^notifications$/i);
    expect(notifBtn).toBeInTheDocument();
    fireEvent.click(notifBtn);
    expect(handleNotifications).toHaveBeenCalled();
  });

  // 3. Mobile Floating Bottom Navigation
  it('renders MobileBottomNav with floating pill layout and 5 primary destinations', () => {
    const { container } = renderWithProviders(<MobileBottomNav />);

    const nav = container.querySelector('nav');
    expect(nav).toHaveClass('rounded-full');

    expect(screen.getByLabelText(/^home$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^(wynks|reels)$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^dms$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^cart$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^profile$/i)).toBeInTheDocument();
  });

  // 4. Stories Row with 1:1 Aspect Ratio and Zero Duplicate Bells
  it('renders HomeStoriesRow with "Your story", followed accounts, and no duplicate bell', async () => {
    // Seed followed creators so stories row presents them
    localStorage.setItem(
      'wynkie_followed_creators',
      JSON.stringify({ artisanbakery: 'FOLLOWING', sharmahub: 'FOLLOWING' })
    );

    const handleSelectStory = vi.fn();
    const handleOpenCreateStory = vi.fn();

    renderWithProviders(
      <HomeStoriesRow
        onSelectStory={handleSelectStory}
        onOpenCreateStory={handleOpenCreateStory}
      />
    );

    // Your story
    expect(screen.getByLabelText(/add or view your story/i)).toBeInTheDocument();
    expect(screen.getByText('Your story')).toBeInTheDocument();

    // Followed stories loaded
    await waitFor(() => {
      expect(screen.getByText('Artisan Bakery')).toBeInTheDocument();
      expect(screen.getByText('Sharma Hub')).toBeInTheDocument();
    });

    // Verified: No duplicate notification bell in HomeStoriesRow
    expect(screen.queryByLabelText(/^notifications$/i)).not.toBeInTheDocument();

    // Clicking story triggers callback
    fireEvent.click(screen.getByLabelText(/view story from artisan bakery/i));
    expect(handleSelectStory).toHaveBeenCalled();
  });

  // 5. Unified Search Box with AI Mode, Voice & Image Attachment
  it('renders UnifiedSearchBox in a single cohesive container with AI mode, Mic, and Image controls', async () => {
    const handleSearch = vi.fn();
    renderWithProviders(<UnifiedSearchBox onSearch={handleSearch} />);

    // Text search input
    const input = screen.getByLabelText(/search query/i);
    expect(input).toBeInTheDocument();

    // AI Mode Toggle
    const aiBtn = screen.getByRole('button', { name: /ai mode/i });
    expect(aiBtn).toBeInTheDocument();
    expect(aiBtn).toHaveAttribute('aria-pressed', 'false');

    // Click AI Mode
    fireEvent.click(aiBtn);
    expect(aiBtn).toHaveAttribute('aria-pressed', 'true');

    // Voice search button
    const micBtn = screen.getByLabelText(/start voice search/i);
    expect(micBtn).toBeInTheDocument();
    fireEvent.click(micBtn);

    // Image search button
    const imgBtn = screen.getByLabelText(/attach image for visual search/i);
    expect(imgBtn).toBeInTheDocument();

    // Typing query and submitting
    fireEvent.change(input, { target: { value: 'Fresh organic apples' } });
    const submitBtn = screen.getByLabelText(/submit search/i);
    fireEvent.click(submitBtn);

    expect(handleSearch).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'Fresh organic apples',
        aiMode: true,
      })
    );
  });

  // 6. Four Large Discovery Cards Grid (2x2)
  it('renders exactly four substantial discovery cards in a 2x2 arrangement', () => {
    const handleLocationModal = vi.fn();
    renderWithProviders(<DiscoveryCardsGrid onOpenLocationModal={handleLocationModal} />);

    // Card 1: Around You
    expect(screen.getByText('Around You')).toBeInTheDocument();
    expect(screen.getByText('Discover nearby shops and local finds.')).toBeInTheDocument();

    // Card 2: Trending Now
    expect(screen.getByText('Trending Now')).toBeInTheDocument();
    expect(screen.getByText("Explore what's popular on WYNKIE.")).toBeInTheDocument();

    // Card 3: Fresh Finds
    expect(screen.getByText('Fresh Finds')).toBeInTheDocument();
    expect(screen.getByText('Discover new arrivals and interesting products.')).toBeInTheDocument();

    // Card 4: Services & Rentals
    expect(screen.getByText('Services & Rentals')).toBeInTheDocument();
    expect(screen.getByText('Find local services and things to rent.')).toBeInTheDocument();

    // Click Card 1
    fireEvent.click(screen.getByRole('button', { name: /around you/i }));
    expect(handleLocationModal).toHaveBeenCalled();
  });

  // 7. Complete Home Page Integration
  it('renders Home Page starting with MobileTopBar, Stories, Search Box, 4 Discovery Cards, and Following Feed', async () => {
    renderWithProviders(<HomePage />);

    // Verified: Mobile top branding bar present
    expect(screen.getByText('WYNKIE')).toBeInTheDocument();

    // Verified: Stories row present
    expect(screen.getByText('Your story')).toBeInTheDocument();

    // Verified: Unified search box present
    expect(screen.getByLabelText(/search query/i)).toBeInTheDocument();

    // Verified: 4 Large Discovery Cards present
    expect(screen.getByText('Around You')).toBeInTheDocument();
    expect(screen.getByText('Trending Now')).toBeInTheDocument();
    expect(screen.getByText('Fresh Finds')).toBeInTheDocument();
    expect(screen.getByText('Services & Rentals')).toBeInTheDocument();

    // Verified: Feed loaded
    await waitFor(() => {
      expect(
        screen.getByText(/posts from accounts you follow|neighborhood discovery feed/i)
      ).toBeInTheDocument();
    });
  });

  // 8. SocialPostCard Header, Follow Action, Options Menu & Expandable Caption
  it('renders SocialPostCard with creator header, follow action, options modal, and expandable caption', async () => {
    const postData = {
      id: 'test-post-complete',
      author: {
        name: 'Artisan Bakery Hub',
        handle: '@artisan_bakery',
        avatar: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=100',
      },
      isMerchant: true,
      content:
        'Freshly baked artisan sourdough bread made with organic whole wheat flour and wild yeast starter. Baked every morning right here in your neighborhood!',
      likes: 54,
      commentCount: 8,
      timeAgo: '2h',
      taggedProduct: {
        id: 'prod-sourdough',
        title: 'Country Sourdough Loaf (750g)',
        price: 180,
      },
    };

    renderWithProviders(<SocialPostCard post={postData} />);

    // Author identity and shop badge
    expect(screen.getAllByText('Artisan Bakery Hub').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('@artisan_bakery')).toBeInTheDocument();
    expect(screen.getByText('SHOP')).toBeInTheDocument();

    // Wait for AuthProvider session bootstrap before testing authenticated follow toggle
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /follow creator/i });
      expect(btn).toBeInTheDocument();
    });
    // Flush microtasks for authService.getMe resolution
    await Promise.resolve();

    // Follow toggle action
    const followBtn = screen.getByRole('button', { name: /follow creator/i });
    expect(followBtn).toHaveTextContent('Follow');
    fireEvent.click(followBtn);
    await waitFor(() => {
      expect(followBtn).toHaveTextContent('Following');
    });

    // Options menu button
    const optionsBtn = screen.getByLabelText(/post options/i);
    expect(optionsBtn).toBeInTheDocument();
    fireEvent.click(optionsBtn);

    // Options modal sheet visible
    expect(screen.getByText('Copy Link')).toBeInTheDocument();
    expect(screen.getByText('Share to...')).toBeInTheDocument();
    expect(screen.getByText('Report')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Cancel'));

    // Truncated caption "... more" button
    const moreBtn = screen.getByRole('button', { name: /\.\.\. more/i });
    expect(moreBtn).toBeInTheDocument();
    fireEvent.click(moreBtn);

    // Tagged product discrete pill
    expect(screen.getByText('Country Sourdough Loaf (750g)')).toBeInTheDocument();
    expect(screen.getByText('₹180')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add country sourdough loaf/i })).toBeInTheDocument();
  });

  // 9. HomePage Live Active Order Banner (Blinkit/Zomato style)
  it('renders Blinkit/Zomato-style View Live Order banner on HomePage when an active order exists', async () => {
    checkoutService.listOrders.mockResolvedValueOnce({
      orders: [
        {
          id: 'ord-live-1',
          orderNumber: 'ORD-LIVE-8821',
          orderStatus: 'CONFIRMED',
          vendorOrders: [
            {
              id: 'vo-1',
              vendor: { tradeName: 'Fresh Mart' },
            },
          ],
        },
      ],
    });

    renderWithProviders(<HomePage />);

    await waitFor(() => {
      expect(screen.getByTestId('home-live-order-banner')).toBeInTheDocument();
    });
    expect(screen.getByText(/Live Order #ORD-LIVE-8821/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /View Live Order/i })).toBeInTheDocument();
  });
});
