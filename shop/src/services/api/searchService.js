// =========================================================================
// WYNKIE — Search & Autocomplete API Service
// Bridges frontend search bar to backend lexical, semantic, and generative search
// With resilient client-side demo fallback for offline / disconnected sandbox
// =========================================================================

import { apiRequest } from './apiClient';
import { filterClientDemoProducts, DEMO_PRODUCTS, DEMO_SHOPS } from '../../config/demoData';

export const searchService = {
  /**
   * Search catalogue using natural language keywords or filters
   */
  async search(params, signal) {
    try {
      const res = await apiRequest('/search', {
        method: 'GET',
        params: {
          q: params.q,
          category: params.category,
          limit: params.limit ?? 20,
          offset: params.offset ?? 0,
          lat: params.lat,
          lng: params.lng,
          radiusKm: params.radiusKm,
          minPrice: params.minPrice,
          maxPrice: params.maxPrice,
          sortBy: params.sortBy,
          inStockOnly: params.inStockOnly,
          preferVector: params.preferVector,
          useGenerative: params.useGenerative,
          useHybrid: params.useHybrid,
        },
        signal,
      });

      if (res && res.data) {
        return res.data;
      }
    } catch (err) {
      const isDemoMode = !import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE === 'true';
      if (isDemoMode) {
        console.warn('[searchService] Demo mode active: using local demo catalog fallback:', err.message);
        const fallback = filterClientDemoProducts({
          query: params.q,
          category: params.category,
          minPrice: params.minPrice,
          maxPrice: params.maxPrice,
          sortBy: params.sortBy,
          inStockOnly: params.inStockOnly,
          limit: params.limit ?? 20,
          offset: params.offset ?? 0,
        });

        return {
          query: params.q || '',
          category: params.category || 'all',
          parsedIntent: {},
          results: (fallback.results || []).map((r) => ({ ...r, isDemo: true })),
          total: fallback.total,
          isDemo: true,
          isDemoFallback: true,
        };
      }

      // In normal mode: NEVER substitute fake demo items when backend/DB fails
      console.error('[searchService] Search request failed:', err.message);
      throw err;
    }

    const isDemoMode = !import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE === 'true';
    if (isDemoMode) {
      const fallback = filterClientDemoProducts({
        query: params.q,
        category: params.category,
        limit: params.limit ?? 20,
      });
      return {
        query: params.q || '',
        results: (fallback.results || []).map((r) => ({ ...r, isDemo: true })),
        total: fallback.total,
        isDemo: true,
        isDemoFallback: true,
      };
    }

    return {
      query: params.q || '',
      results: [],
      total: 0,
    };
  },

  /**
   * Prefix autocomplete typeahead
   */
  async autocomplete(query, limit = 8, signal) {
    if (!query || !query.trim()) return [];
    try {
      const res = await apiRequest('/search/autocomplete', {
        method: 'GET',
        params: { q: query.trim(), limit },
        signal,
      });
      if (res && res.data && res.data.suggestions) {
        return res.data.suggestions;
      }
    } catch (err) {
      const isDemoMode = !import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE === 'true';
      if (!isDemoMode) {
        return [];
      }
    }

    const isDemoMode = !import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE === 'true';
    if (!isDemoMode) {
      return [];
    }

    const clean = query.trim().toLowerCase();
    const shopMatches = DEMO_SHOPS.filter(
      (s) => s.name.toLowerCase().includes(clean) || s.category.toLowerCase().includes(clean)
    ).slice(0, 2);

    const prodMatches = DEMO_PRODUCTS.filter(
      (p) => p.title.toLowerCase().includes(clean) || (p.tags || []).some((t) => t.includes(clean))
    ).slice(0, limit - shopMatches.length);

    return [
      ...shopMatches.map((s) => ({ type: 'VENDOR', label: s.name, id: s.id, subtitle: s.category, isDemo: true })),
      ...prodMatches.map((p) => ({ type: 'LISTING', label: p.title, id: p.id, subtitle: p.vendor?.name, isDemo: true })),
    ];
  },
};
