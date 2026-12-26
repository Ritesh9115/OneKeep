import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GroupCartPage, readInviteCode } from '../features/group-cart/GroupCartPage';
import { groupCartService } from '../services/api/groupCartService';
import { userService } from '../services/api/userService';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user-11112222' } }) }));
vi.mock('../context/CartContext', () => ({ useCart: () => ({ cart: { items: [] } }) }));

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
        ownerUserId: 'user-11112222',
        members: [{ userId: 'user-11112222', displayName: 'Asha', status: 'ACTIVE' }],
        items: [
          {
            id: 'it-1',
            listingVariantId: 'var-11112222',
            title: 'Party snacks',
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
    vi.spyOn(userService, 'listAddresses').mockResolvedValue([
      { id: 'addr-1', addressLabel: 'Home', addressLine1: '12 Model Town', city: 'Jalandhar', isDefaultDelivery: true },
    ]);
    const checkoutSpy = vi.spyOn(groupCartService, 'initiateCheckout').mockResolvedValue({ attempt: { id: 'att-1' } });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <GroupCartPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText('Shop with friends')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Party snacks')).toBeInTheDocument());
    expect(screen.getByText(/Let us split snacks equally!/i)).toBeInTheDocument();

    expect(screen.queryByText(/var-1111|user-1111/)).not.toBeInTheDocument();
    await screen.findByText(/12 Model Town/);
    fireEvent.click(screen.getByRole('button', { name: 'Split the bill and pay' }));
    await waitFor(() => expect(checkoutSpy).toHaveBeenCalledTimes(1));
    expect(checkoutSpy.mock.calls[0][1].shippingAddressId).toBe('addr-1');
  });

  it('accepts a full invite link or only its code', () => {
    expect(readInviteCode('https://shop.wynkie.in/group-carts?invite=abc-123_X')).toBe('abc-123_X');
    expect(readInviteCode('  abc-123_X ')).toBe('abc-123_X');
  });
});
