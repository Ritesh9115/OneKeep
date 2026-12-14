import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrdersPage } from '../pages/OrdersPage';
import { orderService } from '../services/api/orderService';

vi.mock('../context/VendorContext', () => ({
  useVendor: () => ({ activeVendorId: 'vnd-1', activeBranchId: 'br-1' }),
}));

vi.mock('../services/api/orderService', () => ({
  orderService: {
    listVendorOrders: vi.fn(),
    listVendorReturns: vi.fn(),
    dispatchDeliveryTask: vi.fn(),
  },
}));

describe('Vendor Delivery Dispatch Integration (Phase 4A)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    orderService.listVendorOrders.mockResolvedValue({
      suborders: [
        {
          id: 'vo-1',
          vendorOrderNumber: 'VO-4A-101',
          fulfillmentStatus: 'READY_FOR_PICKUP',
          fulfillmentType: 'WYNKIE_FLEET',
          totalAmount: 450,
          deliveryTasks: [],
        },
      ],
      total: 1,
    });
    orderService.dispatchDeliveryTask.mockResolvedValue({
      deliveryTask: { taskNumber: 'TSK-4A-1' },
    });
  });

  it('triggers WYNKIE delivery dispatch for READY_FOR_PICKUP orders', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <OrdersPage />
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Request WYNKIE Delivery/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Request WYNKIE Delivery/i }));

    await waitFor(() => {
      expect(orderService.dispatchDeliveryTask).toHaveBeenCalledWith('vnd-1', {
        vendorOrderId: 'vo-1',
        deliveryType: 'STANDARD',
      });
    });
  });
});
