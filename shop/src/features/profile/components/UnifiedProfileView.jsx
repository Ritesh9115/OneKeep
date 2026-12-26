// =========================================================================
// WYNKIE — Unified Profile Experience
// Shared architecture for Individual Customers, Creators, and Vendors.
// Personal Tabs: 1. Posts, 2. Wynks, 3. Saved (owner only). (NO orders tab)
// Vendor Tabs:   1. Listings, 2. Posts, 3. Wynks, 4. Saved (owner only).
// Includes PostDetailModal lifecycle management (edit/archive/delete/report),
// owner Archive & Recently Deleted management, and user/vendor Block & Report.
// =========================================================================

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Grid,
  Film,
  Bookmark,
  ShoppingBag,
  Settings,
  Lock,
  Check,
  CheckCircle2,
  Clock,
  Plus,
  MessageCircle,
  MapPin,
  Star,
  ChevronRight,
  Store,
  X,
  AlertCircle,
  Loader2,
  Eye,
  MoreHorizontal,
  Flag,
  ShieldBan,
  ShieldOff,
  Copy,
  Archive,
  Share2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';
import { socialService } from '../../../services/api/socialService';
import { userService } from '../../../services/api/userService';
import { catalogService } from '../../../services/api/catalogService';
import { FollowersListModal } from './FollowersListModal';
import { FollowRequestsModal } from './FollowRequestsModal';
import { PostArchiveTrashModal } from './PostArchiveTrashModal';
import { ProductDetailModal } from '../../discovery/components/ProductDetailModal';
import { PostDetailModal } from '../../../components/social/PostDetailModal';
import { ReportContentModal } from '../../../components/social/ReportContentModal';
import { WynkieLoader } from '../../../components/ui/WynkieLoader';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';
import { OverlayPortal } from '../../../components/ui';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { useSafeQuery } from '../../../lib/queryClient';
import { extractPostPosterUrl } from '../../../utils/mediaTransform';

function normalizeFollowStatus(rawStatus, isFollowingFlag = false) {
  const s = String(rawStatus || '').toUpperCase();
  if (s === 'SELF') return 'SELF';
  if (s === 'FOLLOWING' || s === 'ACCEPTED') return 'FOLLOWING';
  if (s === 'REQUESTED' || s === 'PENDING') return 'REQUESTED';
  if (isFollowingFlag) return 'FOLLOWING';
  return 'NOT_FOLLOWING';
}

function summarizeBranchHours(branches) {
  const firstBranch = Array.isArray(branches) ? branches[0] : null;
  if (!firstBranch) return null;
  if (typeof firstBranch.operatingHours === 'string') return firstBranch.operatingHours;
  if (Array.isArray(firstBranch.operatingHours) && firstBranch.operatingHours.length > 0) {
    const todayIdx = new Date().getDay();
    const today =
      firstBranch.operatingHours.find((h) => Number(h.dayOfWeek) === todayIdx) ||
      firstBranch.operatingHours[0];
    if (today?.isClosed) return 'Closed today';
    if (today?.openTime && today?.closeTime) {
      return `${today.openTime} – ${today.closeTime}`;
    }
  }
  return null;
}

export const UnifiedProfileView = ({
  identifier,
  type = 'USER', // 'USER' | 'VENDOR'
  isModal = false,
  onClose,
}) => {
  const navigate = useNavigate();
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const { addItem } = useCart();

  // Detect whether this profile is a vendor
  const isVendor = useMemo(() => {
    if (type === 'VENDOR') return true;
    if (!identifier) return false;
    const lower = String(identifier).toLowerCase();
    return (
      lower.startsWith('vnd_') ||
      lower.startsWith('ven_') ||
      lower.startsWith('vendor-') ||
      lower === 'theobroma'
    );
  }, [type, identifier]);

  const defaultTab = isVendor ? 'PRODUCTS' : 'POSTS';
  const [activeTab, setActiveTab] = useState(defaultTab);
  const tabsRef = useRef(null);

  // Optimistic / override state layered smoothly atop cached queries
  const [profileOverride, setProfileOverride] = useState(null);
  const [postsOverride, setPostsOverride] = useState(null);
  const [wynksOverride, setWynksOverride] = useState(null);
  const [listingsOverride, setListingsOverride] = useState(null);
  const [savedOverride, setSavedOverride] = useState(null);
  const [followStatusOverride, setFollowStatusOverride] = useState(null);
  const [pendingRequestsOverride, setPendingRequestsOverride] = useState(null);

  const [isFollowLoading, setIsFollowLoading] = useState(false);
  const [isBlockLoading, setIsBlockLoading] = useState(false);

  // Modals & Popovers
  const [socialModal, setSocialModal] = useState({ isOpen: false, mode: 'FOLLOWERS' });
  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState(false);
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedPost, setSelectedPost] = useState(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isConfirmBlockOpen, setIsConfirmBlockOpen] = useState(false);
  const [isAddingMap, setIsAddingMap] = useState({});
  const [toastMessage, setToastMessage] = useState(null);

  const [isAvatarZoomOpen, setIsAvatarZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);

  const closeAvatarZoom = useCallback(() => {
    setIsAvatarZoomOpen(false);
    setZoomScale(1);
  }, []);

  const { zIndex: avatarZoomZIndex } = useBodyScrollLock(isAvatarZoomOpen, closeAvatarZoom);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  }, []);

  const targetKey = isVendor ? identifier : identifier || user?.id;
  const isViewingSelf =
    !isVendor &&
    (!identifier ||
      Boolean(user?.id && (user.id === identifier || user.username === identifier)));
  const viewerScope = user?.id || 'guest';

  // Reset UI-only transients cleanly when navigating between profiles
  useEffect(() => {
    setProfileOverride(null);
    setPostsOverride(null);
    setWynksOverride(null);
    setListingsOverride(null);
    setSavedOverride(null);
    setFollowStatusOverride(null);
    setPendingRequestsOverride(null);
    setShowProfileMenu(false);
    setIsConfirmBlockOpen(false);
    closeAvatarZoom();
    setActiveTab(isVendor ? 'PRODUCTS' : 'POSTS');
  }, [identifier, isVendor, closeAvatarZoom]);

  // 1. Primary Profile / Storefront Query (keyed by viewer scope to prevent leakage)
  const selfSeedProfile = useMemo(() => {
    if (!isViewingSelf || !user) return undefined;
    return {
      id: user.id,
      fullName: user.fullName || user.displayName || user.name || 'WYNKIE Member',
      username: user.username || 'member',
      avatar: user.avatarUrl || user.avatar || null,
      bio: user.bio || '',
      location: user.location || null,
      isPrivate: Boolean(user.isPrivate),
      isLocked: false,
      followersCount: user.followersCount ?? 0,
      followingCount: user.followingCount ?? 0,
      postsCount: user.postsCount ?? 0,
      followStatus: 'SELF',
    };
  }, [isViewingSelf, user]);

  const {
    data: fetchedProfileData,
    isLoading: isProfileLoading,
    error: profileQueryError,
    refetch: refetchProfile,
  } = useSafeQuery({
    queryKey: ['profile', isVendor ? 'vendor' : 'user', targetKey || 'missing', viewerScope],
    enabled: isVendor ? Boolean(identifier) : Boolean(targetKey),
    staleTime: 1000 * 60,
    placeholderData: selfSeedProfile,
    queryFn: async ({ signal }) => {
      if (isVendor) {
        const data = await userService.getPublicVendor(identifier, signal);
        if (!data) return null;
        const resolvedName = data.tradeName || data.name || 'Neighborhood Store';
        const primaryBranch = Array.isArray(data.branches) ? data.branches[0] : null;
        const resolvedAddress =
          [primaryBranch?.city || data.city, primaryBranch?.state || data.state]
            .filter(Boolean)
            .join(', ') ||
          primaryBranch?.addressLine1 ||
          data.address ||
          null;
        const resolvedHours = data.operatingHours || summarizeBranchHours(data.branches);
        return {
          ...data,
          name: resolvedName,
          logo: data.logoUrl || data.logo || null,
          bannerImage: data.bannerUrl || data.bannerImage || null,
          address: resolvedAddress,
          operatingHours: resolvedHours,
        };
      }
      const data = await userService.getUserPublicProfile(targetKey, signal);
      if (!data) return selfSeedProfile || null;
      return {
        ...data,
        avatar: data.avatarUrl || data.avatar || selfSeedProfile?.avatar || null,
      };
    },
  });

  const profile = profileOverride ?? fetchedProfileData ?? selfSeedProfile ?? null;
  const setProfile = useCallback(
    (updater) => {
      setProfileOverride((prev) => {
        const base = prev ?? fetchedProfileData ?? selfSeedProfile ?? null;
        return typeof updater === 'function' ? updater(base) : updater;
      });
    },
    [fetchedProfileData, selfSeedProfile]
  );

  // Determine whether viewing own profile
  const isOwnProfile = useMemo(() => {
    if (isVendor) {
      const targetVendorIds = [profile?.id, profile?.slug, identifier].filter(Boolean);
      return Boolean(
        targetVendorIds.some((tid) => user?.vendorId === tid || user?.managedVendorId === tid) ||
          user?.vendorScopes?.some((s) => targetVendorIds.includes(s.vendorId)) ||
          user?.vendorMemberships?.some(
            (m) => targetVendorIds.includes(m.vendorId) || targetVendorIds.includes(m.vendor?.id)
          )
      );
    }
    if (!identifier) return true; // `/profile` route
    return Boolean(
      user?.id === identifier ||
        user?.username === identifier ||
        (profile?.id && user?.id === profile.id)
    );
  }, [isVendor, identifier, user, profile?.id, profile?.slug]);

  const isBlockedProfile = !isOwnProfile && Boolean(profile?.isBlockedByViewer);
  const isLockedProfile = !isOwnProfile && !isBlockedProfile && Boolean(profile?.isLocked);

  // 2. Vendor Listings Query
  const { data: fetchedListings = [], refetch: refetchListings } = useSafeQuery({
    queryKey: ['profileListings', profile?.id || 'none', viewerScope],
    enabled: Boolean(isVendor && profile?.id && !profile?.isBlockedByViewer),
    staleTime: 1000 * 60,
    queryFn: async ({ signal }) => {
      const res = await catalogService.getListings({ vendorId: profile.id, limit: 24 }, signal);
      return res?.listings || res?.data?.listings || [];
    },
  });

  // 3. Posts & Wynks Query
  const { data: fetchedPostsPayload, refetch: refetchPosts } = useSafeQuery({
    queryKey: ['profilePosts', isVendor ? 'vendor' : 'user', profile?.id || 'none', viewerScope],
    enabled: Boolean(profile?.id && !isBlockedProfile && !isLockedProfile),
    staleTime: 1000 * 60,
    queryFn: async ({ signal }) => {
      if (isVendor) {
        const res = await socialService.getFeed(
          { authorVendorId: profile.id, limit: 24 },
          signal
        );
        const list = res?.posts || [];
        return {
          posts: list.filter((p) => p.postType !== 'REEL_VIDEO'),
          wynks: list.filter((p) => p.postType === 'REEL_VIDEO'),
        };
      }
      const res = await socialService.getUserPosts(profile.id, { limit: 24 }, signal);
      const list = res?.items || res?.posts || (Array.isArray(res) ? res : []);
      return {
        posts: list.filter((p) => p.postType !== 'REEL_VIDEO'),
        wynks: list.filter((p) => p.postType === 'REEL_VIDEO'),
      };
    },
  });

  // 4. Owner Follow Requests Query
  const { data: fetchedPendingReqCount = 0, refetch: refetchFollowRequests } = useSafeQuery({
    queryKey: ['profileFollowRequests', viewerScope],
    enabled: Boolean(!isVendor && isOwnProfile && isAuthenticated),
    staleTime: 1000 * 30,
    queryFn: async ({ signal }) => {
      if (typeof socialService.getFollowRequests !== 'function') return 0;
      const reqs = await socialService.getFollowRequests(signal);
      return Array.isArray(reqs) ? reqs.length : reqs?.requests?.length || 0;
    },
  });

  // 5. Owner Bookmarks / Saved Items Query
  const { data: fetchedSavedItems = [], refetch: refetchBookmarks } = useSafeQuery({
    queryKey: ['profileBookmarks', viewerScope],
    enabled: Boolean(isOwnProfile && isAuthenticated),
    staleTime: 1000 * 60,
    queryFn: async ({ signal }) => {
      if (typeof socialService.getBookmarks !== 'function') return [];
      const data = await socialService.getBookmarks(signal);
      return Array.isArray(data) ? data : data?.items || data?.bookmarks || [];
    },
  });

  const listings = listingsOverride ?? fetchedListings;
  const posts = postsOverride ?? fetchedPostsPayload?.posts ?? [];
  const wynks = wynksOverride ?? fetchedPostsPayload?.wynks ?? [];
  const savedItems = savedOverride ?? fetchedSavedItems;
  const pendingRequestsCount = pendingRequestsOverride ?? fetchedPendingReqCount;

  const setListings = useCallback(
    (updater) =>
      setListingsOverride((prev) => {
        const base = prev ?? fetchedListings;
        return typeof updater === 'function' ? updater(base) : updater;
      }),
    [fetchedListings]
  );
  const setPosts = useCallback(
    (updater) =>
      setPostsOverride((prev) => {
        const base = prev ?? fetchedPostsPayload?.posts ?? [];
        return typeof updater === 'function' ? updater(base) : updater;
      }),
    [fetchedPostsPayload]
  );
  const setWynks = useCallback(
    (updater) =>
      setWynksOverride((prev) => {
        const base = prev ?? fetchedPostsPayload?.wynks ?? [];
        return typeof updater === 'function' ? updater(base) : updater;
      }),
    [fetchedPostsPayload]
  );
  const setSavedItems = useCallback(
    (updater) =>
      setSavedOverride((prev) => {
        const base = prev ?? fetchedSavedItems;
        return typeof updater === 'function' ? updater(base) : updater;
      }),
    [fetchedSavedItems]
  );
  const setPendingRequestsCount = useCallback(
    (updater) =>
      setPendingRequestsOverride((prev) => {
        const base = prev ?? fetchedPendingReqCount;
        return typeof updater === 'function' ? updater(base) : updater;
      }),
    [fetchedPendingReqCount]
  );

  const followStatus =
    followStatusOverride ??
    (isViewingSelf
      ? 'SELF'
      : normalizeFollowStatus(profile?.followStatus, profile?.isFollowing));
  const setFollowStatus = useCallback((nextVal) => setFollowStatusOverride(nextVal), []);

  const isLoading = isVendor
    ? Boolean(identifier) && !profile && isProfileLoading
    : Boolean(targetKey) && !profile && isProfileLoading;

  const error = isVendor && !identifier
    ? 'This shop could not be found.'
    : !isVendor && !targetKey
      ? 'Sign in to view your profile.'
      : profileQueryError && !profile
        ? profileQueryError?.message ||
          (isVendor ? 'Could not load this shop.' : 'Profile could not be loaded.')
        : null;

  // Refresh profile & posts when posts or profile settings mutate anywhere in Shop
  useEffect(() => {
    const handleSync = () => {
      setProfileOverride(null);
      setPostsOverride(null);
      setWynksOverride(null);
      setListingsOverride(null);
      setSavedOverride(null);
      refetchProfile();
      refetchListings();
      refetchPosts();
      refetchFollowRequests();
      refetchBookmarks();
    };
    window.addEventListener('wynkie:posts-updated', handleSync);
    window.addEventListener('wynkie:profile-updated', handleSync);
    return () => {
      window.removeEventListener('wynkie:posts-updated', handleSync);
      window.removeEventListener('wynkie:profile-updated', handleSync);
    };
  }, [refetchProfile, refetchListings, refetchPosts, refetchFollowRequests, refetchBookmarks]);

  const setReloadNonce = useCallback(() => {
    setProfileOverride(null);
    setPostsOverride(null);
    setWynksOverride(null);
    setListingsOverride(null);
    refetchProfile();
    refetchListings();
    refetchPosts();
  }, [refetchProfile, refetchListings, refetchPosts]);

  // Follow / Unfollow Toggle
  const handleToggleFollow = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const targetId = profile?.id || identifier;
    if (!targetId || isFollowLoading) return;

    const currentStatus = followStatus;
    const isCurrentlyFollowing = currentStatus === 'FOLLOWING' || currentStatus === 'REQUESTED';
    const optimisticStatus = isCurrentlyFollowing
      ? 'NOT_FOLLOWING'
      : profile?.isPrivate && !isVendor
        ? 'REQUESTED'
        : 'FOLLOWING';

    setFollowStatus(optimisticStatus);
    setIsFollowLoading(true);

    try {
      const entityType = isVendor ? 'VENDOR' : 'USER';
      const res = await socialService.toggleFollow(targetId, entityType);
      const actualStatus = normalizeFollowStatus(res?.status || res?.followStatus, res?.following);
      setFollowStatus(actualStatus);

      setProfile((prev) => {
        if (!prev) return prev;
        let nextFollowers = Number(prev.followersCount ?? 0);
        if (currentStatus !== 'FOLLOWING' && actualStatus === 'FOLLOWING') {
          nextFollowers += 1;
        } else if (currentStatus === 'FOLLOWING' && actualStatus !== 'FOLLOWING') {
          nextFollowers = Math.max(0, nextFollowers - 1);
        }
        return { ...prev, followersCount: nextFollowers };
      });

      showToast(
        actualStatus === 'REQUESTED'
          ? 'Follow request sent'
          : actualStatus === 'FOLLOWING'
            ? isVendor
              ? 'Following store'
              : 'Following'
            : 'Unfollowed'
      );
    } catch (err) {
      setFollowStatus(currentStatus);
      showToast(err?.message || 'Could not update follow state');
    } finally {
      setIsFollowLoading(false);
    }
  };

  // Block / Unblock profile target
  const handleConfirmBlock = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const targetId = profile?.id || identifier;
    if (!targetId || isBlockLoading) return;

    setIsBlockLoading(true);
    try {
      await socialService.blockTarget({
        targetId,
        targetType: isVendor ? 'VENDOR' : 'USER',
      });
      setIsConfirmBlockOpen(false);
      setShowProfileMenu(false);
      setFollowStatus('NOT_FOLLOWING');
      setProfile((prev) =>
        prev
          ? {
            ...prev,
            isBlockedByViewer: true,
            followStatus: 'NOT_FOLLOWING',
          }
          : prev
      );
      setPosts([]);
      setWynks([]);
      setListings([]);
      showToast('Account blocked');
    } catch (err) {
      showToast(err?.message || 'Could not block account');
    } finally {
      setIsBlockLoading(false);
    }
  };

  const handleUnblock = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const targetId = profile?.id || identifier;
    if (!targetId || isBlockLoading) return;

    setIsBlockLoading(true);
    try {
      await socialService.unblockTarget(targetId, isVendor ? 'VENDOR' : 'USER');
      showToast('Account unblocked');
      setReloadNonce((n) => n + 1);
    } catch (err) {
      showToast(err?.message || 'Could not unblock account');
    } finally {
      setIsBlockLoading(false);
    }
  };

  const handleCopyProfileLink = () => {
    setShowProfileMenu(false);
    const path = isVendor
      ? `/v/${encodeURIComponent(profile?.slug || profile?.id || identifier)}`
      : profile?.username
        ? `/u/${encodeURIComponent(profile.username)}`
        : `/profile/${encodeURIComponent(profile?.id || identifier || '')}`;
    const fullUrl = `${window.location.origin}${path}`;
    navigator.clipboard?.writeText(fullUrl).catch(() => { });
    showToast('Profile link copied');
  };

  // Direct 1-tap Add to Cart from vendor listing
  const handleAddToCart = async (item) => {
    const id = item.id;
    const variantId =
      item.primaryVariantId ||
      item.variantId ||
      item.variants?.[0]?.id ||
      id;
    const branchId =
      item.branchId ||
      item.defaultBranchId ||
      item.branchBalances?.[0]?.branchId;

    if (!variantId || isAddingMap[id]) return;

    setIsAddingMap((prev) => ({ ...prev, [id]: true }));
    try {
      await addItem(variantId, 1, branchId);
      showToast(`Added ${item.title || item.name || 'item'} to cart`);
    } catch (err) {
      showToast(err?.message || 'Could not add item to cart');
    } finally {
      setTimeout(() => {
        setIsAddingMap((prev) => ({ ...prev, [id]: false }));
      }, 400);
    }
  };

  // Direct Message action (Customer -> Vendor Storefront)
  const targetMessageVendorId = isVendor
    ? profile?.id || identifier
    : profile?.managedVendorId || null;

  const handleMessage = () => {
    if (!targetMessageVendorId) return;
    if (isModal) onClose?.();
    navigate(`/messages?vendorId=${encodeURIComponent(targetMessageVendorId)}`);
  };

  // Handlers synchronizing PostDetailModal / PostArchiveTrashModal mutations
  const handlePostUpdated = useCallback((updatedPost) => {
    if (!updatedPost?.id) return;
    const patchList = (list) =>
      list.map((p) => (p.id === updatedPost.id ? { ...p, ...updatedPost } : p));
    setPosts(patchList);
    setWynks(patchList);
    setSavedItems((prev) =>
      prev.map((s) =>
        s.post?.id === updatedPost.id
          ? { ...s, post: { ...s.post, ...updatedPost } }
          : s.id === updatedPost.id
            ? { ...s, ...updatedPost }
            : s
      )
    );
  }, [setPosts, setWynks, setSavedItems]);

  const handlePostRemoved = useCallback((postId, reason) => {
    if (!postId) return;
    if (reason === 'UNBOOKMARKED') {
      setSavedItems((prev) => prev.filter((s) => (s.post?.id || s.id) !== postId));
      return;
    }
    if (reason === 'ARCHIVED' || reason === 'DELETED' || reason === 'BLOCKED') {
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      setWynks((prev) => prev.filter((w) => w.id !== postId));
      if (reason === 'DELETED' || reason === 'BLOCKED') {
        setSavedItems((prev) => prev.filter((s) => (s.post?.id || s.id) !== postId));
      }
      setProfile((prev) =>
        prev
          ? { ...prev, postsCount: Math.max(0, Number(prev.postsCount ?? 0) - 1) }
          : prev
      );
    }
  }, [setPosts, setWynks, setSavedItems, setProfile]);

  const handlePostRestored = useCallback((restoredPost) => {
    if (!restoredPost?.id) return;
    if (restoredPost.postType === 'REEL_VIDEO') {
      setWynks((prev) => [restoredPost, ...prev.filter((w) => w.id !== restoredPost.id)]);
    } else {
      setPosts((prev) => [restoredPost, ...prev.filter((p) => p.id !== restoredPost.id)]);
    }
    setProfile((prev) =>
      prev ? { ...prev, postsCount: Number(prev.postsCount ?? 0) + 1 } : prev
    );
  }, [setPosts, setWynks, setProfile]);

  if (isLoading) {
    return (
      <div className="min-h-[360px] flex items-center justify-center p-8">
        <WynkieLoader message="Loading profile…" subMessage="Fetching neighborhood presence" />
      </div>
    );
  }

  if (error && !profile) {
    return (
      <div className="min-h-[360px] flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="w-14 h-14 rounded-full bg-rose-500/10 text-rose-500 flex items-center justify-center">
          <AlertCircle className="w-7 h-7" />
        </div>
        <h3 className="font-bold text-base text-[var(--text-main)]">Profile Unavailable</h3>
        <p className="text-xs text-[var(--text-muted)] max-w-xs">{error}</p>
        {isModal && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-main)]"
          >
            Close
          </button>
        )}
      </div>
    );
  }

  const isBlocked = !isOwnProfile && Boolean(profile?.isBlockedByViewer);
  const isLocked = !isOwnProfile && !isBlocked && Boolean(profile?.isLocked);
  const displayName =
    profile?.displayName || profile?.fullName || profile?.name || 'WYNKIE Member';
  const rawSlugOrHandle = isVendor
    ? profile?.slug ||
      profile?.username ||
      displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') ||
      'store'
    : profile?.username || 'member';
  const topHandle = `@${String(rawSlugOrHandle).replace(/^@+/, '')}`;
  const vendorCategory = isVendor
    ? profile?.category || profile?.primaryVertical || profile?.businessType || 'Local Business'
    : null;
  const isPrivateAccount = Boolean(
    profile?.isPrivate || profile?.privacyMode === 'PRIVATE' || profile?.isLocked
  );
  const realHighlights = Array.isArray(profile?.highlights)
    ? profile.highlights.filter((h) => h && (h.title || h.label || h.coverUrl || h.image))
    : [];
  const avatarSrc =
    profile?.logo || profile?.logoUrl || profile?.avatar || profile?.avatarUrl || null;
  const isVerified =
    profile?.verificationStatus === 'VERIFIED' ||
    profile?.verificationStatus === 'APPROVED' ||
    profile?.isVerified;

  const scrollToProfileTab = (tabName) => {
    setActiveTab(tabName);
    if (tabsRef?.current?.scrollIntoView) {
      tabsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      className={`w-full overflow-x-clip bg-[var(--bg-card)] text-[var(--text-main)] select-none ${isModal ? 'p-4 sm:p-6' : 'pb-24 pt-2 px-3 sm:px-6 max-w-4xl mx-auto'
        }`}
    >
      {/* Toast */}
      {toastMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full bg-neutral-900/95 text-white border border-white/20 text-xs font-semibold backdrop-blur-md shadow-2xl animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

      {/* ── TOP INSTAGRAM-STYLE IDENTITY BAR ── */}
      <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[var(--border-line)]/70">
        <div className="flex items-center gap-1.5 min-w-0">
          {!isVendor && isPrivateAccount && (
            <Lock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" aria-label="Private account" />
          )}
          {isVendor && (
            <Store className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
          )}
          <span className="font-extrabold text-base sm:text-lg tracking-tight text-[var(--text-main)] truncate">
            {topHandle}
          </span>
          {isVerified && (
            <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)] fill-[var(--brand-primary)] text-white shrink-0" />
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isOwnProfile ? (
            <>
              <button
                type="button"
                onClick={() => setIsArchiveModalOpen(true)}
                className="p-2 rounded-xl bg-[var(--bg-secondary)]/80 hover:bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                title="Manage archived and recently deleted posts"
                aria-label="Archive and Trash"
              >
                <Archive className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/settings')}
                className="p-2 rounded-xl bg-[var(--bg-secondary)]/80 hover:bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                aria-label="Settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            </>
          ) : !isBlocked ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowProfileMenu((v) => !v)}
                className="p-2 rounded-xl bg-[var(--bg-secondary)]/80 hover:bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                aria-label="Profile options"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {showProfileMenu && (
                <div className="absolute right-0 mt-1.5 w-48 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-xl py-1.5 z-30">
                  <button
                    type="button"
                    onClick={handleCopyProfileLink}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] flex items-center gap-2"
                  >
                    <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>Copy profile link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowProfileMenu(false);
                      if (!isAuthenticated) {
                        openAuthModal();
                        return;
                      }
                      setIsReportOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center gap-2"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Report {isVendor ? 'store' : 'profile'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowProfileMenu(false);
                      if (!isAuthenticated) {
                        openAuthModal();
                        return;
                      }
                      setIsConfirmBlockOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center gap-2"
                  >
                    <ShieldBan className="w-3.5 h-3.5" />
                    <span>Block {isVendor ? 'store' : 'account'}</span>
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {isModal && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              aria-label="Close profile"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ── UNIFIED PROFILE HEADER ARCHITECTURE ── */}
      <div className="space-y-3.5 pb-4 border-b border-[var(--border-line)]">
        {/* Top Identity Row: Avatar left + Compact Clickable Stats right */}
        <div className="flex items-center gap-4 sm:gap-8">
          {/* Avatar with Crisp Gradient Ring */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                if (avatarSrc) {
                  setZoomScale(1);
                  setIsAvatarZoomOpen(true);
                }
              }}
              className={`w-20 h-20 sm:w-24 sm:h-24 rounded-full p-[2.5px] bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] shadow-sm block text-left ${
                avatarSrc
                  ? 'cursor-pointer hover:scale-105 active:scale-95 transition-transform focus:outline-hidden focus:ring-2 focus:ring-[var(--brand-primary)]/50'
                  : 'cursor-default'
              }`}
              aria-label={avatarSrc ? `View ${displayName}'s profile picture` : displayName}
              title={avatarSrc ? 'Click to view photo' : undefined}
            >
              <div className="w-full h-full rounded-full overflow-hidden bg-[var(--bg-card)] border-2 border-[var(--bg-card)]">
                <SafeImage
                  src={avatarSrc}
                  alt={displayName}
                  placeholderType={isVendor ? 'store' : 'avatar'}
                  className="w-full h-full object-cover"
                  iconClassName="w-7 h-7"
                  priority
                  targetWidth={192}
                  widths={[96, 192]}
                  sizes="(max-width: 640px) 80px, 96px"
                />
              </div>
            </button>
            {isVerified && (
              <div className="absolute bottom-0 right-0 p-0.5 rounded-full bg-[var(--bg-card)] shadow-xs pointer-events-none">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-500 text-white" />
              </div>
            )}
          </div>

          {/* Compact Metric Stats Row (kept compact on desktop like Instagram) */}
          <div className="flex-1 max-w-sm sm:max-w-md grid grid-flow-col auto-cols-fr gap-1 sm:gap-3 text-center">
            {isVendor ? (
              <>
                <button
                  type="button"
                  onClick={() => scrollToProfileTab('PRODUCTS')}
                  className="cursor-pointer group py-1 rounded-xl hover:bg-[var(--bg-secondary)]/60 transition-colors"
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">
                    {profile?.listingsCount ?? listings.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Products</div>
                </button>
                <button
                  type="button"
                  onClick={() => scrollToProfileTab('WYNKS')}
                  className="cursor-pointer group py-1 rounded-xl hover:bg-[var(--bg-secondary)]/60 transition-colors"
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">
                    {wynks.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Wynks</div>
                </button>
                <button
                  type="button"
                  className="cursor-pointer group py-1 rounded-xl hover:bg-[var(--bg-secondary)]/60 transition-colors"
                  onClick={() =>
                    isBlocked
                      ? showToast('Unblock store to inspect followers')
                      : setSocialModal({ isOpen: true, mode: 'FOLLOWERS' })
                  }
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">
                    {profile?.followersCount || 0}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Followers</div>
                </button>
                {profile?.rating != null && (
                  <div className="py-1">
                    <div className="font-extrabold text-base sm:text-lg text-amber-500 leading-tight flex items-center justify-center gap-0.5">
                      <Star className="w-3.5 h-3.5 fill-amber-500" />
                      <span>{profile.rating}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-medium">Rating</div>
                  </div>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => scrollToProfileTab('POSTS')}
                  className="cursor-pointer group py-1 rounded-xl hover:bg-[var(--bg-secondary)]/60 transition-colors"
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">
                    {profile?.postsCount ?? posts.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Posts</div>
                </button>
                <button
                  type="button"
                  className="cursor-pointer group py-1 rounded-xl hover:bg-[var(--bg-secondary)]/60 transition-colors"
                  onClick={() =>
                    isBlocked || isLocked
                      ? showToast('Follow this account to see followers')
                      : setSocialModal({ isOpen: true, mode: 'FOLLOWERS' })
                  }
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">
                    {profile?.followersCount || 0}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Followers</div>
                </button>
                <button
                  type="button"
                  className="cursor-pointer group py-1 rounded-xl hover:bg-[var(--bg-secondary)]/60 transition-colors"
                  onClick={() =>
                    isBlocked || isLocked
                      ? showToast('Follow this account to see following')
                      : setSocialModal({ isOpen: true, mode: 'FOLLOWING' })
                  }
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">
                    {profile?.followingCount || 0}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Following</div>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Identity Details: Name, Category Badge (vendors), Bio, Location/Hours */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-bold text-sm sm:text-base text-[var(--text-main)] leading-snug truncate max-w-full">
              {displayName}
            </h2>
            {isVerified && (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 fill-emerald-500 text-white shrink-0" />
            )}
            {vendorCategory && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)]">
                {vendorCategory}
              </span>
            )}
          </div>

          {!isBlocked && (profile?.description || profile?.bio) ? (
            <p className="text-xs sm:text-[13px] text-[var(--text-main)]/95 leading-relaxed whitespace-pre-line max-w-2xl">
              {profile.description || profile.bio}
            </p>
          ) : null}

          {/* Location & Operating Hours */}
          {!isBlocked && (profile?.address || profile?.location || profile?.operatingHours) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px] text-[var(--text-muted)]">
              {(profile?.address || profile?.location) && (
                <span className="inline-flex items-center gap-1 text-[var(--brand-primary)] font-medium">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate max-w-[260px] sm:max-w-md">{profile.address || profile.location}</span>
                </span>
              )}
              {profile?.operatingHours && (
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{profile.operatingHours}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Balanced Action Buttons Row */}
        <div className="pt-0.5 flex flex-wrap sm:flex-nowrap items-center gap-2 max-w-lg">
          {isOwnProfile ? (
            <>
              <button
                type="button"
                onClick={() => navigate('/settings?section=account')}
                className="flex-1 min-w-[92px] h-9 px-2.5 sm:px-3 whitespace-nowrap rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)]/80 text-[var(--text-main)] transition-colors inline-flex items-center justify-center"
              >
                Edit Profile
              </button>
              <button
                type="button"
                onClick={handleCopyProfileLink}
                className="flex-1 min-w-[104px] h-9 px-2.5 sm:px-3 whitespace-nowrap rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)]/80 text-[var(--text-main)] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Share Profile</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/orders')}
                className="flex-1 min-w-[82px] h-9 px-2.5 sm:px-3 whitespace-nowrap rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)]/80 text-[var(--text-main)] transition-colors inline-flex items-center justify-center gap-1.5"
                title="View your orders"
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span>Orders</span>
              </button>
            </>
          ) : isBlocked ? (
            <button
              type="button"
              onClick={handleUnblock}
              disabled={isBlockLoading}
              className="flex-1 py-2.5 px-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {isBlockLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldOff className="w-3.5 h-3.5" />
              )}
              <span>Unblock {isVendor ? 'Store' : 'Account'}</span>
            </button>
          ) : (
            <>
              {/* Follow Button */}
              <button
                type="button"
                onClick={handleToggleFollow}
                disabled={isFollowLoading}
                className={`flex-1 min-w-[100px] py-2 px-3 rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1.5 disabled:opacity-60 ${followStatus === 'FOLLOWING'
                  ? 'bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] hover:border-rose-500/40 hover:text-rose-500'
                  : followStatus === 'REQUESTED'
                    ? 'bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400'
                    : 'bg-[var(--brand-primary)] text-white hover:opacity-95 active:scale-95'
                  }`}
              >
                {followStatus === 'FOLLOWING' && <Check className="w-3.5 h-3.5 shrink-0" />}
                {followStatus === 'REQUESTED' && <Clock className="w-3.5 h-3.5 shrink-0" />}
                {followStatus === 'NOT_FOLLOWING' && <Plus className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate">
                  {followStatus === 'FOLLOWING'
                    ? isVendor
                      ? 'Following Store'
                      : 'Following'
                    : followStatus === 'REQUESTED'
                      ? 'Requested'
                      : isVendor
                        ? 'Follow Store'
                        : 'Follow'}
                </span>
              </button>

              {/* Message Button */}
              {targetMessageVendorId && (
                <button
                  type="button"
                  onClick={handleMessage}
                  className="flex-1 min-w-[100px] py-2 px-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/50 transition-colors flex items-center justify-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{isVendor ? 'Message Store' : 'Message'}</span>
                </button>
              )}

              {/* Share Button */}
              <button
                type="button"
                onClick={handleCopyProfileLink}
                className="py-2 px-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-secondary)]/80 transition-colors inline-flex items-center justify-center gap-1.5"
                aria-label="Share profile"
                title="Share profile"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Share</span>
              </button>
            </>
          )}
        </div>

        {/* Highlights Strip (ONLY rendered when real API highlights exist) */}
        {!isBlocked && !isLocked && realHighlights.length > 0 && (
          <div className="flex items-center gap-3 overflow-x-auto pt-1 pb-1 no-scrollbar">
            {realHighlights.map((hl, idx) => (
              <div key={hl.id || idx} className="flex flex-col items-center gap-1 shrink-0 w-16">
                <div className="w-14 h-14 rounded-full p-0.5 border border-[var(--border-line)] bg-[var(--bg-secondary)] overflow-hidden">
                  <SafeImage
                    src={hl.coverUrl || hl.image || hl.thumbnailUrl}
                    alt={hl.title || hl.label || 'Highlight'}
                    placeholderType="store"
                    className="w-full h-full rounded-full object-cover"
                    targetWidth={112}
                  />
                </div>
                <span className="text-[10px] font-medium text-[var(--text-muted)] truncate w-full text-center">
                  {hl.title || hl.label}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Inline Block Confirmation */}
        {isConfirmBlockOpen && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2">
            <p className="text-xs font-bold text-[var(--text-main)]">Block {displayName}?</p>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              Blocking dissolves existing follows and hides {displayName}'s content from your feed. You can unblock later in Settings → Privacy.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsConfirmBlockOpen(false)}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmBlock}
                disabled={isBlockLoading}
                className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
              >
                {isBlockLoading ? 'Blocking...' : 'Confirm Block'}
              </button>
            </div>
          </div>
        )}

        {/* Owner follow requests banner (private accounts) */}
        {isOwnProfile && pendingRequestsCount > 0 && (
          <div
            onClick={() => setIsRequestsModalOpen(true)}
            className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between cursor-pointer hover:bg-amber-500/15 transition-colors"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-full bg-amber-500/20 text-amber-600 flex items-center justify-center font-bold text-xs">
                {pendingRequestsCount}
              </div>
              <div className="text-xs">
                <span className="font-bold text-[var(--text-main)]">Follow Requests</span>
                <span className="text-[var(--text-muted)] block text-[11px]">
                  Approve or reject pending followers
                </span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-amber-600" />
          </div>
        )}
      </div>

      {/* ── BLOCKED VIEW ── */}
      {isBlocked ? (
        <div className="mt-8 p-10 rounded-3xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)] text-center flex flex-col items-center justify-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500">
            <ShieldBan className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-base text-[var(--text-main)]">
            You blocked {displayName}
          </h3>
          <p className="text-xs text-[var(--text-muted)] max-w-xs leading-relaxed">
            You blocked this account, so its posts, products and messages are hidden.
          </p>
          <button
            type="button"
            onClick={handleUnblock}
            disabled={isBlockLoading}
            className="px-6 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] text-xs font-bold hover:border-[var(--brand-primary)]/50 transition-all flex items-center gap-1.5"
          >
            <ShieldOff className="w-3.5 h-3.5" />
            <span>Unblock</span>
          </button>
        </div>
      ) : isLocked ? (
        /* ── PRIVACY LOCKED VIEW ── */
        <div className="mt-8 p-10 rounded-3xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)] text-center flex flex-col items-center justify-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-center text-[var(--text-muted)] shadow-inner">
            <Lock className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-base text-[var(--text-main)]">This account is private</h3>
          <p className="text-xs text-[var(--text-muted)] max-w-xs leading-relaxed">
            Follow this account to see their photos and Wynks.
          </p>
          <button
            type="button"
            onClick={handleToggleFollow}
            disabled={isFollowLoading}
            className="px-6 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:opacity-95 active:scale-95 transition-all flex items-center gap-1.5"
          >
            {followStatus === 'REQUESTED' ? (
              <Clock className="w-3.5 h-3.5" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            <span>{followStatus === 'REQUESTED' ? 'Requested' : 'Follow'}</span>
          </button>
        </div>
      ) : (
        /* ── UNIFIED TAB BAR & CONTENT SECTIONS ── */
        <div className="mt-6">
          {/* Tab Navigation */}
          <div className="flex items-center border-b border-[var(--border-line)]" role="tablist">
            {isVendor ? (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'PRODUCTS'}
                  onClick={() => setActiveTab('PRODUCTS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${activeTab === 'PRODUCTS'
                    ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>PRODUCTS</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'POSTS'}
                  onClick={() => setActiveTab('POSTS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${activeTab === 'POSTS'
                    ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                >
                  <Grid className="w-4 h-4" />
                  <span>POSTS</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'WYNKS'}
                  onClick={() => setActiveTab('WYNKS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${activeTab === 'WYNKS'
                    ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                >
                  <Film className="w-4 h-4" />
                  <span>WYNKS</span>
                </button>
                {isOwnProfile && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'SAVED'}
                    onClick={() => setActiveTab('SAVED')}
                    className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${activeTab === 'SAVED'
                      ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                  >
                    <Bookmark className="w-4 h-4" />
                    <span>SAVED</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'POSTS'}
                  onClick={() => setActiveTab('POSTS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${activeTab === 'POSTS'
                    ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                >
                  <Grid className="w-4 h-4" />
                  <span>POSTS</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'WYNKS'}
                  onClick={() => setActiveTab('WYNKS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${activeTab === 'WYNKS'
                    ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                >
                  <Film className="w-4 h-4" />
                  <span>WYNKS</span>
                </button>
                {isOwnProfile && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'SAVED'}
                    onClick={() => setActiveTab('SAVED')}
                    className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${activeTab === 'SAVED'
                      ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                  >
                    <Bookmark className="w-4 h-4" />
                    <span>SAVED</span>
                  </button>
                )}
              </>
            )}
          </div>

          {/* TAB CONTENT */}
          <div className="pt-4">
            {/* 1. LISTINGS TAB (VENDOR PRIMARY) */}
            {activeTab === 'PRODUCTS' &&
              isVendor &&
              (listings.length === 0 ? (
                <div className="py-12 text-center rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/30 space-y-2">
                  <ShoppingBag className="w-7 h-7 mx-auto text-[var(--text-muted)] opacity-50" />
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    No products yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {listings.map((item, idx) => {
                    const itemTitle = item.title || item.name || 'Product';
                    const itemThumb = item.thumbnailUrl || item.image || item.imageUrl || null;
                    const itemPrice = item.price != null ? Number(item.price) : 0;
                    const itemMrp = item.mrp || item.originalPrice;
                    const itemDiscount =
                      item.discount ||
                      (item.discountPercent > 0 ? `${item.discountPercent}% OFF` : null);
                    const inStock = item.inStock !== false;
                    return (
                      <div
                        key={item.id}
                        className="group rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/30 hover:border-[var(--brand-primary)]/50 overflow-hidden flex flex-col justify-between transition-all shadow-xs"
                      >
                        {/* Thumbnail & Discount */}
                        <div
                          className="relative aspect-square overflow-hidden bg-[var(--bg-secondary)] cursor-pointer"
                          onClick={() => setSelectedProduct(item)}
                        >
                          <SafeImage
                            src={itemThumb}
                            alt={itemTitle}
                            placeholderType="product"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            iconClassName="w-7 h-7"
                            priority={idx < 3}
                            targetWidth={400}
                            widths={[240, 480]}
                            sizes="(max-width: 640px) 46vw, 280px"
                          />
                          {itemDiscount && (
                            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[var(--brand-primary)] text-white shadow-xs">
                              {itemDiscount}
                            </span>
                          )}
                        </div>

                        {/* Meta & Actions */}
                        <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                          <div
                            className="cursor-pointer"
                            onClick={() => setSelectedProduct(item)}
                          >
                            <h4 className="font-bold text-xs text-[var(--text-main)] truncate drop-shadow-xs">
                              {itemTitle}
                            </h4>
                            <div className="flex items-baseline gap-1.5 mt-0.5">
                              <span className="font-extrabold text-xs text-[var(--text-main)]">
                                ₹{itemPrice.toLocaleString('en-IN')}
                              </span>
                              {itemMrp && Number(itemMrp) > itemPrice && (
                                <span className="text-[10px] text-[var(--text-muted)] line-through">
                                  ₹{Number(itemMrp).toLocaleString('en-IN')}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => handleAddToCart(item)}
                              disabled={Boolean(isAddingMap[item.id]) || !inStock}
                              className="flex-1 py-1.5 px-2 rounded-xl bg-[var(--brand-primary)] text-white text-[11px] font-bold shadow-xs hover:opacity-90 active:scale-95 transition-all flex items-center justify-center gap-1 disabled:opacity-50"
                            >
                              {isAddingMap[item.id] ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Plus className="w-3.5 h-3.5" />
                              )}
                              <span>{inStock ? 'Add' : 'Sold Out'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedProduct(item)}
                              className="p-1.5 rounded-xl border border-[var(--border-line)] hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                              title="View Details"
                              aria-label="View Details"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

            {/* 2. POSTS TAB */}
            {activeTab === 'POSTS' &&
              (posts.length === 0 ? (
                <div className="grid grid-cols-3 gap-1 sm:gap-2">
                  <div className="col-span-3 py-12 text-center rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/30 space-y-2">
                    <Grid className="w-7 h-7 mx-auto text-[var(--text-muted)] opacity-50" />
                    <p className="text-xs font-medium text-[var(--text-muted)]">
                      No posts shared yet.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1 sm:gap-2">
                  {posts.map((p, idx) => {
                    const postThumb = extractPostPosterUrl(p);
                    return (
                      <button
                        type="button"
                        key={p.id || idx}
                        onClick={() => setSelectedPost(p)}
                        className="relative aspect-square bg-[var(--bg-secondary)] overflow-hidden cursor-pointer group rounded-lg sm:rounded-xl text-left"
                        aria-label={p.caption ? `View post: ${p.caption}` : 'View post details'}
                      >
                        <SafeImage
                          src={postThumb}
                          alt={p.caption || 'Post image'}
                          placeholderType="product"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          iconClassName="w-5 h-5"
                          priority={idx < 3}
                          targetWidth={360}
                          widths={[240, 480]}
                          sizes="(max-width: 640px) 32vw, 280px"
                        />
                        {p.postType === 'REEL_VIDEO' && (
                          <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-white">
                            <Film className="w-3 h-3" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}

            {/* 3. WYNKS TAB */}
            {activeTab === 'WYNKS' &&
              (wynks.length === 0 ? (
                <div className="py-12 text-center rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/30 space-y-2">
                  <Film className="w-7 h-7 mx-auto text-[var(--text-muted)] opacity-50" />
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    No Wynks posted yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1 sm:gap-2">
                  {wynks.map((w, idx) => {
                    const thumb = extractPostPosterUrl(w);
                    return (
                      <div
                        key={w.id || idx}
                        onClick={() => {
                          navigate(`/reels?reelId=${encodeURIComponent(w.id)}`);
                          if (isModal) onClose?.();
                        }}
                        className="relative aspect-[9/16] bg-neutral-900 overflow-hidden cursor-pointer group rounded-lg sm:rounded-xl"
                      >
                        <SafeImage
                          src={thumb}
                          alt={w.caption || w.title || 'Wynk'}
                          placeholderType="reel"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          iconClassName="w-6 h-6"
                          priority={idx < 3}
                          targetWidth={360}
                          widths={[240, 480]}
                          sizes="(max-width: 640px) 32vw, 280px"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-2">
                          <span className="text-[10px] font-bold text-white line-clamp-1">
                            {w.caption || w.title || 'Wynk'}
                          </span>
                        </div>
                        <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-white">
                          <Film className="w-3 h-3 text-[var(--brand-primary)]" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

            {/* 4. SAVED TAB (OWNER ONLY) */}
            {activeTab === 'SAVED' &&
              isOwnProfile &&
              (savedItems.length === 0 ? (
                <div className="py-12 text-center rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/30 space-y-2">
                  <Bookmark className="w-7 h-7 mx-auto text-[var(--text-muted)] opacity-50" />
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    No saved posts yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1 sm:gap-2">
                  {savedItems.map((s, idx) => {
                    const postObj = s.post || s;
                    const savedThumb = extractPostPosterUrl(postObj);
                    return (
                      <button
                        type="button"
                        key={s.id || postObj.id || idx}
                        onClick={() => setSelectedPost(postObj)}
                        className="relative aspect-square bg-[var(--bg-secondary)] overflow-hidden cursor-pointer group rounded-lg sm:rounded-xl text-left"
                        aria-label={
                          postObj.caption ? `View saved post: ${postObj.caption}` : 'View saved post'
                        }
                      >
                        <SafeImage
                          src={savedThumb}
                          alt={postObj.caption || 'Saved item'}
                          placeholderType="product"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          iconClassName="w-5 h-5"
                          priority={idx < 3}
                          targetWidth={360}
                          widths={[240, 480]}
                          sizes="(max-width: 640px) 32vw, 280px"
                        />
                        <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-[var(--brand-primary)]">
                          <Bookmark className="w-3 h-3 fill-[var(--brand-primary)]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Followers & Following List Modal */}
      <FollowersListModal
        isOpen={socialModal.isOpen}
        onClose={() => setSocialModal((prev) => ({ ...prev, isOpen: false }))}
        targetUserId={profile?.id || identifier}
        mode={socialModal.mode}
        accountOwnerName={displayName}
        onFollowerRemoved={() =>
          setProfile((prev) =>
            prev ? { ...prev, followersCount: Math.max(0, Number(prev.followersCount ?? 0) - 1) } : prev
          )
        }
      />

      {/* Follow Requests Modal (owner-only for private accounts) */}
      <FollowRequestsModal
        isOpen={isRequestsModalOpen}
        onClose={() => setIsRequestsModalOpen(false)}
        onRequestCountChange={(count) => setPendingRequestsCount(count)}
        onRequestResolved={(decision) => {
          if (decision === 'ACCEPTED') {
            setProfile((prev) =>
              prev ? { ...prev, followersCount: Number(prev.followersCount ?? 0) + 1 } : prev
            );
          }
        }}
      />

      {/* Owner Archive & Recently Deleted Management Modal */}
      <PostArchiveTrashModal
        isOpen={isArchiveModalOpen}
        onClose={() => setIsArchiveModalOpen(false)}
        onPostRestored={handlePostRestored}
        onOpenPostDetail={(postItem) => setSelectedPost(postItem)}
      />

      {/* Post Detail Modal (for viewing/editing/archiving/deleting/bookmarking posts) */}
      <PostDetailModal
        isOpen={Boolean(selectedPost)}
        onClose={() => setSelectedPost(null)}
        post={selectedPost}
        onPostUpdated={handlePostUpdated}
        onPostRemoved={handlePostRemoved}
        onSelectProduct={(prod) => setSelectedProduct(prod)}
      />

      {/* Profile Report Modal */}
      <ReportContentModal
        isOpen={isReportOpen}
        onClose={() => setIsReportOpen(false)}
        targetType={isVendor ? 'VENDOR_PROFILE' : 'USER_PROFILE'}
        targetId={profile?.id || identifier}
        targetLabel={displayName}
      />

      {/* Universal Product Detail Modal */}
      {selectedProduct && (
        <ProductDetailModal
          isOpen={Boolean(selectedProduct)}
          onClose={() => setSelectedProduct(null)}
          item={{
            ...selectedProduct,
            merchantName: displayName,
            merchantId: profile?.id || identifier,
          }}
        />
      )}

      {/* Profile Picture Zoom Lightbox */}
      {isAvatarZoomOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md overflow-hidden animate-in fade-in duration-200 select-none"
            style={{ zIndex: avatarZoomZIndex }}
            onClick={closeAvatarZoom}
            role="dialog"
            aria-modal="true"
            aria-label={`${displayName}'s profile picture preview`}
            data-lenis-prevent
          >
            {/* Header / Actions toolbar */}
            <div
              className="absolute top-4 inset-x-4 flex items-center justify-between text-white z-10 max-w-xl mx-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm font-semibold truncate max-w-[200px] drop-shadow-md">
                  {displayName}
                </span>
                <span className="text-[10px] sm:text-xs text-white/70 px-2 py-0.5 rounded-full bg-white/10 backdrop-blur-xs">
                  {Math.round(zoomScale * 100)}%
                </span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.max(1, Number((s - 0.25).toFixed(2))))}
                  disabled={zoomScale <= 1}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors backdrop-blur-xs text-white"
                  aria-label="Zoom out"
                  title="Zoom out"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.min(2.5, Number((s + 0.25).toFixed(2))))}
                  disabled={zoomScale >= 2.5}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:pointer-events-none transition-colors backdrop-blur-xs text-white"
                  aria-label="Zoom in"
                  title="Zoom in"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                {zoomScale > 1 && (
                  <button
                    type="button"
                    onClick={() => setZoomScale(1)}
                    className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors backdrop-blur-xs text-white"
                    aria-label="Reset zoom"
                    title="Reset zoom"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeAvatarZoom}
                  className="p-2 rounded-full bg-white/15 hover:bg-white/25 transition-colors backdrop-blur-xs text-white ml-1"
                  aria-label="Close profile picture"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Image Preview Container */}
            <div
              className="relative max-w-sm sm:max-w-md w-full aspect-square rounded-3xl overflow-hidden shadow-2xl bg-black/40 border border-white/10 flex items-center justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="w-full h-full flex items-center justify-center transition-transform duration-200 ease-out origin-center cursor-zoom-in"
                style={{ transform: `scale(${zoomScale})` }}
                onClick={() => setZoomScale((s) => (s >= 2 ? 1 : Number((s + 0.5).toFixed(2))))}
              >
                <SafeImage
                  src={avatarSrc}
                  alt={displayName}
                  placeholderType={isVendor ? 'store' : 'avatar'}
                  className="w-full h-full object-cover select-none"
                  priority
                  targetWidth={600}
                />
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};

export default UnifiedProfileView;
