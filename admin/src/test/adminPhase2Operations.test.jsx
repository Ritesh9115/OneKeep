import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HierarchicalKycPage } from '../pages/HierarchicalKycPage';
import { VendorManagementPage } from '../pages/VendorManagementPage';
import { CustomerCarePage } from '../pages/CustomerCarePage';
import { adminOperationsService } from '../services/api/adminOperationsService';
import { adminKycService } from '../services/api/adminKycService';

let mockAdminState = {
  user: { id: 'u-core', aal: 'aal2' },
  activeRole: 'CORE_ADMIN',
  employeeWorkspace: { id: 'emp-core', employeeId: '01', activeRole: 'CORE_ADMIN' },
  hasAal2Mfa: true,
};

vi.mock('../context/AdminAuthContext', () => ({
  useAdminAuth: () => mockAdminState,
}));

function renderWithProviders(ui) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('WYNKIE Admin Phase 2 UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockAdminState = {
      user: { id: 'u-core', aal: 'aal2' },
      activeRole: 'CORE_ADMIN',
      employeeWorkspace: { id: 'emp-core', employeeId: '01', activeRole: 'CORE_ADMIN' },
      hasAal2Mfa: true,
    };
  });

  it('HierarchicalKycPage drills down Region -> District -> Application with red-dot badges and approves', async () => {
    vi.spyOn(adminOperationsService, 'getKycHierarchy').mockResolvedValue({
      role: 'CORE_ADMIN',
      totalPending: 8,
      unassignedCount: 0,
      regions: [
        {
          id: 'reg-pb',
          regionCode: 'PUNJAB',
          name: 'Punjab Region',
          pendingCount: 8,
          districts: [{ id: 'dist-ldh', districtCode: 'PB-LDH', name: 'Ludhiana', state: 'Punjab', pendingCount: 5 }],
        },
      ],
    });
    vi.spyOn(adminOperationsService, 'listVendors').mockResolvedValue({
      total: 1,
      vendors: [
        {
          id: 'v-ldh-1',
          applicationReference: 'APP-VLDH1',
          tradeName: 'Ludhiana Mart',
          businessType: 'RETAIL',
          verificationStatus: 'SUBMITTED',
          documentsCount: 1,
        },
      ],
    });
    vi.spyOn(adminOperationsService, 'getVendorDetail').mockResolvedValue({
      id: 'v-ldh-1',
      applicationReference: 'APP-VLDH1',
      tradeName: 'Ludhiana Mart',
      legalName: 'Ludhiana Mart Pvt Ltd',
      geography: { districtName: 'Ludhiana' },
      complianceDocuments: [{ id: 'doc-1', documentType: 'GSTIN', status: 'VERIFIED', mediaAssetId: 'asset-1' }],
    });
    const approveSpy = vi.spyOn(adminOperationsService, 'approveKycApplication').mockResolvedValue({ id: 'v-ldh-1', status: 'ACTIVE' });

    renderWithProviders(<HierarchicalKycPage />);

    await waitFor(() => {
      expect(screen.getByTestId('kyc-total-badge')).toHaveTextContent('8 pending');
      expect(screen.getByText('Punjab Region')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Punjab Region'));
    await waitFor(() => expect(screen.getByText('Ludhiana')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Ludhiana'));
    await waitFor(() => expect(screen.getByText('Ludhiana Mart')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Ludhiana Mart'));
    await waitFor(() => expect(screen.getByRole('button', { name: /Approve/i })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Approve/i }));
    await waitFor(() => expect(approveSpy).toHaveBeenCalledWith('v-ldh-1', { notes: 'Approved by Admin' }));
  });

  it('VendorManagementPage displays scoped vendors and suspends with reason', async () => {
    vi.spyOn(adminOperationsService, 'listVendors').mockResolvedValue({
      total: 1,
      vendors: [
        {
          id: 'v-1',
          applicationReference: 'APP-1',
          tradeName: 'Alpha Store',
          businessType: 'RETAIL',
          status: 'ACTIVE',
          geography: { districtName: 'Noida' },
          branchCount: 1,
        },
      ],
    });
    vi.spyOn(adminOperationsService, 'getVendorDetail').mockResolvedValue({
      id: 'v-1',
      tradeName: 'Alpha Store',
      legalName: 'Alpha Store Pvt Ltd',
      slug: 'alpha-store',
      status: 'ACTIVE',
      verificationStatus: 'VERIFIED',
      geography: { regionName: 'North', districtName: 'Noida' },
      branches: [{ id: 'b-1', name: 'Main', city: 'Noida', state: 'UP' }],
      _count: { listings: 4, vendorOrders: 12 },
    });
    const suspendSpy = vi.spyOn(adminOperationsService, 'suspendOrRestoreVendor').mockResolvedValue({ id: 'v-1', status: 'SUSPENDED' });

    renderWithProviders(<VendorManagementPage />);

    await waitFor(() => expect(screen.getByText('Alpha Store')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Alpha Store'));
    await waitFor(() => expect(screen.getByPlaceholderText(/Mandatory reason/i)).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText(/Mandatory reason/i), { target: { value: 'Policy audit' } });
    fireEvent.click(screen.getByRole('button', { name: /Suspend Vendor/i }));
    await waitFor(() => expect(suspendSpy).toHaveBeenCalledWith('v-1', { action: 'SUSPEND', reason: 'Policy audit' }));
  });

  it('CustomerCarePage renders Supervisor metrics, ticket conversation, and reply/note actions', async () => {
    mockAdminState.activeRole = 'CUSTOMER_CARE_SUPERVISOR';
    vi.spyOn(adminOperationsService, 'getSupportSupervisorDashboard').mockResolvedValue({
      metrics: { openCount: 3, unassignedCount: 1, escalatedCount: 1, overdueCount: 0 },
      agentWorkload: [{ id: 'emp-a1', employeeId: '00010', fullName: 'Agent One', activeTicketsCount: 2 }],
    });
    vi.spyOn(adminOperationsService, 'listTickets').mockResolvedValue({
      total: 1,
      tickets: [{ id: 't-1', ticketNumber: 'TKT-001', subject: 'Delayed Order', status: 'OPEN', priority: 'HIGH' }],
    });
    vi.spyOn(adminOperationsService, 'getTicketDetail').mockResolvedValue({
      id: 't-1',
      ticketNumber: 'TKT-001',
      subject: 'Delayed Order',
      category: 'ORDER_ISSUE',
      priority: 'HIGH',
      status: 'OPEN',
      description: 'Order delayed by 30 mins',
      messages: [],
      notes: [],
    });
    const replySpy = vi.spyOn(adminOperationsService, 'replyToTicket').mockResolvedValue({ ticket: { id: 't-1' } });

    renderWithProviders(<CustomerCarePage />);

    await waitFor(() => expect(screen.getByText('Delayed Order')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Delayed Order'));

    await waitFor(() => expect(screen.getByPlaceholderText(/Write reply/i)).toBeInTheDocument());
    fireEvent.change(screen.getByPlaceholderText(/Write reply/i), { target: { value: 'Rider is en route' } });
    fireEvent.click(screen.getByRole('button', { name: /Reply/i }));

    await waitFor(() => expect(replySpy).toHaveBeenCalledWith('t-1', { body: 'Rider is en route' }));
  });

  it('HierarchicalKycPage verifies SUBMITTED documents, requests changes, and rejects unassigned applications', async () => {
    vi.spyOn(adminOperationsService, 'getKycHierarchy').mockResolvedValue({
      role: 'CORE_ADMIN',
      totalPending: 1,
      unassignedCount: 1,
      regions: [],
    });
    vi.spyOn(adminOperationsService, 'listVendors').mockResolvedValue({
      total: 1,
      vendors: [
        {
          id: 'v-demo-unassigned',
          applicationReference: 'APP-E50DD0F6',
          tradeName: 'Demo',
          businessType: 'RETAIL',
          status: 'PENDING_VERIFICATION',
          verificationStatus: 'UNDER_REVIEW',
          documentsCount: 1,
        },
      ],
    });
    vi.spyOn(adminOperationsService, 'getVendorDetail').mockResolvedValue({
      id: 'v-demo-unassigned',
      applicationReference: 'APP-E50DD0F6',
      tradeName: 'Demo',
      legalName: 'demo',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'UNDER_REVIEW',
      geography: { districtName: null },
      complianceDocuments: [{ id: 'doc-gstin-1', documentType: 'GSTIN_CERTIFICATE', status: 'SUBMITTED', mediaAssetId: 'asset-1' }],
    });
    const reviewDocSpy = vi.spyOn(adminKycService, 'reviewDocument').mockResolvedValue({ id: 'doc-gstin-1', status: 'VERIFIED' });
    const reqChangesSpy = vi.spyOn(adminOperationsService, 'requestKycChanges').mockResolvedValue({ id: 'v-demo-unassigned', status: 'CHANGES_REQUESTED' });
    const rejectSpy = vi.spyOn(adminOperationsService, 'rejectKycApplication').mockResolvedValue({ id: 'v-demo-unassigned', status: 'REJECTED' });

    renderWithProviders(<HierarchicalKycPage />);

    await waitFor(() => expect(screen.getByText(/Escalation \/ Unassigned Geo/i)).toBeInTheDocument());
    fireEvent.click(screen.getByText(/Escalation \/ Unassigned Geo/i));

    await waitFor(() => expect(screen.getByText('Demo')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Demo'));

    await waitFor(() => expect(screen.getByRole('button', { name: /^Verify$/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^Verify$/i }));
    await waitFor(() => expect(reviewDocSpy).toHaveBeenCalledWith('doc-gstin-1', { status: 'VERIFIED', decision: 'VERIFIED' }));

    fireEvent.change(screen.getByPlaceholderText(/Correction reason/i), { target: { value: 'Update GSTIN certificate' } });
    fireEvent.click(screen.getByRole('button', { name: /Request Changes/i }));
    await waitFor(() =>
      expect(reqChangesSpy).toHaveBeenCalledWith('v-demo-unassigned', {
        reason: 'Update GSTIN certificate',
        requestedFields: ['tradeName'],
      })
    );

    fireEvent.change(screen.getByPlaceholderText(/Rejection reason/i), { target: { value: 'Invalid tax registration' } });
    fireEvent.click(screen.getByRole('button', { name: /Reject Application/i }));
    await waitFor(() =>
      expect(rejectSpy).toHaveBeenCalledWith('v-demo-unassigned', {
        reason: 'Invalid tax registration',
      })
    );
  });
});
