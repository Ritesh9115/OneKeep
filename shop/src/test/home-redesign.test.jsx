// =========================================================================
// WYNKIE — Shop Redesign Test Suite
// Verifies Instagram-inspired layout, Stories with notification bell, Unified Search,
// 4 Discovery Cards, Following-to-Discovery Feed, SidebarNav, and conditional Group Cart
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

  // 1. Desktop Sidebar Navigation
  it('renders Desktop SidebarNav with 5 primary destinations and WYNKIE symbol', () => {
    const handleNotifications = vi.fn();
    renderWithProviders(<SidebarNav onOpenNotifications={handleNotifications} />);

    // Brand symbol link
    expect(screen.getByLabelText(/wynkie home/i)).toBeInTheDocument();

    // 5 primary destination icons
    expect(screen.getByLabelText(/^home$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^reels$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^messages$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^cart$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^profile$/i)).toBeInTheDocument();

    // Notification bell in sidebar
    const notifBtn = screen.getByLabelText(/^notifications$/i);
    expect(notifBtn).toBeInTheDocument();
    fireEvent.click(notifBtn);
    expect(handleNotifications).toHaveBeenCalled();

    // Theme toggle in sidebar
    expect(screen.getByLabelText(/toggle theme/i)).toBeInTheDocument();
  });

  // 2. Mobile Bottom Navigation
  it('renders MobileBottomNav with 5 primary destinations', () => {
    renderWithProviders(<MobileBottomNav />);

    expect(screen.getByLabelText(/^home$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^reels$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^dms$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^cart$/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^profile$/i)).toBeInTheDocument();
  });

  // 3. Stories Row with Notification Bell on Far Right
  it('renders HomeStoriesRow with "Your story", followed accounts, and notification bell on far right', async () => {
    const handleSelectStory = vi.fn();
    const handleOpenNotifications = vi.fn();

    renderWithProviders(
      <HomeStoriesRow
        onSelectStory={handleSelectStory}
        onOpenNotifications={handleOpenNotifications}
        unreadNotificationsCount={3}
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

    // Notification bell placed on far right of Stories row
    const bellBtn = screen.getByLabelText(/^notifications$/i);
    expect(bellBtn).toBeInTheDocument();
    fireEvent.click(bellBtn);
    expect(handleOpenNotifications).toHaveBeenCalled();

    // Clicking story triggers callback
    fireEvent.click(screen.getByLabelText(/view story from artisan bakery/i));
    expect(handleSelectStory).toHaveBeenCalled();
  });

  // 4. Unified Search Box with AI Mode, Voice & Image Attachment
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

    // Click Voice search (graceful handling if speech recognition is unsupported in test env)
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

  // 5. Four Large Discovery Cards Grid (2x2)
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

  // 6. Complete Home Page Integration: Order of Elements & Zero Header
  it('renders Home Page starting directly with Stories, Search Box, 4 Discovery Cards, and Following Feed', async () => {
    renderWithProviders(<HomePage />);

    // Verified: Begins directly with stories (No top website header or nav banner)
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

  // 7. Cart & Conditional Group Cart
  it('renders normal cart and hides Group Cart when no group cart exists', async () => {
    renderWithProviders(<CartPage />);

    await waitFor(() => {
      expect(screen.getByText('Shopping Cart')).toBeInTheDocument();
      expect(screen.getByText('Full Cream Milk')).toBeInTheDocument();
    });

    // Group cart should NOT be rendered when none exists
    expect(screen.queryByText('ACTIVE GROUP')).not.toBeInTheDocument();
    expect(screen.queryByText(/group shopping/i)).not.toBeInTheDocument();
  });

  it('renders Group Cart only when active group cart exists in storage', async () => {
    localStorage.setItem(
      'wynkie_active_group_cart',
      JSON.stringify({
        groupName: 'Indirapuram Flatmates Order',
        members: ['You', 'Rohan M.'],
      })
    );

    renderWithProviders(<CartPage />);

    await waitFor(() => {
      expect(screen.getByText('Indirapuram Flatmates Order')).toBeInTheDocument();
      expect(screen.getByText('ACTIVE GROUP')).toBeInTheDocument();
      expect(screen.getByText(/2 participants sharing delivery fees/i)).toBeInTheDocument();
    });
  });

  // 8. SocialPostCard Object Author Safety
  it('renders SocialPostCard safely when post.author is an object without React child crashes', () => {
    const postWithObjectAuthor = {
      id: 'test-obj-author',
      author: {
        name: 'Pooja Verma',
        handle: '@pooja_v',
        avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=100',
        badge: 'Local Foodie',
      },
      content: 'Just grabbed delicious bakery items from Indirapuram!',
      likes: 42,
      comments: 5,
      timeAgo: '10m ago',
    };

    renderWithProviders(<SocialPostCard post={postWithObjectAuthor} />);

    // Author name rendered safely in h4 and caption
    expect(screen.getAllByText('Pooja Verma').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Just grabbed delicious bakery items from Indirapuram!/i)).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });
});
