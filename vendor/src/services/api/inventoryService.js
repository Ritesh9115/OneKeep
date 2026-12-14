import { apiRequest } from './apiClient';

export const inventoryService = {
  async getBranchInventory(vendorId, branchId, { search, lowStockOnly, limit = 50, offset = 0, signal } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search) params.set('search', search);
    if (lowStockOnly) params.set('lowStockOnly', 'true');
    const res = await apiRequest(`/inventory/branches/${branchId}?${params.toString()}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId, 'x-branch-id': branchId },
    });
    if (Array.isArray(res?.data?.items)) return res.data.items;
    return Array.isArray(res?.data) ? res.data : [];
  },

  async getVariantStock(vendorId, variantId, { signal } = {}) {
    const res = await apiRequest(`/inventory/variants/${variantId}/branches`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async getMovements(vendorId, branchId, { limit = 50, offset = 0, signal } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    const res = await apiRequest(`/inventory/branches/${branchId}/movements?${params.toString()}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId, 'x-branch-id': branchId },
    });
    if (Array.isArray(res?.data?.movements)) return res.data.movements;
    return Array.isArray(res?.data) ? res.data : [];
  },

  async adjustStock(vendorId, branchId, payload) {
    const res = await apiRequest(`/inventory/branches/${branchId}/adjust`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId, 'x-branch-id': branchId },
      body: payload,
    });
    return res?.data || res;
  },

  async deleteInventoryItem(vendorId, branchId, listingVariantId) {
    const res = await apiRequest(`/inventory/branches/${branchId}/items/${listingVariantId}`, {
      method: 'DELETE',
      headers: { 'x-vendor-id': vendorId, 'x-branch-id': branchId },
    });
    return res?.data || res;
  },

  async listTransfers(vendorId, { status, limit = 30, offset = 0, signal } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status) params.set('status', status);
    const res = await apiRequest(`/inventory/transfers?${params.toString()}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async createTransfer(vendorId, payload) {
    const res = await apiRequest('/inventory/transfers', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async transitionTransfer(vendorId, transferId, action, payload = {}) {
    const res = await apiRequest(`/inventory/transfers/${transferId}/${action}`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async previewImport(vendorId, { branchId, fileName, fileFormat = 'CSV', rows }) {
    const res = await apiRequest('/inventory/imports/preview', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId, ...(branchId ? { 'x-branch-id': branchId } : {}) },
      body: { branchId, fileName, fileFormat, rows },
    });
    return res?.data || res;
  },

  async confirmImport(vendorId, importJobId) {
    const res = await apiRequest(`/inventory/imports/${importJobId}/confirm`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {},
    });
    return res?.data || res;
  },

  async listImportJobs(vendorId, { signal } = {}) {
    const res = await apiRequest('/inventory/imports', {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async auditCycleCount(vendorId, payload) {
    const res = await apiRequest('/inventory/reconciliations/audit', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId, ...(payload.branchId ? { 'x-branch-id': payload.branchId } : {}) },
      body: payload,
    });
    return res?.data || res;
  },

  async listReconciliations(vendorId, { signal } = {}) {
    const res = await apiRequest('/inventory/reconciliations', {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async resolveDiscrepancy(vendorId, reconciliationId, payload) {
    const res = await apiRequest(`/inventory/reconciliations/${reconciliationId}/resolve`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },
};
