import { apiRequest, setAccessToken } from './apiClient';

export const adminWorkforceService = {
  async sendEmployeeOtp({ employeeId }) {
    const res = await apiRequest('/auth/employee/otp/send', {
      method: 'POST',
      body: { employeeId },
      skipAuthRefresh: true,
    });
    return res?.data || res;
  },

  async verifyEmployeeOtp({ employeeId, otp }) {
    const res = await apiRequest('/auth/employee/otp/verify', {
      method: 'POST',
      body: { employeeId, otp, deviceType: 'WEB' },
      skipAuthRefresh: true,
    });
    const data = res?.data || res;
    if (data?.token) setAccessToken(data.token);
    return data;
  },

  async getMyWorkspace({ signal } = {}) {
    const res = await apiRequest('/admin/workforce/workspace', { signal });
    return res?.data || res;
  },

  async listRegions({ includeInactive = false, signal } = {}) {
    const res = await apiRequest(`/admin/workforce/regions?includeInactive=${includeInactive}`, { signal });
    return res?.data || [];
  },

  async getRegion(regionId, { signal } = {}) {
    const res = await apiRequest(`/admin/workforce/regions/${regionId}`, { signal });
    return res?.data || res;
  },

  async createRegion(payload) {
    const res = await apiRequest('/admin/workforce/regions', {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async updateRegion(regionId, payload) {
    const res = await apiRequest(`/admin/workforce/regions/${regionId}`, {
      method: 'PATCH',
      body: payload,
    });
    return res?.data || res;
  },

  async listDistricts({ regionId = '', includeInactive = false, signal } = {}) {
    const params = new URLSearchParams();
    if (regionId) params.set('regionId', regionId);
    if (includeInactive) params.set('includeInactive', 'true');
    const qs = params.toString();
    const res = await apiRequest(`/admin/workforce/districts${qs ? `?${qs}` : ''}`, { signal });
    return res?.data || [];
  },

  async getDistrict(districtId, { signal } = {}) {
    const res = await apiRequest(`/admin/workforce/districts/${districtId}`, { signal });
    return res?.data || res;
  },

  async createDistrict(payload) {
    const res = await apiRequest('/admin/workforce/districts', {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async transferDistrict(districtId, payload) {
    const res = await apiRequest(`/admin/workforce/districts/${districtId}/transfer`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async listEmployees({ search = '', role = '', status = '', regionId = '', districtId = '', limit = 25, offset = 0, signal } = {}) {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (role) params.set('role', role);
    if (status) params.set('status', status);
    if (regionId) params.set('regionId', regionId);
    if (districtId) params.set('districtId', districtId);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    const res = await apiRequest(`/admin/workforce/employees?${params.toString()}`, { signal });
    return { employees: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async getEmployee(employeeId, { signal } = {}) {
    const res = await apiRequest(`/admin/workforce/employees/${employeeId}`, { signal });
    return res?.data || res;
  },

  async createEmployeeDirect(payload) {
    const res = await apiRequest('/admin/workforce/employees', {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async updateEmployeeStatus(employeeId, payload) {
    const res = await apiRequest(`/admin/workforce/employees/${employeeId}/status`, {
      method: 'PATCH',
      body: payload,
    });
    return res?.data || res;
  },

  async transferEmployee(employeeId, payload) {
    const res = await apiRequest(`/admin/workforce/employees/${employeeId}/transfer`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async listHiringRequests({ status = '', limit = 25, offset = 0, signal } = {}) {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    const res = await apiRequest(`/admin/workforce/hiring-requests?${params.toString()}`, { signal });
    return { requests: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async createHiringRequest(payload) {
    const res = await apiRequest('/admin/workforce/hiring-requests', {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async approveHiringRequest(requestId, payload = {}) {
    const res = await apiRequest(`/admin/workforce/hiring-requests/${requestId}/approve`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async rejectHiringRequest(requestId, payload) {
    const res = await apiRequest(`/admin/workforce/hiring-requests/${requestId}/reject`, {
      method: 'POST',
      body: payload,
    });
    return res?.data || res;
  },

  async listAuditLogs({ action = '', limit = 50, offset = 0, signal } = {}) {
    const params = new URLSearchParams();
    if (action) params.set('action', action);
    params.set('limit', String(limit));
    params.set('offset', String(offset));
    const res = await apiRequest(`/admin/workforce/audit-logs?${params.toString()}`, { signal });
    return { logs: res?.data || [], total: res?.meta?.total ?? 0 };
  },

  async getMfaStatus() {
    const res = await apiRequest('/admin/workforce/mfa/totp/status');
    return res?.data || res;
  },

  async enrollTotpMfa() {
    const res = await apiRequest('/admin/workforce/mfa/totp/enroll', { method: 'POST', body: {} });
    return res?.data || res;
  },

  async verifyTotpMfa({ code }) {
    const res = await apiRequest('/admin/workforce/mfa/totp/verify', { method: 'POST', body: { code } });
    return res?.data || res;
  },
};
