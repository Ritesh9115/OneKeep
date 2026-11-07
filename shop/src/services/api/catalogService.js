// =========================================================================
// WYNKIE — Catalog & Categories API Service
// =========================================================================

import { apiRequest } from './apiClient';

export const catalogService = {
  /**
   * Fetch category hierarchy tree
   */
  async getCategories(signal) {
    const res = await apiRequest('/categories', {
      method: 'GET',
      signal,
    });
    return res.data || [];
  },

  /**
   * Browse published product/service listings
   */
  async getListings(
    params = {},
    signal
  ) {
    const res = await apiRequest('/listings', {
      method: 'GET',
      params: {
        categoryId: params.categoryId,
        vendorId: params.vendorId,
        limit: params.limit ?? 20,
        offset: params.offset ?? 0,
      },
      signal,
    });

    const list = res.data?.listings || res.data?.items || (Array.isArray(res.data) ? res.data : []);
    const total = res.data?.total ?? res.meta?.total ?? list.length;
    return { listings: list, total };
  },

  /**
   * Get single listing details
   */
  async getListingById(id, signal) {
    const res = await apiRequest(`/listings/${id}`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },
};

