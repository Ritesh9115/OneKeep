import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CouponsPage } from '../pages/CouponsPage';
import { FoodMenuPage } from '../pages/FoodMenuPage';
import { ServicesPage } from '../pages/ServicesPage';
import { RentalsPage } from '../pages/RentalsPage';
import { verticalService } from '../services/api/verticalService';

vi.mock('../context/VendorContext', () => ({
  useVendor: () => ({
    activeVendorId: '11111111-1111-4111-8111-111111111111',
    activeBranchId: '22222222-2222-4222-8222-222222222222',
    availableBranches: [{ id: '22222222-2222-4222-8222-222222222222', branchName: 'Main Branch' }],
  }),
}));

function renderWithQuery(ui) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('WYNKIE Vendor Hub — Phase 3 Multi-Vertical Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Vendor Coupons page and lists vendor-funded coupons', async () => {
    vi.spyOn(verticalService, 'listCoupons').mockResolvedValue({
      items: [{ id: 'c1', code: 'SAVE10', name: 'Save 10%', status: 'ACTIVE', fundingSource: 'VENDOR', redemptionCount: 3 }],
    });
    renderWithQuery(<CouponsPage />);
    expect(screen.getByText(/Vendor Coupons & Promotions/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('SAVE10')).toBeInTheDocument());
  });

  it('renders Food & Beverage Menus and KOT Queue page', async () => {
    vi.spyOn(verticalService, 'listBranchMenus').mockResolvedValue({ menus: [] });
    vi.spyOn(verticalService, 'getBranchKots').mockResolvedValue({ kots: [] });
    renderWithQuery(<FoodMenuPage />);
    expect(screen.getByText(/Food & Beverage Menus & KOT Queue/i)).toBeInTheDocument();
  });

  it('renders Services Catalog & Appointments page', async () => {
    vi.spyOn(verticalService, 'listServiceOfferings').mockResolvedValue({ items: [] });
    vi.spyOn(verticalService, 'listServiceBookings').mockResolvedValue({ bookings: [] });
    renderWithQuery(<ServicesPage />);
    expect(screen.getByText(/Service Catalog & Appointments/i)).toBeInTheDocument();
  });

  it('renders Rentals Catalog & Serialized Assets page', async () => {
    vi.spyOn(verticalService, 'listRentalOfferings').mockResolvedValue({ items: [] });
    vi.spyOn(verticalService, 'listRentalBookings').mockResolvedValue({ bookings: [] });
    renderWithQuery(<RentalsPage />);
    expect(screen.getByText(/Rental Catalog & Serialized Assets/i)).toBeInTheDocument();
  });
});
