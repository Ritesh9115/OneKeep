// =========================================================================
// WYNKIE — User Profile & Address API Service
// Manages private/public profile inspection, privacy settings, addresses,
// and vendor storefronts.
// =========================================================================

import { apiRequest } from './apiClient';

export const userService = {
  /**
   * Get authenticated user private profile + default addresses + vendor memberships
   */
  async getMyProfile(signal) {
    const res = await apiRequest('/users/me', {
      method: 'GET',
      signal,
    });
    return res.data;
  },

  /**
   * Update authenticated user's profile fields
   */
  async updateMyProfile(payload) {
    const res = await apiRequest('/users/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('wynkie:profile-updated', { detail: res.data }));
    }
    return res.data;
  },

  /**
   * Request OTP verification for changing email or phone number
   */
  async requestSensitiveChange(type, newValue) {
    const res = await apiRequest('/users/me/sensitive-change/request', {
      method: 'POST',
      body: JSON.stringify({ type, newValue }),
    });
    return res.data;
  },

  /**
   * Verify OTP and apply sensitive identity change (EMAIL or PHONE)
   */
  async verifySensitiveChange(type, newValue, otp) {
    const res = await apiRequest('/users/me/sensitive-change/verify', {
      method: 'POST',
      body: JSON.stringify({ type, newValue, otp }),
    });
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('wynkie:profile-updated', { detail: res.data }));
    }
    return res.data;
  },

  /**
   * List vendor onboarding drafts/applications submitted by authenticated user
   */
  async getMyVendorApplications(signal) {
    const res = await apiRequest('/vendors/my-applications', {
      method: 'GET',
      signal,
    });
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * Submit a new vendor onboarding draft via real backend endpoint
   */
  async onboardVendor(payload) {
    const res = await apiRequest('/vendors/onboard', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  /**
   * Search public community profiles by name or username handle
   */
  async searchPublicUsers(params = {}, signal) {
    const res = await apiRequest('/users/public', {
      method: 'GET',
      params: {
        search: params.search,
        limit: params.limit ?? 15,
        offset: params.offset ?? 0,
      },
      signal,
    });
    const users = Array.isArray(res?.data) ? res.data : (res?.data?.users || []);
    const total = res?.meta?.total ?? res?.data?.total ?? users.length;
    return { users, total };
  },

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
   * List active public storefronts with search/category/rating filters
   */
  async listPublicVendors(params = {}, signal) {
    const res = await apiRequest('/vendors/public', {
      method: 'GET',
      params: {
        search: params.search,
        category: params.category,
        minRating: params.minRating,
        demo: params.demo,
        limit: params.limit ?? 20,
        offset: params.offset ?? 0,
      },
      signal,
    });
    const vendors = Array.isArray(res?.data) ? res.data : (res?.data?.vendors || []);
    const total = res?.meta?.total ?? res?.data?.total ?? vendors.length;
    return { vendors, total };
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

  /**
   * List saved active delivery & billing addresses for current user
   */
  async listAddresses(signal) {
    const res = await apiRequest('/users/me/addresses', {
      method: 'GET',
      signal,
    });
    return Array.isArray(res.data) ? res.data : [];
  },

  /**
   * Create a new saved delivery address
   */
  async createAddress(payload) {
    const res = await apiRequest('/users/me/addresses', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  /**
   * Update an existing saved address
   */
  async updateAddress(addressId, payload) {
    const res = await apiRequest(`/users/me/addresses/${encodeURIComponent(addressId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  /**
   * Soft-delete a saved address
   */
  async deleteAddress(addressId) {
    const res = await apiRequest(`/users/me/addresses/${encodeURIComponent(addressId)}`, {
      method: 'DELETE',
    });
    return res.data;
  },

  /**
   * List blocked users & vendor storefronts for the current user
   */
  async listBlocks(signal) {
    const res = await apiRequest('/users/me/blocks', {
      method: 'GET',
      signal,
    });
    return res.data?.items || [];
  },

  /**
   * Block a user or vendor storefront
   */
  async blockTarget({ targetId, targetType = 'USER', reason = null }) {
    const res = await apiRequest('/users/me/blocks', {
      method: 'POST',
      body: JSON.stringify({
        targetId,
        targetType: targetType === 'VENDOR' ? 'VENDOR' : 'USER',
        ...(reason ? { reason } : {}),
      }),
    });
    return res.data;
  },

  /**
   * Unblock a previously blocked user or vendor storefront
   */
  async unblockTarget(targetId, targetType = 'USER') {
    const res = await apiRequest(`/users/me/blocks/${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
      params: { targetType: targetType === 'VENDOR' ? 'VENDOR' : 'USER' },
    });
    return res.data;
  },
};

export default userService;
