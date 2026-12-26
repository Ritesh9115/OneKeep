import { apiRequest } from './apiClient';

export const verticalService = {
  async getBranchMenus(branchId) {
    const res = await apiRequest(`/restaurants/menus?branchId=${encodeURIComponent(branchId)}&includeItems=true&isActiveOnly=true`);
    return res?.data || res;
  },

  async listRestaurants() {
    const res = await apiRequest('/restaurants/branches');
    return res?.data || res;
  },

  async listServiceOfferings(params = {}) {
    const search = new URLSearchParams();
    if (params.vendorId) search.set('vendorId', params.vendorId);
    if (params.branchId) search.set('branchId', params.branchId);
    const qs = search.toString() ? `?${search.toString()}` : '';
    const res = await apiRequest(`/services/offerings${qs}`);
    return res?.data || res;
  },

  async getServiceAvailability(offeringId, { branchId, date }) {
    const res = await apiRequest(
      `/services/offerings/${offeringId}/availability?branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`
    );
    return res?.data || res;
  },

  async createServiceBooking(payload) {
    const res = await apiRequest('/services/bookings', {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async listMyServiceBookings() {
    const res = await apiRequest('/services/bookings?mine=true&take=50');
    return res?.data || res;
  },

  async cancelServiceBooking(bookingId, reason) {
    const res = await apiRequest(`/services/bookings/${bookingId}/status`, {
      method: 'PATCH',
      body: { newStatus: 'CANCELLED', ...(reason ? { reason } : {}) },
    });
    return res?.data || res;
  },

  async listRentalOfferings(params = {}) {
    const search = new URLSearchParams();
    if (params.vendorId) search.set('vendorId', params.vendorId);
    if (params.branchId) search.set('branchId', params.branchId);
    const qs = search.toString() ? `?${search.toString()}` : '';
    const res = await apiRequest(`/rentals/offerings${qs}`);
    return res?.data || res;
  },

  async getRentalAvailability(offeringId, { startTime, endTime }) {
    const res = await apiRequest(
      `/rentals/offerings/${offeringId}/availability?startTime=${encodeURIComponent(startTime)}&endTime=${encodeURIComponent(endTime)}`
    );
    return res?.data || res;
  },

  async createRentalBooking(payload) {
    const res = await apiRequest('/rentals/bookings', {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async listMyRentalBookings() {
    const res = await apiRequest('/rentals/bookings?mine=true&take=50');
    return res?.data || res;
  },
};
