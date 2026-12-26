import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardHomePage } from '../pages/DashboardHomePage';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { VendorPortalLayout } from '../components/VendorPortalLayout';

const mockAuthState = {
  isAuthenticated: true,
  isBootstrapping: false,
  user: {
    id: 'user-1',
    email: 'owner@acmemart.in',
    displayName: 'Asha Sharma',
    vendorScopes: [],
  },
  logout: vi.fn(),
};

const mockVendorState = {
  vendorScopes: [],
  verifiedVendorScopes: [],
  activeVendorScope: null,
  activeVendorId: null,
  applications: [],
  pendingApplications: [],
  underReviewApplication: null,
  changesRequestedApplication: null,
  rejectedApplication: null,
  isUnderReviewOnly: false,
  isApplicationsLoading: false,
  refetchApplications: vi.fn(),
  availableBranches: [],
  isBranchesLoading: false,
  refetchBranches: vi.fn(),
  activeBranchId: null,
  activeBranch: null,
  requiresStoreSelection: false,
  selectVendor: vi.fn(),
  selectBranch: vi.fn(),
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('../context/VendorContext', () => ({
  useVendor: () => mockVendorState,
}));

function renderWithProviders(ui, initialEntries = ['/']) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Vendor KYC Under Review & Changes Requested UI', () => {
  beforeEach(() => {
    mockVendorState.applications = [];
    mockVendorState.pendingApplications = [];
    mockVendorState.underReviewApplication = null;
    mockVendorState.changesRequestedApplication = null;
    mockVendorState.isUnderReviewOnly = false;
  });

  it('renders "Your application is under process!" and hides onboarding/KYC when PENDING_VERIFICATION', () => {
    const app = {
      id: '11111111-2222-3333-4444-555555555555',
      applicationReference: 'APP-11111111',
      legalName: 'Acme Local Mart Pvt Ltd',
      tradeName: 'Acme Local Mart',
      businessType: 'RETAIL',
      primaryContactEmail: 'owner@acmemart.in',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'SUBMITTED',
      submittedAt: '2026-12-10T05:00:00Z',
      branchesCount: 1,
      complianceDocumentsCount: 2,
      supportEmail: 'support@wynkie.in',
    };
    mockVendorState.applications = [app];
    mockVendorState.pendingApplications = [app];
    mockVendorState.underReviewApplication = app;
    mockVendorState.isUnderReviewOnly = true;

    renderWithProviders(
      <VendorPortalLayout theme="light" toggleTheme={vi.fn()}>
        <DashboardHomePage />
      </VendorPortalLayout>
    );

    expect(screen.getByText('Your application is under process!')).toBeTruthy();
    expect(
      screen.getByText(
        'Our team is reviewing your business details and submitted documents. We will notify you when there is an update.'
      )
    ).toBeTruthy();
    expect(screen.getByTestId('application-reference').textContent).toBe('APP-11111111');
    expect(screen.queryByText('Start Onboarding')).toBeNull();
    expect(screen.queryByText('Register Another Store')).toBeNull();
    expect(screen.queryByText('KYC & Compliance')).toBeNull();
  });

  it('blocks direct URL access to /onboarding/:vendorId/kyc when under review', () => {
    mockVendorState.isUnderReviewOnly = true;
    mockVendorState.underReviewApplication = {
      id: '11111111-2222-3333-4444-555555555555',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'UNDER_REVIEW',
    };

    renderWithProviders(
      <Routes>
        <Route path="/" element={<div data-testid="under-review-home">Under Review Home</div>} />
        <Route
          path="/onboarding/:vendorId/kyc"
          element={
            <ProtectedRoute blockWhenUnderReview>
              <div data-testid="kyc-form">KYC Form</div>
            </ProtectedRoute>
          }
        />
      </Routes>,
      ['/onboarding/11111111-2222-3333-4444-555555555555/kyc']
    );

    expect(screen.getByTestId('under-review-home')).toBeTruthy();
    expect(screen.queryByTestId('kyc-form')).toBeNull();
  });

  it('displays Admin feedback and requested fields when CHANGES_REQUESTED', () => {
    const app = {
      id: '11111111-2222-3333-4444-555555555555',
      applicationReference: 'APP-11111111',
      legalName: 'Acme Local Mart Pvt Ltd',
      tradeName: 'Acme Local Mart',
      businessType: 'RETAIL',
      status: 'CHANGES_REQUESTED',
      verificationStatus: 'CHANGES_REQUESTED',
      isChangesRequested: true,
      requestedChanges: {
        reason: 'Please upload a clearer GSTIN certificate',
        requestedFields: ['tradeName'],
        requestedDocumentTypes: ['GSTIN'],
      },
    };
    mockVendorState.applications = [app];
    mockVendorState.pendingApplications = [app];
    mockVendorState.changesRequestedApplication = app;

    renderWithProviders(<DashboardHomePage />);

    expect(screen.getByText(/Please upload a clearer GSTIN certificate/)).toBeTruthy();
    expect(screen.getByText('Field: tradeName')).toBeTruthy();
    expect(screen.getByText('Document: GSTIN')).toBeTruthy();
    expect(screen.getByText('Fix papers and send again')).toBeTruthy();
  });
});
