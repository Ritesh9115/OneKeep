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

    expect(screen.getByText(/Active Batch: BAT-2026-99/i)).toBeTruthy();
    expect(screen.getByText(/Next Stop #2: TASK-102/i)).toBeTruthy();
    expect(screen.getByText(/Stop #1/i)).toBeTruthy();
    expect(screen.getByText(/individual customer OTP and Digital POD verification/i)).toBeTruthy();
  });
});
