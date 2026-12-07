import { apiRequest } from './apiClient';

export const adminGovernanceService = {
  async listCapabilities(status = '') {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await apiRequest(`/vendors/admin/capabilities${qs}`);
    return res?.data || res;
  },

  async adjudicateCapability(capabilityId, { status, rejectionReason = null }) {
    const res = await apiRequest(`/vendors/admin/capabilities/${capabilityId}`, {
      method: 'PATCH',
      body: { status, rejectionReason },
    });
    return res?.data || res;
  },

  async listCoupons(params = {}) {
    const search = new URLSearchParams();
    if (params.status) search.set('status', params.status);
    if (params.fundingSource) search.set('fundingSource', params.fundingSource);
    const qs = search.toString() ? `?${search.toString()}` : '';
    const res = await apiRequest(`/coupons/admin/campaigns${qs}`);
    return res?.data || res;
  },

  async createPlatformCoupon(payload) {
    const res = await apiRequest('/coupons/admin/campaigns', {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async updateCouponStatus(campaignId, status) {
    const res = await apiRequest(`/coupons/admin/campaigns/${campaignId}/status`, {
      method: 'PATCH',
      body: { status },
    });
    return res?.data || res;
  },

  async getGroupCommerceOverview() {
    const res = await apiRequest('/group-carts/admin/overview');
    return res?.data || res;
  },

  async moderateGroupReport(reportId, payload) {
    const res = await apiRequest(`/group-carts/admin/moderation/${reportId}`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async getSecurityOverview() {
    const res = await apiRequest('/auth/security/overview?portal=ADMIN');
    return res?.data || res;
  },

  async revokeSession(sessionId) {
    const res = await apiRequest(`/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
    return res?.data || res;
  },

  async revokeOtherSessions() {
    const res = await apiRequest('/auth/sessions/revoke-others', {
      method: 'POST',
      body: {},
    });
    return res?.data || res;
  },

  async approveAdminRecovery(requestId) {
    const res = await apiRequest(`/auth/admin-recovery/${encodeURIComponent(requestId)}/approve`, {
      method: 'POST',
      body: {},
    });
    return res?.data || res;
  },
};
