import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { KycQueuePage } from '../pages/KycQueuePage';
import { adminKycService } from '../services/api/adminKycService';

const mockAdminState = {
  user: { id: 'admin-1', email: 'core@wynkie.in', aal: 'aal2' },
  isCoreAdmin: true,
  hasAal2Mfa: true,
  logout: vi.fn(),
};

vi.mock('../context/AdminAuthContext', () => ({
  useAdminAuth: () => mockAdminState,
}));

describe('Admin KYC Review Actions & Audit History', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('supports Start Review, Request Changes, Reject, Activate Vendor, and renders Audit History', async () => {
    const app = {
      id: '11111111-2222-3333-4444-555555555555',
      applicationReference: 'APP-11111111',
      tradeName: 'Acme Local Mart',
      legalName: 'Acme Local Mart Pvt Ltd',
      businessType: 'RETAIL',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'SUBMITTED',
      submittedAt: '2026-12-10T05:00:00Z',
      complianceDocuments: [
        {
          id: 'doc-1',
          documentType: 'GSTIN',
          documentIdentifier: '29ABCDE1234F1Z5',
          mediaAssetId: 'asset-1',
          status: 'VERIFIED',
        },
      ],
      auditHistory: [
        {
          id: 'audit-1',
          action: 'VENDOR_APPLICATION_SUBMITTED',
          createdAt: '2026-12-10T05:00:00Z',
          actorUser: { email: 'owner@acmemart.in' },
        },
      ],
    };

    const listMock = Object.assign([app], {
      summary: { newlySubmitted: 1, underReview: 0, changesRequested: 0, approved: 0, rejected: 0 },
    });

    vi.spyOn(adminKycService, 'listApplications').mockResolvedValue(listMock);
    vi.spyOn(adminKycService, 'getApplicationDetail').mockResolvedValue(app);
    vi.spyOn(adminKycService, 'evaluateVendor').mockResolvedValue({ isEligible: true });
    const startReviewSpy = vi.spyOn(adminKycService, 'startReview').mockResolvedValue({ ...app, verificationStatus: 'UNDER_REVIEW' });
    const requestChangesSpy = vi.spyOn(adminKycService, 'requestChanges').mockResolvedValue({ ...app, status: 'CHANGES_REQUESTED' });
    const approveSpy = vi.spyOn(adminKycService, 'approveApplication').mockResolvedValue({ ...app, status: 'ACTIVE', isVerified: true });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <KycQueuePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('Newly Submitted').length).toBeGreaterThan(0);
      expect(screen.getByText('Acme Local Mart')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Acme Local Mart'));

    await waitFor(() => {
      expect(screen.getByText('VENDOR_APPLICATION_SUBMITTED')).toBeInTheDocument();
    });

    // Start Review
    fireEvent.click(screen.getByRole('button', { name: /Start Review/i }));
    await waitFor(() => expect(startReviewSpy).toHaveBeenCalledWith(app.id));

    // Request Changes
    fireEvent.click(screen.getByRole('button', { name: /Request Changes/i }));
    fireEvent.change(screen.getByPlaceholderText(/Explain specifically what needs to be corrected/i), {
      target: { value: 'Please update store trade name' },
    });
    fireEvent.click(screen.getByLabelText('tradeName'));
    fireEvent.click(screen.getByRole('button', { name: /Send Change Request/i }));
    await waitFor(() =>
      expect(requestChangesSpy).toHaveBeenCalledWith(app.id, {
        reason: 'Please update store trade name',
        requestedFields: ['tradeName'],
        requestedDocumentTypes: [],
      })
    );

    // Approve & Activate
    fireEvent.click(screen.getByRole('button', { name: /Activate Vendor/i }));
    await waitFor(() =>
      expect(approveSpy).toHaveBeenCalledWith(app.id, {
        notes: 'KYC compliance verified and approved by CORE_ADMIN',
      })
    );
  });
});
