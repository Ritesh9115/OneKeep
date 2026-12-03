import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VendorProvider, useVendor } from '../context/VendorContext';
import { vendorService } from '../services/api/vendorService';
import { branchService } from '../services/api/branchService';
import { getVendorScopeHeaders } from '../services/api/apiClient';

let mockUser = null;

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: Boolean(mockUser?.id),
    ssoTargetVendorId: null,
  }),
}));

function VendorProbe() {
  const {
    activeVendorId,
    activeBranchId,
    availableBranches,
    requiresStoreSelection,
    selectVendor,
  } = useVendor();

  return (
    <div>
      <span data-testid="active-vendor">{activeVendorId || 'NONE'}</span>
      <span data-testid="active-branch">{activeBranchId || 'NONE'}</span>
      <span data-testid="requires-selection">{String(requiresStoreSelection)}</span>
      <span data-testid="branch-count">{availableBranches.length}</span>
      <button type="button" onClick={() => selectVendor('v-2')}>
        Switch to V2
      </button>
      <button
        type="button"
        onClick={() => {
          try {
            selectVendor('unauth-vendor');
          } catch (e) {
            window.__lastSwitchErr = e.message;
          }
        }}
      >
        Try Unauthorized
      </button>
    </div>
  );
}

describe('VendorContext Multi-Store & Branch Scoping', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.__lastSwitchErr = null;
    vi.spyOn(vendorService, 'listMyApplications').mockResolvedValue([]);
  });

  it('auto-selects single verified vendor and filters branches for branch-scoped staff', async () => {
    mockUser = {
      id: 'u-1',
      vendorScopes: [
        {
          vendorId: 'v-1',
          vendorName: 'Royal Pharmacy',
          vendorStatus: 'ACTIVE',
          isVerified: true,
          isAllBranches: false,
          branchIds: ['b-2'],
        },
      ],
    };

    vi.spyOn(branchService, 'listVendorBranches').mockResolvedValue([
      { id: 'b-1', name: 'Main Branch', isPrimary: true },
      { id: 'b-2', name: 'Sector 63 Branch', isPrimary: false },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <VendorProvider>
          <VendorProbe />
        </VendorProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('active-vendor')).toHaveTextContent('v-1');
      expect(screen.getByTestId('active-branch')).toHaveTextContent('b-2');
    });

    expect(screen.getByTestId('branch-count')).toHaveTextContent('1');
    expect(getVendorScopeHeaders()).toEqual({ vendorId: 'v-1', branchId: 'b-2' });
  });

  it('requires explicit selection when multiple verified stores exist and rejects unauthorized switches', async () => {
    mockUser = {
      id: 'u-2',
      vendorScopes: [
        { vendorId: 'v-1', vendorName: 'Store One', vendorStatus: 'ACTIVE', isVerified: true, isAllBranches: true },
        { vendorId: 'v-2', vendorName: 'Store Two', vendorStatus: 'ACTIVE', isVerified: true, isAllBranches: true },
      ],
    };

    vi.spyOn(branchService, 'listVendorBranches').mockResolvedValue([
      { id: 'b-20', name: 'Store Two HQ', isPrimary: true },
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <VendorProvider>
          <VendorProbe />
        </VendorProvider>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('requires-selection')).toHaveTextContent('true');
    });
    expect(screen.getByTestId('active-vendor')).toHaveTextContent('NONE');

    fireEvent.click(screen.getByText('Try Unauthorized'));
    expect(window.__lastSwitchErr).toBe('Unauthorized vendor selection');

    fireEvent.click(screen.getByText('Switch to V2'));
    await waitFor(() => {
      expect(screen.getByTestId('active-vendor')).toHaveTextContent('v-2');
    });
  });
});
