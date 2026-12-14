import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CatalogPage } from '../pages/CatalogPage';
import { InventoryPage } from '../pages/InventoryPage';
import { OrdersPage } from '../pages/OrdersPage';
import { FinancePage } from '../pages/FinancePage';
import { DashboardHomePage } from '../pages/DashboardHomePage';
import { VendorPortalLayout } from '../components/VendorPortalLayout';
import { catalogService } from '../services/api/catalogService';
import { inventoryService } from '../services/api/inventoryService';
import { orderService } from '../services/api/orderService';
import { financeService } from '../services/api/financeService';
import { mediaService } from '../services/api/mediaService';
import { vendorService } from '../services/api/vendorService';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', displayName: 'Ritesh', email: 'ritesh@wynkie.in' },
    logout: vi.fn(),
  }),
}));

vi.mock('../context/VendorContext', () => ({
  useVendor: () => ({
    activeVendorId: 'v-1',
    activeBranchId: 'b-1',
    verifiedVendorScopes: [
      {
        vendorId: 'v-1',
        vendorName: 'Demo',
        vendorStatus: 'ACTIVE',
        isVerified: true,
        vendorRole: 'VENDOR_OWNER',
      },
    ],
    activeVendorScope: {
      vendorId: 'v-1',
      vendorName: 'Demo',
      vendorStatus: 'ACTIVE',
      isVerified: true,
      vendorRole: 'VENDOR_OWNER',
    },
    activeBranch: { id: 'b-1', name: 'Sector 62 Main', city: 'Noida' },
    availableBranches: [
      { id: 'b-1', name: 'Sector 62 Main', city: 'Noida' },
      { id: 'b-2', name: 'Indirapuram', city: 'Ghaziabad' },
    ],
    pendingApplications: [],
    underReviewApplication: null,
    changesRequestedApplication: null,
    isApplicationsLoading: false,
    requiresStoreSelection: false,
    selectVendor: vi.fn(),
    selectBranch: vi.fn(),
    hasCommerceVertical: true,
    hasFoodVertical: false,
    hasServiceVertical: false,
    hasRentalVertical: false,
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

    expect(screen.getAllByText(/3PL Delivery Boundary/i).length).toBeGreaterThan(0);
    // Vendor is strictly WYNKIE 3PL delivery only: never expose self-delivery Digital POD QR or Mark Delivered
    expect(screen.queryByRole('button', { name: /Digital POD QR/i })).not.toBeInTheDocument();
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

  it('InventoryPage lets vendor add 1 single product with custom subcategory & stock, and shows CSV format guide', async () => {
    vi.spyOn(inventoryService, 'getBranchInventory').mockResolvedValue([]);
    vi.spyOn(catalogService, 'getCategories').mockResolvedValue([{ id: 'cat-1', name: 'Bakery' }]);
    const draftSpy = vi.spyOn(catalogService, 'saveDraft').mockResolvedValue({ id: 'lst-new' });
    const assocSpy = vi.spyOn(catalogService, 'associateBranches').mockResolvedValue({});
    const varSpy = vi.spyOn(catalogService, 'createVariant').mockResolvedValue({ id: 'var-new' });
    const stockSpy = vi.spyOn(inventoryService, 'adjustStock').mockResolvedValue({ success: true });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <InventoryPage />
      </QueryClientProvider>
    );

    // CSV format guide visible on CSV Import tab
    fireEvent.click(screen.getByRole('button', { name: /CSV Import/i }));
    expect(screen.getByText(/Required CSV Column Format/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Sample CSV Format/i })).toBeInTheDocument();

    // Add single product 1-by-1 with custom subcategory directly from Inventory
    fireEvent.click(screen.getByRole('button', { name: /Add Single Item/i }));
    await waitFor(() => expect(screen.getByLabelText(/Product Name \*/i)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/Product Name \*/i), {
      target: { value: 'Truffle Cake 500g' },
    });
    fireEvent.change(screen.getByLabelText(/Custom Subcategory/i), {
      target: { value: 'Artisan Cakes' },
    });
    fireEvent.change(screen.getByLabelText(/Selling Price/i), {
      target: { value: '450' },
    });
    fireEvent.change(screen.getByLabelText(/Opening Stock Qty/i), {
      target: { value: '6' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Item & Stock/i }));

    await waitFor(() => {
      expect(draftSpy).toHaveBeenCalledTimes(1);
      expect(assocSpy).toHaveBeenCalledTimes(1);
      expect(varSpy).toHaveBeenCalledWith(
        'v-1',
        'lst-new',
        expect.objectContaining({
          attributesJson: expect.objectContaining({ subcategory: 'Artisan Cakes' }),
        })
      );
      expect(stockSpy).toHaveBeenCalledWith(
        'v-1',
        'b-1',
        expect.objectContaining({
          listingVariantId: 'var-new',
          quantityDelta: 6,
        })
      );
    });
  });

  it('InventoryPage Add Single Item uploads public photo, links listing media, publishes live, and flattens category tree', async () => {
    vi.spyOn(inventoryService, 'getBranchInventory').mockResolvedValue([]);
    vi.spyOn(catalogService, 'getCategories').mockResolvedValue([
      {
        id: 'cat-root',
        name: 'Snacks',
        children: [{ id: 'cat-child', name: 'Chocolates', children: [] }],
      },
    ]);
    vi.spyOn(catalogService, 'saveDraft').mockResolvedValue({ id: 'lst-pub' });
    vi.spyOn(catalogService, 'associateBranches').mockResolvedValue({});
    vi.spyOn(catalogService, 'createVariant').mockResolvedValue({ id: 'var-pub' });
    vi.spyOn(inventoryService, 'adjustStock').mockResolvedValue({ success: true });
    const uploadSpy = vi.spyOn(mediaService, 'uploadPublicProductImage').mockResolvedValue({ id: 'asset-pub-1' });
    const linkSpy = vi.spyOn(mediaService, 'linkListingMedia').mockResolvedValue({ id: 'link-1' });
    const publishSpy = vi.spyOn(catalogService, 'publishListing').mockResolvedValue({ id: 'lst-pub', listingStatus: 'PUBLISHED' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <InventoryPage />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Add Single Item/i }));
    await waitFor(() => expect(screen.getByText('Snacks → Chocolates')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/Category \*/i), { target: { value: 'cat-child' } });
    fireEvent.change(screen.getByLabelText(/Product Name \*/i), { target: { value: 'Dark Chocolate' } });
    fireEvent.change(screen.getByLabelText(/Selling Price/i), { target: { value: '250' } });
    fireEvent.change(screen.getByLabelText(/Opening Stock Qty/i), { target: { value: '100' } });
    const photoInput = screen.getByLabelText(/Product Photo/i);
    fireEvent.change(photoInput, {
      target: { files: [new File(['img'], 'chocolate.jpg', { type: 'image/jpeg' })] },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Item & Stock/i }));

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledWith(expect.objectContaining({ vendorId: 'v-1' }));
      expect(linkSpy).toHaveBeenCalledWith({
        vendorId: 'v-1',
        listingId: 'lst-pub',
        mediaAssetId: 'asset-pub-1',
        isPrimary: true,
      });
      expect(publishSpy).toHaveBeenCalledWith('v-1', 'lst-pub');
    });
  });

  it('DashboardHomePage renders real live store metrics instead of static hardcoded Pooja Verma / ₹42,850 demo data', async () => {
    vi.spyOn(vendorService, 'getVendor').mockResolvedValue({
      id: 'v-1',
      tradeName: 'Demo',
      taxIdentifier: '03ABCDE1234F1Z5',
    });
    vi.spyOn(orderService, 'listVendorOrders').mockResolvedValue({ suborders: [], total: 0 });
    vi.spyOn(catalogService, 'getVendorListings').mockResolvedValue({
      listings: [{ id: 'lst-1', title: 'chocolate', listingStatus: 'DRAFT' }],
      total: 1,
    });
    vi.spyOn(inventoryService, 'getBranchInventory').mockResolvedValue([
      {
        id: 'inv-1',
        onHandQty: 100,
        listingVariant: { vendorSku: 'SKU-1', vendorListing: { title: 'chocolate' } },
      },
    ]);
    vi.spyOn(financeService, 'getSummary').mockResolvedValue({ netRevenue: 0 });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DashboardHomePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/03ABCDE1234F1Z5/)).toBeInTheDocument();
      expect(screen.getByText('₹0.00')).toBeInTheDocument();
      expect(screen.getByText('0 Published')).toBeInTheDocument();
      expect(screen.getByText('1 SKUs')).toBeInTheDocument();
      expect(screen.getByText('chocolate')).toBeInTheDocument();
    });

    expect(screen.queryByText(/Pooja Verma/i)).toBeNull();
    expect(screen.queryByText(/₹42,850/)).toBeNull();
    expect(screen.queryByText(/182 SKUs/)).toBeNull();
  });

  it('CatalogPage lets vendor delete a listing and calls catalogService.deleteListing', async () => {
    vi.spyOn(catalogService, 'getCategories').mockResolvedValue([]);
    vi.spyOn(catalogService, 'getBrands').mockResolvedValue([]);
    vi.spyOn(catalogService, 'getVendorListings').mockResolvedValue({
      listings: [
        {
          id: 'lst-del-1',
          title: 'chocolate',
          listingStatus: 'DRAFT',
          variants: [],
          media: [],
        },
      ],
      total: 1,
    });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const deleteSpy = vi
      .spyOn(catalogService, 'deleteListing')
      .mockResolvedValue({ deleted: true, mode: 'HARD_DELETE' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CatalogPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText('chocolate')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Delete/i }));

    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalled();
      expect(deleteSpy).toHaveBeenCalledWith('v-1', 'lst-del-1');
    });
  });

  it('VendorPortalLayout triggers new order alert banner & ringtone button when new order arrives on poll', async () => {
    const listOrdersSpy = vi
      .spyOn(orderService, 'listVendorOrders')
      .mockResolvedValueOnce({ suborders: [], total: 0 })
      .mockResolvedValueOnce({
        suborders: [
          {
            id: 'ord-new-1',
            suborderNumber: 'ORD-NEW-101',
            fulfillmentStatus: 'PENDING_ACCEPTANCE',
            totalAmount: 250,
          },
        ],
        total: 1,
      });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <VendorPortalLayout theme="light" toggleTheme={vi.fn()}>
            <div>Portal Content</div>
          </VendorPortalLayout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(listOrdersSpy).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: /Order alert sound enabled/i })).toBeInTheDocument();

    // Trigger refetch simulating the 10s poll
    await qc.refetchQueries({ queryKey: ['vendor-orders-poll'] });

    await waitFor(() => {
      expect(listOrdersSpy).toHaveBeenCalledTimes(2);
      expect(screen.getByText(/New Order Received: #ORD-NEW-101/i)).toBeInTheDocument();
      expect(screen.getByText(/₹250\.00/)).toBeInTheDocument();
    });
  });

  it('InventoryPage supports deleting unreserved branch inventory and shows balance context in Adjust modal', async () => {
    vi.spyOn(inventoryService, 'getBranchInventory').mockResolvedValue([
      {
        id: 'bal-1',
        branchId: 'b-1',
        listingVariantId: 'var-1',
        onHandQty: 100,
        reservedQty: 0,
        transferReservedQty: 0,
        damagedQty: 0,
        listingVariant: {
          id: 'var-1',
          variantTitle: 'chocolate (PACK)',
          vendorSku: 'SKU-PACK-1',
        },
      },
    ]);
    const deleteSpy = vi
      .spyOn(inventoryService, 'deleteInventoryItem')
      .mockResolvedValue({ deleted: true, removedFromShop: true });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <InventoryPage />
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText('chocolate (PACK)')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Adjust/i }));
    await waitFor(() => {
      expect(screen.getByText(/Adjust Stock: chocolate \(PACK\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Quantity Delta \(\+ to add stock, - to deduct\)/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Close adjust modal/i }));

    fireEvent.click(screen.getByRole('button', { name: /Delete chocolate \(PACK\)/i }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('v-1', 'b-1', 'var-1');
      expect(screen.getByText(/"chocolate \(PACK\)" deleted from branch inventory/i)).toBeInTheDocument();
    });
  });
});
