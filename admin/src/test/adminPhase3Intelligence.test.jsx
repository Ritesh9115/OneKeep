import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnalyticsIntelligencePage } from '../pages/AnalyticsIntelligencePage';
import { FinanceSettlementsPage } from '../pages/FinanceSettlementsPage';
import { DeliveryOperationsPage } from '../pages/DeliveryOperationsPage';
import { WorkforcePerformancePage } from '../pages/WorkforcePerformancePage';
import { PlatformControlCenterPage } from '../pages/PlatformControlCenterPage';
import { AdminResetPasswordPage } from '../pages/AdminResetPasswordPage';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';

const mockAuth = {
  activeRole: 'CORE_ADMIN',
  isCoreAdmin: true,
  hasAal2Mfa: true,
  employeeWorkspace: { regionId: null, districtId: null },
};

vi.mock('../context/AdminAuthContext', () => ({
  useAdminAuth: () => mockAuth,
}));

vi.mock('../services/api/adminIntelligenceService', () => ({
  adminIntelligenceService: {
    getAnalyticsOverview: vi.fn(),
    getGeographicAnalytics: vi.fn(),
    getFinanceDashboard: vi.fn(),
    listCommissionPolicies: vi.fn(),
    listPayoutRequests: vi.fn(),
    getDeliveryOperationsDashboard: vi.fn(),
    listDeliveryApplications: vi.fn(),
    listEmployeePerformance: vi.fn(),
    listCategoryProposals: vi.fn(),
    listCouponsAndCampaigns: vi.fn(),
    listPlatformConfigs: vi.fn(),
    updateCategory: vi.fn(),
    disableCategory: vi.fn(),
    deleteCategory: vi.fn(),
  },
}));

function renderWithQuery(ui) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Admin Phase 3 Intelligence, Finance, Delivery, Performance & Control Center', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminIntelligenceService.getAnalyticsOverview.mockResolvedValue({
      kpis: { totalCustomers: 42, activeVendors: 9, pendingKyc: 2, totalOrders: 15, completedOrders: 12, gmv: 25000, platformRevenue: 2100, deliveryCompletionRate: 92 },
      financialBreakdown: { platformCommission: 2500, vendorPayable: 22500, platformFundedDiscounts: 400, refunds: 0 },
    });
    adminIntelligenceService.getGeographicAnalytics.mockResolvedValue({
      regions: [{ id: 'reg-1', regionCode: 'PB', name: 'Punjab', vendorCount: 9, orderCount: 15, gmv: 25000, districts: [{ id: 'd-1', name: 'Ludhiana', vendorCount: 9, orderCount: 15, gmv: 25000 }] }],
    });
    adminIntelligenceService.getFinanceDashboard.mockResolvedValue({
      summary: { grossSales: 25000, platformCommission: 2500, vendorPayable: 22500, pendingPayouts: 1, failedPayouts: 0 },
    });
    adminIntelligenceService.listCommissionPolicies.mockResolvedValue([
      { id: 'cp-1', policyCode: 'RETAIL_STD', version: 1, scopeType: 'GLOBAL', verticalType: 'RETAIL', commissionRate: 10, status: 'ACTIVE' },
    ]);
    adminIntelligenceService.listPayoutRequests.mockResolvedValue({ payouts: [], total: 0 });
    adminIntelligenceService.getDeliveryOperationsDashboard.mockResolvedValue({
      summary: { unassigned: 1, assigned: 2, pickedUp: 0, inTransit: 1, failed: 0, delivered: 12, activePartners: 4 },
      recentTasks: [],
    });
    adminIntelligenceService.listDeliveryApplications.mockResolvedValue({ applications: [], total: 0 });
    adminIntelligenceService.listEmployeePerformance.mockResolvedValue({
      employees: [{ id: 'e-1', employeeId: '01', fullName: 'Core Admin', primaryRole: 'CORE_ADMIN', department: 'EXECUTIVE', ticketsHandledCount: 0, disputesHandledCount: 0, latestManagerReview: null }],
      total: 1,
    });
    adminIntelligenceService.listCategoryProposals.mockResolvedValue([]);
    adminIntelligenceService.listCouponsAndCampaigns.mockResolvedValue({ coupons: [], campaigns: [], categories: [], brands: [] });
    adminIntelligenceService.listPlatformConfigs.mockResolvedValue([]);
  });

  it('renders AnalyticsIntelligencePage with real KPIs and geo drill-down', async () => {
    renderWithQuery(<AnalyticsIntelligencePage />);
    expect(await screen.findByText('Platform Analytics & Intelligence')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Punjab (PB)')).toBeInTheDocument());
  });

  it('renders Finance, Delivery, Workforce Performance, and Control Center pages', async () => {
    renderWithQuery(<FinanceSettlementsPage />);
    expect(await screen.findByText('Finance, Commissions & Settlements')).toBeInTheDocument();
    expect(await screen.findByText('RETAIL_STD v1')).toBeInTheDocument();

    renderWithQuery(<DeliveryOperationsPage />);
    expect(await screen.findByText('Delivery Workforce & Operations')).toBeInTheDocument();

    renderWithQuery(<WorkforcePerformancePage />);
    expect(await screen.findByText('Employee Performance & Workforce Analytics')).toBeInTheDocument();
    expect(await screen.findByText(/UNAVAILABLE_NO_TIME_INTEGRATION/i)).toBeInTheDocument();

    renderWithQuery(<PlatformControlCenterPage />);
    expect(await screen.findByText('Platform Control Center')).toBeInTheDocument();
  });

  it('toggles Show/Hide password on AdminResetPasswordPage without clearing value', () => {
    render(
      <MemoryRouter>
        <AdminResetPasswordPage />
      </MemoryRouter>
    );
    const pwInput = screen.getByLabelText('New Password');
    fireEvent.change(pwInput, { target: { value: 'SecretPass@123' } });
    expect(pwInput.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: 'Show field' });
    fireEvent.click(toggleBtn);
    expect(pwInput.type).toBe('text');
    expect(pwInput.value).toBe('SecretPass@123');
  });

  it('filters categories by search/vertical, hides Cat-* test rows by default, and allows disabling/deleting categories', async () => {
    adminIntelligenceService.listCouponsAndCampaigns.mockResolvedValue({
      coupons: [],
      campaigns: [],
      brands: [],
      categories: [
        { id: 'cat-1', name: 'Snacks & Chocolates', slug: 'snacks-chocolates', verticalType: 'GROCERY', isEnabled: true },
        { id: 'cat-2', name: 'Electronics', slug: 'electronics', verticalType: 'PRODUCT', isEnabled: true },
        { id: 'cat-junk', name: 'Cat-1793642863695', slug: 'cat-1793642863695', verticalType: 'PRODUCT', isEnabled: true },
      ],
    });
    adminIntelligenceService.disableCategory.mockResolvedValue({ id: 'cat-junk', isEnabled: false });

    renderWithQuery(<PlatformControlCenterPage />);

    await waitFor(() => expect(screen.getByText('Snacks & Chocolates')).toBeInTheDocument());
    expect(screen.getByText('Electronics')).toBeInTheDocument();
    expect(screen.queryByText('Cat-1793642863695')).toBeNull();

    // Filter by search
    fireEvent.change(screen.getByLabelText('Filter categories by name or slug'), { target: { value: 'snack' } });
    expect(screen.getByText('Snacks & Chocolates')).toBeInTheDocument();
    expect(screen.queryByText('Electronics')).toBeNull();

    // Clear search and reveal test rows, then disable one
    fireEvent.change(screen.getByLabelText('Filter categories by name or slug'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Show 1 auto-test rows/i }));
    await waitFor(() => expect(screen.getByText('Cat-1793642863695')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Disable Cat-1793642863695' }));
    await waitFor(() => {
      expect(adminIntelligenceService.disableCategory).toHaveBeenCalledWith('cat-junk');
    });
  });
});
