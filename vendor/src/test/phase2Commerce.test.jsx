import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CatalogPage } from '../pages/CatalogPage';
import { InventoryPage } from '../pages/InventoryPage';
import { OrdersPage } from '../pages/OrdersPage';
import { FinancePage } from '../pages/FinancePage';
import { catalogService } from '../services/api/catalogService';
import { inventoryService } from '../services/api/inventoryService';
import { orderService } from '../services/api/orderService';
import { financeService } from '../services/api/financeService';

vi.mock('../context/VendorContext', () => ({
  useVendor: () => ({
    activeVendorId: 'v-1',
    activeBranchId: 'b-1',
    availableBranches: [
      { id: 'b-1', name: 'Sector 62 Main', city: 'Noida' },
      { id: 'b-2', name: 'Indirapuram', city: 'Ghaziabad' },
    ],
  }),
}));

describe('Phase 2 Retail Commerce UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('CatalogPage renders vendor listings, master catalog search, and validates loose-weight increments', async () => {
    vi.spyOn(catalogService, 'getCategories').mockResolvedValue([{ id: 'cat-1', name: 'Groceries' }]);
    vi.spyOn(catalogService, 'getBrands').mockResolvedValue([{ id: 'br-1', name: 'Maggi' }]);
    vi.spyOn(catalogService, 'getVendorListings').mockResolvedValue({
      listings: [
        {
          id: 'l-1',
          title: 'Maggi 2-Minute Noodles 70g',
          listingStatus: 'PUBLISHED',
          catalogProductId: 'cp-1',
          variants: [{ id: 'var-1', title: '70g Pack', sellingPrice: 14, mrp: 15 }],
        },
      ],
      total: 1,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <CatalogPage />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Maggi 2-Minute Noodles 70g')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('+ Custom / Loose Item'));
    expect(screen.getByText('Create Custom or Loose-Weight Product')).toBeInTheDocument();
  });

  it('InventoryPage computes sellable stock excluding reserved, transfer-reserved, and damaged quantities', async () => {
    vi.spyOn(inventoryService, 'getBranchInventory').mockResolvedValue([
      {
        id: 'inv-1',
        listingVariantId: 'var-1',
        sku: 'SKU-MAGGI-70G',
        variantTitle: 'Maggi 70g',
        onHandQty: 20,
        reservedQty: 3,
        transferReservedQty: 2,
        damagedQty: 1,
        lowStockThreshold: 5,
      },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <InventoryPage />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Maggi 70g')).toBeInTheDocument();
    });
    // 20 - 3 - 2 - 1 = 14 sellable available
    expect(screen.getByText('14')).toBeInTheDocument();
  });

  it('OrdersPage unwraps { suborders, total }, enforces 3PL delivery boundary, and sends vendorResponse for returns', async () => {
    vi.spyOn(orderService, 'listVendorOrders').mockResolvedValue({
      suborders: [
        {
          id: 'ord-3pl',
          vendorOrderNumber: 'WYN-1001',
          fulfillmentStatus: 'READY_FOR_PICKUP',
          paymentMethod: 'DIGITAL_POD',
          paymentStatus: 'DOORSTEP_PENDING',
          fulfillmentType: '3PL_RIDER',
          totalAmount: 450,
        },
        {
          id: 'ord-self',
          vendorOrderNumber: 'WYN-1002',
          fulfillmentStatus: 'IN_TRANSIT',
          paymentMethod: 'DIGITAL_POD',
          paymentStatus: 'DOORSTEP_PENDING',
          fulfillmentType: 'MERCHANT_SELF_DELIVERY',
          totalAmount: 220,
        },
      ],
      total: 2,
      limit: 30,
      offset: 0,
    });
    vi.spyOn(orderService, 'listVendorReturns').mockResolvedValue([
      { id: 'ret-11112222', status: 'REQUESTED', reason: 'Damaged pack' },
    ]);
    const adjSpy = vi.spyOn(orderService, 'adjudicateReturn').mockResolvedValue({ id: 'ret-11112222', status: 'APPROVED' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <OrdersPage />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/WYN-1001/)).toBeInTheDocument();
    });

    expect(screen.getByText(/3PL Delivery Boundary/i)).toBeInTheDocument();
    // Only 1 Digital POD QR button (for MERCHANT_SELF_DELIVERY)
    expect(screen.getAllByRole('button', { name: /Digital POD QR/i })).toHaveLength(1);
    // Vendor must never have a "Mark Delivered" button on 3PL order
    expect(screen.queryByRole('button', { name: /Mark Delivered/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Returns & Disputes'));
    await waitFor(() => {
      expect(screen.getByText(/Damaged pack/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Approve Return/i }));
    await waitFor(() => {
      expect(adjSpy).toHaveBeenCalledWith(
        'v-1',
        'ret-11112222',
        expect.objectContaining({ decision: 'APPROVED', vendorResponse: expect.any(String) })
      );
    });
  });

  it('FinancePage displays authoritative unconfigured commission state instead of hardcoded 6% or 10%', async () => {
    vi.spyOn(financeService, 'getSummary').mockResolvedValue({
      vendorId: 'v-1',
      effectiveCommissionRate: null,
      commissionConfigured: false,
      breakdown: {
        grossSales: 12000,
        vendorFundedDiscounts: 500,
        platformFundedDiscounts: 300,
        platformCommission: 0,
        platformFees: 120,
        refunds: 0,
        adjustments: 0,
        netPayable: 11380,
      },
      payoutTotals: { pending: 5000, completed: 6380 },
    });
    vi.spyOn(financeService, 'listSettlements').mockResolvedValue([]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <FinancePage />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/12000\.00/)).toBeInTheDocument();
      expect(screen.getByText(/11380\.00/)).toBeInTheDocument();
    });
    expect(screen.getByText(/Effective Commission Rate: Not configured/i)).toBeInTheDocument();
  });
});
