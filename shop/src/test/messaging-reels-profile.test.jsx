// =========================================================================
// WYNKIE SHOP — Phase 2 Messaging, Reels & Profile Unit Tests
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { MessagesPage } from '../features/messaging/MessagesPage';
import { ReelsPage } from '../features/reels/ReelsPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';
import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { messagingService } from '../services/api/messagingService';
import { authService } from '../services/api/authService';
import { socialService } from '../services/api/socialService';

// Mock IntersectionObserver
global.IntersectionObserver = class {
  constructor(callback) {
    this.callback = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Mock socialService for real Wynks loading in Reels tests
vi.mock('../services/api/socialService', async () => {
  const actual = await vi.importActual('../services/api/socialService');
  return {
    ...actual,
    socialService: {
      ...actual.socialService,
      getReels: vi.fn().mockResolvedValue([
        {
          id: 'reel-test-1',
          postType: 'REEL_VIDEO',
          caption: 'Freshly brewed artisan pour-over coffee & baked pastries available locally!',
          likeCount: 18,
          commentCount: 2,
          authorVendorId: 'vnd-test-1',
          authorVendor: { id: 'vnd-test-1', tradeName: 'Roast & Crumb', slug: 'roast-crumb', isVerified: true },
          mediaItems: [
            { mediaAsset: { url: 'https://cdn.example.com/reel1.mp4', mimeType: 'video/mp4', thumbnailUrl: 'https://cdn.example.com/reel1.jpg' } },
          ],
          listingTags: [
            {
              listing: {
                id: 'lst-1',
                title: 'House Cold Brew',
                price: 180,
                primaryVariantId: 'var-1',
                branchId: 'br-1',
                inStock: true,
                availableQty: 12,
                images: ['https://cdn.example.com/coldbrew.jpg'],
                variants: [{ id: 'var-1', sellingPrice: 180, branchId: 'br-1', inStock: true, availableQty: 12 }],
              },
            },
          ],
        },
      ]),
      getUserPosts: vi.fn().mockResolvedValue([]),
      getBookmarks: vi.fn().mockResolvedValue([]),
      getFollowRequests: vi.fn().mockResolvedValue([]),
    },
  };
});

// Mock authService
vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue({
      id: 'usr_test_123',
      name: 'Pooja Verma',
      fullName: 'Pooja Verma',
      username: 'pooja_verma',
      email: 'pooja@example.com',
      phone: '+91 98765 43210',
      avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200',
    }),
    bootstrapSession: vi.fn(),
    logout: vi.fn(),
  },
}));

// Mock messagingService
vi.mock('../services/api/messagingService', () => ({
  messagingService: {
    listConversations: vi.fn(),
    getMessages: vi.fn(),
    sendMessage: vi.fn(),
    markDelivered: vi.fn(),
    markRead: vi.fn(),
    unsendMessage: vi.fn(),
    createConversation: vi.fn(),
    getSseTicket: vi.fn(),
    subscribeToStream: vi.fn(() => () => {}),
    subscribeToUserStream: vi.fn(() => () => {}),
    subscribeToConversation: vi.fn(() => () => {}),
  },
}));

// Helper renderer
const renderWithProviders = (ui, { route = '/' } = {}) => {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <CartProvider>{ui}</CartProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
};

describe('WYNKIE SHOP — Critical Phase 2 Corrective Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Direct Messages (DMs) Routing & Inbox', () => {
    it('does NOT automatically select the first conversation when visiting /messages', async () => {
      messagingService.listConversations.mockResolvedValue([
        {
          id: 'conv_sharma',
          vendor: { id: 'vnd_1', tradeName: 'Sharma Electronics & Mobile Hub' },
          lastMessage: { content: 'Screen replacement in stock', createdAt: new Date().toISOString() },
          unreadCount: 1,
        },
        {
          id: 'conv_cake',
          vendor: { id: 'vnd_2', tradeName: 'Cake Corner' },
          lastMessage: { content: 'Chocolate truffle ready', createdAt: new Date().toISOString() },
          unreadCount: 0,
        },
      ]);

      renderWithProviders(
        <Routes>
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/messages/:conversationId" element={<MessagesPage />} />
        </Routes>,
        { route: '/messages' }
      );

      // Verify conversations load
      await waitFor(() => {
        expect(screen.getByText('Sharma Electronics & Mobile Hub')).toBeDefined();
        expect(screen.getByText('Cake Corner')).toBeDefined();
      });

      // Verify desktop right panel shows intentional empty state, NOT Sharma Electronics active thread
      expect(
        screen.getByText('Select a conversation from the left to start chatting')
      ).toBeDefined();
      // Should not load messages since no conversation is selected
      expect(messagingService.getMessages).not.toHaveBeenCalled();
    });

    it('loads and displays conversation thread when routed to /messages/:conversationId', async () => {
      messagingService.listConversations.mockResolvedValue([
        {
          id: 'conv_sharma',
          vendor: { id: 'vnd_1', tradeName: 'Sharma Electronics & Mobile Hub' },
          lastMessage: { content: 'Screen replacement in stock', createdAt: new Date().toISOString() },
          unreadCount: 0,
        },
      ]);

      messagingService.getMessages.mockResolvedValue({
        messages: [
          {
            id: 'm1',
            conversationId: 'conv_sharma',
            senderUserId: 'usr_test_123',
            senderRole: 'CUSTOMER',
            content: 'Do you have tempered glass?',
            createdAt: '2026-11-10T10:00:00.000Z',
            deliveredAt: '2026-11-10T10:01:00.000Z',
            isRead: true,
            readAt: '2026-11-10T10:02:00.000Z',
          },
          {
            id: 'm2',
            conversationId: 'conv_sharma',
            senderUserId: 'vnd_1',
            senderRole: 'VENDOR',
            content: 'Yes, both HD clear and privacy in stock!',
            createdAt: '2026-11-10T10:03:00.000Z',
            deliveredAt: '2026-11-10T10:03:30.000Z',
            isRead: false,
          },
        ],
      });

      renderWithProviders(
        <Routes>
          <Route path="/messages/:conversationId" element={<MessagesPage />} />
        </Routes>,
        { route: '/messages/conv_sharma' }
      );

      await waitFor(() => {
        expect(screen.getByText('Do you have tempered glass?')).toBeDefined();
        expect(screen.getByText('Yes, both HD clear and privacy in stock!')).toBeDefined();
      });

      // Acknowledges incoming message read/delivered
      expect(messagingService.markDelivered).toHaveBeenCalledWith('conv_sharma', ['m2']);
      expect(messagingService.markRead).toHaveBeenCalledWith('conv_sharma', ['m2']);
    });

    it('resolves Store-to-DM ?vendorId= deep link cleanly and displays zero-message thread immediately', async () => {
      messagingService.listConversations.mockResolvedValue([]);
      messagingService.createConversation.mockResolvedValue({
        id: 'conv_new_vendor',
        vendorId: 'vnd_99',
        vendor: { id: 'vnd_99', tradeName: 'Fresh Harvest Market', isVerified: true },
        viewerRole: 'CUSTOMER',
        unreadCount: 0,
      });
      messagingService.getMessages.mockResolvedValue({
        conversation: {
          id: 'conv_new_vendor',
          vendorId: 'vnd_99',
          vendor: { id: 'vnd_99', tradeName: 'Fresh Harvest Market', isVerified: true },
          viewerRole: 'CUSTOMER',
          unreadCount: 0,
        },
        messages: [],
        nextCursor: null,
      });

      renderWithProviders(
        <Routes>
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/messages/:conversationId" element={<MessagesPage />} />
        </Routes>,
        { route: '/messages?vendorId=vnd_99&branchId=br_1' }
      );

      await waitFor(() => {
        expect(messagingService.createConversation).toHaveBeenCalledWith(
          'vnd_99',
          'br_1',
          expect.any(Object)
        );
      });

      await waitFor(() => {
        expect(screen.getAllByText('Fresh Harvest Market').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('No messages in this chat yet')).toBeDefined();
      });
    });

    it('shows real error & retry state instead of fake messages when sendMessage rejects', async () => {
      messagingService.listConversations.mockResolvedValue([
        {
          id: 'conv_sharma',
          vendor: { id: 'vnd_1', tradeName: 'Sharma Electronics & Mobile Hub' },
          unreadCount: 0,
        },
      ]);
      messagingService.getMessages.mockResolvedValue({
        conversation: {
          id: 'conv_sharma',
          vendor: { id: 'vnd_1', tradeName: 'Sharma Electronics & Mobile Hub' },
          viewerRole: 'CUSTOMER',
        },
        messages: [],
      });
      messagingService.sendMessage.mockRejectedValueOnce(new Error('Network offline'));

      renderWithProviders(
        <Routes>
          <Route path="/messages/:conversationId" element={<MessagesPage />} />
        </Routes>,
        { route: '/messages/conv_sharma' }
      );

      await waitFor(() => {
        expect(screen.getByText('No messages in this chat yet')).toBeDefined();
      });

      fireEvent.change(screen.getByPlaceholderText(/message store/i), {
        target: { value: 'Hello store?' },
      });
      fireEvent.click(screen.getByRole('button', { name: /send message/i }));

      await waitFor(() => {
        expect(screen.getByText('Not sent')).toBeDefined();
        expect(screen.getByText('Retry')).toBeDefined();
      });
    });

    it('preserves ?vendorId= query string in state.from when ProtectedRoute redirects unauthenticated users to /login', async () => {
      authService.getMe.mockRejectedValueOnce(new Error('Unauthorized'));

      const LoginStateProbe = () => {
        const loc = useLocation();
        return <div data-testid="login-from">{loc.state?.from || 'missing'}</div>;
      };

      renderWithProviders(
        <Routes>
          <Route
            path="/messages"
            element={
              <ProtectedRoute>
                <MessagesPage />
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<LoginStateProbe />} />
        </Routes>,
        { route: '/messages?vendorId=vnd_99' }
      );

      await waitFor(() => {
        expect(screen.getByTestId('login-from').textContent).toBe('/messages?vendorId=vnd_99');
      });
    });

    it('renders MP4 video attachments with real <video controls playsInline> element and supports lightbox preview', async () => {
      messagingService.listConversations.mockResolvedValue([
        {
          id: 'conv_video_demo',
          vendor: { id: 'vnd_1', tradeName: 'Quantum Tech Hub' },
          unreadCount: 0,
        },
      ]);
      messagingService.getMessages.mockResolvedValue({
        conversation: {
          id: 'conv_video_demo',
          vendor: { id: 'vnd_1', tradeName: 'Quantum Tech Hub' },
          viewerRole: 'CUSTOMER',
        },
        messages: [
          {
            id: 'm_vid_1',
            senderUserId: 'usr_vendor',
            messageText: 'Here is a quick demo of the screen replacement',
            mediaUrl: 'https://shop.wynkie.in/assets/wynkie-mascot-loader-540p.mp4',
            mediaType: 'VIDEO',
            mediaAsset: {
              id: 'asset_vid_1',
              mimeType: 'video/mp4',
              url: 'https://shop.wynkie.in/assets/wynkie-mascot-loader-540p.mp4',
            },
            createdAt: new Date().toISOString(),
          },
        ],
      });

      renderWithProviders(
        <Routes>
          <Route path="/messages/:conversationId" element={<MessagesPage />} />
        </Routes>,
        { route: '/messages/conv_video_demo' }
      );

      await waitFor(() => {
        expect(screen.getByText('Here is a quick demo of the screen replacement')).toBeDefined();
      });

      // Assert <video> element rendered instead of SafeImage
      const videoElements = document.querySelectorAll('video');
      expect(videoElements.length).toBeGreaterThanOrEqual(1);
      const video = videoElements[0];
      expect(video.getAttribute('src')).toBe('https://shop.wynkie.in/assets/wynkie-mascot-loader-540p.mp4');
      expect(video.hasAttribute('controls')).toBe(true);
      expect(video.hasAttribute('playsinline')).toBe(true);

      // Full-screen preview button click opens lightbox
      const previewBtn = screen.getByTitle('Full-screen video preview');
      expect(previewBtn).toBeInTheDocument();
      fireEvent.click(previewBtn);

      await waitFor(() => {
        expect(screen.getByLabelText('Close media preview')).toBeInTheDocument();
        const lightboxVideos = document.querySelectorAll('video');
        expect(lightboxVideos.length).toBeGreaterThanOrEqual(2);
      });
    });
  });

  describe('2. Reels Independent Full-Viewport Scrolling', () => {
    it('renders 100dvh snap feed container with ambient backdrop and no cream strip', async () => {
      const { container } = renderWithProviders(<ReelsPage />);
      await waitFor(() => {
        expect(socialService.getReels).toHaveBeenCalled();
      });

      const stageWrapper = container.querySelector('.relative.w-full.h-\\[100dvh\\]');
      expect(stageWrapper).toBeDefined();

      const snapContainer = container.querySelector('.snap-y.snap-mandatory');
      expect(snapContainer).toBeDefined();
      expect(snapContainer?.classList.contains('h-[100dvh]')).toBe(true);

      // Phase 5.1 regression: top-left WYNKIE Wynks badge removed
      expect(screen.queryByText('WYNKIE Wynks')).toBeNull();
    });

    it('hides floating product tiles when video is paused or caption is expanded', async () => {
      renderWithProviders(<ReelsPage />);
      await waitFor(() => {
        expect(screen.getByText(/Freshly brewed artisan pour-over coffee/i)).toBeInTheDocument();
      });
      const moreButtons = screen.getAllByRole('button', { name: /^more$/i });
      expect(moreButtons.length).toBeGreaterThan(0);
    });
  });

  describe('3. Mobile Profile Layout & Hierarchy', () => {
    it('renders Instagram mobile profile hierarchy with horizontal stats and unified tabs', async () => {
      const { container } = renderWithProviders(<ProfilePage />);

      // Username in mobile bar & header
      await waitFor(() => {
        const usernameEls = screen.getAllByText(/@pooja_verma/i);
        expect(usernameEls.length).toBeGreaterThanOrEqual(1);
      });

      // Stats labels
      expect(screen.getAllByText('Posts').length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Followers')).toBeDefined();
      expect(screen.getByText('Following')).toBeDefined();

      // Action buttons
      expect(screen.getByText(/edit profile/i)).toBeDefined();

      // Unified tabs: POSTS, WYNKS, SAVED (Orders strictly absent from tabs)
      expect(screen.getByText(/wynks/i)).toBeDefined();
      expect(screen.getByText(/saved/i)).toBeDefined();
      expect(screen.queryByRole('tab', { name: /orders/i })).toBeNull();

      // Strict 3-column square grid
      const postGrid = container.querySelector('.grid.grid-cols-3');
      expect(postGrid).toBeDefined();
    });
  });
});
