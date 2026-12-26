// =========================================================================
// WYNKIE SHOP — Home Page
// Instagram-inspired, mobile-first social-commerce customer experience
// Layout Order:
// 1. Stories Section (with Notifications entry on far right)
// 2. Unified AI Discovery / Search Box
// 3. Four Large Discovery Cards Grid (2x2)
// 4. Following Feed (with seamless Discovery Fallback Feed)
// =========================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MapPin,
  Loader2,
  CheckCircle,
  Navigation,
  X,
  Compass,
  AlertCircle,
  Truck,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useProfileModal } from '../../context/ProfileModalContext';
import { socialService } from '../../services/api/socialService';
import { notificationService } from '../../services/api/notificationService';
import { checkoutService } from '../../services/api/checkoutService';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../components/ui/OverlayPortal';
import { useSafeQuery } from '../../lib/queryClient';

import { HomeStoriesRow } from './components/HomeStoriesRow';
import { MobileTopBar } from '../../components/navigation/MobileTopBar';
import { UnifiedSearchBox } from './components/UnifiedSearchBox';
import { DiscoveryCardsGrid } from './components/DiscoveryCardsGrid';
import { SocialPostCard } from '../discovery/components/SocialPostCard';
import { readFeedCache, saveFeedCache } from '../../lib/feedCache';

const CreateModal = React.lazy(() => import('../../components/creation/CreateModal').then((m) => ({ default: m.CreateModal || m.default })));
const StoryViewerModal = React.lazy(() => import('../stories/StoryViewerModal').then((m) => ({ default: m.StoryViewerModal || m.default })));
const NotificationDrawer = React.lazy(() => import('./components/NotificationDrawer').then((m) => ({ default: m.NotificationDrawer || m.default })));
const ProductDetailModal = React.lazy(() => import('../discovery/components/ProductDetailModal').then((m) => ({ default: m.ProductDetailModal || m.default })));
const VendorDetailModal = React.lazy(() => import('../discovery/components/VendorDetailModal').then((m) => ({ default: m.VendorDetailModal || m.default })));

const isLiveOrder = (ord) => {
  const status = String(ord?.status || ord?.orderStatus || '').toUpperCase();
  return Boolean(status) && !['DELIVERED', 'CANCELLED', 'REFUNDED', 'COMPLETED'].includes(status);
};

export const HomePage = () => {
  const navigate = useNavigate();
  const { isAuthenticated, isLoading: isAuthLoading, user, openAuthModal } = useAuth();
  const { openCart } = useCart();
  const { openProfile } = useProfileModal();

  // Modals & Drawers
  const [isStoryOpen, setIsStoryOpen] = useState(false);
  const [selectedStoryIndex, setSelectedStoryIndex] = useState(0);
  const [activeStoriesList, setActiveStoriesList] = useState(null);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [selectedVendorName, setSelectedVendorName] = useState('Local Store');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // Location Selector Modal
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [deliveryLocation, setDeliveryLocation] = useState(() => {
    try {
      return localStorage.getItem('wynkie_user_location') || 'Jalandhar';
    } catch {
      return 'Jalandhar';
    }
  });
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const { zIndex: locationModalZIndex } = useBodyScrollLock(
    isLocationModalOpen,
    () => setIsLocationModalOpen(false)
  );

  // Feed State: Priority 1 (Following) -> Priority 2 (Discovery Fallback)
  const [extraPosts, setExtraPosts] = useState([]);
  const [hiddenPostIds, setHiddenPostIds] = useState(() => new Set());
  const [postOverrides, setPostOverrides] = useState({});
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [overrideFeedPhase, setOverrideFeedPhase] = useState(undefined);
  const [overrideNextCursor, setOverrideNextCursor] = useState(undefined);
  const [overrideHasMore, setOverrideHasMore] = useState(undefined);
  const seenPostIdsRef = useRef(new Set());
  const loadMoreTriggerRef = useRef(null);

  const { data: liveOrdersData } = useSafeQuery({
    queryKey: ['homeLiveOrders', user?.id || 'guest'],
    enabled: Boolean(!isAuthLoading && isAuthenticated),
    // Poll quickly only while an order is actually on its way
    refetchInterval: (query) => ((query.state.data?.orders || []).some(isLiveOrder) ? 20000 : 120000),
    queryFn: ({ signal }) => checkoutService.listOrders({ limit: 5 }, signal),
  });

  const liveOrders = (liveOrdersData?.orders || []).filter(isLiveOrder);
  const primaryLiveOrder = liveOrders[0] || null;

  const {
    data: initialFeedData,
    isLoading: isQueryLoadingFeed,
    isError: isFeedError,
    isFetching: isFetchingFeed,
    refetch: refetchHomeFeed,
    isFetchedAfterMount: isFeedFresh,
  } = useSafeQuery({
    queryKey: ['homeFeed', isAuthenticated ? user?.id || 'auth' : 'guest'],
    enabled: !isAuthLoading,
    // Show the last feed immediately and replace it as soon as the server answers
    initialData: () => readFeedCache(user?.id) || undefined,
    initialDataUpdatedAt: 0,
    queryFn: async ({ signal }) => {
      const dedupeList = (list) => {
        const seen = new Set();
        return list.filter((p) => {
          if (!p?.id || seen.has(p.id)) return false;
          seen.add(p.id);
          return true;
        });
      };

      if (isAuthenticated) {
        try {
          const followingRes = await socialService.getFeed(
            {
              feedType: 'FOLLOWING',
              limit: 6,
              fallbackToTrending: true,
            },
            signal
          );
          const followingPosts = followingRes?.posts || [];
          if (followingPosts.length > 0) {
            return {
              posts: dedupeList(followingPosts),
              feedPhase: followingRes?.feedPhase || 'FOLLOWING',
              nextCursor: followingRes.nextCursor || null,
              hasMore: Boolean(followingRes.nextCursor),
            };
          }
        } catch {
          // Following feed failed or empty; fall through cleanly to trending discovery
        }
      }

      // A failure here must surface: returning an empty list would be cached as "no posts yet"
      const discoveryRes = await socialService.getFeed(
        {
          feedType: 'TRENDING',
          limit: 6,
        },
        signal
      );
      return {
        posts: dedupeList(discoveryRes?.posts || []),
        feedPhase: 'DISCOVERY_FALLBACK',
        nextCursor: discoveryRes?.nextCursor || null,
        hasMore: Boolean(discoveryRes?.nextCursor),
      };
    },
    staleTime: 1000 * 90,
  });

  useEffect(() => {
    if (isFeedFresh && !isFeedError && initialFeedData) saveFeedCache(user?.id, initialFeedData);
  }, [isFeedFresh, isFeedError, initialFeedData, user?.id]);

  const isLoadingFeed = isAuthLoading || isQueryLoadingFeed;
  const basePosts = React.useMemo(() => initialFeedData?.posts || [], [initialFeedData]);
  const feedPhase = overrideFeedPhase !== undefined ? overrideFeedPhase : (initialFeedData?.feedPhase || 'FOLLOWING');
  const nextCursor = overrideNextCursor !== undefined ? overrideNextCursor : (initialFeedData?.nextCursor || null);
  const hasMore = overrideHasMore !== undefined ? overrideHasMore : Boolean(initialFeedData?.hasMore);

  const posts = [...basePosts, ...extraPosts]
    .filter((p) => p?.id && !hiddenPostIds.has(p.id))
    .map((p) => (postOverrides[p.id] ? { ...p, ...postOverrides[p.id] } : p));

  useEffect(() => {
    const ids = new Set();
    basePosts.forEach((p) => p?.id && ids.add(p.id));
    extraPosts.forEach((p) => p?.id && ids.add(p.id));
    seenPostIdsRef.current = ids;
  }, [basePosts, extraPosts]);

  // Reload feed when posts are created/updated/deleted globally
  useEffect(() => {
    const handlePostsUpdated = () => {
      setExtraPosts([]);
      setHiddenPostIds(new Set());
      setPostOverrides({});
      setOverrideFeedPhase(undefined);
      setOverrideNextCursor(undefined);
      setOverrideHasMore(undefined);
      refetchHomeFeed();
    };
    window.addEventListener('wynkie:posts-updated', handlePostsUpdated);
    return () => window.removeEventListener('wynkie:posts-updated', handlePostsUpdated);
  }, [refetchHomeFeed]);

  // Live unread notifications badge via cached query + SSE bridge event from SidebarNav
  const {
    data: unreadNotificationsCount = 0,
    refetch: refetchUnreadNotifs,
  } = useSafeQuery({
    queryKey: ['notifications', 'unreadCount', user?.id || 'guest'],
    queryFn: async () => Number((await notificationService.getUnreadCount?.()) || 0),
    enabled: Boolean(isAuthenticated),
    staleTime: 1000 * 30,
  });

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const handleNotifsUpdated = () => {
      refetchUnreadNotifs();
    };
    window.addEventListener('wynkie:notifications-updated', handleNotifsUpdated);
    return () => window.removeEventListener('wynkie:notifications-updated', handleNotifsUpdated);
  }, [isAuthenticated, refetchUnreadNotifs]);

  const setPosts = useCallback((updater) => {
    // Allow inline optimistic updates from SocialPostCard callbacks cleanly
    if (typeof updater !== 'function') return;
    const updated = updater(posts);
    const updatedMap = {};
    const remainingIds = new Set();
    updated.forEach((p) => {
      if (p?.id) {
        updatedMap[p.id] = p;
        remainingIds.add(p.id);
      }
    });
    const removed = posts.filter((p) => p?.id && !remainingIds.has(p.id)).map((p) => p.id);
    if (removed.length > 0) {
      setHiddenPostIds((prev) => {
        const next = new Set(prev);
        removed.forEach((id) => next.add(id));
        return next;
      });
    }
    setPostOverrides((prev) => ({ ...prev, ...updatedMap }));
  }, [posts]);

  // 2. Seamless Infinite Scroll / Pagination
  const loadMorePosts = useCallback(async () => {
    if (isLoadingMore || !hasMore) return;
    setIsLoadingMore(true);

    try {
      if (feedPhase === 'FOLLOWING') {
        const res = await socialService.getFeed({
          feedType: 'FOLLOWING',
          cursor: nextCursor,
          limit: 6,
        });

        const newPosts = res?.posts || [];
        const unique = newPosts.filter((p) => {
          if (seenPostIdsRef.current.has(p.id)) return false;
          seenPostIdsRef.current.add(p.id);
          return true;
        });

        if (unique.length > 0) {
          setExtraPosts((prev) => [...prev, ...unique]);
          setOverrideNextCursor(res.nextCursor || null);
          setOverrideHasMore(Boolean(res.nextCursor));
        } else {
          // Following exhausted! Seamlessly switch to Discovery Fallback
          setOverrideFeedPhase('DISCOVERY_FALLBACK');
          const discRes = await socialService.getFeed({
            feedType: 'TRENDING',
            limit: 6,
          });

          const discPosts = discRes?.posts || [];
          const uniqueDisc = discPosts.filter((p) => {
            if (seenPostIdsRef.current.has(p.id)) return false;
            seenPostIdsRef.current.add(p.id);
            return true;
          });

          setExtraPosts((prev) => [...prev, ...uniqueDisc]);
          setOverrideNextCursor(discRes?.nextCursor || null);
          setOverrideHasMore(Boolean(discRes?.nextCursor));
        }
      } else {
        // In Discovery phase, load next page of discovery posts
        const res = await socialService.getFeed({
          feedType: 'TRENDING',
          cursor: nextCursor,
          limit: 6,
        });

        const newPosts = res?.posts || [];
        const unique = newPosts.filter((p) => {
          if (seenPostIdsRef.current.has(p.id)) return false;
          seenPostIdsRef.current.add(p.id);
          return true;
        });

        if (unique.length > 0) {
          setExtraPosts((prev) => [...prev, ...unique]);
          setOverrideNextCursor(res.nextCursor || null);
          setOverrideHasMore(Boolean(res.nextCursor));
        } else {
          setOverrideHasMore(false);
        }
      }
    } catch {
      setOverrideHasMore(false);
    } finally {
      setIsLoadingMore(false);
    }
  }, [feedPhase, hasMore, isLoadingMore, nextCursor]);

  // Progressive infinite scroll trigger when user nears bottom of feed
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !hasMore || isLoadingFeed) return undefined;
    const target = loadMoreTriggerRef.current;
    if (!target) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMorePosts();
        }
      },
      { rootMargin: '420px 0px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, isLoadingFeed, loadMorePosts]);

  // 3. Search Submission Handler
  const handleSearch = ({ query, aiMode, imageFile }) => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (aiMode) params.set('ai', 'true');
    if (imageFile) params.set('visual', 'true');
    navigate(`/search?${params.toString()}`);
  };

  // Location Selection Handler
  const handleSelectLocation = (loc) => {
    setDeliveryLocation(loc);
    try {
      localStorage.setItem('wynkie_user_location', loc);
    } catch {}
    setIsLocationModalOpen(false);
  };

  const handleUseCurrentGps = () => {
    setLocationError('');
    if (!navigator.geolocation) {
      setLocationError('Your browser cannot share your location. Please pick an area below.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocating(false);
        const locString = 'My current location';
        handleSelectLocation(locString);
      },
      (err) => {
        setIsLocating(false);
        setLocationError(
          err.code === 1
            ? 'Location is turned off for this site. Allow it in your browser, or pick an area below.'
            : 'We could not find your location. Please pick an area below.'
        );
      },
      { timeout: 8000, enableHighAccuracy: true }
    );
  };

  return (
    <div className="w-full min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] pb-24 md:pb-12">
      {/* 1. Mobile Top Branding Bar (Left: +, Center: Wordmark, Right: Bell) */}
      <MobileTopBar
        onOpenCreate={() => setIsCreateModalOpen(true)}
        onOpenNotifications={() => setIsNotificationOpen(true)}
        unreadNotificationsCount={unreadNotificationsCount}
      />

      <div className="w-full max-w-[630px] mx-auto px-3 sm:px-4 pt-2 sm:pt-4 space-y-4 sm:space-y-5">
        {/* ========================================================================= */}
        {/* 1. STORIES SECTION                                                        */}
        {/* ========================================================================= */}
        <HomeStoriesRow
          onSelectStory={(index, storiesList) => {
            setSelectedStoryIndex(index);
            setActiveStoriesList(storiesList);
            setIsStoryOpen(true);
          }}
          onOpenCreateStory={() => setIsCreateModalOpen(true)}
        />

        {/* ========================================================================= */}
        {/* 2. UNIFIED AI DISCOVERY & SEARCH BOX (Non-sticky, scrolls with page)      */}
        {/* ========================================================================= */}
        <UnifiedSearchBox onSearch={handleSearch} />

        {/* Live Active Order Banner (Blinkit / Zomato style) */}
        {primaryLiveOrder && (
          <div
            data-testid="home-live-order-banner"
            className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--brand-primary)]/35 shadow-sm flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center shrink-0 relative">
                <Truck className="w-5 h-5" />
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse border-2 border-[var(--bg-card)]" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[var(--text-main)] truncate">
                  Live Order #{primaryLiveOrder.orderNumber || primaryLiveOrder.id}
                  {liveOrders.length > 1 ? ` (+${liveOrders.length - 1} more)` : ''}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  Status:{' '}
                  <span className="font-semibold text-[var(--brand-primary)]">
                    {String(primaryLiveOrder.status || primaryLiveOrder.orderStatus || 'ACTIVE').replace(/_/g, ' ')}
                  </span>
                  {primaryLiveOrder.vendorOrders?.[0]?.vendor?.tradeName
                    ? ` · ${primaryLiveOrder.vendorOrders[0].vendor.tradeName}`
                    : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/orders/${primaryLiveOrder.id}`)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
            >
              <span>View Live Order</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 3. FOUR LARGE DISCOVERY CARDS (2x2 Rectangular Grid matching sketch)       */}
        {/* ========================================================================= */}
        <DiscoveryCardsGrid
          onOpenLocationModal={() => setIsLocationModalOpen(true)}
        />

        {/* ========================================================================= */}
        {/* 4. FOLLOWING FEED & DISCOVERY FALLBACK                                    */}
        {/* ========================================================================= */}
        <section className="w-full space-y-4 pt-2" aria-label="Social Feed">
          {/* Feed Phase Label / Divider */}
          <div className="flex items-center justify-between px-1">
            <h2 className="font-display font-bold text-xs uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span>
                {feedPhase === 'FOLLOWING'
                  ? 'Posts From Accounts You Follow'
                  : 'Near you'}
              </span>
            </h2>

            {feedPhase === 'DISCOVERY_FALLBACK' && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] border border-[var(--brand-primary)]/20">
                Fresh & Trending
              </span>
            )}
          </div>

          {/* Feed Loading Skeletons */}
          {isLoadingFeed ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div
                  key={`skeleton-${i}`}
                  className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-4 space-y-3 animate-pulse"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[var(--bg-secondary)]" />
                    <div className="space-y-1.5 flex-1">
                      <div className="h-3 bg-[var(--bg-secondary)] rounded-md w-28" />
                      <div className="h-2.5 bg-[var(--bg-secondary)] rounded-md w-16" />
                    </div>
                  </div>
                  <div className="aspect-[4/3] bg-[var(--bg-secondary)] rounded-2xl" />
                  <div className="h-3 bg-[var(--bg-secondary)] rounded-md w-3/4" />
                </div>
              ))}
            </div>
          ) : isFeedError && posts.length === 0 ? (
            /* Feed could not be loaded */
            <div
              role="alert"
              className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-8 text-center space-y-3"
            >
              <AlertCircle className="w-10 h-10 mx-auto text-[var(--brand-primary)]" />
              <h3 className="font-display font-bold text-base text-[var(--text-main)]">
                Couldn't load your feed
              </h3>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                Check your internet and try again. It can take a minute to start.
              </p>
              <button
                type="button"
                onClick={() => refetchHomeFeed()}
                disabled={isFetchingFeed}
                className="px-4 py-2 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                {isFetchingFeed ? 'Trying again...' : 'Try again'}
              </button>
            </div>
          ) : posts.length === 0 ? (
            /* Empty Feed State */
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-8 text-center space-y-3">
              <Compass className="w-10 h-10 mx-auto text-[var(--brand-primary)]" />
              <h3 className="font-display font-bold text-base text-[var(--text-main)]">
                No Posts in Your Neighborhood Yet
              </h3>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                Follow local shops, artisans, and creators or search to discover fresh products and services.
              </p>
              <button
                onClick={() => navigate('/discover')}
                className="px-4 py-2 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
              >
                Explore Neighborhood
              </button>
            </div>
          ) : (
            /* Social Posts List */
            <div className="space-y-4">
              {posts.map((post, postIdx) => (
                <div
                  key={post.id}
                  className={postIdx > 1 ? 'wynkie-feed-card-defer' : undefined}
                >
                  <SocialPostCard
                    post={post}
                    isPriorityMedia={postIdx === 0}
                    onSelectProduct={(product) => setSelectedProduct(product)}
                    onSelectVendor={(vendorId, vendorName) => {
                      openProfile(vendorId, 'VENDOR');
                    }}
                    onPostUpdated={(updatedPost) => {
                      setPosts((prev) =>
                        prev.map((p) => (p.id === updatedPost.id ? { ...p, ...updatedPost } : p))
                      );
                    }}
                    onPostRemoved={(removedId) => {
                      setPosts((prev) => prev.filter((p) => p.id !== removedId));
                    }}
                  />
                </div>
              ))}

              {/* End of Following Notification Banner */}
              {feedPhase === 'FOLLOWING' && !hasMore && (
                <div className="p-4 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] text-center space-y-1 animate-in fade-in">
                  <p className="text-xs font-bold text-[var(--text-main)]">
                    You're all caught up on followed posts!
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    More from people near you.
                  </p>
                </div>
              )}

              {/* Load More Button or Infinite Scroll Trigger */}
              {hasMore && (
                <div ref={loadMoreTriggerRef} className="text-center pt-2 pb-4">
                  <button
                    onClick={loadMorePosts}
                    disabled={isLoadingMore}
                    className="px-5 py-2.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/50 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-all shadow-xs flex items-center gap-2 mx-auto disabled:opacity-50"
                  >
                    {isLoadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--brand-primary)]" />
                        <span>Loading more...</span>
                      </>
                    ) : (
                      <span>Load More Neighborhood Finds</span>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* ========================================================================= */}
      {/* MODALS & OVERLAYS                                                         */}
      {/* ========================================================================= */}

      {/* 1. Full-Screen Story Viewer */}
      {isStoryOpen && (
        <React.Suspense fallback={null}>
          <StoryViewerModal
            isOpen={isStoryOpen}
            initialCreatorIndex={selectedStoryIndex}
            creatorGroups={activeStoriesList}
            stories={activeStoriesList}
            onClose={() => setIsStoryOpen(false)}
            onSelectVendor={(vendorId, vendorName) => {
              setSelectedVendorId(vendorId);
              if (vendorName) setSelectedVendorName(vendorName);
            }}
          />
        </React.Suspense>
      )}

      {/* 2. Slide-over Notification Drawer */}
      {isNotificationOpen && (
        <React.Suspense fallback={null}>
          <NotificationDrawer
            isOpen={isNotificationOpen}
            onClose={() => setIsNotificationOpen(false)}
          />
        </React.Suspense>
      )}

      {/* 3. Product Quick Detail Modal */}
      {selectedProduct && (
        <React.Suspense fallback={null}>
          <ProductDetailModal
            item={selectedProduct}
            isOpen={Boolean(selectedProduct)}
            onClose={() => setSelectedProduct(null)}
            onAddToCart={() => openCart()}
          />
        </React.Suspense>
      )}

      {/* 4. Merchant Storefront Detail Modal */}
      {selectedVendorId && (
        <React.Suspense fallback={null}>
          <VendorDetailModal
            vendorId={selectedVendorId}
            vendorName={selectedVendorName}
            isOpen={Boolean(selectedVendorId)}
            onClose={() => setSelectedVendorId(null)}
            onSelectProduct={(p) => setSelectedProduct(p)}
          />
        </React.Suspense>
      )}

      {/* 5. Hyperlocal Delivery Location Modal */}
      {isLocationModalOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200 overflow-hidden"
            style={{ zIndex: locationModalZIndex }}
            onClick={() => setIsLocationModalOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Select delivery location"
            data-lenis-prevent
          >
            <div
              className="w-full sm:max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[85dvh] overflow-y-auto overscroll-contain"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-[var(--brand-primary)]" />
                <h3 className="font-display font-bold text-base text-[var(--text-main)]">
                  Your Delivery Location
                </h3>
              </div>
              <button
                onClick={() => setIsLocationModalOpen(false)}
                className="p-1 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
                aria-label="Close location selector"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              WYNKIE delivers fresh groceries, electronics, and local products in 15–20 minutes from nearby neighborhood stores.
            </p>

            {locationError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{locationError}</span>
              </div>
            )}

            {/* GPS Detection Button */}
            <button
              onClick={handleUseCurrentGps}
              disabled={isLocating}
              className="w-full py-3 px-4 rounded-2xl bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 active:scale-98 transition-all"
            >
              {isLocating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Navigation className="w-4 h-4" />
              )}
              <span>Use my location</span>
            </button>

            {/* Quick Neighborhood Presets */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                Pick your area
              </span>
              {[
                'Model Town, Jalandhar',
                'Rama Mandi, Jalandhar',
                'Nakodar Road, Jalandhar',
                'Urban Estate, Jalandhar',
                'Maqsudan, Jalandhar',
              ].map((loc) => (
                <button
                  key={loc}
                  onClick={() => handleSelectLocation(loc)}
                  className={`w-full p-2.5 rounded-xl text-left text-xs font-medium flex items-center justify-between border transition-all ${
                    deliveryLocation === loc
                      ? 'bg-[var(--brand-glow)] text-[var(--brand-primary)] border-[var(--brand-primary)]/40 font-bold'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-main)] border-[var(--border-line)] hover:border-[var(--brand-primary)]/30'
                  }`}
                >
                  <span>{loc}</span>
                  {deliveryLocation === loc && (
                    <CheckCircle className="w-4 h-4 text-[var(--brand-primary)]" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
        </OverlayPortal>
      )}
      {/* 6. Post / Story Creator Modal */}
      {isCreateModalOpen && (
        <React.Suspense fallback={null}>
          <CreateModal
            isOpen={isCreateModalOpen}
            onClose={() => setIsCreateModalOpen(false)}
            onPostCreated={() => window.dispatchEvent(new CustomEvent('wynkie:posts-updated'))}
            onStoryCreated={() => window.dispatchEvent(new CustomEvent('wynkie:stories-updated'))}
          />
        </React.Suspense>
      )}
    </div>
  );
};

export default HomePage;
