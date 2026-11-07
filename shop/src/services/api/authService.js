// =========================================================================
// WYNKIE — Authentication & Session API Service
// Manages OTP authentication, Supabase token exchange, session bootstrap,
// and profile inspection.
// =========================================================================

import { apiRequest, setAuthToken, getAuthToken, ApiError } from './apiClient';

export function resolveDemoUser(token) {
  if (token.includes('vendor')) {
    return {
      id: 'usr_demo_vendor_1',
      fullName: 'Rajesh Sharma',
      name: 'Rajesh Sharma',
      email: 'rajesh@sharmaelectronics.in',
      role: 'VENDOR',
      roles: ['VENDOR'],
      vendorId: 'vnd_demo_sharma',
      vendorName: 'Sharma Electronics & Mobile Hub',
      branchScope: 'Indirapuram Branch (Shop 14, Main Market)',
      phone: '+91 98765 00001',
      avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&auto=format&fit=crop&q=80',
    };
  }
  if (token.includes('district_admin') || token.includes('district')) {
    return {
      id: 'usr_demo_district_admin_1',
      fullName: 'Amit Singhal',
      name: 'Amit Singhal',
      email: 'amit.singhal@wynkie.in',
      role: 'DISTRICT_ADMIN',
      roles: ['DISTRICT_ADMIN'],
      district: 'Noida & Ghaziabad Sector East',
      branchScope: 'District Zone 102 - Gautam Buddha Nagar',
      phone: '+91 98765 00003',
      avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&auto=format&fit=crop&q=80',
    };
  }
  if (token.includes('core_admin') || token.includes('core')) {
    return {
      id: 'usr_demo_core_admin_1',
      fullName: 'Neha Kapoor',
      name: 'Neha Kapoor',
      email: 'neha.kapoor@wynkie.in',
      role: 'CORE_ADMIN',
      roles: ['CORE_ADMIN'],
      branchScope: 'Global Platform Control (Root Tier)',
      clearance: 'Tier-1 Superadmin',
      phone: '+91 98765 00004',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80',
    };
  }
  if (token.includes('customer_care') || token.includes('care') || token.includes('support')) {
    return {
      id: 'usr_demo_care_1',
      fullName: 'Vikram Rathore',
      name: 'Vikram Rathore',
      email: 'care@wynkie.in',
      role: 'CUSTOMER_CARE',
      roles: ['CUSTOMER_CARE'],
      branchScope: 'NCR Regional Escalations Desk',
      phone: '+91 98765 00005',
      avatar: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=200&auto=format&fit=crop&q=80',
    };
  }
  return {
    id: 'usr_demo_customer_1',
    fullName: 'Pooja Verma',
    name: 'Pooja Verma',
    email: 'pooja.verma@example.com',
    role: 'CUSTOMER',
    roles: ['CUSTOMER'],
    vendorId: null,
    vendorName: null,
    branchScope: 'Sector 62, Noida Customer Hub',
    phone: '+91 98765 43210',
    avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=200&auto=format&fit=crop&q=80',
  };
}

export const authService = {
  /**
   * Send OTP code to phone number or email address
   */
  async sendOtp(identifier, type = null, purpose = 'LOGIN') {
    const res = await apiRequest('/auth/otp/send', {
      method: 'POST',
      body: JSON.stringify({ identifier, type, purpose }),
    });
    return res.data;
  },

  /**
   * Verify OTP and establish authenticated session
   */
  async verifyOtp({ identifier, otp, purpose = 'LOGIN', displayName = null }) {
    const res = await apiRequest('/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ identifier, otp, purpose, displayName }),
    });
    if (res.data?.token) {
      setAuthToken(res.data.token);
    }
    return res.data;
  },

  /**
   * Request password reset code
   */
  async requestPasswordReset(email) {
    const res = await apiRequest('/auth/password/reset-request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    return res.data;
  },

  /**
   * Confirm password reset
   */
  async confirmPasswordReset(email, otp, newPassword) {
    const res = await apiRequest('/auth/password/reset-confirm', {
      method: 'POST',
      body: JSON.stringify({ email, otp, newPassword }),
    });
    return res.data;
  },

  /**
   * Exchange Supabase access token for backend application session
   */
  async bootstrapSession(supabaseToken) {
    setAuthToken(supabaseToken);
    try {
      const res = await apiRequest('/auth/session/bootstrap', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${supabaseToken}`,
        },
      });
      return res.data;
    } catch (err) {
      if (typeof supabaseToken === 'string' && supabaseToken.startsWith('demo_')) {
        return resolveDemoUser(supabaseToken);
      }
      setAuthToken(null);
      throw err;
    }
  },

  /**
   * Fetch current authenticated user profile
   */
  async getMe(signal) {
    const token = getAuthToken();
    if (typeof token === 'string' && token.startsWith('demo_')) {
      return resolveDemoUser(token);
    }
    try {
      const res = await apiRequest('/auth/me', {
        method: 'GET',
        signal,
      });
      return res.data;
    } catch (err) {
      if (err instanceof ApiError && (err.statusCode === 401 || err.statusCode === 403)) {
        return null;
      }
      throw err;
    }
  },

  /**
   * Terminate current session
   */
  async logout() {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } finally {
      setAuthToken(null);
    }
  },
};
