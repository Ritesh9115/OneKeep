import { apiRequest } from './apiClient';

export const posService = {
  async lookupProducts(vendorId, branchId, { q = '', barcode = '' } = {}) {
    const params = new URLSearchParams({ branchId });
    if (q) params.set('q', q);
    if (barcode) params.set('barcode', barcode);
    const res = await apiRequest(`/pos/products?${params.toString()}`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async listRegisters(vendorId, branchId = '') {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await apiRequest(`/pos/registers${qs}`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async createRegister(vendorId, payload) {
    const res = await apiRequest('/pos/registers', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async updateRegisterStatus(vendorId, registerId, payload) {
    const res = await apiRequest(`/pos/registers/${registerId}/status`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async openShift(vendorId, payload) {
    const res = await apiRequest('/pos/shifts/open', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async getShiftSummary(vendorId, shiftId) {
    const res = await apiRequest(`/pos/shifts/${shiftId}/summary`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async recordDrawerMovement(vendorId, shiftId, payload) {
    const res = await apiRequest(`/pos/shifts/${shiftId}/drawer-movements`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async closeShift(vendorId, shiftId, payload) {
    const res = await apiRequest(`/pos/shifts/${shiftId}/close`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async createSale(vendorId, payload) {
    const res = await apiRequest('/pos/sales', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async findSale(vendorId, saleNumber, branchId) {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await apiRequest(`/pos/sales/by-number/${encodeURIComponent(saleNumber.trim())}${qs}`, {
      headers: { 'x-vendor-id': vendorId, ...(branchId ? { 'x-branch-id': branchId } : {}) },
    });
    return res?.data || res;
  },

  async processReturn(vendorId, payload) {
    const res = await apiRequest('/pos/returns', {
      method: 'POST',
      headers: {
        'x-vendor-id': vendorId,
        ...(payload.branchId ? { 'x-branch-id': payload.branchId } : {}),
      },
      body: payload,
    });
    return res?.data || res;
  },

  async getReports(vendorId, branchId = '') {
    const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const res = await apiRequest(`/pos/reports${qs}`, {
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },
};
