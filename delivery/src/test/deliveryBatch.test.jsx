import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PartnerBatchPanel } from '../features/routes/PartnerBatchPanel';

describe('Delivery Partner Batch UI (Phase 3)', () => {
  it('renders batch summary, ordered stops, next stop, and individual OTP/POD notice', () => {
    const batch = {
      id: 'b-1',
      batchNumber: 'BAT-2026-99',
      status: 'ASSIGNED',
      totalDistanceMeters: 3150,
      totalDurationSeconds: 540,
      branch: { name: 'Model Town Hub', city: 'Jalandhar' },
      routeGeometry: {
        type: 'LineString',
        coordinates: [
          [75.576, 31.326],
          [75.58, 31.33],
        ],
      },
      batchTasks: [
        {
          id: 'bt-1',
          stopSequence: 1,
          legDistanceMeters: 1400,
          deliveryTask: { taskNumber: 'TASK-101', taskStatus: 'DELIVERED' },
        },
        {
          id: 'bt-2',
          stopSequence: 2,
          legDistanceMeters: 1750,
          deliveryTask: { taskNumber: 'TASK-102', taskStatus: 'OUT_FOR_DELIVERY' },
        },
      ],
    };

    render(<PartnerBatchPanel batch={batch} />);

    expect(screen.getByText(/2 orders in one trip/i)).toBeTruthy();
    expect(screen.getByText('TASK-102').closest('li').textContent).toContain('Next stop');
    expect(screen.getByText('TASK-101')).toBeTruthy();
    expect(screen.getByText(/Every customer has their own code/i)).toBeTruthy();
  });
});
