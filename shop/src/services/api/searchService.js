// =========================================================================
// WYNKIE — Search & Autocomplete API Service
// Bridges frontend search bar to backend lexical, semantic, and generative search
// =========================================================================

import { apiRequest } from './apiClient';

export const searchService = {
  /**
   * Search catalogue using natural language keywords or filters
   */
  async search(params = {}, signal) {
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
        minRating: params.minRating,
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
      return [];
    } catch {
      return [];
    }
  },
};
