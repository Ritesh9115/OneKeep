import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Compass,
  Users,
  Film,
  ShoppingBag,
  Layers,
  Sparkles,
  Loader2,
  AlertCircle,
  SlidersHorizontal,
  Star,
  Check,
  Store,
} from 'lucide-react';
import { StoriesBar } from './components/StoriesBar';
import { UniversalSearchBar } from './components/UniversalSearchBar';
import { ListingCard } from './components/ListingCard';
import { SocialPostCard } from './components/SocialPostCard';
import { ReelsCarousel } from './components/ReelsCarousel';
import { NearbyShopsWidget } from './components/NearbyShopsWidget';
import { ProductDetailModal } from './components/ProductDetailModal';
import { VendorDetailModal } from './components/VendorDetailModal';
import { searchService } from '../../services/api/searchService';
import { socialService } from '../../services/api/socialService';
import { userService } from '../../services/api/userService';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useProfileModal } from '../../context/ProfileModalContext';
import { useSafeQuery } from '../../lib/queryClient';
import { WynkieLoader } from '../../components/ui';
import { SafeImage } from '../../components/ui/ProductPlaceholder';

export const DiscoveryPage = () => {
  const { cart, openCart } = useCart();
  const { user } = useAuth();
  const { openProfile } = useProfileModal();
  const [searchParams, setSearchParams] = useSearchParams();

  // Search state
  const queryParam = searchParams.get('q') || '';
  const categoryParam = searchParams.get('category') || 'all';

  const [query, setQuery] = useState(queryParam);
  const [useGenerative, setUseGenerative] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState(categoryParam);
  const [activeTab, setActiveTab] = useState('FOR_YOU');

  // Filter state
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [sortBy, setSortBy] = useState('relevance');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [radiusKm, setRadiusKm] = useState(10);
  const [minRating, setMinRating] = useState(0);
  const [inStockOnly, setInStockOnly] = useState(false);

  // Modals state
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [selectedVendorName, setSelectedVendorName] = useState('Local shop');

  // Search Results state
  const [searchResults, setSearchResults] = useState([]);
  const [matchedShops, setMatchedShops] = useState([]);
  const [matchedUsers, setMatchedUsers] = useState([]);
  const [parsedIntent, setParsedIntent] = useState(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [hasSearched, setHasSearched] = useState(Boolean(queryParam));

  // Social Feed state (cached & deduplicated by active tab + viewer)
  const [postOverrides, setPostOverrides] = useState({});
  const [hiddenPostIds, setHiddenPostIds] = useState(() => new Set());
  const activeFeedType = activeTab === 'FOLLOWING' ? 'FOLLOWING' : 'TRENDING';

  const {
    data: discoveryFeedData,
    isLoading: isLoadingPosts,
  } = useSafeQuery({
    queryKey: ['discoveryFeed', activeFeedType, user?.id || 'guest'],
    queryFn: async ({ signal }) => {
      try {
        const feed = await socialService.getFeed(
          { feedType: activeFeedType, limit: 8 },
          signal
        );
        return feed?.posts || [];
      } catch {
        return [];
      }
    },
    staleTime: 1000 * 90,
  });

  const posts = useMemo(
    () =>
      (discoveryFeedData || [])
        .filter((p) => p?.id && !hiddenPostIds.has(p.id))
        .map((p) => (postOverrides[p.id] ? { ...p, ...postOverrides[p.id] } : p)),
    [discoveryFeedData, hiddenPostIds, postOverrides]
  );

  const setPosts = useCallback(
    (updater) => {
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
    },
    [posts]
  );

  // Active filter count
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (sortBy !== 'relevance') count++;
    if (minPrice) count++;
    if (maxPrice) count++;
    if (radiusKm !== 10) count++;
    if (minRating > 0) count++;
    if (inStockOnly) count++;
    return count;
  }, [sortBy, minPrice, maxPrice, radiusKm, minRating, inStockOnly]);

  // Execute Search
  const performSearch = useCallback(
    async (q, category, genMode, radius) => {
      const searchTerm = (q || '').trim();
      const hasCategory = category && category !== 'all';
      if (!searchTerm && !hasCategory) {
        setHasSearched(false);
        setSearchResults([]);
        setMatchedShops([]);
        setMatchedUsers([]);
        setParsedIntent(null);
        setSearchError(null);
        return;
      }

      setIsSearching(true);
      setSearchError(null);
      setHasSearched(true);

      try {
        const fullQuery = searchTerm || (hasCategory ? category : '');
        const [res, vRes, uRes] = await Promise.all([
          searchService.search({
            q: fullQuery,
            category: hasCategory ? category : undefined,
            useHybrid: true,
            useGenerative: genMode,
            radiusKm: radius,
            minPrice: minPrice ? parseFloat(minPrice) : undefined,
            maxPrice: maxPrice ? parseFloat(maxPrice) : undefined,
            minRating: minRating > 0 ? minRating : undefined,
            sortBy,
            inStockOnly,
            limit: 30,
          }),
          userService
            .listPublicVendors({
              search: searchTerm || undefined,
              category: hasCategory ? category : undefined,
              limit: 8,
            })
            .catch(() => ({ vendors: [] })),
          typeof userService.searchPublicUsers === 'function' && searchTerm
            ? userService.searchPublicUsers({ search: searchTerm, limit: 8 }).catch(() => ({ users: [] }))
            : Promise.resolve({ users: [] }),
        ]);
        setSearchResults(res.results || []);
        setMatchedShops(vRes?.vendors || []);
        setMatchedUsers(uRes?.users || []);
        setParsedIntent(res.parsedIntent || null);
        setSearchError(null);
      } catch (err) {
        setSearchError(err.message || 'Unable to load nearby products. Please check your connection and retry.');
        setSearchResults([]);
        setMatchedShops([]);
        setMatchedUsers([]);
      } finally {
        setIsSearching(false);
      }
    },
    [minPrice, maxPrice, minRating, sortBy, inStockOnly]
  );

  // Filtered & Sorted Search Results
  const processedResults = useMemo(() => {
    let items = [...searchResults];

    // Filter by price range
    if (minPrice) {
      const min = parseFloat(minPrice);
      if (!isNaN(min)) {
        items = items.filter((item) => Number(item.price ?? 0) >= min);
      }
    }
    if (maxPrice) {
      const max = parseFloat(maxPrice);
      if (!isNaN(max)) {
        items = items.filter((item) => Number(item.price ?? 0) <= max);
      }
    }

    // Filter by rating
    if (minRating > 0) {
      items = items.filter((item) => Number(item.rating ?? 0) >= minRating);
    }

    // Filter by stock availability
    if (inStockOnly) {
      items = items.filter((item) => item.inStock !== false);
    }

    // Sort items
    if (sortBy === 'price_asc') {
      items.sort((a, b) => Number(a.price ?? 0) - Number(b.price ?? 0));
    } else if (sortBy === 'price_desc') {
      items.sort((a, b) => Number(b.price ?? 0) - Number(a.price ?? 0));
    } else if (sortBy === 'rating') {
      items.sort((a, b) => Number(b.rating ?? 0) - Number(a.rating ?? 0));
    }

    return items;
  }, [searchResults, minPrice, maxPrice, minRating, inStockOnly, sortBy]);

  // Synchronize when URL search parameters change
  useEffect(() => {
    if (queryParam || categoryParam !== 'all') {
      setQuery(queryParam);
      setSelectedCategory(categoryParam);
      performSearch(queryParam, categoryParam, useGenerative, radiusKm);
    }
  }, [queryParam, categoryParam, performSearch, useGenerative, radiusKm]);

  const handleSearchSubmit = (textToSearch) => {
    const q = textToSearch !== undefined ? textToSearch : query;
    setSearchParams((prev) => {
      if (q) prev.set('q', q);
      else prev.delete('q');
      return prev;
    });
    performSearch(q, selectedCategory, useGenerative, radiusKm);
  };

  const handleSelectCategory = (catId) => {
    setSelectedCategory(catId);
    setSearchParams((prev) => {
      if (catId !== 'all') prev.set('category', catId);
      else prev.delete('category');
      return prev;
    });
    performSearch(query, catId, useGenerative, radiusKm);
  };

  const handleOpenVendorModal = (vendorId, vendorName) => {
    setSelectedVendorId(vendorId);
    if (vendorName) setSelectedVendorName(vendorName);
  };

  const handleResetFilters = () => {
    setSortBy('relevance');
    setMinPrice('');
    setMaxPrice('');
    setRadiusKm(10);
    setMinRating(0);
    setInStockOnly(false);
  };

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* ========================================================= */}
          {/* REGION 1: LEFT SIDEBAR (Desktop Navigation & Quick Links) */}
          {/* ========================================================= */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-24 space-y-6">
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 space-y-2 shadow-sm">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider px-3">
                Explore
              </span>

              <button
                onClick={() => {
                  setActiveTab('FOR_YOU');
                  setHasSearched(false);
                  setQuery('');
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                  activeTab === 'FOR_YOU' && !hasSearched
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <Compass className="w-4 h-4" />
                <span>For you</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('FOLLOWING');
                  setHasSearched(false);
                  setQuery('');
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                  activeTab === 'FOLLOWING'
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Shops you follow</span>
              </button>

              <button
                onClick={() => {
                  setActiveTab('REELS');
                  setHasSearched(false);
                  setQuery('');
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                  activeTab === 'REELS'
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                }`}
              >
                <Film className="w-4 h-4" />
                <span>Local Reels & Clips</span>
              </button>
            </div>

            {/* Category Quick Links */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 space-y-2 shadow-sm">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider px-3">
                Categories
              </span>
              {[
                { id: 'groceries', label: 'Groceries & Staples', icon: Layers },
                { id: 'restaurants', label: 'Restaurants & Kitchens', icon: ShoppingBag },
                { id: 'services', label: 'Repairs & Home Services', icon: Sparkles },
                { id: 'rentals', label: 'Camera & Gadget Rentals', icon: Film },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleSelectCategory(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs transition-colors ${
                    selectedCategory === item.id
                      ? 'bg-[var(--brand-glow)] text-[var(--brand-primary)] font-semibold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  <item.icon className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </aside>

          {/* ========================================================= */}
          {/* REGION 2: CENTER FEED (Stories, Search, Results & Social) */}
          {/* ========================================================= */}
          <main className="lg:col-span-6 space-y-6">
            {/* 1. Stories Bar */}
            <div className="empty:hidden bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-3.5 shadow-sm">
              <StoriesBar />
            </div>

            <nav aria-label="More ways to shop" className="flex gap-2 overflow-x-auto pb-1">
              {[
                ['/verticals?tab=food', 'Order food'],
                ['/verticals?tab=services', 'Book a service'],
                ['/verticals?tab=rentals', 'Rent something'],
                ['/group-carts', 'Shop with friends'],
              ].map(([to, label]) => (
                <Link
                  key={to}
                  to={to}
                  className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[var(--border-line)] bg-[var(--bg-card)] px-4 text-sm font-semibold hover:border-[var(--brand-primary)]"
                >
                  {label}
                </Link>
              ))}
            </nav>

            {/* 2. Universal Search Bar */}
            <div className="space-y-3">
              <UniversalSearchBar
                query={query}
                onQueryChange={setQuery}
                useGenerative={useGenerative}
                onToggleGenerative={() => {
                  const nextGen = !useGenerative;
                  setUseGenerative(nextGen);
                  if (query.trim() || selectedCategory !== 'all') {
                    performSearch(query, selectedCategory, nextGen, radiusKm);
                  }
                }}
                selectedCategory={selectedCategory}
                onSelectCategory={handleSelectCategory}
                onSearchSubmit={handleSearchSubmit}
              />

              {/* Filter Controls Toggle & Quick Actions */}
              <div className="flex items-center justify-between text-xs px-1">
                <button
                  onClick={() => setIsFilterOpen((prev) => !prev)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border transition-all ${
                    isFilterOpen || activeFilterCount > 0
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)] text-[var(--brand-primary)] font-semibold'
                      : 'border-[var(--border-line)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="w-4 h-4 rounded-full bg-[var(--brand-primary)] text-white text-[10px] flex items-center justify-center font-bold">
                      {activeFilterCount}
                    </span>
                  )}
                </button>

                {activeFilterCount > 0 && (
                  <button
                    onClick={handleResetFilters}
                    className="text-[11px] text-[var(--brand-primary)] hover:underline font-medium"
                  >
                    Reset all filters
                  </button>
                )}
              </div>

              {/* Expandable Advanced Filters Drawer */}
              {isFilterOpen && (
                <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-4 animate-in slide-in-from-top-2 duration-150 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Sort Order */}
                    <div className="space-y-1.5">
                      <label className="font-semibold text-[var(--text-main)] block">Sort By</label>
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value)}
                        className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-3 py-2 text-[var(--text-main)] focus:outline-none focus:border-[var(--brand-primary)]"
                      >
                        <option value="relevance">Relevance & Proximity</option>
                        <option value="price_asc">Price: Low to High</option>
                        <option value="price_desc">Price: High to Low</option>
                        <option value="rating">Highest Rated (4.5+)</option>
                      </select>
                    </div>

                    {/* Proximity Distance */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-semibold text-[var(--text-main)]">
                        <span>Max Distance</span>
                        <span className="text-[var(--brand-primary)]">{radiusKm} km</span>
                      </div>
                      <input
                        type="range"
                        min="2"
                        max="25"
                        step="1"
                        value={radiusKm}
                        onChange={(e) => setRadiusKm(parseInt(e.target.value, 10))}
                        className="w-full accent-[var(--brand-primary)]"
                      />
                    </div>

                    {/* Price Range */}
                    <div className="space-y-1.5">
                      <label className="font-semibold text-[var(--text-main)] block">Price Range (₹)</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          placeholder="Min"
                          value={minPrice}
                          onChange={(e) => setMinPrice(e.target.value)}
                          className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-2.5 py-1.5 text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                        />
                        <span className="text-[var(--text-muted)]">-</span>
                        <input
                          type="number"
                          placeholder="Max"
                          value={maxPrice}
                          onChange={(e) => setMaxPrice(e.target.value)}
                          className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-xl px-2.5 py-1.5 text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                        />
                      </div>
                    </div>

                    {/* Rating & Availability */}
                    <div className="space-y-1.5">
                      <label className="font-semibold text-[var(--text-main)] block">Verified Badges</label>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setMinRating((r) => (r === 4 ? 0 : 4))}
                          className={`px-3 py-1 rounded-xl border flex items-center gap-1 transition-colors ${
                            minRating === 4
                              ? 'border-amber-500 bg-amber-500/10 text-amber-600 font-semibold'
                              : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                          }`}
                        >
                          <Star className="w-3 h-3 fill-amber-500" />
                          <span>4+ Stars</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setInStockOnly((s) => !s)}
                          className={`px-3 py-1 rounded-xl border flex items-center gap-1 transition-colors ${
                            inStockOnly
                              ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 font-semibold'
                              : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>In Stock Only</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 3. Search Results View (Active Query) */}
            {hasSearched ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-bold text-base text-[var(--text-main)] flex items-center gap-2">
                    <span>Search Results</span>
                    <span className="text-xs text-[var(--text-muted)] font-normal">
                      ({processedResults.length} nearby offers)
                    </span>
                    {useGenerative && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gradient-to-r from-[#FF5A1F] to-[#FFC83D] text-white">
                        AI Intent Parsed
                      </span>
                    )}
                  </h3>
                  <button
                    onClick={() => {
                      setHasSearched(false);
                      setQuery('');
                      setSelectedCategory('all');
                      setSearchParams({});
                    }}
                    className="text-xs text-[var(--brand-primary)] font-medium hover:underline"
                  >
                    Clear Search
                  </button>
                </div>

                {isSearching ? (
                  <div className="py-12 flex justify-center">
                    <WynkieLoader
                      size="sm"
                      message="Scanning nearby shops..."
                      subMessage="Calculating live inventory and distance"
                    />
                  </div>
                ) : searchError ? (
                  <div className="p-6 rounded-2xl bg-[var(--bg-card)] border border-red-500/20 text-center space-y-3">
                    <div className="w-10 h-10 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mx-auto">
                      <AlertCircle className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h4 className="font-semibold text-sm text-[var(--text-main)]">Search Service Unavailable</h4>
                      <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">{searchError}</p>
                    </div>
                    <button
                      onClick={() => performSearch(query, selectedCategory, useGenerative, radiusKm)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-primary)] text-white hover:opacity-90 transition-opacity shadow-sm"
                    >
                      Retry Search
                    </button>
                  </div>
                ) : processedResults.length === 0 && matchedShops.length === 0 && matchedUsers.length === 0 ? (
                  <div className="p-10 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl space-y-2">
                    <ShoppingBag className="w-8 h-8 text-[var(--text-muted)] mx-auto opacity-50" />
                    <h4 className="font-semibold text-sm text-[var(--text-main)]">
                      No nearby products, stores, or profiles found
                    </h4>
                    <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                      Try adjusting your keywords, toggling off filters, or using AI search to match natural conversational phrases.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {useGenerative && parsedIntent && (
                      <div className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/25 text-xs flex flex-wrap items-center gap-2">
                        <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                        <span className="font-bold text-[var(--brand-primary)]">AI Understood:</span>
                        <span>{parsedIntent.normalizedKeywords}</span>
                        {parsedIntent.maxPrice != null && <span className="font-semibold">• Max ₹{parsedIntent.maxPrice}</span>}
                        {parsedIntent.detectedCategory && <span>• {parsedIntent.detectedCategory}</span>}
                      </div>
                    )}

                    {matchedShops.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-[var(--text-main)] flex items-center gap-1.5">
                          <Store className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          <span>Matching Stores ({matchedShops.length})</span>
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {matchedShops.map((shop) => (
                            <div
                              key={shop.id}
                              onClick={() => openProfile(shop.id || shop.slug, 'VENDOR')}
                              className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] cursor-pointer flex items-center gap-3 transition-colors"
                            >
                              <div className="w-10 h-10 rounded-xl overflow-hidden bg-[var(--bg-secondary)] shrink-0">
                                <SafeImage
                                  src={shop.logoUrl || shop.avatar || shop.bannerUrl || null}
                                  alt={shop.tradeName || 'Store'}
                                  placeholderType="store"
                                  className="w-full h-full object-cover"
                                  targetWidth={96}
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold truncate">{shop.tradeName || shop.name}</p>
                                <p className="text-[11px] text-[var(--text-muted)] truncate">
                                  {shop.businessType}{shop.city ? ` • ${shop.city}` : ''}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {matchedUsers.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs font-bold text-[var(--text-main)] flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          <span>Public Profiles ({matchedUsers.length})</span>
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {matchedUsers.map((person) => (
                            <div
                              key={person.id}
                              onClick={() => openProfile(person.id, 'USER')}
                              className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] cursor-pointer flex items-center gap-3 transition-colors"
                            >
                              <div className="w-10 h-10 rounded-full overflow-hidden bg-[var(--bg-secondary)] shrink-0 flex items-center justify-center font-bold text-xs text-[var(--brand-primary)]">
                                {person.avatarUrl ? (
                                  <SafeImage
                                    src={person.avatarUrl}
                                    alt={person.displayName}
                                    placeholderType="user"
                                    className="w-full h-full object-cover"
                                    targetWidth={96}
                                  />
                                ) : (
                                  <span>{(person.displayName || 'W').charAt(0).toUpperCase()}</span>
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold truncate">{person.displayName}</p>
                                <p className="text-[11px] text-[var(--text-muted)] truncate">@{person.username}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {processedResults.length > 0 && (
                      <div className="grid grid-cols-2 gap-4">
                        {processedResults.map((item) => (
                          <ListingCard
                            key={item.id}
                            item={item}
                            onOpenDetail={(product) => setSelectedProduct(product)}
                            onOpenVendor={(vId) => openProfile(vId || item.vendor?.id, 'VENDOR')}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Default Feed (When no active query) */
              <div className="space-y-6">
                {/* Short Video / Reels Carousel */}
                <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 shadow-sm">
                  <ReelsCarousel />
                </div>

                {/* Feed Tabs: Trending vs Following */}
                <div className="flex items-center justify-between border-b border-[var(--border-line)] pb-2">
                  <div className="flex gap-4">
                    <button
                      onClick={() => setActiveTab('FOR_YOU')}
                      className={`text-sm font-semibold pb-2 -mb-2.5 transition-colors border-b-2 ${
                        activeTab === 'FOR_YOU'
                          ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      Popular near you
                    </button>
                    <button
                      onClick={() => setActiveTab('FOLLOWING')}
                      className={`text-sm font-semibold pb-2 -mb-2.5 transition-colors border-b-2 ${
                        activeTab === 'FOLLOWING'
                          ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                          : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      Shops you follow
                    </button>
                  </div>
                </div>

                {/* Social Posts Stream */}
                {isLoadingPosts ? (
                  <div className="py-12 text-center space-y-2">
                    <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)] mx-auto" />
                    <p className="text-xs text-[var(--text-muted)]">Loading community updates...</p>
                  </div>
                ) : posts.length === 0 ? (
                  <div className="p-8 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl space-y-2">
                    <p className="text-xs text-[var(--text-muted)]">
                      No posts currently in this feed. Explore trending shops in the sidebar!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {posts.map((post) => (
                      <SocialPostCard
                        key={post.id}
                        post={post}
                        onSelectProduct={(p) => setSelectedProduct(p)}
                        onSelectVendor={handleOpenVendorModal}
                        onPostUpdated={(updated) => {
                          setPosts((prev) =>
                            prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p))
                          );
                        }}
                        onPostRemoved={(removedId) => {
                          setPosts((prev) => prev.filter((p) => p.id !== removedId));
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </main>

          {/* ========================================================= */}
          {/* REGION 3: RIGHT SIDEBAR (Mini-Cart & Nearby Shops) */}
          {/* ========================================================= */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-24 space-y-6">
            {/* Mini-Cart Widget */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-[var(--brand-primary)]" />
                  <h3 className="font-display font-bold text-sm text-[var(--text-main)]">
                    Your Cart
                  </h3>
                </div>
                <span className="text-xs font-semibold text-[var(--brand-primary)] bg-[var(--brand-glow)] px-2 py-0.5 rounded-full">
                  {cart.itemCount} items
                </span>
              </div>

              {cart.items.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-3 text-center">
                  Your cart is empty. Add items from nearby stores to order together!
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {cart.items.slice(0, 3).map((item) => (
                      <div key={item.id} className="flex justify-between text-xs py-1">
                        <span className="text-[var(--text-main)] truncate max-w-[140px]">
                          {item.quantity}x {item.title || 'Product'}
                        </span>
                        <span className="font-semibold text-[var(--text-main)]">
                          ₹{item.totalPrice.toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                    {cart.items.length > 3 && (
                      <p className="text-[11px] text-[var(--text-muted)] italic">
                        +{cart.items.length - 3} more items in cart...
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[var(--border-line)] flex justify-between text-xs font-semibold">
                    <span>Subtotal</span>
                    <span className="text-[var(--brand-primary)] font-display text-sm font-bold">
                      ₹{cart.subtotal.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <button
                    onClick={openCart}
                    className="w-full py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-semibold hover:opacity-95 shadow-sm transition-all"
                  >
                    View Cart & Checkout
                  </button>
                </div>
              )}
            </div>

            {/* Nearby Shops Widget */}
            <NearbyShopsWidget
              onSelectVendor={(vendorId, vendorName) => handleOpenVendorModal(vendorId, vendorName)}
            />
          </aside>
        </div>
      </div>

      {/* Product Detail Modal */}
      {selectedProduct && (
        <ProductDetailModal
          item={selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onOpenVendor={(vendorId) => {
            setSelectedProduct(null);
            handleOpenVendorModal(vendorId, selectedProduct.vendor?.tradeName);
          }}
        />
      )}

      {/* Vendor Storefront Modal */}
      {selectedVendorId && (
        <VendorDetailModal
          vendorId={selectedVendorId}
          vendorName={selectedVendorName}
          onClose={() => setSelectedVendorId(null)}
          onSelectProduct={(product) => {
            setSelectedVendorId(null);
            setSelectedProduct(product);
          }}
        />
      )}
    </div>
  );
};

