import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import App from '../App';
import {
  deliveryApi,
  bootstrapDeliverySession,
  clearDeliveryAccessToken,
  setDeliveryAccessToken,
} from '../services/api/deliveryApi';

describe('WYNKIE Delivery Partner Auth Bootstrap & Fail-Closed Security', () => {
  beforeEach(() => {
    localStorage.clear();
    clearDeliveryAccessToken();
    vi.restoreAllMocks();
    vi.stubEnv('VITE_DELIVERY_DEMO_MODE', 'false');
  });

  it('bootstraps session via /api/v1/auth/refresh and loads live tasks when cookie is valid', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/api/v1/auth/refresh')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { token: 'fresh-access-token' } }),
        };
      }
      if (String(url).includes('/api/v1/auth/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              user: {
                id: 'usr_live_1',
                fullName: 'Arjun Live Rider',
                role: 'DELIVERY_AGENT',
                serviceArea: 'Noida Sector 18',
                activeStatus: 'ACTIVE_APPROVED',
              },
            },
          }),
        };
      }
      if (String(url).includes('/api/v1/partner-applications/delivery/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              application: { id: 'app_live_1', status: 'APPROVED', applicationNumber: 'DPA-1' },
              profile: { id: 'prof_live_1', activationStatus: 'ACTIVE' },
            },
          }),
        };
      }
      if (String(url).includes('/api/v1/delivery/tasks')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { tasks: [] } }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: {} }) };
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByText(/Arjun Live Rider/i).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(/Delivery Partner Sign-In Required/i)).not.toBeInTheDocument();
  });

  it('routes authenticated but unactivated applicants to PartnerOnboardingPortal instead of operational dashboard', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/api/v1/auth/refresh')) {
        return { ok: true, status: 200, json: async () => ({ data: { token: 'fresh-access-token' } }) };
      }
      if (String(url).includes('/api/v1/auth/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { user: { id: 'usr_app_1', fullName: 'New Applicant' } } }),
        };
      }
      if (String(url).includes('/api/v1/partner-applications/delivery/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              application: { id: 'app_1', status: 'SUBMITTED', applicationNumber: 'DPA-PENDING' },
              profile: null,
              documents: [],
              vehicleRequirementMatrix: {},
              trainingQuestions: [],
              districts: [],
            },
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: {} }) };
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/WYNKIE Delivery Partner Onboarding/i)).toBeInTheDocument();
      expect(screen.getByText(/Submitted for Verification/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /ONLINE/i })).not.toBeInTheDocument();
  });

  it('fails closed to sign-in prompt when refresh cookie is missing or expired (never falls back to demo)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (String(url).includes('/api/v1/auth/refresh')) {
        return {
          ok: false,
          status: 401,
          json: async () => ({ message: 'Refresh cookie missing or expired' }),
        };
      }
      return { ok: false, status: 401, json: async () => ({}) };
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/Delivery Partner Sign-In Required/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Ravi Kumar/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sharma Electronics/i)).not.toBeInTheDocument();
  });

  it('uses single-flight refresh on concurrent 401 responses and retries once', async () => {
    setDeliveryAccessToken('expired-token');
    let refreshCalls = 0;
    let tasksCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
      if (String(url).includes('/api/v1/auth/refresh')) {
        refreshCalls += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { token: 'renewed-token' } }),
        };
      }
      if (String(url).includes('/api/v1/partner-applications/delivery/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              application: { id: 'app_live_1', status: 'APPROVED', applicationNumber: 'DPA-1' },
              profile: { id: 'prof_live_1', activationStatus: 'ACTIVE' },
            },
          }),
        };
      }
      if (String(url).includes('/api/v1/delivery/tasks')) {
        tasksCalls += 1;
        if (opts?.headers?.Authorization === 'Bearer expired-token') {
          return { ok: false, status: 401, json: async () => ({ message: 'Token expired' }) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { tasks: [{ id: 't-live-1', taskNumber: 'TASK-LIVE-1' }] } }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: {} }) };
    });

    const [res1, res2] = await Promise.all([deliveryApi.getTasks(), deliveryApi.getTasks()]);

    expect(refreshCalls).toBe(1);
    expect(tasksCalls).toBe(4); // 2 initial 401s + 2 retried 200s
    expect(res1[0].id).toBe('t-live-1');
    expect(res2[0].id).toBe('t-live-1');
  });

  it('rejects pending requests when single-flight refresh fails (no demo fallback)', async () => {
    setDeliveryAccessToken('expired-token');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Session expired' }),
    });

    await expect(deliveryApi.getTasks()).rejects.toThrow(/Session expired/i);
    const session = await bootstrapDeliverySession();
    expect(session.authenticated).toBe(false);
  });
});
