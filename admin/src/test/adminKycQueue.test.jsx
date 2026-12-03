import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { KycQueuePage } from '../pages/KycQueuePage';
import { adminKycService } from '../services/api/adminKycService';

let mockAdminState = {
  user: { id: 'admin-1', email: 'core@wynkie.in', aal: 'aal1' },
  isCoreAdmin: true,
  hasAal2Mfa: false,
  logout: vi.fn(),
};

vi.mock('../context/AdminAuthContext', () => ({
  useAdminAuth: () => mockAdminState,
}));

describe('Admin KYC Queue & Approval Enforcement', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockAdminState = {
      user: { id: 'admin-1', email: 'core@wynkie.in', aal: 'aal1' },
      isCoreAdmin: true,
      hasAal2Mfa: false,
      logout: vi.fn(),
    };
  });

  it('blocks non-CORE_ADMIN users from accessing the KYC queue', () => {
    mockAdminState.isCoreAdmin = false;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <KycQueuePage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText('CORE_ADMIN Access Required')).toBeInTheDocument();
  });

  it('shows AAL2 MFA warning, blocks activation when compliance fails, and surfaces MFA_REQUIRED error', async () => {
    vi.spyOn(adminKycService, 'listApplications').mockResolvedValue([
      {
        id: 'v-pending',
        tradeName: 'Gupta Sweets',
        legalName: 'Gupta Sweets Pvt Ltd',
        businessType: 'FOOD_BEVERAGE',
        status: 'PENDING_VERIFICATION',
        verificationStatus: 'PENDING_VERIFICATION',
        complianceDocuments: [{ id: 'd-1' }],
      },
    ]);
    vi.spyOn(adminKycService, 'getApplicationDetail').mockResolvedValue({
      id: 'v-pending',
      tradeName: 'Gupta Sweets',
      legalName: 'Gupta Sweets Pvt Ltd',
      businessType: 'FOOD_BEVERAGE',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'PENDING_VERIFICATION',
      complianceDocuments: [
        {
          id: 'doc-1',
          documentType: 'FSSAI_LICENSE',
          documentIdentifier: '10020051',
          status: 'SUBMITTED',
        },
      ],
    });
    vi.spyOn(adminKycService, 'evaluateVendor').mockResolvedValue({
      isCompliant: false,
      missingRequired: ['FSSAI_LICENSE'],
    });
    vi.spyOn(adminKycService, 'reviewDocument').mockRejectedValue(
      new Error('Privileged operation requires multi-factor authentication (AAL2 assurance)')
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <KycQueuePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText(/MFA Assurance \(AAL2\) is required/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Gupta Sweets')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Gupta Sweets'));

    await waitFor(() => {
      expect(screen.getByText('FSSAI LICENSE')).toBeInTheDocument();
    });

    // Activation button must be disabled when compliance evaluation fails
    expect(screen.getByRole('button', { name: /Activate Vendor/i })).toBeDisabled();

    // Reviewing without AAL2 MFA surfaces backend MFA_REQUIRED rejection
    fireEvent.click(screen.getByRole('button', { name: /^Approve$/i }));
    await waitFor(() => {
      expect(screen.getByText(/AAL2 assurance/i)).toBeInTheDocument();
    });
  });
});
