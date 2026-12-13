import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DeliveryOperationsPage } from '../pages/DeliveryOperationsPage';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';

vi.mock('../context/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    activeRole: 'CORE_ADMIN',
    employeeWorkspace: { districtId: 'dist-1' },
  }),
}));

vi.mock('../services/api/adminIntelligenceService', () => ({
  adminIntelligenceService: {
    getDeliveryOperationsDashboard: vi.fn(),
    listDeliveryApplications: vi.fn(),
    getDeliveryApplicationDetail: vi.fn(),
    reviewDeliveryApplication: vi.fn(),
    reviewDeliveryDocument: vi.fn(),
    updateDeliveryVerification: vi.fn(),
    activateDeliveryPartner: vi.fn(),
    updatePartnerActivationStatus: vi.fn(),
    previewSmartBatches: vi.fn(),
    confirmSmartBatch: vi.fn(),
    getDeliveryFleetTelemetry: vi.fn(),
    listSafetyIncidents: vi.fn(),
    updateSafetyIncidentStatus: vi.fn(),
    listDeliverySupportTickets: vi.fn(),
    updateDeliverySupportTicketStatus: vi.fn(),
  },
}));

describe('Admin Smart Dispatch UI (Phase 3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminIntelligenceService.getDeliveryOperationsDashboard.mockResolvedValue({
      summary: { totalTasks: 2, activeTasks: 2, pendingApplications: 0, activePartners: 1 },
      recentTasks: [],
    });
    adminIntelligenceService.listDeliveryApplications.mockResolvedValue({ applications: [] });
    adminIntelligenceService.getDeliveryFleetTelemetry.mockResolvedValue({
      scope: 'CORE_ADMIN',
      summary: { totalActivePartners: 0, onlineCount: 0, liveGpsCount: 0 },
      partners: [],
    });
    adminIntelligenceService.listSafetyIncidents.mockResolvedValue({ incidents: [] });
    adminIntelligenceService.listDeliverySupportTickets.mockResolvedValue({ tickets: [], pagination: { page: 1, limit: 20, total: 0 } });
  });

  it('previews OSRM smart batches and confirms explicit assignment', async () => {
    adminIntelligenceService.previewSmartBatches.mockResolvedValue({
      batches: [
        {
          branchId: 'br-1',
          branchName: 'Model Town Hub',
          districtId: 'dist-1',
          deliveryType: 'STANDARD',
          routingProvider: 'osrm',
          routingProfile: 'driving',
          routingVersion: 'osrm-v1',
          h3Resolution: 8,
          solver: 'exact-bounded-js-v1',
          stopCount: 2,
          totalDistanceMeters: 2400,
          totalDurationSeconds: 420,
          savingsDistanceMeters: 800,
          planHash: 'a'.repeat(64),
          routeGeometry: {
            type: 'LineString',
            coordinates: [
              [75.576, 31.326],
              [75.58, 31.33],
              [75.585, 31.335],
            ],
          },
          stops: [
            { taskId: 't1', taskNumber: 'TASK-1', stopSequence: 1, latitude: 31.33, longitude: 75.58, legDistanceMeters: 1100, legDurationSeconds: 200, dropSummary: { city: 'Jalandhar', postalCode: '144001' } },
            { taskId: 't2', taskNumber: 'TASK-2', stopSequence: 2, latitude: 31.335, longitude: 75.585, legDistanceMeters: 1300, legDurationSeconds: 220, dropSummary: { city: 'Jalandhar', postalCode: '144003' } },
          ],
          recommendedPartners: [
            {
              partnerId: 'p1',
              displayName: 'Ravi Partner',
              vehicleCategory: 'SCOOTER',
              pickupDistanceKm: 1.2,
              gpsAgeSeconds: 18,
              remainingCapacity: 5,
            },
          ],
        },
      ],
    });
    adminIntelligenceService.confirmSmartBatch.mockResolvedValue({
      batch: { batchNumber: 'BAT-CI-1' },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DeliveryOperationsPage />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Preview Smart Batches/i }));

    await waitFor(() => {
      expect(screen.getByText(/Model Town Hub/i)).toBeTruthy();
      expect(screen.getByText(/Stop #1/i)).toBeTruthy();
      expect(screen.getByText(/Saves 0.80 km vs individual/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Assign Batch/i }));

    await waitFor(() => {
      expect(adminIntelligenceService.confirmSmartBatch).toHaveBeenCalledTimes(1);
    });
  });

  it('displays clear routing error when OSRM is unavailable', async () => {
    adminIntelligenceService.previewSmartBatches.mockRejectedValue(
      new Error('OSRM_BASE_URL is not configured')
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DeliveryOperationsPage />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Preview Smart Batches/i }));

    await waitFor(() => {
      expect(screen.getByText(/OSRM_BASE_URL is not configured/i)).toBeTruthy();
    });
  });
});
