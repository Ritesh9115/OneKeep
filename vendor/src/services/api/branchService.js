import { apiRequest } from './apiClient';

export const branchService = {
  async listVendorBranches(vendorId, { signal } = {}) {
    const res = await apiRequest(`/branches/vendor/${vendorId}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async getBranch(branchId, { vendorId, signal } = {}) {
    const res = await apiRequest(`/branches/${branchId}`, {
      method: 'GET',
      signal,
      headers: vendorId ? { 'x-vendor-id': vendorId } : {},
    });
    return res?.data || res;
  },

  async createBranch(vendorId, payload, { idempotencyKey } = {}) {
    const res = await apiRequest('/branches', {
      method: 'POST',
      body: { ...payload, vendorId },
      headers: { 'x-vendor-id': vendorId },
      idempotencyKey,
    });
    return res?.data || res;
  },

  async updateBranch(branchId, payload, { vendorId } = {}) {
    const res = await apiRequest(`/branches/${branchId}`, {
      method: 'PATCH',
      body: payload,
      headers: {
        ...(vendorId ? { 'x-vendor-id': vendorId } : {}),
        'x-branch-id': branchId,
      },
    });
    return res?.data || res;
  },

  async setOperatingHours(branchId, hoursPayload, { vendorId } = {}) {
    const res = await apiRequest(`/branches/${branchId}/hours`, {
      method: 'POST',
      body: { hours: hoursPayload },
      headers: {
        ...(vendorId ? { 'x-vendor-id': vendorId } : {}),
        'x-branch-id': branchId,
      },
    });
    return res?.data || res;
  },

  async addClosure(branchId, closurePayload, { vendorId } = {}) {
    const res = await apiRequest(`/branches/${branchId}/closures`, {
      method: 'POST',
      body: closurePayload,
      headers: {
        ...(vendorId ? { 'x-vendor-id': vendorId } : {}),
        'x-branch-id': branchId,
      },
    });
    return res?.data || res;
  },
};
