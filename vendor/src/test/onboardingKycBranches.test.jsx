import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OnboardingWizardPage } from '../pages/OnboardingWizardPage';
import { KycCompliancePage } from '../pages/KycCompliancePage';
import { BranchesPage } from '../pages/BranchesPage';
import { vendorService } from '../services/api/vendorService';
import { branchService } from '../services/api/branchService';
import { complianceService } from '../services/api/complianceService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', displayName: 'Ramesh', email: 'ramesh@store.in', phoneNumber: '+919876543210' },
    refreshProfile: vi.fn().mockResolvedValue({}),
  }),
}));

vi.mock('../context/VendorContext', () => ({
  useVendor: () => ({
    activeVendorId: 'v-1',
    activeVendorScope: { vendorId: 'v-1', isAllBranches: true },
    refetchApplications: vi.fn().mockResolvedValue({}),
    refetchBranches: vi.fn(),
  }),
}));

describe('Vendor Onboarding, KYC & Branch Management', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('renders 8-step onboarding wizard with canonical business types and no self-activation', async () => {
    vi.spyOn(complianceService, 'listRules').mockResolvedValue([
      { requiredDocumentType: 'FSSAI_LICENSE', isMandatory: true, description: 'FSSAI license required' },
    ]);
    const onboardSpy = vi.spyOn(vendorService, 'onboardVendor').mockResolvedValue({ id: 'v-new' });
    const branchSpy = vi.spyOn(branchService, 'createBranch').mockResolvedValue({ id: 'b-new' });
    vi.spyOn(branchService, 'setOperatingHours').mockResolvedValue({});

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/onboarding']}>
          <Routes>
            <Route path="/onboarding" element={<OnboardingWizardPage />} />
            <Route path="/onboarding/:vendorId/kyc" element={<div>KYC Page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText('1. Select Your Primary Business Type')).toBeInTheDocument();
    expect(screen.getByText('Food & Beverage')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Food & Beverage'));

    // Jump to Step 2
    fireEvent.click(screen.getByText('2. Store'));
    fireEvent.change(screen.getByLabelText('Legal Business Name *'), {
      target: { value: 'Gupta Sweets Pvt Ltd' },
    });
    fireEvent.change(screen.getByLabelText('Store Display / Trade Name *'), {
      target: { value: 'Gupta Sweets' },
    });

    // Jump to Step 5
    fireEvent.click(screen.getByText('5. Primary'));
    fireEvent.change(screen.getByLabelText('Street Address *'), {
      target: { value: 'Shop 14, Sector 62' },
    });
    fireEvent.change(screen.getByLabelText('City *'), { target: { value: 'Noida' } });
    fireEvent.change(screen.getByLabelText('Postal Code *'), { target: { value: '201309' } });

    // Jump to Step 8
    fireEvent.click(screen.getByText('8. Review'));
    expect(screen.getByText(/Store activation is performed strictly by WYNKIE Platform Admin/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Save & Continue to KYC'));

    await waitFor(() => {
      expect(onboardSpy).toHaveBeenCalledTimes(1);
      expect(branchSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText('KYC Page')).toBeInTheDocument();
    });
  });

  it('renders KYC compliance checklist with reviewer notes and locked identity', async () => {
    vi.spyOn(vendorService, 'getVendor').mockResolvedValue({
      id: 'v-1',
      legalName: 'Gupta Sweets Pvt Ltd',
      tradeName: 'Gupta Sweets',
      businessType: 'FOOD_BEVERAGE',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'PENDING_VERIFICATION',
    });
    vi.spyOn(complianceService, 'listVendorDocuments').mockResolvedValue([
      {
        id: 'doc-1',
        documentType: 'FSSAI_LICENSE',
        status: 'REJECTED',
        rejectionReason: 'Document expired last month',
      },
    ]);
    vi.spyOn(complianceService, 'evaluateVendor').mockResolvedValue({
      isCompliant: false,
      missingRequired: ['FSSAI_LICENSE'],
    });
    vi.spyOn(complianceService, 'listRules').mockResolvedValue([
      { requiredDocumentType: 'FSSAI_LICENSE', isMandatory: true },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/onboarding/v-1/kyc']}>
          <Routes>
            <Route path="/onboarding/:vendorId/kyc" element={<KycCompliancePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText(/Document expired last month/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Registered Legal Entity:/i)).toBeInTheDocument();
  });

  it('lists branches and allows toggling branch operational status', async () => {
    vi.spyOn(branchService, 'listVendorBranches').mockResolvedValue([
      {
        id: 'b-1',
        name: 'Sector 62 Main',
        addressLine1: 'Shop 14',
        city: 'Noida',
        postalCode: '201309',
        isPrimary: true,
        isActive: true,
        isDeliveryEnabled: true,
        isPickupEnabled: true,
      },
    ]);
    const updateSpy = vi.spyOn(branchService, 'updateBranch').mockResolvedValue({ id: 'b-1', isActive: false });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/settings/branches']}>
          <Routes>
            <Route path="/settings/branches" element={<BranchesPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Sector 62 Main')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Pause'));
    expect(screen.getByText('Pause Branch Orders?')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Pause Branch'));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('b-1', { isActive: false }, { vendorId: 'v-1' });
    });
  });
});
