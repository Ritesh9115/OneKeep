// =========================================================================
// WYNKIE SHOP — Phase 6 Priority 8 / Gate A Wynks Tests
// Covers Creator row, Three-dot menu, Report & Block actions,
// Hide product suggestions preference persistence, single product-bundle
// trigger, non-overlapping tiles vs caption, More/Less description expansion,
// Pause/Play hiding suggestions, direct primary Cart add + debounced server
// cart badge sync, and error handling without hardcoded demo reels.
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider, useCart } from '../context/CartContext';
import { ProfileModalProvider } from '../context/ProfileModalContext';
import { ReelsPage } from '../features/reels/ReelsPage';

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
    getComments: vi.fn(),
    addComment: vi.fn(),
    toggleCommentLike: vi.fn(),
    setCommentPinned: vi.fn(),
    deleteComment: vi.fn(),
    submitReport: vi.fn(),
    blockTarget: vi.fn(),
  },
}));

vi.mock('../services/api/userService', () => ({
  userService: {
    updateMyProfile: vi.fn(),
  },
}));

vi.mock('../services/api/catalogService', () => ({
  catalogService: {
    getListingById: vi.fn(),
  },
}));

import { authService } from '../services/api/authService';
import { cartService } from '../services/api/cartService';
import { socialService } from '../services/api/socialService';
import { userService } from '../services/api/userService';

const SAMPLE_WYNK = {
  id: 'wynk-uuid-1',
  postType: 'REEL_VIDEO',
  authorUserId: 'usr-creator-1',
  authorVendorId: 'vnd-bake-1',
  authorVendor: {
    id: 'vnd-bake-1',
    tradeName: 'Bake & Bloom',
    slug: 'bake-bloom',
    isVerified: true,
    logoUrl: 'https://cdn.example.com/bake-logo.png',
  },
  caption:
    'Fresh sourdough boules baked at dawn with stoneground heirloom wheat flour and organic rosemary butter.',
  likeCount: 24,
  commentCount: 3,
  hasLiked: false,
  isSaved: false,
  followStatus: 'NOT_FOLLOWING',
  mediaItems: [
    {
      mediaAsset: {
        url: 'https://cdn.example.com/wynk1.mp4',
        thumbnailUrl: 'https://cdn.example.com/wynk1-poster.jpg',
        mimeType: 'video/mp4',
      },
    },
  ],
  listingTags: [
    {
      id: 'tag-1',
      listing: {
        id: 'lst-sourdough',
        title: 'Country Sourdough Boule',
        price: 220,
        primaryVariantId: 'var-sourdough-1',
        branchId: 'br-bake-1',
        inStock: true,
        availableQty: 8,
        images: ['https://cdn.example.com/sourdough.jpg'],
        variants: [
          {
            id: 'var-sourdough-1',
            variantTitle: '750g Loaf',
            sellingPrice: 220,
            mrp: 250,
            branchId: 'br-bake-1',
            inStock: true,
            availableQty: 8,
          },
        ],
        vendor: {
          id: 'vnd-bake-1',
          tradeName: 'Bake & Bloom',
          slug: 'bake-bloom',
          isVerified: true,
        },
      },
    },
    {
      id: 'tag-2',
      listing: {
        id: 'lst-butter',
        title: 'Rosemary Cultured Butter',
        price: 140,
        primaryVariantId: 'var-butter-1',
        branchId: 'br-bake-1',
        inStock: true,
        availableQty: 5,
        images: ['https://cdn.example.com/butter.jpg'],
        variants: [
          {
            id: 'var-butter-1',
            variantTitle: '200g Tub',
            sellingPrice: 140,
            branchId: 'br-bake-1',
            inStock: true,
            availableQty: 5,
          },
        ],
      },
    },
  ],
};

const SECOND_WYNK = {
  id: 'wynk-uuid-2',
  postType: 'REEL_VIDEO',
  authorUserId: 'usr-creator-2',
  authorUser: {
    id: 'usr-creator-2',
    fullName: 'Rohan Tech',
    username: 'rohan_tech',
  },
  caption: 'Hands-on with custom braided USB-C fast charging cables tested for durability.',
  likeCount: 11,
  commentCount: 1,
  hasLiked: false,
  isSaved: false,
  followStatus: 'FOLLOWING',
  mediaItems: [
    {
      mediaAsset: {
        url: 'https://cdn.example.com/wynk2.mp4',
        thumbnailUrl: 'https://cdn.example.com/wynk2-poster.jpg',
        mimeType: 'video/mp4',
      },
    },
  ],
  listingTags: [],
};

const CartProbe = () => {
  const { cart, isOpen } = useCart();
  return (
    <div>
      <span data-testid="cart-badge-count">{cart.itemCount}</span>
      <span data-testid="cart-drawer-open">{isOpen ? 'open' : 'closed'}</span>
    </div>
  );
};

function renderWynks(route = '/reels') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <CartProvider>
              <ProfileModalProvider>
                <CartProbe />
                <Routes>
                  <Route path="/reels" element={<ReelsPage />} />
                  <Route path="/reels/:id" element={<ReelsPage />} />
                  <Route path="/wynks" element={<ReelsPage />} />
                  <Route path="/wynks/:id" element={<ReelsPage />} />
                </Routes>
              </ProfileModalProvider>
            </CartProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe('Phase 6 Priority 8 / Gate A — Wynks Commerce, Moderation & Layout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authService.getMe.mockResolvedValue({
      id: 'usr-viewer-1',
      fullName: 'Pooja Verma',
      username: 'pooja_v',
      hideWynksProductSuggestions: false,
    });
    cartService.getCart.mockResolvedValue({
      id: 'cart-1',
      items: [],
      itemCount: 0,
      subtotal: 0,
      currency: 'INR',
    });
    cartService.addItem.mockResolvedValue({
      id: 'cart-1',
      items: [{ id: 'ci-1', variantId: 'var-sourdough-1', quantity: 1 }],
      itemCount: 1,
      subtotal: 220,
      currency: 'INR',
    });
    socialService.getReels.mockResolvedValue([SAMPLE_WYNK, SECOND_WYNK]);
    socialService.getComments.mockResolvedValue([]);
  });

  it('loads real Wynks (no demo fallback), renders creator row, single floating product trigger, and no duplicate item-count pill', async () => {
    renderWynks();

    await waitFor(() => {
      expect(screen.getByText('Bake & Bloom')).toBeInTheDocument();
      expect(screen.getByText('@bake-bloom')).toBeInTheDocument();
    });

    // Only floating square tiles are visible as triggers — NO duplicate "2 items ->" CTA pill
    const sourdoughTile = screen.getByRole('button', {
      name: /open linked product bundle \(country sourdough boule\)/i,
    });
    expect(sourdoughTile).toBeInTheDocument();
    expect(screen.queryByText(/2 items/i)).toBeNull();

    // Expanding floating tile shows fanned cards with deterministic Primary badge
    fireEvent.click(sourdoughTile);
    await waitFor(() => {
      expect(screen.getByText('Linked Products (2)')).toBeInTheDocument();
      expect(screen.getByText('Primary')).toBeInTheDocument();
      expect(screen.getByText('Rosemary Cultured Butter')).toBeInTheDocument();
    });
  });

  it('hides floating product tiles on More description expansion & Pause, and restores on Less / Play', async () => {
    const { container } = renderWynks();

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /open linked product bundle \(country sourdough boule\)/i,
        })
      ).toBeInTheDocument();
    });

    // Expanding description hides product tiles immediately
    fireEvent.click(screen.getAllByRole('button', { name: /^more$/i })[0]);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^less$/i })).toBeInTheDocument();
      expect(
        screen.queryByRole('button', {
          name: /open linked product bundle \(country sourdough boule\)/i,
        })
      ).toBeNull();
    });

    // Collapsing description restores product tiles
    fireEvent.click(screen.getByRole('button', { name: /^less$/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /open linked product bundle \(country sourdough boule\)/i,
        })
      ).toBeInTheDocument();
    });

    // Clicking video pauses and hides floating tiles; clicking again resumes & restores
    const videoEl = container.querySelector('video');
    expect(videoEl).toBeTruthy();
    fireEvent.click(videoEl);
    await waitFor(() => {
      expect(
        screen.queryByRole('button', {
          name: /open linked product bundle \(country sourdough boule\)/i,
        })
      ).toBeNull();
    });

    fireEvent.click(videoEl);
    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /open linked product bundle \(country sourdough boule\)/i,
        })
      ).toBeInTheDocument();
    });
  });

  it('top-right Cart button validates & adds primary linked product directly without opening drawer and blocks rapid double taps', async () => {
    let resolveAdd;
    cartService.addItem.mockImplementation(
      () =>
        new Promise((res) => {
          resolveAdd = res;
        })
    );

    renderWynks();

    const addPrimaryBtn = await screen.findByRole('button', {
      name: /add country sourdough boule to cart/i,
    });

    // Rapid double click
    fireEvent.click(addPrimaryBtn);
    fireEvent.click(addPrimaryBtn);

    expect(cartService.addItem).toHaveBeenCalledTimes(1);
    expect(cartService.addItem).toHaveBeenCalledWith(
      'var-sourdough-1',
      1,
      'br-bake-1',
      undefined
    );

    // Resolve server add
    resolveAdd({
      id: 'cart-1',
      items: [{ id: 'ci-1', variantId: 'var-sourdough-1', quantity: 1 }],
      itemCount: 1,
      subtotal: 220,
      currency: 'INR',
    });

    await waitFor(() => {
      expect(screen.getByTestId('cart-badge-count').textContent).toBe('1');
      expect(screen.getByTestId('cart-drawer-open').textContent).toBe('closed');
      expect(screen.getByText(/added country sourdough boule to cart/i)).toBeInTheDocument();
    });
  });

  it('three-dot menu persists Hide product suggestions without disrupting Likes/Follow, submits Report, and Blocks creator', async () => {
    userService.updateMyProfile.mockResolvedValue({ hideWynksProductSuggestions: true });
    socialService.submitReport.mockResolvedValue({ isDuplicate: false, report: { id: 'rep-1' } });
    socialService.blockTarget.mockResolvedValue({ blocked: true });
    socialService.toggleReaction.mockResolvedValue({ isReacted: true, likeCount: 25 });

    renderWynks();

    await waitFor(() => {
      expect(screen.getByText('Bake & Bloom')).toBeInTheDocument();
    });

    // Open three-dot menu & hide product suggestions
    const optionsBtns = screen.getAllByRole('button', { name: /wynk options/i });
    fireEvent.click(optionsBtns[0]);
    fireEvent.click(await screen.findByRole('button', { name: /hide product suggestions/i }));

    await waitFor(() => {
      expect(userService.updateMyProfile).toHaveBeenCalledWith({
        hideWynksProductSuggestions: true,
      });
      expect(
        screen.queryByRole('button', {
          name: /open linked product bundle \(country sourdough boule\)/i,
        })
      ).toBeNull();
    });

    // Like action continues working normally while suggestions are hidden
    const likeBtns = screen.getAllByRole('button', { name: /^like$/i });
    fireEvent.click(likeBtns[0]);
    await waitFor(() => {
      expect(socialService.toggleReaction).toHaveBeenCalledWith('wynk-uuid-1', 'LIKE');
      expect(screen.getByText('25')).toBeInTheDocument();
    });

    // Open three-dot menu & submit Report via ReportContentModal
    fireEvent.click(screen.getAllByRole('button', { name: /wynk options/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /^report$/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: /report content/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /submit report/i }));
    await waitFor(() => {
      expect(socialService.submitReport).toHaveBeenCalledWith({
        targetType: 'SOCIAL_POST',
        targetId: 'wynk-uuid-1',
        reasonCategory: 'SPAM',
        details: null,
      });
      expect(screen.getByText('Report Received')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /^done$/i }));

    // Open three-dot menu & Block creator -> removes blocked creator's Wynks immediately
    fireEvent.click(screen.getAllByRole('button', { name: /wynk options/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /block creator/i }));
    fireEvent.click(await screen.findByRole('button', { name: /confirm block/i }));

    await waitFor(() => {
      expect(socialService.blockTarget).toHaveBeenCalledWith({
        targetId: 'vnd-bake-1',
        targetType: 'VENDOR',
      });
      expect(screen.queryByText('Bake & Bloom')).toBeNull();
      expect(screen.getByText('Rohan Tech')).toBeInTheDocument();
    });
  });

  it('surfaces honest error + retry state when backend reels request fails instead of falling back to mock data', async () => {
    socialService.getReels.mockRejectedValue(new Error('Service unreachable'));
    renderWynks();

    await waitFor(() => {
      expect(screen.getByText(/couldn't load wynks/i)).toBeInTheDocument();
      expect(screen.getByText('Service unreachable')).toBeInTheDocument();
    });

    socialService.getReels.mockResolvedValue([SECOND_WYNK]);
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText('Rohan Tech')).toBeInTheDocument();
    });
  });
});
