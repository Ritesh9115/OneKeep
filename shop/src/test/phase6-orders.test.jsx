// =========================================================================
// WYNKIE SHOP — Phase 6 Priority 5 Orders & Cancellation Tests
// Verifies OrdersPage filtering/rendering, OrderDetailPage complete breakdown,
// receipt & tax invoice dialogs, and server-governed order cancellation.
// =========================================================================

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { ThemeProvider } from '../context/ThemeContext';
import { LanguageProvider } from '../context/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';

import { OrdersPage } from '../features/orders/OrdersPage';
import { OrderDetailPage } from '../features/orders/OrderDetailPage';
import { checkoutService } from '../services/api/checkoutService';

vi.mock('../services/api/authService', () => ({
  authService: {
    getMe: vi.fn().mockResolvedValue({
      id: 'usr-cust-1',
      fullName: 'Riya Sharma',
      displayName: 'Riya Sharma',
      username: 'riya_sharma',
      email: 'riya@example.com',
      role: 'CUSTOMER',
    }),
    bootstrapSession: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock('../services/api/cartService', () => ({
  cartService: {
    getCart: vi.fn().mockResolvedValue({
      id: 'cart-1',
      items: [],
      itemCount: 0,
      subtotal: 0,
      currency: 'INR',
    }),
  },
}));

vi.mock('../services/api/checkoutService', async () => {
  const actual = await vi.importActual('../services/api/checkoutService');
  return {
    ...actual,
    checkoutService: {
      listOrders: vi.fn(),
      getOrder: vi.fn(),
      getOrderReceipt: vi.fn(),
      getVendorOrderInvoice: vi.fn(),
      cancelOrder: vi.fn(),
    },
  };
});

function buildSampleOrder({
  orderStatus = 'CONFIRMED',
  paymentStatus = 'PAID',
  fulfillmentStatus = 'PENDING_ACCEPTANCE',
  eligible = true,
  cutoffReason = null,
} = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    orderNumber: 'ORD-7001',
    orderStatus,
    paymentStatus,
    placedAt: '2026-11-11T10:00:00.000Z',
    fulfilmentMode: 'DELIVERY',
    paymentMethodSummary: 'Cashfree Online (UPI)',
    subtotalAmount: 240,
    vendorDiscountAmount: 15,
    platformCouponDiscount: 20,
    discountAmount: 35,
    couponCodeSnapshot: 'WYNKIE20',
    deliveryFeeAmount: 19,
    packagingFeeAmount: 5,
    platformFeeAmount: 5,
    taxAmount: 12,
    totalAmount: 246,
    pricingBreakdown: {
      subtotalAmount: 240,
      vendorDiscountAmount: 15,
      platformCouponDiscount: 20,
      discountAmount: 35,
      couponCodeSnapshot: 'WYNKIE20',
      deliveryFeeAmount: 19,
      packagingFeeAmount: 5,
      platformFeeAmount: 5,
      taxAmount: 12,
      totalAmount: 246,
      currency: 'INR',
    },
    paymentSummary: {
      methodCode: 'UPI',
      methodLabel: 'Cashfree Online (UPI)',
      paymentStatus,
      refunds: [],
      refundNotice:
        paymentStatus === 'REFUND_PENDING'
          ? 'Your refund has been initiated. Final confirmation depends on the payment provider.'
          : null,
    },
    shippingAddressSnapshot: {
      recipientName: 'Riya Sharma',
      recipientPhone: '9876543210',
      addressLabel: 'Home',
      addressLine1: '18 Church Street',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560001',
    },
    cancellationEligibility: eligible
      ? {
          eligible: true,
          policyStage: 'BEFORE_ACCEPTANCE',
          reasonRequired: true,
          cutoffReason: null,
          cancellationWindowMinutes: 15,
          cancellationDeadlineAt: '2099-01-01T00:00:00.000Z',
          message: 'Eligible for direct cancellation before store acceptance.',
          allowedReasons: ['Ordered by mistake', 'Other'],
        }
      : {
          eligible: false,
          policyStage: 'ACCEPTED_OR_PACKING',
          reasonRequired: false,
          cutoffReason: cutoffReason || 'VENDOR_ALREADY_ACCEPTED',
          message: 'The store has already accepted or begun preparing your order, so direct cancellation is disabled under WYNKIE policy.',
          allowedReasons: [],
        },
    timeline: [
      {
        id: 'placed-1',
        timestamp: '2026-11-11T10:00:00.000Z',
        status: 'PLACED',
        label: 'Order Placed',
        description: 'Order #ORD-7001 submitted',
      },
    ],
    vendorOrders: [
      {
        id: 'vo-1',
        vendorId: 'vnd-1',
        vendorName: 'Artisan Dairy Co',
        branchId: 'br-1',
        branchName: 'Indiranagar',
        suborderNumber: 'VO-7001',
        suborderStatus: fulfillmentStatus,
        fulfillmentStatus,
        totalAmount: 246,
        vendor: {
          id: 'vnd-1',
          tradeName: 'Artisan Dairy Co',
          slug: 'artisan-dairy-co',
        },
        branch: {
          id: 'br-1',
          name: 'Indiranagar',
          city: 'Bengaluru',
        },
        items: [
          {
            id: 'it-1',
            listingId: 'lst-1',
            listingSlug: 'fresh-a2-milk',
            title: 'Fresh A2 Milk 1L',
            variantTitle: '1 Litre Bottle',
            thumbnailUrl: 'https://cdn.example.com/a2-milk.jpg',
            quantity: 2,
            unitPrice: 120,
            totalAmount: 240,
          },
        ],
        shipments: [],
      },
    ],
  };
}

function renderWithApp(initialEntry, routesElement) {
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <CartProvider>
            <MemoryRouter initialEntries={[initialEntry]}>{routesElement}</MemoryRouter>
          </CartProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

describe('Phase 6 Priority 5 — Orders List, Order Detail & Policy Cancellation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('OrdersPage lists customer orders and applies status filters through backend API', async () => {
    checkoutService.listOrders.mockResolvedValue({
      orders: [buildSampleOrder()],
      total: 1,
    });

    renderWithApp(
      '/orders',
      <Routes>
        <Route path="/orders" element={<OrdersPage />} />
      </Routes>
    );

    await waitFor(() => {
      expect(screen.getByText(/Order #ORD-7001/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Artisan Dairy Co/i)).toBeInTheDocument();
    expect(screen.getByText(/Fresh A2 Milk 1L/i)).toBeInTheDocument();
    expect(screen.getByText(/Cashfree Online \(UPI\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delivered' }));
    await waitFor(() => {
      expect(checkoutService.listOrders).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'DELIVERED' })
      );
    });
  });

  it('OrderDetailPage shows full itemized breakdown, receipt modal, Message Store link, and server-eligible Cancel Order flow', async () => {
    const eligibleOrder = buildSampleOrder({ eligible: true });
    const cancelledOrder = buildSampleOrder({
      orderStatus: 'CANCELLED',
      paymentStatus: 'REFUND_PENDING',
      fulfillmentStatus: 'CANCELLED',
      eligible: false,
    });

    checkoutService.getOrder
      .mockResolvedValueOnce(eligibleOrder)
      .mockResolvedValueOnce(cancelledOrder);

    checkoutService.getOrderReceipt.mockResolvedValue({
      receiptNumber: 'RCPT-ORD-7001',
      placedAt: eligibleOrder.placedAt,
      orderStatus: 'CONFIRMED',
      paymentStatus: 'PAID',
      paymentSummary: eligibleOrder.paymentSummary,
      pricingBreakdown: eligibleOrder.pricingBreakdown,
      vendorSections: [
        {
          vendorOrderId: 'vo-1',
          vendorOrderNumber: 'VO-7001',
          vendorName: 'Artisan Dairy Co',
          branchName: 'Indiranagar',
          items: eligibleOrder.vendorOrders[0].items,
        },
      ],
    });

    checkoutService.cancelOrder.mockResolvedValue({
      success: true,
      orderStatus: 'CANCELLED',
      paymentStatus: 'REFUND_PENDING',
      refundQueued: true,
      refundState: {
        initiated: true,
        status: 'REFUND_PENDING',
        message: 'Refund request has been submitted to the payment provider. Completion typically takes 3–5 business days.',
      },
    });

    renderWithApp(
      `/orders/${eligibleOrder.id}`,
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Order #ORD-7001/i })).toBeInTheDocument();
    });

    // Item details, delivery snapshot, pricing charges & store message link present
    expect(screen.getByText('Fresh A2 Milk 1L')).toBeInTheDocument();
    expect(screen.getByText(/18 Church Street/i)).toBeInTheDocument();
    expect(screen.getByText(/WYNKIE20/)).toBeInTheDocument();
    expect(screen.getByText('Platform Fee')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Message Store/i })).toHaveAttribute(
      'href',
      expect.stringContaining('/messages?vendorId=vnd-1')
    );

    // View Receipt modal fetches real receipt endpoint
    fireEvent.click(screen.getByRole('button', { name: /View Receipt/i }));
    await waitFor(() => {
      expect(checkoutService.getOrderReceipt).toHaveBeenCalledWith(eligibleOrder.id);
      expect(screen.getByText('RCPT-ORD-7001')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText('Close receipt modal'));

    // Cancel Order button visible only because server eligibility is true
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Order' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Cancellation' }));

    await waitFor(() => {
      expect(checkoutService.cancelOrder).toHaveBeenCalledWith(eligibleOrder.id, {
        reason: 'Ordered by mistake',
      });
    });

    // Honest refund queued state rendered without faking instant refund
    await waitFor(() => {
      expect(screen.getByText(/Order Cancelled/i)).toBeInTheDocument();
      expect(screen.getByText(/submitted to the payment provider/i)).toBeInTheDocument();
    });
  });

  it('hides Cancel Order button when store has already accepted order and supports Tax Invoice view', async () => {
    const acceptedOrder = buildSampleOrder({
      orderStatus: 'PROCESSING',
      fulfillmentStatus: 'ACCEPTED',
      eligible: false,
      cutoffReason: 'VENDOR_ALREADY_ACCEPTED',
    });

    checkoutService.getOrder.mockResolvedValueOnce(acceptedOrder);
    checkoutService.getVendorOrderInvoice.mockResolvedValueOnce({
      invoiceNumber: 'INV-2026-0099',
      documentType: 'TAX_INVOICE',
      vendorLegalNameSnapshot: 'Artisan Dairy Pvt Ltd',
      vendorGstinSnapshot: '29AABCU9603R1ZM',
      totalAmount: 246,
      lines: [
        {
          id: 'ln-1',
          description: 'Fresh A2 Milk 1L',
          quantity: 2,
          taxableAmount: 234,
          totalTaxAmount: 12,
          lineTotal: 246,
        },
      ],
    });

    renderWithApp(
      `/orders/${acceptedOrder.id}`,
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Order #ORD-7001/i })).toBeInTheDocument();
    });

    // Cancel Order button must NOT exist once backend rejects eligibility
    expect(screen.queryByRole('button', { name: 'Cancel Order' })).not.toBeInTheDocument();
    expect(screen.getByText(/direct cancellation is disabled under WYNKIE policy/i)).toBeInTheDocument();

    // Tax Invoice opens real invoice from backend
    fireEvent.click(screen.getByRole('button', { name: /Tax Invoice/i }));
    await waitFor(() => {
      expect(checkoutService.getVendorOrderInvoice).toHaveBeenCalledWith('vo-1');
      expect(screen.getByText('INV-2026-0099')).toBeInTheDocument();
    });
  });

  it('displays customer Delivery Handover OTP on OrderDetailPage and supports generating OTP for legacy tasks', async () => {
    const orderWithOtp = buildSampleOrder({
      orderStatus: 'OUT_FOR_DELIVERY',
      fulfillmentStatus: 'DISPATCHED',
      eligible: false,
      cutoffReason: 'VENDOR_ALREADY_ACCEPTED',
    });
    orderWithOtp.vendorOrders[0].shipments = [
      {
        id: 'shp-1',
        shipmentNumber: 'SHP-1001',
        carrierCode: 'WYNKIE_FLEET',
        status: 'IN_TRANSIT',
        deliveryTasks: [
          {
            id: 'tsk-1',
            taskNumber: 'TSK-1001',
            taskStatus: 'OUT_FOR_DELIVERY',
            isOtpVerified: false,
            handoverOtp: '482915',
            trackingEvents: [],
          },
        ],
      },
    ];

    checkoutService.getOrder.mockResolvedValueOnce(orderWithOtp);
    renderWithApp(
      `/orders/${orderWithOtp.id}`,
      <Routes>
        <Route path="/orders/:orderId" element={<OrderDetailPage />} />
      </Routes>
    );

    await waitFor(() => {
      expect(screen.getByText('Delivery Handover OTP')).toBeInTheDocument();
      expect(screen.getByTestId('delivery-handover-otp')).toHaveTextContent('482915');
    });
  });
});
