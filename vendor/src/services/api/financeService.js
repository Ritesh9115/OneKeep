import { apiRequest } from './apiClient';

export const financeService = {
  async getSummary(vendorId, { signal } = {}) {
    const res = await apiRequest(`/finance/summary?vendorId=${encodeURIComponent(vendorId)}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async listPayoutAccounts(vendorId, { signal } = {}) {
    const res = await apiRequest(`/finance/payout-accounts?vendorId=${encodeURIComponent(vendorId)}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async registerPayoutAccount(vendorId, payload) {
    const res = await apiRequest('/finance/payout-accounts', {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { ...payload, vendorId },
    });
    return res?.data || res;
  },

  async setPrimaryPayoutAccount(vendorId, accountId) {
    const res = await apiRequest(`/finance/payout-accounts/${accountId}/primary`, {
      method: 'PATCH',
      headers: { 'x-vendor-id': vendorId },
      body: {},
    });
    return res?.data || res;
  },

  async listSettlements(vendorId, { signal } = {}) {
    const res = await apiRequest(`/finance/settlements?vendorId=${encodeURIComponent(vendorId)}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async listPayouts(vendorId, { signal } = {}) {
    const res = await apiRequest(`/finance/payouts?vendorId=${encodeURIComponent(vendorId)}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },

  async getLedgerStatement(vendorId, { signal } = {}) {
    const res = await apiRequest(`/finance/ledger?vendorId=${encodeURIComponent(vendorId)}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async listVendorInvoices(vendorId, { signal } = {}) {
    const res = await apiRequest(`/invoices/vendor?vendorId=${encodeURIComponent(vendorId)}`, {
      method: 'GET',
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || [];
  },
};
