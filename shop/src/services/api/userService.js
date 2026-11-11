// =========================================================================
// WYNKIE — User Profile & Settings API Service
// Manages public profile inspection, privacy settings, and vendor storefronts.
// =========================================================================

import { apiRequest } from './apiClient';

export const userService = {
  /**
   * Get public profile for a user by UUID or canonical username
   */
  async getUserPublicProfile(userIdOrUsername, signal) {
    const res = await apiRequest(`/users/${encodeURIComponent(userIdOrUsername)}/public`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },

  /**
   * Update account privacy (Public vs Private)
   */
  async updatePrivacy(isPrivate) {
    const res = await apiRequest('/users/me/privacy', {
      method: 'PATCH',
      body: JSON.stringify({ isPrivate: Boolean(isPrivate) }),
    });
    return res.data;
  },

  /**
   * Get public vendor storefront by vendor ID or slug
   */
  async getPublicVendor(vendorIdOrSlug, signal) {
    const res = await apiRequest(`/vendors/${encodeURIComponent(vendorIdOrSlug)}/public`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },
};

export default userService;

