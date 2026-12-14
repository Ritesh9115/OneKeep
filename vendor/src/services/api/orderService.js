import { apiRequest } from './apiClient';

export const orderService = {
  async listVendorOrders(vendorId, { status, branchId, limit = 30, offset = 0, signal } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status && status !== 'ALL') params.set('status', status);
    if (branchId && branchId !== 'ALL') params.set('branchId', branchId);
    const res = await apiRequest(`/orders/vendor/suborders?${params.toString()}`, {
      method: 'GET',
      signal,
      headers: {
        'x-vendor-id': vendorId,
        ...(branchId && branchId !== 'ALL' ? { 'x-branch-id': branchId } : {}),
      },
    });
    const payload = res?.data;
    if (Array.isArray(payload)) {
      return { suborders: payload, total: payload.length, limit, offset };
    }
    return {
      suborders: Array.isArray(payload?.suborders) ? payload.suborders : [],
      total: Number(payload?.total ?? 0),
      limit: Number(payload?.limit ?? limit),
      offset: Number(payload?.offset ?? offset),
    };
  },

  async getVendorSuborder(vendorId, suborderId, { signal } = {}) {
    const res = await apiRequest(`/orders/suborders/${suborderId}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async acceptSuborder(vendorId, suborderId) {
    const res = await apiRequest(`/orders/suborders/${suborderId}/accept`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {},
    });
    return res?.data || res;
  },

  async rejectSuborder(vendorId, suborderId, reason) {
    const res = await apiRequest(`/orders/suborders/${suborderId}/reject`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { reason },
    });
    return res?.data || res;
  },

  async updateSuborderStatus(vendorId, suborderId, { newStatus, reason, metadata }) {
    const res = await apiRequest(`/orders/suborders/${suborderId}/status`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { newStatus, reason, metadata },
    });
    return res?.data || res;
  },

  async proposeSubstitution(vendorId, suborderId, { orderItemId, proposedVariantId, reason }) {
    const res = await apiRequest(`/orders/suborders/${suborderId}/substitute`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { orderItemId, proposedVariantId, reason },
    });
    return res?.data || res;
  },

  async generatePodQr(vendorId, suborderId, { forceRefresh = false } = {}) {
    const res = await apiRequest(`/orders/suborders/${suborderId}/pod-qr`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { forceRefresh },
    });
    return res?.data || res;
  },

  async verifyPodPayment(vendorId, suborderId, { qrCodeId } = {}) {
    const res = await apiRequest(`/orders/suborders/${suborderId}/verify-pod-payment`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { qrCodeId },
    });
    return res?.data || res;
  },

  async invalidatePodQr(vendorId, suborderId, reason) {
    const res = await apiRequest(`/orders/suborders/${suborderId}/invalidate-pod-qr`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { reason },
    });
    return res?.data || res;
  },

  async listVendorReturns(vendorId, { signal } = {}) {
    const res = await apiRequest('/returns/vendor', {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async adjudicateReturn(vendorId, returnId, { decision, vendorResponse, notes }) {
    const res = await apiRequest(`/returns/${returnId}/adjudicate`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { decision, vendorResponse: vendorResponse ?? notes ?? null },
    });
    return res?.data || res;
  },

  async dispatchDeliveryTask(vendorId, { vendorOrderId, deliveryType = 'STANDARD' }) {
    const res = await apiRequest('/delivery/tasks/dispatch', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { vendorOrderId, deliveryType, providerName: 'WYNKIE_FLEET' },
    });
    return res?.data || res;
  },
};
