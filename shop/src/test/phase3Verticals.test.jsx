import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { VerticalMarketplacePage } from '../features/verticals/VerticalMarketplacePage';
import { buildStartTimes } from '../features/verticals/components/ServicesTab';
import { rentalEstimate } from '../features/verticals/components/RentalsTab';
import { priceDish } from '../features/verticals/components/FoodTab';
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
    const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
    vi.spyOn(verticalService, 'getServiceAvailability').mockResolvedValue({
      date: tomorrow,
      durationMinutes: 60,
      bufferMinutes: 0,
      slots: [{ id: 'slot-1', startTime: '1970-01-01T09:00:00.000Z', endTime: '1970-01-01T11:00:00.000Z', isBookable: true }],
    });
    const bookSpy = vi.spyOn(verticalService, 'createServiceBooking').mockResolvedValue({ id: 'bk-1' });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <VerticalMarketplacePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText('AC Deep Cleaning')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Choose a time' }));
    fireEvent.click(await screen.findByRole('button', { name: /9:00/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send booking request' }));
    await waitFor(() => expect(bookSpy).toHaveBeenCalled());
    expect(bookSpy.mock.calls[0][0].agreedPrice).toBeUndefined();
    expect(bookSpy.mock.calls[0][0]).toMatchObject({
      slotId: 'slot-1',
      branchId: 'br-1',
      // 9 in the morning in India.
      scheduledStartTime: `${tomorrow}T03:30:00.000Z`,
    });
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
        <MemoryRouter>
          <VerticalMarketplacePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('tab', { name: 'On rent' }));
    await waitFor(() => expect(screen.getByText('DSLR Camera')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Choose dates' }));
    fireEvent.click(screen.getByRole('button', { name: 'Book now' }));
    await waitFor(() => expect(rentSpy).toHaveBeenCalled());
    expect(rentSpy.mock.calls[0][0]).toHaveProperty('rentalStartTime');
    expect(rentSpy.mock.calls[0][0]).toHaveProperty('rentalEndTime');
  });

  it('adds food menu item with selected modifier options to CartContext', async () => {
    vi.spyOn(verticalService, 'listServiceOfferings').mockResolvedValue({ items: [] });
    vi.spyOn(verticalService, 'listRestaurants').mockResolvedValue([
      { id: 'br-1', name: 'Main', city: 'Jalandhar', vendor: { tradeName: 'Pizza Corner' } },
    ]);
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
        <MemoryRouter>
          <VerticalMarketplacePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Food' }));
    fireEvent.click(await screen.findByRole('button', { name: /Pizza Corner/ }));
    await waitFor(() => expect(screen.getByText(/Margherita Pizza/i)).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText(/Extra Cheese/i));
    fireEvent.click(screen.getByRole('button', { name: 'Add to cart' }));
    await waitFor(() => expect(addItemMock).toHaveBeenCalledWith('var-pizza-1', 1, 'br-1', { optionIds: ['opt-cheese'] }));
  });

  it('offers only start times that fit, are free, and are still ahead', () => {
    const day = {
      date: '2030-01-07',
      durationMinutes: 60,
      bufferMinutes: 30,
      slots: [
        { id: 'a', startTime: '1970-01-01T09:00:00.000Z', endTime: '1970-01-01T12:00:00.000Z', isBookable: true },
        { id: 'b', startTime: '1970-01-01T15:00:00.000Z', endTime: '1970-01-01T18:00:00.000Z', isBookable: false },
      ],
    };
    const starts = buildStartTimes(day, Date.parse('2030-01-07T00:00:00Z')).map((t) => t.start);
    expect(starts).toEqual(['2030-01-07T03:30:00.000Z', '2030-01-07T05:00:00.000Z']);
    expect(buildStartTimes(day, Date.parse('2030-01-07T04:00:00Z'))).toHaveLength(1);
  });

  it('prices rentals and dishes like the server does', () => {
    const daily = { billingCycle: 'DAILY', ratePerCycle: '500.00' };
    expect(rentalEstimate(daily, '2030-01-01T10:00', '2030-01-02T11:00')).toMatchObject({ count: 2, rent: 1000 });
    expect(rentalEstimate(daily, '2030-01-02T10:00', '2030-01-01T10:00')).toBeNull();

    const dish = {
      listing: { variants: [{ id: 'v1', sellingPrice: '250.00' }] },
      modifierGroups: [{ id: 'g', groupName: 'Crust', isRequired: true, minSelections: 1, options: [{ id: 'thin', priceAdjustment: '30.00' }] }],
    };
    expect(priceDish(dish, '', [])).toMatchObject({ total: 250, missing: 'Crust' });
    expect(priceDish(dish, '', ['thin'])).toMatchObject({ total: 280, missing: null, variantId: 'v1' });
  });
});
