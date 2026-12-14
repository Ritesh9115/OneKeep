import { apiRequest } from './apiClient';

function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  });
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const adminIntelligenceService = {
  // Analytics
  async getAnalyticsOverview(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/analytics/overview${qs(params)}`, { signal });
    return res?.data || res;
  },
  async getGeographicAnalytics(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/analytics/geography${qs(params)}`, { signal });
    return res?.data || res;
  },

  // Finance & Settlements
  async getFinanceDashboard(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/finance/dashboard${qs(params)}`, { signal });
    return res?.data || res;
  },
  async listLedgerTransactions(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/finance/ledger${qs(params)}`, { signal });
    return { entries: res?.data || [], total: res?.meta?.total || 0 };
  },
  async listCommissionPolicies(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/finance/commissions${qs(params)}`, { signal });
    return res?.data || [];
  },
  async createCommissionPolicy(payload) {
    const res = await apiRequest('/admin/intelligence/finance/commissions', { method: 'POST', body: payload });
    return res?.data || res;
  },
  async approveCommissionPolicy(policyId) {
    const res = await apiRequest(`/admin/intelligence/finance/commissions/${policyId}/approve`, { method: 'POST', body: {} });
    return res?.data || res;
  },
  async listPayoutRequests(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/finance/payouts${qs(params)}`, { signal });
    return { payouts: res?.data || [], total: res?.meta?.total || 0 };
  },
  async processPayoutAction(payoutId, payload, idempotencyKey = null) {
    const res = await apiRequest(`/admin/intelligence/finance/payouts/${payoutId}/action`, {
      method: 'POST',
      body: payload,
      headers: idempotencyKey ? { 'x-idempotency-key': idempotencyKey } : {},
    });
    return res?.data || res;
  },

  // Delivery (Phase 2 KYC Review, Verification & Atomic Activation)
  async listDeliveryApplications(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/delivery/applications${qs(params)}`, { signal });
    return { applications: res?.data || [], total: res?.meta?.total || 0 };
  },
  async getDeliveryApplicationDetail(applicationId, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/delivery/applications/${applicationId}`, { signal });
    return res?.data || res;
  },
  async reviewDeliveryDocument(applicationId, documentId, payload) {
    const res = await apiRequest(`/admin/intelligence/delivery/applications/${applicationId}/documents/${documentId}/review`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },
  async updateDeliveryVerification(applicationId, payload) {
    const res = await apiRequest(`/admin/intelligence/delivery/applications/${applicationId}/verification`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },
  async reviewDeliveryApplication(applicationId, payload) {
    const res = await apiRequest(`/admin/intelligence/delivery/applications/${applicationId}/review`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },
  async activateDeliveryPartner(applicationId) {
    const res = await apiRequest(`/admin/intelligence/delivery/applications/${applicationId}/activate`, {
      method: 'POST',
      body: {},
    });
    return res?.data || res;
  },
  async updatePartnerActivationStatus(userId, payload) {
    const res = await apiRequest(`/admin/intelligence/delivery/partners/${userId}/status`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },
  async getDeliveryOperationsDashboard({ signal } = {}) {
    const res = await apiRequest('/admin/intelligence/delivery/operations', { signal });
    return res?.data || res;
  },

  // Workforce Performance
  async listEmployeePerformance(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/workforce/performance${qs(params)}`, { signal });
    return { employees: res?.data || [], total: res?.meta?.total || 0 };
  },
  async createPerformanceReview(payload) {
    const res = await apiRequest('/admin/intelligence/workforce/performance/reviews', { method: 'POST', body: payload });
    return res?.data || res;
  },

  // Platform Control Center
  async listCategoryProposals(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/control/category-proposals${qs(params)}`, { signal });
    return res?.data || [];
  },
  async createCategoryProposal(payload) {
    const res = await apiRequest('/admin/intelligence/control/category-proposals', { method: 'POST', body: payload });
    return res?.data || res;
  },
  async reviewCategoryProposal(proposalId, payload) {
    const res = await apiRequest(`/admin/intelligence/control/category-proposals/${proposalId}/review`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },
  async listPlatformConfigs(params = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/control/configs${qs(params)}`, { signal });
    return res?.data || [];
  },
  async upsertPlatformConfig(payload) {
    const res = await apiRequest('/admin/intelligence/control/configs', { method: 'POST', body: payload });
    return res?.data || res;
  },
  async listCouponsAndCampaigns(paramsOrOpts = {}, maybeOpts = {}) {
    const isSignalOnly =
      paramsOrOpts && typeof paramsOrOpts === 'object' && 'signal' in paramsOrOpts && Object.keys(paramsOrOpts).length === 1;
    const params = isSignalOnly ? {} : (paramsOrOpts || {});
    const signal = isSignalOnly ? paramsOrOpts.signal : maybeOpts?.signal;
    const res = await apiRequest(`/admin/intelligence/control/catalog-promotions${qs(params)}`, { signal });
    return res?.data || { coupons: [], campaigns: [], categories: [], brands: [] };
  },
  async updateCategory(categoryId, payload) {
    const res = await apiRequest(`/categories/${categoryId}`, { method: 'PATCH', body: payload });
    return res?.data || res;
  },
  async disableCategory(categoryId) {
    const res = await apiRequest(`/categories/${categoryId}/disable`, { method: 'PATCH', body: {} });
    return res?.data || res;
  },
  async deleteCategory(categoryId) {
    const res = await apiRequest(`/categories/${categoryId}`, { method: 'DELETE' });
    return res?.data || res;
  },

  // Phase 3 Smart Dispatch & Route Optimization
  async previewSmartBatches(payload = {}, { signal } = {}) {
    const res = await apiRequest('/delivery/dispatch/batches/preview', { method: 'POST', body: payload, signal });
    return res?.data || res;
  },
  async confirmSmartBatch(payload) {
    const res = await apiRequest('/delivery/dispatch/batches/confirm', { method: 'POST', body: payload });
    return res?.data || res;
  },
  async getSmartBatch(batchId, { signal } = {}) {
    const res = await apiRequest(`/delivery/dispatch/batches/${batchId}`, { signal });
    return res?.data || res;
  },
  async cancelSmartBatch(batchId, { reason }) {
    const res = await apiRequest(`/delivery/dispatch/batches/${batchId}/cancel`, {
      method: 'POST',
      body: { reason },
    });
    return res?.data || res;
  },
  async getDeliveryFleetTelemetry({ signal } = {}) {
    const res = await apiRequest('/admin/intelligence/delivery/fleet', { signal });
    return res?.data || res;
  },

  async listSafetyIncidents(params = {}, { signal } = {}) {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.severity) query.set('severity', params.severity);
    const qs = query.toString();
    const res = await apiRequest(`/admin/intelligence/delivery/safety/incidents${qs ? `?${qs}` : ''}`, { signal });
    const raw = res?.data ?? res;
    return Array.isArray(raw) ? { incidents: raw } : (raw || { incidents: [] });
  },

  async updateSafetyIncidentStatus(incidentId, payload) {
    const res = await apiRequest(`/admin/intelligence/delivery/safety/incidents/${incidentId}/status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res?.data || res;
  },

  async listDeliverySupportTickets(params = {}, { signal } = {}) {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.priority) query.set('priority', params.priority);
    if (params.page) query.set('page', String(params.page));
    const qs = query.toString();
    const res = await apiRequest(`/admin/intelligence/delivery/support/tickets${qs ? `?${qs}` : ''}`, { signal });
    return res?.data || { tickets: [], pagination: { page: 1, limit: 20, total: 0 } };
  },

  async getDeliverySupportTicket(ticketId, { signal } = {}) {
    const res = await apiRequest(`/admin/intelligence/delivery/support/tickets/${ticketId}`, { signal });
    return res?.data || res;
  },

  async replyDeliverySupportTicket(ticketId, payload) {
    const res = await apiRequest(`/admin/intelligence/delivery/support/tickets/${ticketId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res?.data || res;
  },

  async updateDeliverySupportTicketStatus(ticketId, payload) {
    const res = await apiRequest(`/admin/intelligence/delivery/support/tickets/${ticketId}/status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res?.data || res;
  },
};
