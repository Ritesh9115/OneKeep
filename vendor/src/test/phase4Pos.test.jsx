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

    expect(screen.getByText(/Counter billing/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Basmati Rice 1kg')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Add to Bill/i }));
    expect(screen.getByText(/Bill \(1 items\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reports/i }));
    await waitFor(() => expect(screen.getByText('₹2400.00')).toBeInTheDocument());
  });

  it('submits return with required branchId context', async () => {
    vi.spyOn(posService, 'listRegisters').mockResolvedValue({ registers: [] });
    vi.spyOn(posService, 'lookupProducts').mockResolvedValue({ items: [] });
    vi.spyOn(posService, 'findSale').mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      saleNumber: 'POS-1-001',
      items: [{ id: '33333333-3333-4333-8333-333333333333', title: 'Rice', unitPrice: '120.00', quantity: 2, returnableQuantity: 2 }],
    });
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
    fireEvent.change(screen.getByLabelText('Receipt number'), { target: { value: 'POS-1-001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find sale' }));
    fireEvent.change(await screen.findByLabelText('Item to return'), {
      target: { value: '33333333-3333-4333-8333-333333333333' },
    });
    fireEvent.change(screen.getByPlaceholderText('Why is it coming back?'), {
      target: { value: 'Damaged item' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save return/i }));

    await waitFor(() => expect(returnSpy).toHaveBeenCalledTimes(1));
    expect(returnSpy.mock.calls[0][1].branchId).toBe('22222222-2222-4222-8222-222222222222');
    expect(returnSpy.mock.calls[0][1].posSaleId).toBe('11111111-1111-4111-8111-111111111111');
    expect(JSON.stringify(returnSpy.mock.calls[0][1])).toContain('33333333-3333-4333-8333-333333333333');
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
    fireEvent.click(screen.getByRole('button', { name: /\+ Split payment/i }));
    expect(screen.getByRole('button', { name: /One payment only/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove payment 2/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remove payment 2/i }));
    expect(screen.queryByRole('button', { name: /One payment only/i })).toBeNull();

    // Pause / Close Register on Shifts & Drawer tab
    fireEvent.click(screen.getByRole('button', { name: /Shifts and cash/i }));
    await waitFor(() => expect(screen.getByText('Counters (1)')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Pause \/ Close/i }));
    await waitFor(() => expect(statusSpy).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'reg-1', {
      branchId: '22222222-2222-4222-8222-222222222222',
      isActive: false,
    }));
  });
});
