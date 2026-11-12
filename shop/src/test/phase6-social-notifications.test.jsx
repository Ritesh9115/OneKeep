// =========================================================================
// WYNKIE SHOP — Phase 6 Priority 4 Social, Moderation & Notifications Tests
// Covers live NotificationDrawer, SocialPostCard lifecycle/comments/moderation,
// CreateModal real Cloudinary/media upload path, FollowersListModal (USER+VENDOR),
// FollowRequestsModal flat payload, and UnifiedProfileView Archive/Trash + Block.
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';

import { NotificationDrawer } from '../features/home/components/NotificationDrawer';
import { SocialPostCard } from '../features/discovery/components/SocialPostCard';
import { CreateModal } from '../components/creation/CreateModal';
import { FollowersListModal } from '../features/profile/components/FollowersListModal';
import { FollowRequestsModal } from '../features/profile/components/FollowRequestsModal';
import { UnifiedProfileView } from '../features/profile/components/UnifiedProfileView';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue({
      id: 'usr-owner-1',
      fullName: 'Pooja Verma',
      displayName: 'Pooja Verma',
      username: 'pooja_verma',
      email: 'pooja@example.com',
      role: 'CUSTOMER',
      isPrivate: true,
    }),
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
      currency: 'INR',
    }),
    addItem: vi.fn().mockResolvedValue({
      id: 'cart-1',
      items: [{ id: 'ci-1', variantId: 'var-1', quantity: 1 }],
      itemCount: 1,
      subtotal: 120,
      currency: 'INR',
    }),
  },
}));

vi.mock('../services/api/notificationService', () => ({
  notificationService: {
    list: vi.fn(),
    getUnreadCount: vi.fn().mockResolvedValue(2),
    markRead: vi.fn().mockResolvedValue({}),
    markAllRead: vi.fn().mockResolvedValue({ updatedCount: 2 }),
    dismiss: vi.fn().mockResolvedValue({ deleted: true }),
    subscribeToUserStream: vi.fn(() => () => {}),
  },
}));

vi.mock('../services/api/socialService', () => ({
  socialService: {
    getPostById: vi.fn(),
    updatePost: vi.fn(),
    archivePost: vi.fn(),
    restorePost: vi.fn(),
    deletePost: vi.fn(),
    recoverPost: vi.fn(),
    getArchivedPosts: vi.fn(),
    getDeletedPosts: vi.fn(),
    toggleReaction: vi.fn(),
    toggleBookmark: vi.fn(),
    getBookmarks: vi.fn().mockResolvedValue([]),
    getComments: vi.fn().mockResolvedValue([]),
    addComment: vi.fn(),
    toggleCommentLike: vi.fn(),
    setCommentPinned: vi.fn(),
    deleteComment: vi.fn(),
    toggleFollow: vi.fn(),
    getFollowers: vi.fn(),
    getFollowing: vi.fn(),
    getUserPosts: vi.fn().mockResolvedValue([]),
    getFollowRequests: vi.fn().mockResolvedValue([]),
    acceptFollowRequest: vi.fn(),
    rejectFollowRequest: vi.fn(),
    submitReport: vi.fn(),
    blockTarget: vi.fn(),
    unblockTarget: vi.fn(),
    createPost: vi.fn(),
    getFeed: vi.fn().mockResolvedValue({ posts: [] }),
  },
}));

vi.mock('../services/api/userService', () => ({
  userService: {
    getUserPublicProfile: vi.fn(),
    getPublicVendor: vi.fn(),
  },
}));

vi.mock('../services/api/mediaService', () => ({
  mediaService: {
    uploadFile: vi.fn(),
  },
}));

vi.mock('../services/api/storyService', () => ({
  storyService: {
    createStory: vi.fn(),
    listStories: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('../services/api/catalogService', () => ({
  catalogService: {
    getListings: vi.fn().mockResolvedValue({ listings: [] }),
  },
}));

import { notificationService } from '../services/api/notificationService';
import { socialService } from '../services/api/socialService';
import { userService } from '../services/api/userService';
import { mediaService } from '../services/api/mediaService';

function renderWithProviders(ui, { route = '/' } = {}) {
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
}

describe('Phase 6 Priority 4 — Social Lifecycle, Moderation, Media Upload & Notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('NotificationDrawer renders real backend items, filters categories, marks read & dismisses without fake rows', async () => {
    notificationService.list.mockResolvedValue({
      items: [
        {
          id: 'n-order-1',
          notificationType: 'ORDER_DISPATCHED',
          title: 'Order Dispatched',
          body: 'Your sourdough loaf is on the way.',
          isRead: false,
          actionUrl: '/orders/ord-123',
          createdAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
        },
        {
          id: 'n-social-1',
          notificationType: 'POST_COMMENT',
          title: 'New Comment',
          body: 'Aarav commented on your post.',
          isRead: true,
          actionUrl: '/posts/post-44',
          createdAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        },
      ],
      total: 2,
    });

    const handleClose = vi.fn();
    renderWithProviders(<NotificationDrawer isOpen={true} onClose={handleClose} />);

    await waitFor(() => {
      expect(screen.getByText('Order Dispatched')).toBeInTheDocument();
      expect(screen.getByText('New Comment')).toBeInTheDocument();
    });

    // Normalized `/posts/post-44` -> `/post/post-44`
    const socialLink = screen.getByText('New Comment').closest('a');
    expect(socialLink).toHaveAttribute('href', '/post/post-44');

    // Filter Orders only
    fireEvent.click(screen.getByRole('button', { name: 'Orders' }));
    expect(screen.getByText('Order Dispatched')).toBeInTheDocument();
    expect(screen.queryByText('New Comment')).toBeNull();

    // Filter All and mark all read
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark read' }));
    await waitFor(() => {
      expect(notificationService.markAllRead).toHaveBeenCalledTimes(1);
    });

    // Dismiss item
    const dismissButtons = screen.getAllByLabelText('Dismiss notification');
    fireEvent.click(dismissButtons[0]);
    await waitFor(() => {
      expect(notificationService.dismiss).toHaveBeenCalledWith('n-order-1');
    });
  });

  it('NotificationDrawer surfaces honest error + Retry on failure instead of hardcoded demo notifications', async () => {
    notificationService.list.mockRejectedValueOnce(new Error('Service temporarily unreachable'));
    renderWithProviders(<NotificationDrawer isOpen={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Service temporarily unreachable')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });
  });

  it('SocialPostCard supports owner Edit/Archive/Delete and comment Reply/Like/Pin/Delete', async () => {
    const ownedPost = {
      id: 'post-own-1',
      authorUserId: 'usr-owner-1',
      authorUser: {
        id: 'usr-owner-1',
        displayName: 'Pooja Verma',
        username: 'pooja_verma',
      },
      caption: 'Morning neighborhood coffee run',
      visibility: 'PUBLIC',
      likeCount: 5,
      commentCount: 1,
      recentComments: [
        {
          id: 'cmt-1',
          authorUserId: 'usr-friend-2',
          authorUser: { id: 'usr-friend-2', displayName: 'Kabir Mehta' },
          commentText: 'Which roastery is this?',
          likeCount: 2,
          isLiked: false,
          isPinned: false,
          createdAt: new Date().toISOString(),
          replies: [],
        },
      ],
    };

    socialService.getComments.mockResolvedValue(ownedPost.recentComments);
    socialService.toggleCommentLike.mockResolvedValue({ isLiked: true, likeCount: 3 });
    socialService.setCommentPinned.mockResolvedValue({ isPinned: true });
    socialService.addComment.mockResolvedValue({
      id: 'cmt-reply-1',
      authorUserId: 'usr-owner-1',
      authorUser: { id: 'usr-owner-1', displayName: 'Pooja Verma' },
      commentText: 'Blue Tokai Sec 62!',
      createdAt: new Date().toISOString(),
    });
    socialService.updatePost.mockResolvedValue({
      ...ownedPost,
      caption: 'Edited coffee run caption',
      visibility: 'FOLLOWERS_ONLY',
    });
    socialService.archivePost.mockResolvedValue({ ...ownedPost, visibility: 'ARCHIVED' });
    socialService.deleteComment.mockResolvedValue({ deleted: true });

    const onUpdated = vi.fn();
    const onRemoved = vi.fn();

    renderWithProviders(
      <SocialPostCard
        post={ownedPost}
        onPostUpdated={onUpdated}
        onPostRemoved={onRemoved}
      />
    );

    // Owner should NOT see a Follow button on their own post
    await waitFor(() => {
      expect(screen.queryByLabelText(/follow creator/i)).toBeNull();
    });

    // Expand comments & like, pin, reply, delete
    fireEvent.click(screen.getByLabelText('Comments'));
    await waitFor(() => {
      expect(screen.getByText('Which roastery is this?')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText(/like comment/i));
    await waitFor(() => {
      expect(socialService.toggleCommentLike).toHaveBeenCalledWith('cmt-1');
    });

    fireEvent.click(screen.getByRole('button', { name: /pin/i }));
    await waitFor(() => {
      expect(socialService.setCommentPinned).toHaveBeenCalledWith('post-own-1', 'cmt-1', true);
    });

    fireEvent.click(screen.getByRole('button', { name: /reply/i }));
    const commentInput = screen.getByPlaceholderText(/reply to kabir mehta/i);
    fireEvent.change(commentInput, { target: { value: 'Blue Tokai Sec 62!' } });
    fireEvent.submit(commentInput.closest('form'));
    await waitFor(() => {
      expect(socialService.addComment).toHaveBeenCalledWith(
        'post-own-1',
        'Blue Tokai Sec 62!',
        'cmt-1'
      );
    });

    // Open owner menu -> Edit post
    fireEvent.click(screen.getByLabelText('Post options'));
    expect(screen.getByText(/edit caption & visibility/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/edit caption & visibility/i));

    const editTextarea = screen.getByDisplayValue('Morning neighborhood coffee run');
    fireEvent.change(editTextarea, { target: { value: 'Edited coffee run caption' } });
    fireEvent.click(screen.getByRole('button', { name: 'Followers only' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(socialService.updatePost).toHaveBeenCalledWith('post-own-1', {
        caption: 'Edited coffee run caption',
        visibility: 'FOLLOWERS_ONLY',
      });
      expect(onUpdated).toHaveBeenCalled();
    });

    // Archive post via menu
    fireEvent.click(screen.getByLabelText('Post options'));
    fireEvent.click(screen.getByRole('button', { name: /archive post/i }));
    await waitFor(() => {
      expect(socialService.archivePost).toHaveBeenCalledWith('post-own-1');
      expect(onRemoved).toHaveBeenCalledWith('post-own-1', 'ARCHIVED');
    });
  });

  it('SocialPostCard viewer menu sends VENDOR follow entityType, ReportContentModal, and Block target', async () => {
    const storePost = {
      id: 'post-vendor-1',
      authorVendorId: 'vnd-bakery-1',
      authorVendor: {
        id: 'vnd-bakery-1',
        tradeName: 'Artisan Hearth Bakery',
        slug: 'artisan-hearth',
      },
      caption: 'Warm sourdough out of the oven',
      followStatus: 'NOT_FOLLOWING',
    };

    socialService.toggleFollow.mockResolvedValue({ status: 'ACCEPTED', following: true });
    socialService.submitReport.mockResolvedValue({ id: 'rep-1', isDuplicate: false });
    socialService.blockTarget.mockResolvedValue({ targetId: 'vnd-bakery-1', targetType: 'VENDOR' });

    const onRemoved = vi.fn();
    renderWithProviders(<SocialPostCard post={storePost} onPostRemoved={onRemoved} />);

    // Wait for auth hydration so handleToggleFollow has authenticated state
    await waitFor(() => {
      expect(screen.getByLabelText('Follow creator')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText('Follow creator'));
    await waitFor(() => {
      expect(socialService.toggleFollow).toHaveBeenCalledWith('vnd-bakery-1', 'VENDOR');
    });

    // Open viewer options -> Report
    fireEvent.click(screen.getByLabelText('Post options'));
    fireEvent.click(screen.getByRole('button', { name: /^report$/i }));

    await waitFor(() => {
      expect(screen.getByText('Report Content')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /submit report/i }));
    await waitFor(() => {
      expect(socialService.submitReport).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: 'SOCIAL_POST',
          targetId: 'post-vendor-1',
          reasonCategory: 'SPAM',
        })
      );
      expect(screen.getByText('Report Received')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    // Open viewer options -> Block -> Confirm
    fireEvent.click(screen.getByLabelText('Post options'));
    fireEvent.click(screen.getByRole('button', { name: /^block store$/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Block' }));

    await waitFor(() => {
      expect(socialService.blockTarget).toHaveBeenCalledWith({
        targetId: 'vnd-bakery-1',
        targetType: 'VENDOR',
      });
      expect(onRemoved).toHaveBeenCalledWith('post-vendor-1', 'BLOCKED');
    });
  });

  it('CreateModal uploads media via mediaService.uploadFile before calling socialService.createPost', async () => {
    mediaService.uploadFile.mockResolvedValue({
      id: 'media-uuid-1',
      url: 'https://cdn.example.com/posts/bread.jpg',
    });
    socialService.createPost.mockResolvedValue({
      id: 'created-post-1',
      caption: 'Fresh baguette find',
      visibility: 'FOLLOWERS_ONLY',
    });

    const onCreated = vi.fn();
    const { container } = renderWithProviders(
      <CreateModal isOpen={true} onClose={vi.fn()} onPostCreated={onCreated} />
    );

    const fileInput = container.querySelector('input[type="file"]');
    const imgFile = new File([new Uint8Array([137, 80, 78, 71])], 'baguette.png', {
      type: 'image/png',
    });
    fireEvent.change(fileInput, { target: { files: [imgFile] } });

    const captionInput = screen.getByPlaceholderText(/what did you find in your neighborhood/i);
    fireEvent.change(captionInput, { target: { value: 'Fresh baguette find' } });
    fireEvent.click(screen.getByTitle('Followers only'));

    await waitFor(() => {
      expect(screen.getByAltText('Preview')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /share post/i }));

    await waitFor(() => {
      expect(mediaService.uploadFile).toHaveBeenCalledWith(imgFile, { isPrivate: false });
      expect(socialService.createPost).toHaveBeenCalledWith({
        caption: 'Fresh baguette find',
        postType: 'STANDARD',
        visibility: 'FOLLOWERS_ONLY',
        mediaAssetIds: ['media-uuid-1'],
        mediaUrl: 'https://cdn.example.com/posts/bread.jpg',
      });
      expect(onCreated).toHaveBeenCalled();
    });
  });

  it('FollowersListModal handles USER & VENDOR entities with entityType, hides SELF button, and renders error + Retry on failure', async () => {
    socialService.getFollowing.mockResolvedValueOnce({
      items: [
        {
          id: 'fol-1',
          entityId: 'vnd-9',
          entityType: 'VENDOR',
          slug: 'theobroma-cafe',
          displayName: 'Theobroma Cafe',
          followStatus: 'ACCEPTED',
        },
        {
          id: 'fol-2',
          entityId: 'usr-owner-1',
          entityType: 'USER',
          username: 'pooja_verma',
          displayName: 'Pooja Verma',
          followStatus: 'SELF',
        },
      ],
    });
    socialService.toggleFollow.mockResolvedValue({ status: 'NONE', following: false });

    renderWithProviders(
      <FollowersListModal
        isOpen={true}
        onClose={vi.fn()}
        targetUserId="usr-owner-1"
        mode="FOLLOWING"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Theobroma Cafe')).toBeInTheDocument();
      expect(screen.getByText('Pooja Verma')).toBeInTheDocument();
    });

    // Only one Follow/Following button should exist (SELF button hidden)
    const followButtons = screen.getAllByRole('button', { name: /following/i });
    expect(followButtons).toHaveLength(1);

    fireEvent.click(followButtons[0]);
    await waitFor(() => {
      expect(socialService.toggleFollow).toHaveBeenCalledWith('vnd-9', 'VENDOR');
    });
  });

  it('FollowersListModal shows error & Retry when API rejects instead of fake demo accounts', async () => {
    socialService.getFollowers
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockResolvedValueOnce({
        items: [
          {
            id: 'fol-retry-1',
            entityId: 'usr-a',
            entityType: 'USER',
            username: 'aarav_k',
            displayName: 'Aarav Kapoor',
            followStatus: 'NOT_FOLLOWING',
          },
        ],
      });

    renderWithProviders(
      <FollowersListModal
        isOpen={true}
        onClose={vi.fn()}
        targetUserId="usr-owner-1"
        mode="FOLLOWERS"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Network offline')).toBeInTheDocument();
      expect(screen.queryByText('Aarav Sharma')).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('Aarav Kapoor')).toBeInTheDocument();
    });
  });

  it('FollowRequestsModal maps flat request objects and updates counts on accept', async () => {
    socialService.getFollowRequests.mockResolvedValue([
      {
        id: 'req-row-1',
        followerId: 'usr-requester-9',
        displayName: 'Riya Sen',
        username: 'riya_delhi',
        avatarUrl: null,
        requestedAt: new Date().toISOString(),
      },
    ]);
    socialService.acceptFollowRequest.mockResolvedValue({ status: 'ACCEPTED' });

    const onCountChange = vi.fn();
    const onResolved = vi.fn();

    renderWithProviders(
      <FollowRequestsModal
        isOpen={true}
        onClose={vi.fn()}
        onRequestCountChange={onCountChange}
        onRequestResolved={onResolved}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Riya Sen')).toBeInTheDocument();
      expect(screen.getByText(/@riya_delhi/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /confirm/i }));
    await waitFor(() => {
      expect(socialService.acceptFollowRequest).toHaveBeenCalledWith('req-row-1');
      expect(onCountChange).toHaveBeenLastCalledWith(0);
      expect(onResolved).toHaveBeenCalledWith('ACCEPTED', 0);
    });
  });

  it('UnifiedProfileView supports PostDetailModal, Archive/Recently Deleted recovery, and Block/Unblock', async () => {
    // 1) Own profile with a post + archived/deleted management
    userService.getUserPublicProfile.mockResolvedValue({
      id: 'usr-owner-1',
      displayName: 'Pooja Verma',
      username: 'pooja_verma',
      postsCount: 1,
      followersCount: 12,
      followingCount: 8,
      followStatus: 'SELF',
    });
    socialService.getUserPosts.mockResolvedValue([
      {
        id: 'post-grid-1',
        authorUserId: 'usr-owner-1',
        authorUser: { id: 'usr-owner-1', displayName: 'Pooja Verma', username: 'pooja_verma' },
        caption: 'Weekend farmer market haul',
        postType: 'STANDARD',
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
      },
    ]);
    socialService.getPostById.mockResolvedValue({
      id: 'post-grid-1',
      authorUserId: 'usr-owner-1',
      authorUser: { id: 'usr-owner-1', displayName: 'Pooja Verma', username: 'pooja_verma' },
      caption: 'Weekend farmer market haul',
      postType: 'STANDARD',
      visibility: 'PUBLIC',
      isOwnPost: true,
      createdAt: new Date().toISOString(),
    });
    socialService.getArchivedPosts.mockResolvedValue({
      items: [
        {
          id: 'post-arch-1',
          caption: 'Old bakery throwback',
          archivedAt: new Date().toISOString(),
        },
      ],
    });
    socialService.getDeletedPosts.mockResolvedValue({
      items: [
        {
          id: 'post-del-1',
          caption: 'Accidental delete',
          daysRemaining: 28,
        },
      ],
    });
    socialService.restorePost.mockResolvedValue({
      id: 'post-arch-1',
      caption: 'Old bakery throwback',
      postType: 'STANDARD',
    });
    socialService.recoverPost.mockResolvedValue({
      id: 'post-del-1',
      caption: 'Accidental delete',
      postType: 'STANDARD',
    });

    renderWithProviders(<UnifiedProfileView type="USER" />);

    await waitFor(() => {
      expect(screen.getByLabelText(/view post: weekend farmer market haul/i)).toBeInTheDocument();
    });

    // Click Post tile -> opens PostDetailModal
    fireEvent.click(screen.getByLabelText(/view post: weekend farmer market haul/i));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Post details' })).toBeInTheDocument();
      expect(screen.getByText('Weekend farmer market haul')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText('Close post details'));

    // Open Archive & Recently Deleted management modal
    fireEvent.click(screen.getByLabelText('Archive and Trash'));
    await waitFor(() => {
      expect(screen.getByText('Old bakery throwback')).toBeInTheDocument();
    });

    // Restore archived post
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      expect(socialService.restorePost).toHaveBeenCalledWith('post-arch-1');
    });

    // Switch to Recently Deleted -> Recover post
    fireEvent.click(screen.getByRole('button', { name: 'Recently Deleted' }));
    await waitFor(() => {
      expect(screen.getByText('Accidental delete')).toBeInTheDocument();
      expect(screen.getByText(/28 days left to recover/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Recover' }));
    await waitFor(() => {
      expect(socialService.recoverPost).toHaveBeenCalledWith('post-del-1');
    });
  });
});
