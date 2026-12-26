import { apiRequest } from './apiClient';

export function flattenCategoryTree(nodes, prefix = '') {
  if (!Array.isArray(nodes)) return [];
  const out = [];
  for (const node of nodes) {
    if (!node || !node.id || !node.name) continue;
    const label = prefix ? `${prefix} → ${node.name}` : node.name;
    out.push({ ...node, name: label, rawName: node.name });
    if (Array.isArray(node.children) && node.children.length > 0) {
      out.push(...flattenCategoryTree(node.children, label));
    }
  }
  return out;
}

export const catalogService = {
  async getCategories({ signal } = {}) {
    const res = await apiRequest('/categories', { method: 'GET', signal });
    return res?.data || [];
  },

  async getBrands({ search, limit = 50, offset = 0, signal } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search) params.set('search', search);
    const res = await apiRequest(`/catalog/brands?${params.toString()}`, { method: 'GET', signal });
    return res?.data || [];
  },

  async getMasterProducts({ search, categoryId, brandId, limit = 20, offset = 0, signal } = {}) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (search) params.set('search', search);
    if (categoryId) params.set('categoryId', categoryId);
    if (brandId) params.set('brandId', brandId);
    const res = await apiRequest(`/catalog/products?${params.toString()}`, { method: 'GET', signal });
    return {
      products: res?.data || [],
      total: res?.meta?.total ?? (res?.data?.length || 0),
    };
  },

  async lookupBarcode(barcode, { signal } = {}) {
    const res = await apiRequest(`/catalog/barcode/${encodeURIComponent(barcode)}`, {
      method: 'GET',
      signal,
    });
    return res?.data || res;
  },

  async getVendorListings({ vendorId, status, search, limit = 25, offset = 0, signal } = {}) {
    const params = new URLSearchParams({
      vendorId,
      limit: String(limit),
      offset: String(offset),
    });
    // Without a status the server only sends products that are live in the shop.
    params.set('status', status || 'ALL');
    if (search) params.set('search', search);
    const res = await apiRequest(`/listings?${params.toString()}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return {
      listings: res?.data || [],
      total: res?.meta?.total ?? (res?.data?.length || 0),
    };
  },

  async saveDraft(vendorId, payload) {
    const res = await apiRequest('/listings/draft', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { ...payload, vendorId },
    });
    return res?.data || res;
  },

  async createListing(vendorId, payload) {
    const res = await apiRequest('/listings', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { ...payload, vendorId },
    });
    return res?.data || res;
  },

  async updateListing(vendorId, listingId, payload) {
    const res = await apiRequest(`/listings/${listingId}`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async associateBranches(vendorId, listingId, branchIds) {
    const res = await apiRequest(`/listings/${listingId}/branches`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { branchIds },
    });
    return res?.data || res;
  },

  async createVariant(vendorId, listingId, payload) {
    const res = await apiRequest(`/listings/${listingId}/variants`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async updateVariantPrice(vendorId, variantId, payload) {
    const res = await apiRequest(`/listings/variants/${variantId}/price`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async setBranchPrice(vendorId, variantId, branchId, payload) {
    const res = await apiRequest(`/listings/variants/${variantId}/branches/${branchId}/price`, {
      method: 'PUT',
      headers: { 'x-vendor-id': vendorId, 'x-branch-id': branchId },
      body: payload,
    });
    return res?.data || res;
  },

  async registerVariantIdentifier(vendorId, variantId, payload) {
    const res = await apiRequest(`/listings/variants/${variantId}/identifiers`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: payload,
    });
    return res?.data || res;
  },

  async publishListing(vendorId, listingId) {
    const res = await apiRequest(`/listings/${listingId}/publish`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {},
    });
    return res?.data || res;
  },

  async pauseListing(vendorId, listingId, reason = 'Vendor paused') {
    const res = await apiRequest(`/listings/${listingId}/pause`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { reason },
    });
    return res?.data || res;
  },

  async resumeListing(vendorId, listingId) {
    const res = await apiRequest(`/listings/${listingId}/resume`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {},
    });
    return res?.data || res;
  },

  async archiveListing(vendorId, listingId) {
    const res = await apiRequest(`/listings/${listingId}/archive`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {},
    });
    return res?.data || res;
  },

  async reactivateListing(vendorId, listingId) {
    const res = await apiRequest(`/listings/${listingId}/reactivate`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: {},
    });
    return res?.data || res;
  },

  async deleteListing(vendorId, listingId) {
    const res = await apiRequest(`/listings/${listingId}`, {
      method: 'DELETE',
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },
};
