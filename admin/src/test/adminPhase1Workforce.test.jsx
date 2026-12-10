import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminLoginPage } from '../pages/AdminLoginPage';
import { HiringGeneratorPage } from '../pages/HiringGeneratorPage';
import { EmployeeRegistryPage } from '../pages/EmployeeRegistryPage';
import { AdminMfaModal } from '../components/AdminMfaModal';
import { adminWorkforceService } from '../services/api/adminWorkforceService';

let mockAuthState = {
  isAuthenticated: false,
  workspaceRoute: '/core/dashboard',
  activeRole: 'CORE_ADMIN',
  employeeWorkspace: { employeeId: '01', activeRole: 'CORE_ADMIN' },
  sendEmployeeOtp: vi.fn(),
  verifyEmployeeOtp: vi.fn(),
};

vi.mock('../context/AdminAuthContext', () => ({
  useAdminAuth: () => mockAuthState,
}));

function renderWithProviders(ui) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('WYNKIE Admin Phase 1 UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockAuthState = {
      isAuthenticated: false,
      workspaceRoute: '/core/dashboard',
      activeRole: 'CORE_ADMIN',
      hasAal2Mfa: false,
      employeeWorkspace: { employeeId: '01', activeRole: 'CORE_ADMIN' },
      refreshProfile: vi.fn().mockResolvedValue({ aal: 'aal2' }),
      sendEmployeeOtp: vi.fn().mockResolvedValue({
        success: true,
        message: 'If this Employee ID is eligible for sign-in, a verification code has been sent to its registered email.',
      }),
      verifyEmployeeOtp: vi.fn().mockResolvedValue({
        id: 'u-1',
        employeeWorkspace: { workspaceRoute: '/core/dashboard' },
      }),
    };
  });

  it('AdminLoginPage accepts Employee ID (without email input) and verifies OTP', async () => {
    renderWithProviders(<AdminLoginPage />);

    const idInput = screen.getByLabelText(/WYNKIE Employee ID/i);
    expect(screen.queryByPlaceholderText(/email/i)).toBeNull();

    fireEvent.change(idInput, { target: { value: '01' } });
    fireEvent.click(screen.getByRole('button', { name: /Continue with Employee ID/i }));

    await waitFor(() => {
      expect(mockAuthState.sendEmployeeOtp).toHaveBeenCalledWith({ employeeId: '01' });
      expect(screen.getByLabelText(/One-Time Verification Code/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/One-Time Verification Code/i), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Enter Workspace/i }));

    await waitFor(() => {
      expect(mockAuthState.verifyEmployeeOtp).toHaveBeenCalledWith({ employeeId: '01', otp: '123456' });
    });
  });

  it('HiringGeneratorPage creates employee and reveals generated numeric Employee ID once', async () => {
    vi.spyOn(adminWorkforceService, 'listRegions').mockResolvedValue([
      { id: 'reg-1', regionCode: 'NORTH', name: 'North Region' },
    ]);
    vi.spyOn(adminWorkforceService, 'listDistricts').mockResolvedValue([]);
    vi.spyOn(adminWorkforceService, 'createEmployeeDirect').mockResolvedValue({
      id: 'emp-1',
      employeeId: '00001',
      generatedEmployeeId: '00001',
      fullName: 'Neha Verma',
    });

    renderWithProviders(<HiringGeneratorPage />);

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Neha Verma' } });
    fireEvent.change(screen.getByLabelText(/Private Registered Email/i), { target: { value: 'neha@wynkie.in' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Employee & Generate ID/i }));

    await waitFor(() => {
      expect(screen.getByTestId('generated-uid-banner')).toBeInTheDocument();
      expect(screen.getByText('00001')).toBeInTheDocument();
    });
  });

  it('EmployeeRegistryPage displays scoped employees without leaking private emails', async () => {
    vi.spyOn(adminWorkforceService, 'listEmployees').mockResolvedValue({
      total: 1,
      employees: [
        {
          id: 'emp-1',
          employeeId: '00001',
          fullName: 'Neha Verma',
          primaryRole: 'REGIONAL_ADMIN',
          department: 'REGIONAL_OPERATIONS',
          status: 'ACTIVE',
          maskedEmail: 'n***a@wynkie.in',
          primaryAssignment: { scopeLevel: 'REGION', region: { name: 'North Region' } },
        },
      ],
    });

    renderWithProviders(<EmployeeRegistryPage />);

    await waitFor(() => {
      expect(screen.getByText('00001')).toBeInTheDocument();
      expect(screen.getByText('Neha Verma')).toBeInTheDocument();
      expect(screen.queryByText('neha@wynkie.in')).toBeNull();
    });
  });

  it('AdminMfaModal enrolls TOTP secret and verifies 6-digit code to upgrade session to AAL2', async () => {
    vi.spyOn(adminWorkforceService, 'getMfaStatus').mockResolvedValue({
      mfaRequired: true,
      mfaEnrolled: false,
      hasPendingEnrollment: false,
      currentAal: 'aal1',
    });
    vi.spyOn(adminWorkforceService, 'enrollTotpMfa').mockResolvedValue({
      secretBase32: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
      otpauthUrl: 'otpauth://totp/test',
      employeeId: '01',
    });
    vi.spyOn(adminWorkforceService, 'verifyTotpMfa').mockResolvedValue({
      token: 'aal2-es256-jwt',
      aal: 'aal2',
      mfaEnrolled: true,
    });
    const onClose = vi.fn();

    renderWithProviders(<AdminMfaModal open={true} onClose={onClose} />);

    const enrollBtn = await screen.findByRole('button', { name: /Setup Authenticator App \(TOTP\)/i });
    fireEvent.click(enrollBtn);

    await waitFor(() => {
      expect(screen.getByText('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/6-Digit Authenticator Code/i), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Upgrade to AAL2/i }));

    await waitFor(() => {
      expect(adminWorkforceService.verifyTotpMfa).toHaveBeenCalledWith({ code: '654321' });
      expect(mockAuthState.refreshProfile).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });
});
