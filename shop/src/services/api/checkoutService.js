// =========================================================================
// WYNKIE — Checkout, Payment & Orders API Service
// Strict end-to-end backend wiring:
//   POST /checkout/quote
//   POST /checkout
//   POST /payments/initiate
//   POST /payments/verify
//   GET  /payments/order/:orderId
//   GET  /orders
//   GET  /orders/:orderId
// Zero local mock order responses or fake fallbacks.
// =========================================================================

import { apiRequest } from './apiClient';

export function normalizeOrder(order) {
  if (!order) return null;
  const vendorOrders = Array.isArray(order.vendorOrders)
    ? order.vendorOrders
    : Array.isArray(order.suborders)
    ? order.suborders
    : [];

  const subtotalAmount = Number(order.subtotalAmount ?? 0);
  const vendorDiscountAmount = Number(order.vendorDiscountAmount ?? 0);
  const platformCouponDiscount = Number(order.platformCouponDiscount ?? 0);
  const discountAmount = Number(order.discountAmount ?? 0);
  const deliveryFeeAmount = Number(order.deliveryFeeAmount ?? 0);
  const packagingFeeAmount = Number(order.packagingFeeAmount ?? 0);
  const platformFeeAmount = Number(order.platformFeeAmount ?? 0);
  const taxAmount = Number(order.taxAmount ?? 0);
  const totalAmount = Number(order.totalAmount ?? 0);

  const rawBreakdown = order.pricingBreakdown || {};
  const pricingBreakdown = {
    subtotalAmount: Number(rawBreakdown.subtotalAmount ?? subtotalAmount),
    vendorDiscountAmount: Number(rawBreakdown.vendorDiscountAmount ?? vendorDiscountAmount),
    platformCouponDiscount: Number(rawBreakdown.platformCouponDiscount ?? platformCouponDiscount),
    discountAmount: Number(rawBreakdown.discountAmount ?? discountAmount),
    couponCodeSnapshot: rawBreakdown.couponCodeSnapshot ?? order.couponCodeSnapshot ?? null,
    deliveryFeeAmount: Number(rawBreakdown.deliveryFeeAmount ?? deliveryFeeAmount),
    packagingFeeAmount: Number(rawBreakdown.packagingFeeAmount ?? packagingFeeAmount),
    platformFeeAmount: Number(rawBreakdown.platformFeeAmount ?? platformFeeAmount),
    taxAmount: Number(rawBreakdown.taxAmount ?? taxAmount),
    totalAmount: Number(rawBreakdown.totalAmount ?? totalAmount),
    currency: rawBreakdown.currency || order.currency || 'INR',
  };

  const rawPaymentSummary = order.paymentSummary || null;
  const paymentSummary = rawPaymentSummary
    ? {
        ...rawPaymentSummary,
        refunds: Array.isArray(rawPaymentSummary.refunds)
          ? rawPaymentSummary.refunds.map((r) => ({ ...r, amount: Number(r.amount ?? 0) }))
          : [],
      }
    : {
        methodCode: order.paymentMethodCode || null,
        methodLabel: order.paymentMethodSummary || (order.paymentStatus === 'COLLECTION_DUE' ? 'Pay on Delivery — Dynamic UPI QR' : 'Online Payment'),
        gatewayProvider: null,
        paymentStatus: order.paymentStatus || 'PENDING',
        paidAt: null,
        authorizedAt: null,
        refunds: [],
        refundNotice: null,
      };

  return {
    ...order,
    totalAmount,
    subtotalAmount,
    deliveryFeeAmount,
    packagingFeeAmount,
    platformFeeAmount,
    taxAmount,
    vendorDiscountAmount,
    platformCouponDiscount,
    discountAmount,
    pricingBreakdown,
    paymentSummary,
    paymentMethodSummary: order.paymentMethodSummary || paymentSummary.methodLabel,
    fulfilmentMode:
      order.fulfilmentMode ||
      (order.shippingAddressSnapshot?.addressLine1 ? 'DELIVERY' : 'PICKUP_OR_DELIVERY'),
    timeline: Array.isArray(order.timeline) ? order.timeline : [],
    cancellationEligibility: order.cancellationEligibility || null,
    vendorOrders: vendorOrders.map((vo) => ({
      ...vo,
      subtotalAmount: Number(vo.subtotalAmount ?? 0),
      deliveryFeeAmount: Number(vo.deliveryFeeAmount ?? 0),
      packagingFeeAmount: Number(vo.packagingFeeAmount ?? 0),
      taxAmount: Number(vo.taxAmount ?? 0),
      discountAmount: Number(vo.discountAmount ?? 0),
      totalAmount: Number(vo.totalAmount ?? 0),
      vendorName: vo.vendor?.tradeName || vo.vendorName || 'Local Merchant',
      vendorSlug: vo.vendor?.slug || null,
      vendorLogoUrl: vo.vendor?.logoUrl || vo.vendorLogoUrl || null,
      branchName: vo.branch?.name || vo.branch?.branchName || vo.branchName || '',
      suborderNumber: vo.vendorOrderNumber || vo.suborderNumber || vo.id,
      suborderStatus: vo.fulfillmentStatus || vo.suborderStatus || vo.status || 'PENDING_ACCEPTANCE',
      shipments: Array.isArray(vo.shipments) ? vo.shipments : [],
      refunds: Array.isArray(vo.refunds)
        ? vo.refunds.map((r) => ({ ...r, amount: Number(r.amount ?? 0) }))
        : [],
      invoices: Array.isArray(vo.invoices) ? vo.invoices : [],
      creditNotes: Array.isArray(vo.creditNotes) ? vo.creditNotes : [],
      items: Array.isArray(vo.items)
        ? vo.items.map((it) => ({
            ...it,
            listingId: it.listingId || it.listingVariant?.listing?.id || null,
            listingSlug: it.listingSlug || it.listingVariant?.listing?.slug || null,
            listingType: it.listingType || it.listingVariant?.listing?.listingType || null,
            variantTitle: it.variantTitle || it.listingVariant?.variantTitle || null,
            thumbnailUrl: it.thumbnailUrl || null,
            title: it.itemTitleSnapshot || it.title || it.listingVariant?.variantTitle || 'Item',
            unitPrice: Number(it.unitPrice ?? it.price ?? 0),
            taxAmount: Number(it.taxAmount ?? 0),
            discountAmount: Number(it.discountAmount ?? 0),
            totalAmount: Number(it.totalAmount ?? 0),
            quantity: Number(it.quantity ?? 1),
          }))
        : [],
    })),
  };
}

export const checkoutService = {
  /**
   * Request authoritative price & fee calculation from server
   */
  async getQuote(data = {}, signal) {
    const res = await apiRequest('/checkout/quote', {
      method: 'POST',
      body: JSON.stringify(data),
      signal,
    });
    return res.data;
  },

  /**
   * Create checkout session with 5-minute atomic inventory reservation
   */
  async createCheckout(payload = {}) {
    const res = await apiRequest('/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.data;
  },

  /**
   * Retrieve an active checkout session by token
   */
  async getSession(sessionToken, signal) {
    const res = await apiRequest(`/checkout/${encodeURIComponent(sessionToken)}`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },

  /**
   * Initiate payment intent (DIGITAL_POD or CASHFREE) and materialize CustomerOrder + VendorOrders
   */
  async initiatePayment({
    checkoutSessionId = null,
    customerOrderId = null,
    paymentMethodType = 'UPI',
    gatewayProvider = 'CASHFREE',
    idempotencyKey = null,
  }) {
    if (paymentMethodType === 'COD') {
      throw new Error(
        'Physical cash on delivery is strictly prohibited. Select Dynamic UPI QR on Delivery or Cashfree Online.'
      );
    }

    const res = await apiRequest('/payments/initiate', {
      method: 'POST',
      body: JSON.stringify({
        ...(checkoutSessionId ? { checkoutSessionId } : {}),
        ...(customerOrderId ? { customerOrderId } : {}),
        paymentMethodType,
        gatewayProvider,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }),
    });
    return res.data;
  },

  /**
   * Verify Cashfree prepaid payment strictly via backend gateway query
   */
  async verifyPayment({ paymentIntentId = null, customerOrderId = null, orderId = null, cfOrderId = null }) {
    const res = await apiRequest('/payments/verify', {
      method: 'POST',
      body: JSON.stringify({
        ...(paymentIntentId ? { paymentIntentId } : {}),
        ...(customerOrderId ? { customerOrderId } : {}),
        ...(orderId ? { orderId } : {}),
        ...(cfOrderId ? { cfOrderId } : {}),
      }),
    });
    return res.data;
  },

  /**
   * Get payment status for a customer order
   */
  async getPaymentStatus(orderId, signal) {
    const res = await apiRequest(`/payments/order/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },

  /**
   * List customer orders for authenticated user
   */
  async listOrders(optionsOrSignal) {
    const isSignal = optionsOrSignal && typeof optionsOrSignal.aborted === 'boolean';
    const signal = isSignal ? optionsOrSignal : optionsOrSignal?.signal;
    const params = !isSignal && optionsOrSignal ? optionsOrSignal : undefined;

    const res = await apiRequest('/orders', {
      method: 'GET',
      ...(params ? { params: { status: params.status, limit: params.limit, offset: params.offset } } : {}),
      signal,
    });

    const data = res.data;
    const rawList = Array.isArray(data) ? data : Array.isArray(data?.orders) ? data.orders : [];
    return {
      orders: rawList.map(normalizeOrder),
      total: Number(data?.total ?? rawList.length),
      limit: Number(data?.limit ?? 20),
      offset: Number(data?.offset ?? 0),
    };
  },

  /**
   * Alias returning array or paginated payload
   */
  async getMyOrders(optionsOrSignal) {
    return this.listOrders(optionsOrSignal);
  },

  /**
   * Get single customer order detail
   */
  async getOrder(orderId, signal) {
    const res = await apiRequest(`/orders/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      signal,
    });
    return normalizeOrder(res.data);
  },

  /**
   * Get authoritative itemized receipt for a customer order
   */
  async getOrderReceipt(orderId, signal) {
    const res = await apiRequest(`/orders/${encodeURIComponent(orderId)}/receipt`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },

  /**
   * Get statutory GST tax invoice for a vendor suborder (when store has accepted/dispatched)
   */
  async getVendorOrderInvoice(vendorOrderId, signal) {
    const res = await apiRequest(`/orders/suborders/${encodeURIComponent(vendorOrderId)}/invoice`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },

  /**
   * Cancel customer order via authoritative server policy & stock restoration
   */
  async cancelOrder(orderId, { reason }) {
    const res = await apiRequest(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return res.data;
  },

  /**
   * Generate or refresh the 6-digit delivery handover OTP for an active customer order task
   */
  async regenerateHandoverOtp(orderId, taskId) {
    const res = await apiRequest(
      `/orders/${encodeURIComponent(orderId)}/delivery-tasks/${encodeURIComponent(taskId)}/handover-otp`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
    return res?.data || res;
  },

  /**
   * Privacy-safe live shipment tracking (coarse neighborhood GPS + milestone timeline + ETA)
   */
  async getPublicTracking(trackingNumber, signal) {
    const res = await apiRequest(`/delivery/tracking/${encodeURIComponent(trackingNumber)}`, {
      method: 'GET',
      signal,
    });
    return res?.data || res;
  },
};
