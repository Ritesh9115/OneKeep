import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PosTerminalPage } from '../pages/PosTerminalPage';
import { posService } from '../services/api/posService';

vi.mock('../context/VendorContext', () => ({
  useVendor: () => ({
    activeVendorId: '11111111-1111-4111-8111-111111111111',
    activeBranchId: '22222222-2222-4222-8222-222222222222',
    availableBranches: [{ id: '22222222-2222-4222-8222-222222222222', branchName: 'Main Branch' }],
  }),
}));

describe('WYNKIE Vendor Hub — Phase 4 POS Terminal & Store Operations', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders POS Terminal, loads products, adds to bill, and switches to Reports tab', async () => {
    vi.spyOn(posService, 'listRegisters').mockResolvedValue({
      registers: [{ id: 'reg-1', registerCode: 'REG-01', registerName: 'Front Counter' }],
    });
    vi.spyOn(posService, 'lookupProducts').mockResolvedValue({
      items: [
        {
          listingVariantId: 'var-1',
          title: 'Basmati Rice 1kg',
          variantTitle: '1kg',
          sku: 'RICE-1KG',
          sellingPrice: '120.00',
          taxRate: 0.05,
          sellableQty: 15,
        },
      ],
    });
    vi.spyOn(posService, 'getReports').mockResolvedValue({
      totals: { grossSales: '2400.00', taxCollected: '120.00', discountsGiven: '0.00', refundsIssued: '0.00' },
      byPaymentMethod: { CASH: '1400.00', UPI: '600.00', CARD: '400.00' },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <PosTerminalPage />
      </QueryClientProvider>
    );

    expect(screen.getByText(/WYNKIE Store POS & Operations/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Basmati Rice 1kg')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Add to Bill/i }));
    expect(screen.getByText(/Current POS Bill \(1 items\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reports/i }));
    await waitFor(() => expect(screen.getByText('₹2400.00')).toBeInTheDocument());
  });

  it('submits return with required branchId context', async () => {
    vi.spyOn(posService, 'listRegisters').mockResolvedValue({ registers: [] });
    vi.spyOn(posService, 'lookupProducts').mockResolvedValue({ items: [] });
    const returnSpy = vi.spyOn(posService, 'processReturn').mockResolvedValue({
      posReturn: { returnNumber: 'POSRET-1' },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <PosTerminalPage />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Returns/i }));
    fireEvent.change(screen.getByPlaceholderText('POS Sale UUID'), {
      target: { value: '11111111-1111-4111-8111-111111111111' },
    });
    fireEvent.change(screen.getByPlaceholderText('POS Sale Item UUID'), {
      target: { value: '22222222-2222-4222-8222-222222222222' },
    });
    fireEvent.change(screen.getByPlaceholderText('Return reason'), {
      target: { value: 'Damaged item' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Process Return/i }));

    await waitFor(() => expect(returnSpy).toHaveBeenCalledTimes(1));
    expect(returnSpy.mock.calls[0][1].branchId).toBe('22222222-2222-4222-8222-222222222222');
  });

  it('supports opening & closing split tenders and pausing/activating POS registers', async () => {
    vi.spyOn(posService, 'listRegisters').mockResolvedValue({
      registers: [{ id: 'reg-1', registerCode: 'REG-01', registerName: 'Front Counter', isActive: true }],
    });
    vi.spyOn(posService, 'lookupProducts').mockResolvedValue({ items: [] });
    const statusSpy = vi.spyOn(posService, 'updateRegisterStatus').mockResolvedValue({
      id: 'reg-1',
      isActive: false,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <PosTerminalPage />
      </QueryClientProvider>
    );

    // Cash 3rd slot uses clear Cash Recd ₹ placeholder and split tender can be opened & closed
    expect(screen.getByPlaceholderText('Cash Recd ₹')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /\+ Split Tender/i }));
    expect(screen.getByRole('button', { name: /Close Split/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove tender 2/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remove tender 2/i }));
    expect(screen.queryByRole('button', { name: /Close Split/i })).toBeNull();

    // Pause / Close Register on Shifts & Drawer tab
    fireEvent.click(screen.getByRole('button', { name: /Shifts & Drawer/i }));
    await waitFor(() => expect(screen.getByText('Branch Registers (1)')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Pause \/ Close/i }));
    await waitFor(() => expect(statusSpy).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'reg-1', {
      branchId: '22222222-2222-4222-8222-222222222222',
      isActive: false,
    }));
  });
});
