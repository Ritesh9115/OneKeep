// =========================================================================
// WYNKIE — Partner Applications & Business Advertising Inquiry Service
// Connects Shop Settings (Sections H & I) to real backend persistence APIs.
// =========================================================================

import { apiRequest } from './apiClient';

export const partnerService = {
  /**
   * Retrieve unified partner summary: vendor drafts/status, delivery partner
   * applications, advertising inquiries, and server-verified portal eligibility.
   */
  async getSummary(signal) {
    const res = await apiRequest('/partner-applications/summary', {
      method: 'GET',
      signal,
    });
    return res.data || {
      vendorApplications: [],
      deliveryApplications: [],
      advertisingInquiries: [],
      vendorPortalAuthorized: false,
      deliveryPortalAuthorized: false,
    };
  },

  async listDeliveryApplications(signal) {
    const res = await apiRequest('/partner-applications/delivery', {
      method: 'GET',
      signal,
    });
    return Array.isArray(res.data) ? res.data : [];
  },

  async submitDeliveryApplication(payload) {
    const res = await apiRequest('/partner-applications/delivery', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  async listAdvertisingInquiries(signal) {
    const res = await apiRequest('/partner-applications/advertising', {
      method: 'GET',
      signal,
    });
    return Array.isArray(res.data) ? res.data : [];
  },

  async submitAdvertisingInquiry(payload) {
    const res = await apiRequest('/partner-applications/advertising', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },
};

export default partnerService;
