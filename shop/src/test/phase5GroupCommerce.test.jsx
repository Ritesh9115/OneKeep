import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GroupCartPage } from '../features/group-cart/GroupCartPage';
import { groupCartService } from '../services/api/groupCartService';

describe('WYNKIE Shop — Phase 5 Group Cart & Connected Group DM', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Group Carts, displays shared items, connected DM, and triggers split checkout', async () => {
    vi.spyOn(groupCartService, 'listMyGroupCarts').mockResolvedValue({
      groupCarts: [{ id: 'gc-1', title: 'Weekend Brunch', status: 'ACTIVE' }],
    });
    vi.spyOn(groupCartService, 'getGroupCartDetails').mockResolvedValue({
      groupCart: {
        id: 'gc-1',
        title: 'Weekend Brunch',
        status: 'ACTIVE',
        version: 1,
        items: [
          {
            id: 'it-1',
            listingVariantId: 'var-11112222',
            quantity: 2,
            unitPriceSnapshot: '150.00',
            addedByUserId: 'user-11112222',
          },
        ],
        checkoutAttempts: [],
      },
      summary: { subtotalAmount: '300.00' },
    });
    vi.spyOn(groupCartService, 'getMessages').mockResolvedValue({
      messages: [
        { id: 'm-1', senderType: 'CUSTOMER', senderUserId: 'user-11112222', messageText: 'Let us split snacks equally!' },
      ],
    });
    const checkoutSpy = vi.spyOn(groupCartService, 'initiateCheckout').mockResolvedValue({ attempt: { id: 'att-1' } });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <GroupCartPage />
      </QueryClientProvider>
    );

    expect(screen.getByText(/WYNKIE Group Carts & Split Checkout/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Subtotal: ₹300.00/i)).toBeInTheDocument());
    expect(screen.getByText(/Let us split snacks equally!/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Start Split Checkout/i }));
    await waitFor(() => expect(checkoutSpy).toHaveBeenCalledTimes(1));
  });
});
