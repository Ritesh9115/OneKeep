import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

  it('renders Vendor Coupons page with empty placeholder fields and supports New Store Customer eligibility', async () => {
    vi.spyOn(verticalService, 'listCoupons').mockResolvedValue({
      items: [
        {
          id: 'c1',
          code: 'SAVE10',
          name: 'Save 10%',
          status: 'ACTIVE',
          fundingSource: 'VENDOR',
          discountType: 'PERCENTAGE',
          percentageBasisPoints: 1000,
          maxDiscountPaise: 15000,
          customerCohort: 'NEW_TO_STORE',
          redemptionCount: 3,
        },
      ],
    });
    const createSpy = vi.spyOn(verticalService, 'createCoupon').mockResolvedValue({ id: 'c2' });
    renderWithQuery(<CouponsPage />);
    expect(screen.getByText(/Vendor Coupons & Promotions/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('SAVE10')).toBeInTheDocument());
    expect(screen.getByText(/New Store Customers \(1st Order\)/i)).toBeInTheDocument();

    // Numeric fields start empty with placeholders instead of prefilled hardcoded numbers
    const valInput = screen.getByLabelText(/Discount Percentage/i);
    const maxDiscInput = screen.getByLabelText(/Max Discount Cap/i);
    const minBasketInput = screen.getByLabelText(/Minimum Order Value/i);
    expect(valInput.value).toBe('');
    expect(maxDiscInput.value).toBe('');
    expect(minBasketInput.value).toBe('');

    fireEvent.change(screen.getByLabelText(/Coupon Code/i), { target: { value: 'FIRST10' } });
    fireEvent.change(screen.getByLabelText(/Campaign Title/i), { target: { value: 'New Buyer Offer' } });
    fireEvent.change(valInput, { target: { value: '10' } });
    fireEvent.change(maxDiscInput, { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText(/Customer Eligibility/i), { target: { value: 'NEW_TO_STORE' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Vendor Coupon/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        '11111111-1111-4111-8111-111111111111',
        expect.objectContaining({
          code: 'FIRST10',
          customerCohort: 'NEW_TO_STORE',
          percentageBasisPoints: 1000,
          maxDiscountPaise: 15000,
        })
      );
    });
  });

  it('renders Food & Beverage Menus and KOT Queue page', async () => {
    vi.spyOn(verticalService, 'listBranchMenus').mockResolvedValue({ menus: [] });
    vi.spyOn(verticalService, 'getBranchKots').mockResolvedValue({ kots: [] });
    renderWithQuery(<FoodMenuPage />);
    expect(screen.getByText(/Food & Beverage Menus & KOT Queue/i)).toBeInTheDocument();
  });

  it('renders Services Catalog & Appointments page and sends newStatus on confirm', async () => {
    vi.spyOn(verticalService, 'listServiceOfferings').mockResolvedValue({ items: [] });
    vi.spyOn(verticalService, 'listServiceBookings').mockResolvedValue({
      bookings: [{ id: 'bk-1', bookingNumber: 'SRV-1', bookingStatus: 'REQUESTED' }],
    });
    const statusSpy = vi.spyOn(verticalService, 'updateServiceBookingStatus').mockResolvedValue({ id: 'bk-1' });
    renderWithQuery(<ServicesPage />);
    expect(screen.getByText(/Service Catalog & Appointments/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('SRV-1')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Confirm/i }));
    await waitFor(() => expect(statusSpy).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'bk-1', 'CONFIRMED'));
  });

  it('renders Rentals Catalog & Serialized Assets page and transitions RESERVED -> HANDED_OVER', async () => {
    vi.spyOn(verticalService, 'listRentalOfferings').mockResolvedValue({ items: [] });
    vi.spyOn(verticalService, 'listRentalBookings').mockResolvedValue({
      bookings: [{ id: 'rb-1', bookingNumber: 'RNT-1', bookingStatus: 'RESERVED' }],
    });
    const rentSpy = vi.spyOn(verticalService, 'updateRentalBookingStatus').mockResolvedValue({ id: 'rb-1' });
    renderWithQuery(<RentalsPage />);
    expect(screen.getByText(/Rental Catalog & Serialized Assets/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('RNT-1')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Handover \/ Dispatch/i }));
    await waitFor(() => expect(rentSpy).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'rb-1', 'HANDED_OVER'));
  });
});
