// =========================================================================
// WYNKIE — Unified Profile Experience (Phase 4)
// Shared architecture for Individual Customers, Creators, and Vendors.
// Same typography, header hierarchy, and navigation patterns.
// Personal Tabs: 1. Posts, 2. Wynks, 3. Saved (owner only). (NO orders tab)
// Vendor Tabs:   1. Listings, 2. Posts, 3. Wynks, 4. Saved (owner only).
// =========================================================================

import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Grid,
  Film,
  Bookmark,
  ShoppingBag,
  Settings,
  Share2,
  Lock,
  Unlock,
  Check,
  CheckCircle2,
  Clock,
  Plus,
  MessageCircle,
  MapPin,
  Star,
  ShieldCheck,
  ChevronRight,
  ExternalLink,
  Store,
  X,
  AlertCircle,
  Loader2,
  Eye,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';
import { socialService } from '../../../services/api/socialService';
import { userService } from '../../../services/api/userService';
import { catalogService } from '../../../services/api/catalogService';
import { DEMO_POSTS, DEMO_REELS, DEMO_SHOPS, DEMO_PRODUCTS } from '../../../config/demoData';
import { FollowersListModal } from './FollowersListModal';
import { FollowRequestsModal } from './FollowRequestsModal';
import { ProductDetailModal } from '../../discovery/components/ProductDetailModal';
import { WynkieLoader } from '../../../components/ui/WynkieLoader';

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
    return lower.startsWith('vnd_') || lower.startsWith('ven_') || lower.includes('store') || lower.includes('shop') || lower === 'theobroma';
  }, [type, identifier]);

  // Determine whether viewing own profile
  const isOwnProfile = useMemo(() => {
    if (isVendor) {
      return Boolean(user?.role === 'VENDOR' && (user?.vendorId === identifier || user?.id === identifier));
    }
    if (!identifier) return true; // `/profile` route
    return user?.id === identifier || user?.username === identifier;
  }, [isVendor, identifier, user]);

  // Tab State
  // Customer tabs: POSTS, WYNKS, SAVED (owner only)
  // Vendor tabs:   LISTINGS, POSTS, WYNKS, SAVED (owner only)
  const defaultTab = isVendor ? 'LISTINGS' : 'POSTS';
  const [activeTab, setActiveTab] = useState(defaultTab);

  // Profile data
  const [profile, setProfile] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Content state
  const [posts, setPosts] = useState(DEMO_POSTS.slice(0, 6));
  const [wynks, setWynks] = useState(DEMO_REELS.slice(0, 6));
  const [savedItems, setSavedItems] = useState(DEMO_POSTS.slice(0, 3));
  const [listings, setListings] = useState(DEMO_PRODUCTS.slice(0, 8));

  // Follow state
  const [followStatus, setFollowStatus] = useState('NOT_FOLLOWING');
  const [isFollowLoading, setIsFollowLoading] = useState(false);

  // Modals state
  const [socialModal, setSocialModal] = useState({ isOpen: false, mode: 'FOLLOWERS' });
  const [isRequestsModalOpen, setIsRequestsModalOpen] = useState(false);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [isAddingMap, setIsAddingMap] = useState({});
  const [toastMessage, setToastMessage] = useState(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  // Load profile data
  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    setError(null);
    setActiveTab(isVendor ? 'LISTINGS' : 'POSTS');

    if (isVendor) {
      // Load Vendor Storefront
      const vendorSlug = identifier || 'theobroma';
      userService
        .getPublicVendor(vendorSlug)
        .then((data) => {
          if (!isMounted) return;
          setProfile(data);
          setFollowStatus(data.isFollowing ? 'FOLLOWING' : 'NOT_FOLLOWING');
        })
        .catch(() => {
          if (!isMounted) return;
          // Graceful fallback to matching demo vendor
          const match = DEMO_SHOPS.find(
            (s) => s.id === vendorSlug || s.slug === vendorSlug || s.name.toLowerCase().includes(vendorSlug.toLowerCase())
          ) || DEMO_SHOPS[0];

          setProfile({
            id: match.id,
            name: match.name,
            slug: match.slug || vendorSlug,
            logo: match.image,
            bannerImage: match.image,
            verificationStatus: 'VERIFIED',
            category: match.category || 'Local Merchant',
            description: match.description || 'Quality neighborhood offerings, quick local delivery and verified authentic products.',
            address: match.address || 'Sector 62, Noida',
            operatingHours: '8:00 AM – 10:30 PM',
            followersCount: match.followerCount || 234,
            listingsCount: DEMO_PRODUCTS.length,
            rating: match.rating || 4.8,
            reviewsCount: 142,
            isFollowing: false,
          });
        })
        .finally(() => {
          if (isMounted) setIsLoading(false);
        });

      // Load vendor listings
      catalogService
        .getListings({ vendorId: vendorSlug, limit: 12 })
        .then((res) => {
          if (!isMounted) return;
          const items = res.data?.listings || res.listings || [];
          if (items.length > 0) setListings(items);
        })
        .catch(() => {});
    } else {
      // Load User / Creator Profile
      const targetUser = identifier || user?.id;

      if ((!identifier || isOwnProfile) && (user || !identifier)) {
        // Own profile from Auth context
        setProfile({
          id: user?.id || 'usr_demo_customer_1',
          fullName: user?.fullName || user?.displayName || user?.name || 'Pooja Verma',
          username: user?.username || 'pooja_verma',
          avatar: user?.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200',
          bio: user?.bio || 'Hyperlocal explorer & foodie 📍 Sector 62, Noida',
          isPrivate: Boolean(user?.isPrivate),
          isLocked: false,
          followersCount: 124,
          followingCount: 89,
          postsCount: 26,
          followStatus: 'NOT_FOLLOWING',
        });
        setIsLoading(false);
      } else {
        userService
          .getUserPublicProfile(targetUser)
          .then((data) => {
            if (!isMounted) return;
            setProfile(data);
            setFollowStatus(data.followStatus || 'NOT_FOLLOWING');

            if (!data.isLocked && data.id) {
              socialService
                .getUserPosts(data.id)
                .then((postsRes) => {
                  const list = postsRes?.items || postsRes?.posts || [];
                  if (list.length > 0) setPosts(list);
                })
                .catch(() => {});
            }
          })
          .catch(() => {
            if (!isMounted) return;
            const isDemoPrivate = String(targetUser).includes('private') || String(targetUser).includes('lock');
            setProfile({
              id: targetUser,
              fullName: isDemoPrivate ? 'Sneha Patel' : (targetUser === 'pooja_v' ? 'Pooja Verma' : 'Aarav Sharma'),
              username: targetUser,
              avatar: isDemoPrivate
                ? 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=200'
                : 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200',
              bio: isDemoPrivate ? 'Private journal & local photography 📸' : 'Hyperlocal explorer & foodie 📍 Sector 62, Noida',
              isPrivate: isDemoPrivate,
              isLocked: isDemoPrivate,
              followersCount: isDemoPrivate ? 48 : 124,
              followingCount: isDemoPrivate ? 32 : 89,
              postsCount: isDemoPrivate ? 14 : 26,
              followStatus: 'NOT_FOLLOWING',
            });
          })
          .finally(() => {
            if (isMounted) setIsLoading(false);
          });
      }

      // If own profile, load authoritative saved bookmarks and pending follow requests
      if (isOwnProfile && isAuthenticated) {
        socialService
          .getFollowRequests()
          .then((reqs) => {
            const count = Array.isArray(reqs) ? reqs.length : reqs?.requests?.length || 0;
            setPendingRequestsCount(count);
          })
          .catch(() => {});

        socialService
          .getBookmarks()
          .then((data) => {
            if (Array.isArray(data) && data.length > 0) setSavedItems(data);
          })
          .catch(() => {});
      }
    }

    return () => {
      isMounted = false;
    };
  }, [identifier, isVendor, isOwnProfile, isAuthenticated, user]);

  // Follow / Unfollow Toggle
  const handleToggleFollow = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const currentStatus = followStatus;
    const isCurrentlyFollowing = currentStatus === 'FOLLOWING' || currentStatus === 'REQUESTED';
    const nextStatus = isCurrentlyFollowing ? 'NOT_FOLLOWING' : (profile?.isPrivate ? 'REQUESTED' : 'FOLLOWING');

    setFollowStatus(nextStatus);
    setIsFollowLoading(true);

    try {
      const targetId = profile?.id || identifier;
      const res = await socialService.toggleFollow(targetId);
      if (res?.status) {
        setFollowStatus(res.status);
      }
      showToast(nextStatus === 'REQUESTED' ? 'Follow request sent' : nextStatus === 'FOLLOWING' ? 'Following' : 'Unfollowed');
    } catch {
      setFollowStatus(currentStatus); // Rollback
      showToast('Could not update follow state');
    } finally {
      setIsFollowLoading(false);
    }
  };

  // Direct 1-tap Add to Cart from vendor listing
  const handleAddToCart = async (item) => {
    const id = item.id;
    if (isAddingMap[id]) return;

    setIsAddingMap((prev) => ({ ...prev, [id]: true }));
    try {
      await addItem(id, 1);
      showToast(`Added ${item.name || item.title} to cart`);
    } catch {
      showToast('Could not add item to cart');
    } finally {
      setTimeout(() => {
        setIsAddingMap((prev) => ({ ...prev, [id]: false }));
      }, 400);
    }
  };

  // Direct Message action
  const handleMessage = () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    const param = isVendor ? `vendorId=${profile?.id || identifier}` : `userId=${profile?.id || identifier}`;
    navigate(`/messages?${param}`);
    if (isModal) onClose?.();
  };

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
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] text-xs font-semibold text-[var(--text-main)]"
          >
            Close
          </button>
        )}
      </div>
    );
  }

  const isLocked = !isOwnProfile && Boolean(profile?.isLocked);
  const displayName = profile?.fullName || profile?.name || 'WYNKIE Member';
  const handleOrCategory = isVendor ? (profile?.category || 'Local Business') : `@${profile?.username || 'member'}`;
  const avatarSrc = profile?.logo || profile?.avatar || 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200';
  const isVerified = profile?.verificationStatus === 'VERIFIED' || profile?.isVerified;

  return (
    <div className={`w-full bg-[var(--bg-card)] text-[var(--text-main)] select-none ${isModal ? 'p-4 sm:p-6' : 'pb-24 pt-2 px-3 sm:px-6 max-w-4xl mx-auto'}`}>
      {/* Toast */}
      {toastMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-neutral-900/95 text-white border border-white/20 text-xs font-semibold backdrop-blur-md shadow-2xl animate-in fade-in slide-in-from-top-2">
          {toastMessage}
        </div>
      )}

      {/* Modal Top Bar (when rendered inside dialog) */}
      {isModal && (
        <div className="flex items-center justify-between pb-4 border-b border-[var(--border-line)] mb-4">
          <div className="flex items-center gap-1.5 min-w-0">
            {isVendor ? <Store className="w-4 h-4 text-[var(--brand-primary)] shrink-0" /> : <span className="font-bold text-sm truncate">{handleOrCategory}</span>}
            {isVerified && <CheckCircle2 className="w-4 h-4 text-[var(--brand-primary)] fill-[var(--brand-primary)] text-white shrink-0" />}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Close profile"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* ── UNIFIED PROFILE HEADER ARCHITECTURE ── */}
      <div className="space-y-4">
        {/* Top Identity Row: Avatar + Stats */}
        <div className="flex items-center gap-5 sm:gap-8">
          {/* Avatar with Gradient Ring */}
          <div className="relative shrink-0">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full p-[2.5px] bg-gradient-to-tr from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] shadow-md">
              <div className="w-full h-full rounded-full overflow-hidden bg-[var(--bg-card)] border-2 border-[var(--bg-card)]">
                <img src={avatarSrc} alt={displayName} className="w-full h-full object-cover" />
              </div>
            </div>
            {isVerified && (
              <div className="absolute bottom-0 right-0 p-1 rounded-full bg-[var(--bg-card)] shadow-xs">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-500 text-white" />
              </div>
            )}
          </div>

          {/* Metric Stats Row */}
          <div className="flex-1 flex items-center justify-around text-center">
            {isVendor ? (
              <>
                <div>
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight">{listings.length}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Listings</div>
                </div>
                <div>
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight">{wynks.length}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Wynks</div>
                </div>
                <div
                  className="cursor-pointer group"
                  onClick={() => setSocialModal({ isOpen: true, mode: 'FOLLOWERS' })}
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">{profile?.followersCount || 0}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Followers</div>
                </div>
                {profile?.rating && (
                  <div>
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
                <div>
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight">{profile?.postsCount || posts.length}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Posts</div>
                </div>
                <div
                  className="cursor-pointer group"
                  onClick={() => isLocked ? showToast('Follow this account to see followers') : setSocialModal({ isOpen: true, mode: 'FOLLOWERS' })}
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">{profile?.followersCount || 0}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Followers</div>
                </div>
                <div
                  className="cursor-pointer group"
                  onClick={() => isLocked ? showToast('Follow this account to see following') : setSocialModal({ isOpen: true, mode: 'FOLLOWING' })}
                >
                  <div className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-tight group-hover:text-[var(--brand-primary)] transition-colors">{profile?.followingCount || 0}</div>
                  <div className="text-[11px] text-[var(--text-muted)] font-medium">Following</div>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Identity Details: Name, Category/Handle, Bio, Location */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <h2 className="font-extrabold text-base sm:text-lg text-[var(--text-main)] leading-snug">
              {displayName}
            </h2>
            {isVerified && <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-500 text-white" />}
          </div>

          <p className="text-xs font-semibold text-[var(--text-muted)]">{handleOrCategory}</p>

          {profile?.description || profile?.bio ? (
            <p className="text-xs text-[var(--text-main)] leading-relaxed pt-0.5 whitespace-pre-line">
              {profile.description || profile.bio}
            </p>
          ) : null}

          {/* Location & Hours (Vendor / Location tag) */}
          <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[var(--text-muted)]">
            {(profile?.address || profile?.location) && (
              <span className="flex items-center gap-1 text-[var(--brand-primary)] font-medium">
                <MapPin className="w-3.5 h-3.5" />
                <span>{profile.address || profile.location}</span>
              </span>
            )}
            {profile?.operatingHours && (
              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                <Clock className="w-3.5 h-3.5" />
                <span>{profile.operatingHours}</span>
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons Row */}
        <div className="pt-1 flex items-center gap-2">
          {isOwnProfile ? (
            <>
              <button
                onClick={() => navigate('/settings')}
                className="flex-1 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)]/80 text-[var(--text-main)] transition-colors"
              >
                Edit Profile
              </button>
              <button
                onClick={() => navigate('/orders')}
                className="px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)]/80 text-[var(--text-main)] transition-colors flex items-center gap-1.5"
                title="View your orders"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Orders</span>
              </button>
              <button
                onClick={() => navigate('/settings')}
                className="p-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                aria-label="Settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              {/* Follow Button */}
              <button
                onClick={handleToggleFollow}
                disabled={isFollowLoading}
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-1.5 ${
                  followStatus === 'FOLLOWING'
                    ? 'bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] hover:border-rose-500/40 hover:text-rose-500'
                    : followStatus === 'REQUESTED'
                    ? 'bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400'
                    : 'bg-[var(--brand-primary)] text-white hover:opacity-95 active:scale-95'
                }`}
              >
                {followStatus === 'FOLLOWING' && <Check className="w-3.5 h-3.5" />}
                {followStatus === 'REQUESTED' && <Clock className="w-3.5 h-3.5" />}
                {followStatus === 'NOT_FOLLOWING' && <Plus className="w-3.5 h-3.5" />}
                <span>
                  {followStatus === 'FOLLOWING'
                    ? (isVendor ? 'Following Store' : 'Following')
                    : followStatus === 'REQUESTED'
                    ? 'Requested'
                    : (isVendor ? 'Follow Store' : 'Follow')}
                </span>
              </button>

              {/* Message Button */}
              <button
                onClick={handleMessage}
                className="flex-1 py-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/50 transition-colors flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{isVendor ? 'Message Store' : 'Message'}</span>
              </button>
            </>
          )}
        </div>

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
                <span className="text-[var(--text-muted)] block text-[11px]">Approve or reject pending followers</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-amber-600" />
          </div>
        )}
      </div>

      {/* ── PRIVACY LOCKED VIEW (FOR PRIVATE NON-APPROVED ACCOUNTS) ── */}
      {isLocked ? (
        <div className="mt-8 p-10 rounded-3xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)] text-center flex flex-col items-center justify-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-center text-[var(--text-muted)] shadow-inner">
            <Lock className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-base text-[var(--text-main)]">This account is private</h3>
          <p className="text-xs text-[var(--text-muted)] max-w-xs leading-relaxed">
            Follow this account to see their photos, Wynks, and hyperlocal discoveries.
          </p>
          <button
            onClick={handleToggleFollow}
            className="px-6 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-xs hover:opacity-95 active:scale-95 transition-all flex items-center gap-1.5"
          >
            {followStatus === 'REQUESTED' ? <Clock className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{followStatus === 'REQUESTED' ? 'Requested' : 'Follow'}</span>
          </button>
        </div>
      ) : (
        /* ── UNIFIED TAB BAR & CONTENT SECTIONS ── */
        <div className="mt-6">
          {/* Tab Navigation */}
          <div className="flex items-center border-b border-[var(--border-line)]">
            {isVendor ? (
              /* VENDOR TABS: 1. LISTINGS, 2. POSTS, 3. WYNKS, 4. SAVED (owner only) */
              <>
                <button
                  onClick={() => setActiveTab('LISTINGS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${
                    activeTab === 'LISTINGS'
                      ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span>LISTINGS</span>
                </button>
                <button
                  onClick={() => setActiveTab('POSTS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${
                    activeTab === 'POSTS'
                      ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Grid className="w-4 h-4" />
                  <span>POSTS</span>
                </button>
                <button
                  onClick={() => setActiveTab('WYNKS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${
                    activeTab === 'WYNKS'
                      ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Film className="w-4 h-4" />
                  <span>WYNKS</span>
                </button>
                {isOwnProfile && (
                  <button
                    onClick={() => setActiveTab('SAVED')}
                    className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${
                      activeTab === 'SAVED'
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
              /* CUSTOMER TABS: 1. POSTS, 2. WYNKS, 3. SAVED (owner only) (Strictly NO orders) */
              <>
                <button
                  onClick={() => setActiveTab('POSTS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${
                    activeTab === 'POSTS'
                      ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Grid className="w-4 h-4" />
                  <span>POSTS</span>
                </button>
                <button
                  onClick={() => setActiveTab('WYNKS')}
                  className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${
                    activeTab === 'WYNKS'
                      ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <Film className="w-4 h-4" />
                  <span>WYNKS</span>
                </button>
                {isOwnProfile && (
                  <button
                    onClick={() => setActiveTab('SAVED')}
                    className={`flex-1 py-3 text-xs font-bold transition-all flex items-center justify-center gap-1.5 border-b-2 ${
                      activeTab === 'SAVED'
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
            {activeTab === 'LISTINGS' && isVendor && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {listings.map((item) => (
                  <div
                    key={item.id}
                    className="group rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/30 hover:border-[var(--brand-primary)]/50 overflow-hidden flex flex-col justify-between transition-all shadow-xs"
                  >
                    {/* Thumbnail & Discount */}
                    <div
                      className="relative aspect-square overflow-hidden bg-neutral-900 cursor-pointer"
                      onClick={() => setSelectedProduct(item)}
                    >
                      <img
                        src={item.image || item.imageUrl || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=300'}
                        alt={item.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        loading="lazy"
                      />
                      {item.discount && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[var(--brand-primary)] text-white shadow-xs">
                          {item.discount}
                        </span>
                      )}
                    </div>

                    {/* Meta & Actions */}
                    <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                      <div className="cursor-pointer" onClick={() => setSelectedProduct(item)}>
                        <h4 className="font-bold text-xs text-[var(--text-main)] truncate drop-shadow-xs">
                          {item.name}
                        </h4>
                        <div className="flex items-baseline gap-1.5 mt-0.5">
                          <span className="font-extrabold text-xs text-[var(--text-main)]">₹{item.price}</span>
                          {item.originalPrice && (
                            <span className="text-[10px] text-[var(--text-muted)] line-through">₹{item.originalPrice}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          onClick={() => handleAddToCart(item)}
                          disabled={Boolean(isAddingMap[item.id])}
                          className="flex-1 py-1.5 px-2 rounded-xl bg-[var(--brand-primary)] text-white text-[11px] font-bold shadow-xs hover:opacity-90 active:scale-95 transition-all flex items-center justify-center gap-1 disabled:opacity-50"
                        >
                          {isAddingMap[item.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                          <span>Add</span>
                        </button>
                        <button
                          onClick={() => setSelectedProduct(item)}
                          className="p-1.5 rounded-xl border border-[var(--border-line)] hover:bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
                          title="View Details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 2. POSTS TAB */}
            {activeTab === 'POSTS' && (
              <div className="grid grid-cols-3 gap-1 sm:gap-2">
                {posts.map((p, idx) => (
                  <div
                    key={p.id || idx}
                    className="relative aspect-square bg-neutral-900 overflow-hidden cursor-pointer group rounded-lg sm:rounded-xl"
                  >
                    <img
                      src={p.mediaUrl || p.image || p.imageUrl || 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=300'}
                      alt={p.caption || 'Post image'}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      loading="lazy"
                    />
                    {p.postType === 'REEL_VIDEO' && (
                      <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-white">
                        <Film className="w-3 h-3" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* 3. WYNKS TAB */}
            {activeTab === 'WYNKS' && (
              <div className="grid grid-cols-3 gap-1 sm:gap-2">
                {wynks.map((w, idx) => (
                  <div
                    key={w.id || idx}
                    onClick={() => {
                      navigate(`/reels?reelId=${w.id}`);
                      if (isModal) onClose?.();
                    }}
                    className="relative aspect-[9/16] bg-neutral-900 overflow-hidden cursor-pointer group rounded-lg sm:rounded-xl"
                  >
                    <img
                      src={w.thumbnail || 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=300'}
                      alt={w.title || 'Wynk'}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-2">
                      <span className="text-[10px] font-bold text-white line-clamp-1">{w.title || 'Wynk'}</span>
                    </div>
                    <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-white">
                      <Film className="w-3 h-3 text-[var(--brand-primary)]" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 4. SAVED TAB (OWNER ONLY) */}
            {activeTab === 'SAVED' && isOwnProfile && (
              <div className="grid grid-cols-3 gap-1 sm:gap-2">
                {savedItems.map((s, idx) => (
                  <div
                    key={s.id || idx}
                    className="relative aspect-square bg-neutral-900 overflow-hidden cursor-pointer group rounded-lg sm:rounded-xl"
                  >
                    <img
                      src={s.mediaUrl || s.image || s.thumbnail || 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?w=300'}
                      alt="Saved item"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      loading="lazy"
                    />
                    <div className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-[var(--brand-primary)]">
                      <Bookmark className="w-3 h-3 fill-[var(--brand-primary)]" />
                    </div>
                  </div>
                ))}
              </div>
            )}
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
      />

      {/* Follow Requests Modal (owner-only for private accounts) */}
      <FollowRequestsModal
        isOpen={isRequestsModalOpen}
        onClose={() => setIsRequestsModalOpen(false)}
        onRequestResolved={() => {
          setPendingRequestsCount((prev) => Math.max(0, prev - 1));
        }}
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
    </div>
  );
};

export default UnifiedProfileView;
