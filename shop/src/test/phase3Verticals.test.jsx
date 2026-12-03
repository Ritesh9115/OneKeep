import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VerticalMarketplacePage } from '../features/verticals/VerticalMarketplacePage';
import { verticalService } from '../services/api/verticalService';

const addItemMock = vi.fn().mockResolvedValue({});
vi.mock('../context/CartContext', () => ({
  useCart: () => ({ addItem: addItemMock }),
}));

describe('WYNKIE Shop — Phase 3 Multi-Vertical Customer Experience', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    addItemMock.mockClear();
  });

  it('lists service offerings and submits a service booking without client agreedPrice', async () => {
    vi.spyOn(verticalService, 'listServiceOfferings').mockResolvedValue({
      items: [
        {
          id: 'srv-1',
          durationMinutes: 60,
          pricingModel: 'FIXED',
          listing: { title: 'AC Deep Cleaning' },
          availabilitySlots: [{ branchId: 'br-1' }],
        },
      ],
    });
    const bookSpy = vi.spyOn(verticalService, 'createServiceBooking').mockResolvedValue({ id: 'bk-1' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <VerticalMarketplacePage />
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText('AC Deep Cleaning')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Book Slot/i }));
    await waitFor(() => expect(bookSpy).toHaveBeenCalled());
    expect(bookSpy.mock.calls[0][0].agreedPrice).toBeUndefined();
  });

  it('submits rental booking with rentalStartTime and rentalEndTime fields', async () => {
    vi.spyOn(verticalService, 'listServiceOfferings').mockResolvedValue({ items: [] });
    vi.spyOn(verticalService, 'listRentalOfferings').mockResolvedValue({
      items: [
        {
          id: 'rnt-1',
          billingCycle: 'DAILY',
          ratePerCycle: '500.00',
          listing: { title: 'DSLR Camera' },
          assets: [{ id: 'ast-1', branchId: 'br-1', status: 'AVAILABLE' }],
        },
      ],
    });
    const rentSpy = vi.spyOn(verticalService, 'createRentalBooking').mockResolvedValue({ id: 'rb-1' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <VerticalMarketplacePage />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Rentals/i }));
    await waitFor(() => expect(screen.getByText('DSLR Camera')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Reserve Rental/i }));
    await waitFor(() => expect(rentSpy).toHaveBeenCalled());
    expect(rentSpy.mock.calls[0][0]).toHaveProperty('rentalStartTime');
    expect(rentSpy.mock.calls[0][0]).toHaveProperty('rentalEndTime');
  });

  it('adds food menu item with selected modifier options to CartContext', async () => {
    vi.spyOn(verticalService, 'listServiceOfferings').mockResolvedValue({ items: [] });
    vi.spyOn(verticalService, 'getBranchMenus').mockResolvedValue({
      menus: [
        {
          id: 'm-1',
          menuName: 'Lunch',
          mealType: 'LUNCH',
          items: [
            {
              id: 'mi-1',
              dietaryType: 'VEG',
              preparationTimeMinutes: 15,
              isAvailable: true,
              listing: {
                title: 'Margherita Pizza',
                variants: [{ id: 'var-pizza-1', variantTitle: 'Medium', sellingPrice: '250.00' }],
              },
              modifierGroups: [
                {
                  id: 'grp-1',
                  groupName: 'Toppings',
                  isRequired: false,
                  options: [{ id: 'opt-cheese', optionName: 'Extra Cheese', priceAdjustment: '40.00', isAvailable: true }],
                },
              ],
            },
          ],
        },
      ],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <VerticalMarketplacePage />
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: /Food & Menus/i }));
    fireEvent.change(screen.getByPlaceholderText(/Enter Restaurant Branch UUID/i), { target: { value: 'br-1' } });
    await waitFor(() => expect(screen.getByText(/Margherita Pizza/i)).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText(/Extra Cheese/i));
    fireEvent.click(screen.getByRole('button', { name: /Add to Cart/i }));
    await waitFor(() => expect(addItemMock).toHaveBeenCalledWith('var-pizza-1', 1, 'br-1', { modifierOptionIds: ['opt-cheese'] }));
  });
});
