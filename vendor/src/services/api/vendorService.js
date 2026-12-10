import { apiRequest } from './apiClient';

export const vendorService = {
  async listMyApplications({ signal } = {}) {
    const res = await apiRequest('/vendors/my-applications', {
      method: 'GET',
      signal,
      omitVendorScope: true,
    });
    return res?.data || [];
  },

  async onboardVendor(payload, { idempotencyKey } = {}) {
    const res = await apiRequest('/vendors/onboard', {
      method: 'POST',
      body: payload,
      omitVendorScope: true,
      idempotencyKey,
    });
    return res?.data || res;
  },

  async getVendor(vendorId, { signal } = {}) {
    const res = await apiRequest(`/vendors/${vendorId}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async updateVendorProfile(vendorId, payload) {
    const res = await apiRequest(`/vendors/${vendorId}`, {
      method: 'PATCH',
      body: payload,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async updateVendorStatus(vendorId, { status, reason }) {
    const res = await apiRequest(`/vendors/${vendorId}/status`, {
      method: 'POST',
      body: { status, reason },
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async submitApplication(vendorId, { declarationsAccepted = true } = {}) {
    const res = await apiRequest(`/vendors/${vendorId}/submit-application`, {
      method: 'POST',
      body: { declarationsAccepted },
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },
};
