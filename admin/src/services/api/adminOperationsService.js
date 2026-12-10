import { apiRequest } from './apiClient';

function buildQs(paramsObj = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(paramsObj)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export const adminOperationsService = {
  async getBadges({ signal } = {}) {
    const res = await apiRequest('/admin/ops/badges', { signal });
    return res?.data || { kycPending: 0, hiringPending: 0, disputesOpen: 0, supportEscalated: 0 };
  },

  async getKycHierarchy({ signal } = {}) {
    const res = await apiRequest('/admin/ops/kyc/hierarchy', { signal });
    return res?.data || { regions: [], totalPending: 0, unassignedCount: 0 };
  },

  async startKycReview(vendorId) {
    const res = await apiRequest(`/admin/ops/kyc/${vendorId}/start-review`, { method: 'POST', body: {} });
    return res?.data || res;
  },

  async approveKycApplication(vendorId, { notes = null } = {}) {
    const res = await apiRequest(`/admin/ops/kyc/${vendorId}/approve`, { method: 'POST', body: { notes } });
    return res?.data || res;
  },

  async requestKycChanges(vendorId, payload) {
    const res = await apiRequest(`/admin/ops/kyc/${vendorId}/request-changes`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async rejectKycApplication(vendorId, payload) {
    const res = await apiRequest(`/admin/ops/kyc/${vendorId}/reject`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async listVendors(query = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/vendors${buildQs(query)}`, { signal });
    return { vendors: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async getVendorDetail(vendorId, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/vendors/${vendorId}`, { signal });
    return res?.data || res;
  },

  async suspendOrRestoreVendor(vendorId, { action, reason }) {
    const res = await apiRequest(`/admin/ops/vendors/${vendorId}/lifecycle`, {
      method: 'POST',
      body: { action, reason },
    });
    return res?.data || res;
  },

  async listUsers(query = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/users${buildQs(query)}`, { signal });
    return { users: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async getUserDetail(userId, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/users/${userId}`, { signal });
    return res?.data || res;
  },

  async updateUserStatus(userId, { action, reason }) {
    const res = await apiRequest(`/admin/ops/users/${userId}/status`, {
      method: 'POST',
      body: { action, reason },
    });
    return res?.data || res;
  },

  async listOrders(query = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/orders${buildQs(query)}`, { signal });
    return { orders: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async getOrderDetail(orderId, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/orders/${orderId}`, { signal });
    return res?.data || res;
  },

  async listDisputes(query = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/disputes${buildQs(query)}`, { signal });
    return { disputes: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async createDispute(payload) {
    const res = await apiRequest('/admin/ops/disputes', { method: 'POST', body: payload });
    return res?.data || res;
  },

  async updateDispute(disputeId, payload) {
    const res = await apiRequest(`/admin/ops/disputes/${disputeId}`, { method: 'PATCH', body: payload });
    return res?.data || res;
  },

  async getSupportSupervisorDashboard({ signal } = {}) {
    const res = await apiRequest('/admin/ops/support/supervisor/dashboard', { signal });
    return res?.data || { metrics: {}, agentWorkload: [] };
  },

  async listTickets(query = {}, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/support/tickets${buildQs(query)}`, { signal });
    return { tickets: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async createTicket(payload) {
    const res = await apiRequest('/admin/ops/support/tickets', { method: 'POST', body: payload });
    return res?.data || res;
  },

  async getTicketDetail(ticketId, { signal } = {}) {
    const res = await apiRequest(`/admin/ops/support/tickets/${ticketId}`, { signal });
    return res?.data || res;
  },

  async assignTicket(ticketId, { agentEmployeeId }) {
    const res = await apiRequest(`/admin/ops/support/tickets/${ticketId}/assign`, {
      method: 'POST',
      body: { agentEmployeeId },
    });
    return res?.data || res;
  },

  async replyToTicket(ticketId, payload) {
    const res = await apiRequest(`/admin/ops/support/tickets/${ticketId}/reply`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async addTicketNote(ticketId, { note }) {
    const res = await apiRequest(`/admin/ops/support/tickets/${ticketId}/notes`, {
      method: 'POST',
      body: { note },
    });
    return res?.data || res;
  },

  async escalateTicket(ticketId, payload) {
    const res = await apiRequest(`/admin/ops/support/tickets/${ticketId}/escalate`, { method: 'POST', body: payload });
    return res?.data || res;
  },

  async transitionTicketStatus(ticketId, payload) {
    const res = await apiRequest(`/admin/ops/support/tickets/${ticketId}/status`, { method: 'PATCH', body: payload });
    return res?.data || res;
  },
};
