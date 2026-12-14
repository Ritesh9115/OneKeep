import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { LiveTrackingPanel } from '../features/orders/LiveTrackingPanel';
import { checkoutService } from '../services/api/checkoutService';

vi.mock('../services/api/checkoutService', () => ({
  checkoutService: {
    getPublicTracking: vi.fn(),
  },
}));

describe('Shop LiveTrackingPanel (Phase 4A)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders privacy-safe coarse GPS area, courier first name, and OSRM ETA', async () => {
    checkoutService.getPublicTracking.mockResolvedValue({
      trackingNumber: 'TRK-101',
      taskStatus: 'OUT_FOR_DELIVERY',
      routeProgressPercent: 88,
      etaMinutes: 9,
      etaSource: 'OSRM',
      liveTelemetry: {
        gpsStatus: 'LIVE',
        lastUpdatedAt: new Date().toISOString(),
        partnerFirstName: 'Ravi',
        coarsePartnerArea: {
          approximateLatitude: 31.33,
          approximateLongitude: 75.58,
          precisionMeters: 1100,
        },
      },
      events: [{ eventType: 'STATUS_UPDATE', description: 'Out for delivery', timestamp: new Date().toISOString() }],
    });

    render(<LiveTrackingPanel trackingNumber="TRK-101" />);

    await waitFor(() => {
      expect(screen.getByText(/Live Tracking · OUT_FOR_DELIVERY/i)).toBeTruthy();
      expect(screen.getByText(/GPS LIVE/i)).toBeTruthy();
      expect(screen.getByText(/~9 min \(OSRM\)/i)).toBeTruthy();
      expect(screen.getByText(/Ravi/i)).toBeTruthy();
      expect(screen.getByText(/~1100m privacy zone/i)).toBeTruthy();
    });
  });
});
