import { apiRequest } from './apiClient';

export const verticalService = {
  // Multi-Vertical Capabilities (Phase 3B)
  async getCapabilities(vendorId) {
    const res = await apiRequest(`/vendors/${vendorId}/capabilities`);
    return res?.data || res;
  },

  async requestCapability(vendorId, { vertical, branchIds = [] }) {
    const res = await apiRequest(`/vendors/${vendorId}/capabilities`, {
      method: 'POST',
      body: { vertical, branchIds },
    });
    return res?.data || res;
  },

  // Vendor Coupons (Phase 3A)
  async listCoupons(vendorId, status = '') {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await apiRequest(`/coupons/vendor${qs}`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async createCoupon(vendorId, payload) {
    const res = await apiRequest('/coupons/vendor', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async updateCouponStatus(vendorId, campaignId, status) {
    const res = await apiRequest(`/coupons/vendor/${campaignId}/status`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: { status },
    });
    return res?.data || res;
  },

  async getCouponRedemptions(vendorId, campaignId) {
    const res = await apiRequest(`/coupons/vendor/${campaignId}/redemptions`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  // Food & Beverage Menus + KOT (Phase 3C)
  async listBranchMenus(branchId) {
    const res = await apiRequest(`/restaurants/menus?branchId=${encodeURIComponent(branchId)}&includeItems=true&includeInactive=true`);
    return res?.data || res;
  },

  async createMenu(vendorId, payload) {
    const res = await apiRequest('/restaurants/menus', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async updateMenuStatus(vendorId, menuId, isActive) {
    const res = await apiRequest(`/restaurants/menus/${menuId}/status`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: { isActive },
    });
    return res?.data || res;
  },

  async addMenuItem(vendorId, menuId, payload) {
    const res = await apiRequest(`/restaurants/menus/${menuId}/items`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async updateItemAvailability(vendorId, itemId, isAvailable, outOfStockReason = null) {
    const res = await apiRequest(`/restaurants/items/${itemId}/availability`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: { isAvailable, outOfStockReason },
    });
    return res?.data || res;
  },

  async addModifierGroup(vendorId, itemId, payload) {
    const res = await apiRequest(`/restaurants/items/${itemId}/modifiers`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async addModifierOption(vendorId, modifierId, payload) {
    const res = await apiRequest(`/restaurants/modifiers/${modifierId}/options`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async getBranchKots(vendorId, branchId) {
    const res = await apiRequest(`/restaurants/branches/${branchId}/kots`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async updateKotStatus(vendorId, kotId, newStatus) {
    const res = await apiRequest(`/restaurants/kots/${kotId}/status`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: { newStatus },
    });
    return res?.data || res;
  },

  // Services (Phase 3D)
  async listServiceOfferings(vendorId) {
    const res = await apiRequest(`/services/offerings?vendorId=${encodeURIComponent(vendorId)}`);
    return res?.data || res;
  },

  async createServiceOffering(vendorId, payload) {
    const res = await apiRequest('/services/offerings', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async createServiceSlot(vendorId, offeringId, payload) {
    const res = await apiRequest(`/services/offerings/${offeringId}/slots`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async listServiceBookings(vendorId) {
    const res = await apiRequest(`/services/bookings?vendorId=${encodeURIComponent(vendorId)}`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async updateServiceBookingStatus(vendorId, bookingId, newStatus) {
    const res = await apiRequest(`/services/bookings/${bookingId}/status`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: { newStatus },
    });
    return res?.data || res;
  },

  // Rentals (Phase 3E)
  async listRentalOfferings(vendorId) {
    const res = await apiRequest(`/rentals/offerings?vendorId=${encodeURIComponent(vendorId)}`);
    return res?.data || res;
  },

  async createRentalOffering(vendorId, payload) {
    const res = await apiRequest('/rentals/offerings', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async registerRentalAsset(vendorId, offeringId, payload) {
    const res = await apiRequest(`/rentals/offerings/${offeringId}/assets`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async listRentalBookings(vendorId) {
    const res = await apiRequest(`/rentals/bookings?vendorId=${encodeURIComponent(vendorId)}`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async updateRentalBookingStatus(vendorId, bookingId, status, notes = null) {
    const res = await apiRequest(`/rentals/bookings/${bookingId}/status`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: { status, notes },
    });
    return res?.data || res;
  },

  async recordRentalInspection(vendorId, bookingId, payload) {
    const res = await apiRequest(`/rentals/bookings/${bookingId}/inspections`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },
};
