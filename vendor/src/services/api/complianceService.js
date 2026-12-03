import { apiRequest } from './apiClient';

export const complianceService = {
  async listRules({ businessType, signal } = {}) {
    const query = businessType ? `?businessType=${encodeURIComponent(businessType)}` : '';
    const res = await apiRequest(`/compliance/rules${query}`, {
      method: 'GET',
      signal,
    });
    return res?.data || [];
  },

  async listVendorDocuments(vendorId, { signal } = {}) {
    const res = await apiRequest(`/compliance/vendors/${vendorId}/documents`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async submitDocument(vendorId, payload, { idempotencyKey } = {}) {
    const res = await apiRequest(`/compliance/vendors/${vendorId}/documents`, {
      method: 'POST',
      body: payload,
      headers: { 'x-vendor-id': vendorId },
      idempotencyKey,
    });
    return res?.data || res;
  },

  async evaluateVendor(vendorId, { signal } = {}) {
    const res = await apiRequest(`/compliance/vendors/${vendorId}/evaluate`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },
};
