import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VerticalMarketplacePage } from '../features/verticals/VerticalMarketplacePage';
import { verticalService } from '../services/api/verticalService';

describe('WYNKIE Shop — Phase 3 Multi-Vertical Customer Experience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists service offerings and submits a service booking', async () => {
    vi.spyOn(verticalService, 'listServiceOfferings').mockResolvedValue({
      items: [
        {
          id: 'srv-1',
          durationMinutes: 60,
          pricingModel: 'FIXED',
          listing: { title: 'AC Deep Cleaning' },
          availabilitySlots: [{ branchId: 'br-1' }],
        },
      ],
    });
    const bookSpy = vi.spyOn(verticalService, 'createServiceBooking').mockResolvedValue({ id: 'bk-1' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <VerticalMarketplacePage />
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText('AC Deep Cleaning')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Book Slot/i }));
    await waitFor(() => expect(bookSpy).toHaveBeenCalled());
  });
});
