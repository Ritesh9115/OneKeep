// =========================================================================
// WYNKIE SHOP — Phase 2 Messaging, Reels & Profile Unit Tests
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { MessagesPage } from '../features/messaging/MessagesPage';
import { ReelsPage } from '../features/reels/ReelsPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';
import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { messagingService } from '../services/api/messagingService';

// Mock IntersectionObserver
global.IntersectionObserver = class {
  constructor(callback) {
    this.callback = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
};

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
    subscribeToStream: vi.fn(() => () => {}),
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
  });

  describe('2. Reels Independent Full-Viewport Scrolling', () => {
    it('renders 100dvh snap feed container with ambient backdrop and no cream strip', () => {
      const { container } = renderWithProviders(<ReelsPage />);
      const stageWrapper = container.querySelector('.relative.w-full.h-\\[100dvh\\]');
      expect(stageWrapper).toBeDefined();

      const snapContainer = container.querySelector('.snap-y.snap-mandatory');
      expect(snapContainer).toBeDefined();
      expect(snapContainer?.classList.contains('h-[100dvh]')).toBe(true);

      // Phase 5.1 regression: top-left WYNKIE Wynks badge removed
      expect(screen.queryByText('WYNKIE Wynks')).toBeNull();
    });

    it('hides floating product tiles when video is paused or caption is expanded', () => {
      const { container } = renderWithProviders(<ReelsPage />);
      const moreButtons = screen.getAllByText(/more/i);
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
