import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GovernancePage } from '../pages/GovernancePage';
import { adminGovernanceService } from '../services/api/adminGovernanceService';

vi.mock('../context/AdminAuthContext', () => ({
  useAdminAuth: () => ({
    adminUser: { email: 'admin@wynkie.in' },
    logout: vi.fn(),
  }),
}));

describe('WYNKIE Admin Console — Phase 3 Vertical & Coupon Governance', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('lists vertical capability requests and approves them', async () => {
    vi.spyOn(adminGovernanceService, 'listCapabilities').mockResolvedValue({
      items: [{ id: 'cap-1', vendorId: 'v-1', vertical: 'SERVICE', status: 'PENDING_REVIEW', vendor: { businessName: 'FixIt Pro' } }],
    });
    vi.spyOn(adminGovernanceService, 'listCoupons').mockResolvedValue({ items: [] });
    const adjSpy = vi.spyOn(adminGovernanceService, 'adjudicateCapability').mockResolvedValue({ id: 'cap-1', status: 'ACTIVE' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <GovernancePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText('FixIt Pro')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Approve/i }));
    await waitFor(() => expect(adjSpy).toHaveBeenCalledWith('cap-1', { status: 'ACTIVE', rejectionReason: null }));
  });
});
