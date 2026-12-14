import { apiRequest, clearAccessToken, refreshAccessToken, setAccessToken } from './apiClient';

export const adminKycService = {
  async loginWithPassword({ email, password }) {
    const res = await apiRequest('/auth/login', {
      method: 'POST',
      body: { email, password, deviceType: 'WEB' },
      skipAuthRefresh: true,
    });
    const data = res?.data || res;
    if (data?.token) setAccessToken(data.token);
    return data;
  },

  async refreshSession() {
    return refreshAccessToken();
  },

  async getMe({ signal } = {}) {
    const res = await apiRequest('/auth/me', { method: 'GET', signal });
    return res?.data || res;
  },

  async logout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST', body: {}, skipAuthRefresh: true });
    } finally {
      clearAccessToken();
    }
  },

  async requestPasswordReset({ email }) {
    const res = await apiRequest('/auth/password/reset-request', {
      method: 'POST',
      body: { email, portal: 'ADMIN' },
      skipAuthRefresh: true,
    });
    return res?.data || res;
  },

  async confirmPasswordReset({ email, otp = null, token = null, newPassword }) {
    const res = await apiRequest('/auth/password/reset-confirm', {
      method: 'POST',
      body: { email, otp, token, newPassword, portal: 'ADMIN' },
      skipAuthRefresh: true,
    });
    return res?.data || res;
  },

  async listApplications({ status, verificationStatus, search, signal } = {}) {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (verificationStatus) params.set('verificationStatus', verificationStatus);
    if (search) params.set('search', search);
    const qs = params.toString();
    const res = await apiRequest(`/vendors/admin/applications${qs ? `?${qs}` : ''}`, { signal });
    const list = Array.isArray(res?.data) ? res.data : [];
    if (res?.meta?.summary) {
      list.summary = res.meta.summary;
    }
    return list;
  },

  async listApplicationsQueue({ status, verificationStatus, search, signal } = {}) {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (verificationStatus) params.set('verificationStatus', verificationStatus);
    if (search) params.set('search', search);
    const qs = params.toString();
    const res = await apiRequest(`/vendors/admin/applications${qs ? `?${qs}` : ''}`, { signal });
    return {
      applications: res?.data || [],
      summary: res?.meta?.summary || null,
      total: res?.meta?.total ?? (res?.data?.length || 0),
    };
  },

  async getApplicationDetail(vendorId, { signal } = {}) {
    const res = await apiRequest(`/vendors/admin/applications/${vendorId}`, { signal });
    return res?.data || res;
  },

  async evaluateVendor(vendorId, { signal } = {}) {
    const res = await apiRequest(`/compliance/vendors/${vendorId}/evaluate`, {
      signal,
      headers: { 'x-vendor-id': vendorId },
    });
    return res?.data || res;
  },

  async getPrivateMediaUrl(assetId, vendorId) {
    const res = await apiRequest(`/media/${assetId}`, {
      headers: vendorId ? { 'x-vendor-id': vendorId } : {},
    });
    return res?.data || res;
  },

  async reviewDocument(documentId, { decision, status, reason, rejectionReason, notes, correctionNotes } = {}) {
    const resolvedStatus = status || decision;
    const resolvedRejectionReason = rejectionReason ?? reason;
    const resolvedCorrectionNotes = correctionNotes ?? notes;
    const res = await apiRequest(`/compliance/documents/${documentId}/review`, {
      method: 'POST',
      body: {
        status: resolvedStatus,
        decision: resolvedStatus,
        rejectionReason: resolvedRejectionReason,
        correctionNotes: resolvedCorrectionNotes,
        reason: resolvedRejectionReason,
        notes: resolvedCorrectionNotes,
      },
    });
    return res?.data || res;
  },

  async updateVendorStatus(vendorId, { status, reason }) {
    const res = await apiRequest(`/vendors/${vendorId}/status`, {
      method: 'POST',
      headers: { 'x-vendor-id': vendorId },
      body: { status, reason },
    });
    return res?.data || res;
  },

  async startReview(vendorId) {
    const res = await apiRequest(`/vendors/admin/applications/${vendorId}/start-review`, {
      method: 'POST',
      body: {},
    });
    return res?.data || res;
  },

  async approveApplication(vendorId, { notes = null } = {}) {
    const res = await apiRequest(`/vendors/admin/applications/${vendorId}/approve`, {
      method: 'POST',
      body: { notes },
    });
    return res?.data || res;
  },

  async requestChanges(vendorId, { reason, requestedFields = [], requestedDocumentTypes = [] }) {
    const res = await apiRequest(`/vendors/admin/applications/${vendorId}/request-changes`, {
      method: 'POST',
      body: { reason, requestedFields, requestedDocumentTypes },
    });
    return res?.data || res;
  },

  async rejectApplication(vendorId, { reason }) {
    const res = await apiRequest(`/vendors/admin/applications/${vendorId}/reject`, {
      method: 'POST',
      body: { reason },
    });
    return res?.data || res;
  },
};
