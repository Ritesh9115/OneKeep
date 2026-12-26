import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  Sparkles,
  SlidersHorizontal,
  Star,
  Check,
  ShoppingBag,
  Store,
  AlertCircle,
  X,
  Layers,
  ArrowUpDown,
} from 'lucide-react';
import { searchService } from '../../services/api/searchService';
import { userService } from '../../services/api/userService';
import { saveSearchContext, getSavedSearchContext } from '../../services/searchContext';
import { ListingCard } from '../discovery/components/ListingCard';
import { ProductDetailModal } from '../discovery/components/ProductDetailModal';
import { VendorDetailModal } from '../discovery/components/VendorDetailModal';
import { WynkieLoader } from '../../components/ui';
import { SafeImage } from '../../components/ui/ProductPlaceholder';
import { useProfileModal } from '../../context/ProfileModalContext';

const SEARCH_CATEGORIES = [
  { id: 'all', label: 'Everything' },
  { id: 'groceries', label: 'Groceries' },
  { id: 'electronics', label: 'Electronics' },
  { id: 'restaurants', label: 'Food & Bakery' },
  { id: 'services', label: 'Repairs & Services' },
  { id: 'rentals', label: 'On rent' },
  { id: 'fashion', label: 'Fashion & Shoes' },
];

const SEARCH_PROMPTS = [
  'iPhone 15 back cover under ₹500',
  'Basmati chawal 5kg 500 ke andar',
  'Amul Gold full cream milk 1L',
  'Belgian chocolate truffle cake',
  'Sony A7 camera rental 2 days',
];

export const SearchPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const savedContext = useMemo(() => getSavedSearchContext(), []);
  const { openProfile } = useProfileModal();

  const initialQuery = searchParams.get('q') ?? (savedContext?.query || '');
  const initialCategory = searchParams.get('category') ?? (savedContext?.selectedCategory || 'all');

  const [query, setQuery] = useState(initialQuery);
  const [useGenerative, setUseGenerative] = useState(savedContext?.useGenerative ?? false);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [activeTab, setActiveTab] = useState(savedContext?.activeTab || 'ALL'); // ALL, PRODUCTS, SHOPS

  // Filters
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [sortBy, setSortBy] = useState(savedContext?.sortBy || 'relevance');
  const [minPrice, setMinPrice] = useState(savedContext?.minPrice || '');
  const [maxPrice, setMaxPrice] = useState(savedContext?.maxPrice || '');
  const [minRating, setMinRating] = useState(savedContext?.minRating || 0);
  const [inStockOnly, setInStockOnly] = useState(savedContext?.inStockOnly || false);

  // Results
  const [results, setResults] = useState(savedContext?.results || []);
  const [matchedShops, setMatchedShops] = useState(savedContext?.matchedShops || []);
  const [matchedUsers, setMatchedUsers] = useState(savedContext?.matchedUsers || []);
  const [parsedIntent, setParsedIntent] = useState(savedContext?.parsedIntent || null);
  const [relatedSuggestions, setRelatedSuggestions] = useState([]);
  const [otherSuggestions, setOtherSuggestions] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [providerDegraded, setProviderDegraded] = useState(false);
  const [hasSearched, setHasSearched] = useState(
    Boolean(initialQuery || initialCategory !== 'all' || savedContext?.results?.length)
  );

  // Modals
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [selectedVendorName, setSelectedVendorName] = useState('Local shop');

  // Only the newest search may update the page; slower, older responses are dropped
  const latestSearchRef = React.useRef(0);
  const executeSearch = useCallback(
    async (q, cat, genMode, sort, minP, maxP, inStock, rating = minRating) => {
      const trimmed = (q || '').trim();
      const hasCat = cat && cat !== 'all';

      const requestId = ++latestSearchRef.current;
      setIsSearching(true);
      setSearchError(null);

      try {
        const vendorPromise = userService
          .listPublicVendors({
            search: trimmed || undefined,
            category: hasCat ? cat : undefined,
            minRating: rating > 0 ? rating : undefined,
            limit: 20,
          })
          .catch(() => ({ vendors: [] }));

        const userPromise =
          typeof userService.searchPublicUsers === 'function'
            ? userService
                .searchPublicUsers({
                  search: trimmed || undefined,
                  limit: 15,
                })
                .catch(() => ({ users: [] }))
            : Promise.resolve({ users: [] });

        if (!trimmed && !hasCat) {
          setHasSearched(false);
          setResults([]);
          setParsedIntent(null);
          const [vRes, uRes] = await Promise.all([vendorPromise, userPromise]);
          if (requestId !== latestSearchRef.current) return;
          setMatchedShops(vRes?.vendors || []);
          setMatchedUsers(uRes?.users || []);
          setSearchError(null);
          return;
        }

        setHasSearched(true);
        const fullQuery = trimmed || (hasCat ? cat : '');
        const [data, vRes, uRes] = await Promise.all([
          searchService.search({
            q: fullQuery,
            category: hasCat ? cat : undefined,
            useHybrid: true,
            useGenerative: genMode,
            minPrice: minP ? parseFloat(minP) : undefined,
            maxPrice: maxP ? parseFloat(maxP) : undefined,
            minRating: rating > 0 ? rating : undefined,
            sortBy: sort,
            inStockOnly: inStock,
            limit: 40,
          }),
          vendorPromise,
          userPromise,
        ]);

        if (requestId !== latestSearchRef.current) return;
        const nextResults = data.results || [];
        const nextShops = vRes?.vendors || [];
        const nextUsers = uRes?.users || [];
        setResults(nextResults);
        setMatchedShops(nextShops);
        setMatchedUsers(nextUsers);
        setParsedIntent(data.parsedIntent || null);
        setProviderDegraded(Boolean(data.providerDegraded));
        setSearchError(null);

        if (nextResults.length === 0 && nextShops.length === 0 && nextUsers.length === 0) {
          const [catRes, allRes] = await Promise.all([
            hasCat
              ? searchService.search({ q: '', category: cat, limit: 8 }).catch(() => ({ results: [] }))
              : Promise.resolve({ results: [] }),
            searchService.search({ q: '', limit: 16 }).catch(() => ({ results: [] })),
          ]);
          if (requestId !== latestSearchRef.current) return;
          const catItems = catRes?.results || [];
          const allItems = allRes?.results || [];
          const tokens = trimmed.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
          const isRelated = (item) => {
            if (catItems.some((c) => c.id === item.id)) return true;
            if (tokens.length === 0) return false;
            const hay = `${item.title || ''} ${item.description || ''} ${item.category?.name || ''} ${item.vendor?.businessType || ''}`.toLowerCase();
            return tokens.some((t) => hay.includes(t));
          };
          const deduped = [];
          const seenIds = new Set();
          for (const it of [...catItems, ...allItems]) {
            if (it?.id && !seenIds.has(it.id)) {
              seenIds.add(it.id);
              deduped.push(it);
            }
          }
          setRelatedSuggestions(deduped.filter(isRelated).slice(0, 8));
          setOtherSuggestions(deduped.filter((it) => !isRelated(it)).slice(0, 8));
        } else {
          setRelatedSuggestions([]);
          setOtherSuggestions([]);
        }
      } catch (err) {
        if (requestId !== latestSearchRef.current) return;
        setSearchError(err.message || 'Search service temporarily unavailable');
        setResults([]);
      } finally {
        if (requestId === latestSearchRef.current) setIsSearching(false);
      }
    },
    [minRating]
  );

  // Sync state to 10-minute discovery cache on update
  useEffect(() => {
    saveSearchContext({
      query,
      selectedCategory,
      activeTab,
      useGenerative,
      sortBy,
      minPrice,
      maxPrice,
      minRating,
      inStockOnly,
      results,
      matchedShops,
      matchedUsers,
      parsedIntent,
    });
  }, [query, selectedCategory, activeTab, useGenerative, sortBy, minPrice, maxPrice, minRating, inStockOnly, results, matchedShops, matchedUsers, parsedIntent]);

  // Typed values are read at search time: they are submitted explicitly, not on every keystroke
  const typedFiltersRef = React.useRef(null);
  typedFiltersRef.current = { query, useGenerative, minPrice, maxPrice, minRating };

  useEffect(() => {
    const typed = typedFiltersRef.current;
    executeSearch(typed.query, selectedCategory, typed.useGenerative, sortBy, typed.minPrice, typed.maxPrice, inStockOnly, typed.minRating);
  }, [selectedCategory, sortBy, inStockOnly, executeSearch]);

  const handleSubmit = (e) => {
    e?.preventDefault();
    setSearchParams((prev) => {
      if (query) prev.set('q', query);
      else prev.delete('q');
      if (selectedCategory !== 'all') prev.set('category', selectedCategory);
      else prev.delete('category');
      return prev;
    });
    executeSearch(query, selectedCategory, useGenerative, sortBy, minPrice, maxPrice, inStockOnly, minRating);
  };

  const handleSelectCategory = (catId) => {
    setSelectedCategory(catId);
    setSearchParams((prev) => {
      if (catId !== 'all') prev.set('category', catId);
      else prev.delete('category');
      return prev;
    });
  };

  const filteredProducts = useMemo(() => {
    let items = [...results];
    if (minRating > 0) {
      items = items.filter((item) => Number(item.rating ?? 0) >= minRating);
    }
    if (inStockOnly) {
      items = items.filter((item) => item.inStock !== false);
    }
    return items;
  }, [results, minRating, inStockOnly]);

  const displayedProducts = useMemo(() => {
    if (activeTab === 'SHOPS') return [];
    return filteredProducts;
  }, [filteredProducts, activeTab]);

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-6">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Search Header Bar */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-4 sm:p-6 shadow-sm space-y-4">
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                placeholder={useGenerative ? 'Ask AI: "Find dairy products near me under ₹200"' : 'Search products, shops, services...'}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full pl-12 pr-10 py-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    executeSearch('', selectedCategory, useGenerative, sortBy, minPrice, maxPrice, inStockOnly);
                  }}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              {/* AI Natural Language Toggle with Rotating Active Border Ring (Phase 5.1) */}
              <button
                type="button"
                onClick={() => {
                  const nextGen = !useGenerative;
                  setUseGenerative(nextGen);
                  if (query.trim() || selectedCategory !== 'all') {
                    executeSearch(query, selectedCategory, nextGen, sortBy, minPrice, maxPrice, inStockOnly, minRating);
                  }
                }}
                className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-3 rounded-2xl text-xs font-bold transition-all relative ${
                  useGenerative
                    ? 'ai-active-ring text-[var(--brand-primary)] shadow-md'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border border-[var(--border-line)] hover:text-[var(--text-main)]'
                }`}
              >
                <Sparkles className={`w-4 h-4 ${useGenerative ? 'text-[var(--brand-primary)]' : ''}`} />
                <span>AI Mode</span>
              </button>

              <button
                type="submit"
                className="flex-1 sm:flex-initial px-6 py-3 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity shadow-sm"
              >
                Search
              </button>
            </div>
          </form>

          {/* Prompt Chips */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0">Try:</span>
            {SEARCH_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => {
                  setQuery(prompt);
                  executeSearch(prompt, selectedCategory, useGenerative, sortBy, minPrice, maxPrice, inStockOnly);
                }}
                className="text-[11px] px-3 py-1.5 rounded-full bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:text-[var(--brand-primary)] hover:border-[var(--brand-primary)] border border-transparent whitespace-nowrap transition-colors shrink-0"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Category Pills Bar */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-2 border-t border-[var(--border-line)]">
            {SEARCH_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.id)}
                className={`text-xs font-semibold px-3.5 py-1.5 rounded-full border transition-all shrink-0 ${
                  selectedCategory === cat.id
                    ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)] shadow-sm'
                    : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-line)] hover:text-[var(--text-main)]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* View Tabs & Advanced Filters Row */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center flex-wrap gap-1.5 bg-[var(--bg-secondary)] p-1 rounded-2xl border border-[var(--border-line)] text-xs font-semibold">
            <button
              onClick={() => setActiveTab('ALL')}
              className={`px-3.5 py-1.5 rounded-xl transition-all ${
                activeTab === 'ALL'
                  ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              All Results ({filteredProducts.length + matchedShops.length + matchedUsers.length})
            </button>
            <button
              onClick={() => setActiveTab('PRODUCTS')}
              className={`px-3.5 py-1.5 rounded-xl transition-all ${
                activeTab === 'PRODUCTS'
                  ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              Products ({filteredProducts.length})
            </button>
            <button
              onClick={() => setActiveTab('SHOPS')}
              className={`px-3.5 py-1.5 rounded-xl transition-all ${
                activeTab === 'SHOPS'
                  ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              Shops ({matchedShops.length})
            </button>
            <button
              onClick={() => setActiveTab('PEOPLE')}
              className={`px-3.5 py-1.5 rounded-xl transition-all ${
                activeTab === 'PEOPLE'
                  ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              Profiles ({matchedUsers.length})
            </button>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end text-xs">
            {/* Filter Toggle Button */}
            <button
              onClick={() => setIsFilterOpen((prev) => !prev)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-semibold transition-all ${
                isFilterOpen || minPrice || maxPrice || minRating > 0
                  ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-line)] hover:text-[var(--text-main)]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters {(minPrice || maxPrice || minRating > 0) ? '(Active)' : ''}</span>
            </button>

            {/* Sort Dropdown */}
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                executeSearch(query, selectedCategory, useGenerative, e.target.value, minPrice, maxPrice, inStockOnly);
              }}
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] font-medium focus:outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="relevance">Sort: Relevance</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="rating">Top Rated</option>
            </select>

            <button
              onClick={() => {
                const next = !inStockOnly;
                setInStockOnly(next);
                executeSearch(query, selectedCategory, useGenerative, sortBy, minPrice, maxPrice, next);
              }}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-xl border font-semibold transition-all ${
                inStockOnly
                  ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500'
                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border-[var(--border-line)]'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>In Stock</span>
            </button>
          </div>
        </div>

        {/* Expandable Filter Tray */}
        {isFilterOpen && (
          <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4 shadow-sm animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text-main)]">Refine Results</span>
              <button
                type="button"
                onClick={() => {
                  setMinPrice('');
                  setMaxPrice('');
                  setMinRating(0);
                  setInStockOnly(false);
                  executeSearch(query, selectedCategory, useGenerative, sortBy, '', '', false, 0);
                }}
                className="text-[11px] font-bold text-[var(--brand-primary)] hover:underline"
              >
                Reset All
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              {/* Price Range */}
              <div className="space-y-1.5">
                <label className="font-semibold text-[var(--text-muted)]">Price Range (₹)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    placeholder="Min"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] focus:outline-none"
                  />
                  <span className="text-[var(--text-muted)]">-</span>
                  <input
                    type="number"
                    placeholder="Max"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] focus:outline-none"
                  />
                </div>
              </div>

              {/* Min Rating */}
              <div className="space-y-1.5">
                <label className="font-semibold text-[var(--text-muted)]">Minimum Rating</label>
                <div className="flex items-center gap-1.5">
                  {[0, 3, 4, 4.5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setMinRating(r)}
                      className={`px-2.5 py-1.5 rounded-xl border font-bold transition-all ${
                        minRating === r
                          ? 'bg-[var(--brand-primary)] text-white border-[var(--brand-primary)]'
                          : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-muted)]'
                      }`}
                    >
                      {r === 0 ? 'All' : `${r}★+`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Apply Action */}
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setIsFilterOpen(false);
                    executeSearch(query, selectedCategory, useGenerative, sortBy, minPrice, maxPrice, inStockOnly, minRating);
                  }}
                  className="w-full py-2 px-4 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90 transition-opacity"
                >
                  Apply Filters
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Provider degraded non-blocking notice */}
        {providerDegraded && !isSearching && !searchError && (
          <div className="mb-4 px-4 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>AI semantic ranking is temporarily degraded; showing exact and lexical store matches.</span>
          </div>
        )}

        {/* AI Mode Parsed Intent Bar */}
        {useGenerative && parsedIntent && !isSearching && !searchError && hasSearched && (
          <div className="px-4 py-2.5 rounded-2xl bg-[var(--brand-primary)]/10 border border-[var(--brand-primary)]/25 text-xs flex flex-wrap items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
            <span className="font-bold text-[var(--brand-primary)]">AI Mode understood:</span>
            {parsedIntent.normalizedKeywords && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] font-semibold">
                Keywords: {parsedIntent.normalizedKeywords}
              </span>
            )}
            {parsedIntent.detectedCategory && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)]">
                Category: {parsedIntent.detectedCategory}
              </span>
            )}
            {parsedIntent.maxPrice != null && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)]">
                Max ₹{parsedIntent.maxPrice}
              </span>
            )}
            {parsedIntent.minPrice != null && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)]">
                Min ₹{parsedIntent.minPrice}
              </span>
            )}
          </div>
        )}

        {/* Content Region */}
        {isSearching ? (
          <div className="py-16 flex justify-center">
            <WynkieLoader size="md" message="Searching nearby stores and inventory..." />
          </div>
        ) : searchError ? (
          <div className="p-8 rounded-3xl bg-[var(--bg-card)] border border-red-500/20 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h4 className="font-semibold text-sm text-[var(--text-main)]">Search Error</h4>
            <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">{searchError}</p>
            <button
              onClick={() => executeSearch(query, selectedCategory, useGenerative, sortBy, minPrice, maxPrice, inStockOnly)}
              className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-semibold hover:opacity-90"
            >
              Retry Search
            </button>
          </div>
        ) : (
            (activeTab === 'ALL' && displayedProducts.length === 0 && matchedShops.length === 0 && matchedUsers.length === 0) ||
            (activeTab === 'PRODUCTS' && displayedProducts.length === 0) ||
            (activeTab === 'SHOPS' && matchedShops.length === 0) ||
            (activeTab === 'PEOPLE' && matchedUsers.length === 0)
          ) ? (
          <div className="space-y-8">
            <div className="p-8 sm:p-10 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-3">
              <ShoppingBag className="w-10 h-10 text-[var(--brand-primary)] mx-auto opacity-75" />
              <h4 className="font-bold text-base sm:text-lg text-[var(--text-main)]">
                {query.trim()
                  ? `Sorry, we couldn't find "${query.trim()}"`
                  : 'Sorry, no exact matches found'}
              </h4>
              <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                No exact item matched your search right now. Here are available items from local stores you can explore instead.
              </p>
            </div>

            {relatedSuggestions.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Related Available Items ({relatedSuggestions.length})</span>
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {relatedSuggestions.map((item) => (
                    <ListingCard
                      key={item.id}
                      item={item}
                      onOpenDetail={(product) => setSelectedProduct(product)}
                      onOpenVendor={(vId) => openProfile(vId || item.vendor?.id, 'VENDOR')}
                    />
                  ))}
                </div>
              </div>
            )}

            {otherSuggestions.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>More Available Nearby ({otherSuggestions.length})</span>
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {otherSuggestions.map((item) => (
                    <ListingCard
                      key={item.id}
                      item={item}
                      onOpenDetail={(product) => setSelectedProduct(product)}
                      onOpenVendor={(vId) => openProfile(vId || item.vendor?.id, 'VENDOR')}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            {/* Matched Shops Section */}
            {(activeTab === 'ALL' || activeTab === 'SHOPS') && matchedShops.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <Store className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Nearby Shops ({matchedShops.length})</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {matchedShops.map((shop) => {
                    const shopName = shop.tradeName || shop.name || 'Local Store';
                    const shopCategory = shop.primaryVertical || shop.category || shop.businessType || 'Neighborhood Store';
                    const shopRating = shop.rating != null && Number(shop.rating) > 0 ? Number(shop.rating) : null;
                    const shopLocation = shop.city || shop.address || null;
                    return (
                      <div
                        key={shop.id}
                        onClick={() => {
                          openProfile(shop.id || shop.slug, 'VENDOR');
                        }}
                        className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] transition-all cursor-pointer flex items-center gap-3.5 group shadow-sm"
                      >
                        <div className="w-12 h-12 rounded-xl overflow-hidden border border-[var(--border-line)] bg-[var(--bg-secondary)] shrink-0">
                          <SafeImage
                            src={shop.logoUrl || shop.avatar || shop.bannerUrl || null}
                            alt={shopName}
                            placeholderType="store"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                            iconClassName="w-5 h-5"
                            targetWidth={128}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)] truncate group-hover:text-[var(--brand-primary)] transition-colors">
                            {shopName}
                          </h4>
                          <p className="text-[11px] text-[var(--text-muted)] truncate">{shopCategory}</p>
                          {(shopRating !== null || shopLocation || shop.deliveryRadiusKm != null) && (
                            <div className="flex items-center gap-2 pt-1 text-[10px] text-[var(--text-muted)] truncate">
                              {shopRating !== null && (
                                <span className="flex items-center gap-0.5 text-amber-500 font-bold shrink-0">
                                  <Star className="w-3 h-3 fill-amber-500" />
                                  {shopRating.toFixed(1)}
                                </span>
                              )}
                              {shopRating !== null && (shopLocation || shop.deliveryRadiusKm != null) && <span>•</span>}
                              {shopLocation && <span className="truncate">{shopLocation}</span>}
                              {shopLocation && shop.deliveryRadiusKm != null && <span>•</span>}
                              {shop.deliveryRadiusKm != null && (
                                <span className="text-emerald-600 font-semibold shrink-0">
                                  Within {Number(shop.deliveryRadiusKm)} km
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Matched Public User Profiles Section */}
            {(activeTab === 'ALL' || activeTab === 'PEOPLE') && matchedUsers.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Public Profiles ({matchedUsers.length})</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {matchedUsers.map((person) => (
                    <div
                      key={person.id}
                      onClick={() => openProfile(person.id, 'USER')}
                      className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] transition-all cursor-pointer flex items-center gap-3.5 group shadow-sm"
                    >
                      <div className="w-12 h-12 rounded-full overflow-hidden border border-[var(--border-line)] bg-[var(--bg-secondary)] shrink-0 flex items-center justify-center font-bold text-sm text-[var(--brand-primary)]">
                        {person.avatarUrl ? (
                          <SafeImage
                            src={person.avatarUrl}
                            alt={person.displayName}
                            placeholderType="user"
                            className="w-full h-full object-cover"
                            targetWidth={128}
                          />
                        ) : (
                          <span>{(person.displayName || 'W').charAt(0).toUpperCase()}</span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-xs sm:text-sm text-[var(--text-main)] truncate group-hover:text-[var(--brand-primary)] transition-colors">
                          {person.displayName}
                        </h4>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          @{person.username}{person.location ? ` • ${person.location}` : ''}
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)] pt-0.5">
                          {person.postsCount || 0} posts • {person.followersCount || 0} followers
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Matched Products Section */}
            {(activeTab === 'ALL' || activeTab === 'PRODUCTS') && displayedProducts.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
                  <ShoppingBag className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Products & Services ({displayedProducts.length})</span>
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {displayedProducts.map((item) => (
                    <ListingCard
                      key={item.id}
                      item={item}
                      onOpenDetail={(product) => setSelectedProduct(product)}
                      onOpenVendor={(vId) => {
                        openProfile(vId || item.vendor?.id, 'VENDOR');
                      }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modals */}
      {selectedProduct && (
        <ProductDetailModal
          item={selectedProduct}
          isOpen={Boolean(selectedProduct)}
          onClose={() => setSelectedProduct(null)}
          onOpenVendor={(vendorId) => {
            setSelectedProduct(null);
            openProfile(vendorId || selectedProduct.vendor?.id, 'VENDOR');
          }}
        />
      )}

      {selectedVendorId && (
        <VendorDetailModal
          vendorId={selectedVendorId}
          vendorName={selectedVendorName}
          onClose={() => setSelectedVendorId(null)}
        />
      )}
    </div>
  );
};

export default SearchPage;

