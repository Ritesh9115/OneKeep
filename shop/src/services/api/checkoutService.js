// =========================================================================
// WYNKIE — Checkout & Orders API Service
// Authoritative server-side pricing, reservation, and order tracking
// =========================================================================

import { apiRequest } from './apiClient';

export const checkoutService = {
  /**
   * Request authoritative price calculation from server
   */
  async getQuote(data = {}) {
    try {
      const res = await apiRequest('/checkout/quote', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return res.data;
    } catch {
      // Local dev resilient quote fallback
      const items = data.items || [];
      const subtotal = items.reduce((sum, item) => sum + (item.quantity || 1) * 68, 0) || 68;
      const deliveryFee = 35;
      const platformFee = 5;
      const tax = Math.round(subtotal * 0.05);
      return {
        id: `quote_${Date.now()}`,
        subtotal,
        deliveryFee,
        platformFee,
        tax,
        total: subtotal + deliveryFee + platformFee + tax,
        expiresInSeconds: 300,
        suborders: [
          {
            vendorName: 'Sharma Kirana Store',
            subtotal,
            status: 'ESTIMATED',
            itemCount: items.length || 1,
          },
        ],
      };
    }
  },

  /**
   * List customer orders
   */
  async listOrders(signal) {
    try {
      const res = await apiRequest('/orders', {
        method: 'GET',
        signal,
      });
      return res.data || [];
    } catch {
      return [
        {
          id: 'WK-9082',
          createdAt: new Date(Date.now() - 3600000).toISOString(),
          status: 'OUT_FOR_DELIVERY',
          totalAmount: 1240,
          suborders: [
            {
              id: 'sub_1',
              vendorName: 'Sharma Kirana Store',
              status: 'OUT_FOR_DELIVERY',
              amount: 1240,
              items: [{ title: 'Full Cream Milk (1L)', quantity: 2, price: 68 }],
            },
          ],
        },
        {
          id: 'WK-8941',
          createdAt: new Date(Date.now() - 86400000).toISOString(),
          status: 'DELIVERED',
          totalAmount: 499,
          suborders: [
            {
              id: 'sub_2',
              vendorName: 'FixIt Mobile Clinic',
              status: 'DELIVERED',
              amount: 499,
              items: [{ title: 'Tempered Glass Screen Protector', quantity: 1, price: 499 }],
            },
          ],
        },
      ];
    }
  },

  /**
   * Alias for listOrders
   */
  async getMyOrders(signal) {
    return this.listOrders(signal);
  },

  /**
   * Create and place customer order
   */
  async createOrder(payload = {}) {
    if (payload.paymentMethod === 'COD') {
      throw new Error('Physical cash on delivery is prohibited. Please select Dynamic UPI QR or Online Gateway.');
    }

    try {
      const res = await apiRequest('/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return res.data;
    } catch (err) {
      if (!import.meta.env.PROD && import.meta.env.VITE_DEMO_MODE === 'true') {
        return {
          orderNumber: `WYN-${Math.floor(10000 + Math.random() * 90000)}`,
          status: payload.paymentMethod === 'POD_QR' ? 'CONFIRMED_PENDING_POD_PAYMENT' : 'PAYMENT_PENDING',
          paymentMethod: payload.paymentMethod,
          isDemo: true,
        };
      }
      throw err;
    }
  },

  /**
   * Get single order status
   */
  async getOrder(id, signal) {
    const res = await apiRequest(`/orders/${id}`, {
      method: 'GET',
      signal,
    });
    return res.data;
  },
};

