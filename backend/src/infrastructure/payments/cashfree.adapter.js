// =========================================================================
// WYNKIE — Cashfree Payments Provider Adapter (Part 6.1)
// Official Cashfree PG API v2023-08-01 implementation.
// Supports Standard Prepaid Checkout, Dynamic UPI QR, Easy Split,
// Signature Verification, and Split-Aware Refunds.
// =========================================================================

const crypto = require('crypto');
const PaymentProvider = require('./payment-provider.interface');

class CashfreeAdapter extends PaymentProvider {
  /**
   * @param {Object} [config]
   * @param {string} [config.appId] - Cashfree App ID / Client ID
   * @param {string} [config.secretKey] - Cashfree Secret Key
   * @param {string} [config.env='sandbox'] - 'sandbox' or 'production'
   * @param {string} [config.apiVersion='2023-08-01'] - Cashfree API version
   * @param {boolean} [config.simulationMode] - Force simulation mode (auto-enabled if credentials absent)
   * @param {Function} [config.fetchFn] - Custom fetch function for testing
   */
  constructor(config = {}) {
    super();
    this.appId = config.appId || process.env.CASHFREE_APP_ID || '';
    this.secretKey = config.secretKey || process.env.CASHFREE_SECRET_KEY || '';
    this.env = config.env || process.env.CASHFREE_ENV || 'sandbox';
    this.apiVersion = config.apiVersion || process.env.CASHFREE_API_VERSION || '2023-08-01';
    this.fetchFn = config.fetchFn || (typeof fetch !== 'undefined' ? fetch : null);

    // Auto-detect simulation mode if credentials are dummy or missing
    this.simulationMode =
      config.simulationMode !== undefined
        ? config.simulationMode
        : (!this.appId || !this.secretKey || this.appId.includes('test_placeholder') || this.appId === '');

    this.baseUrl =
      this.env === 'production'
        ? 'https://api.cashfree.com/pg'
        : 'https://sandbox.cashfree.com/pg';

    // In-memory simulation state for sandbox testing
    this._simulatedOrders = new Map();
    this._simulatedVendors = new Map();
    this._simulatedSplits = new Map();
    this._simulatedRefunds = new Map();
    this._simulatedQrs = new Map();
  }

  /**
   * Helper to format internal vendor UUIDs into Cashfree-compliant vendor_id strings
   */
  formatVendorId(vendorId) {
    if (!vendorId) return 'wynkie_v_unknown';
    if (vendorId.startsWith('wynkie_v_')) return vendorId;
    return `wynkie_v_${vendorId.replace(/[^a-zA-Z0-9_]/g, '')}`;
  }

  /**
   * Helper to send authenticated HTTP request to Cashfree PG REST API
   */
  async _request(endpoint, { method = 'GET', body = null, headers = {} } = {}) {
    const url = `${this.baseUrl}${endpoint}`;
    const reqHeaders = {
      'x-client-id': this.appId,
      'x-client-secret': this.secretKey,
      'x-api-version': this.apiVersion,
      'Content-Type': 'application/json',
      ...headers,
    };

    if (!this.fetchFn) {
      throw new Error('Global fetch API is unavailable in runtime environment');
    }

    const response = await this.fetchFn(url, {
      method,
      headers: reqHeaders,
      body: body ? JSON.stringify(body) : undefined,
    });

    const responseText = await response.text();
    let json = null;
    try {
      json = responseText ? JSON.parse(responseText) : {};
    } catch (_) {
      json = { raw: responseText };
    }

    if (!response.ok) {
      const err = new Error(json.message || `Cashfree API error HTTP ${response.status}`);
      err.status = response.status;
      err.code = json.code || json.type || 'CASHFREE_API_ERROR';
      err.details = json;
      throw err;
    }

    return json;
  }

  /**
   * Create standard PG payment order from authoritative checkout data.
   * Converts integer paise into 2-decimal INR representation.
   */
  async createOrder({
    orderId,
    amountPaise,
    currency = 'INR',
    customer,
    returnUrl = null,
    notifyUrl = null,
    notes = 'WYNKIE Order',
    meta = {},
  }) {
    if (!orderId) throw new Error('orderId is required');
    if (amountPaise === undefined || amountPaise === null || amountPaise <= 0) {
      throw new Error('amountPaise must be a positive integer in minor units');
    }

    const orderAmountDecimal = Number((amountPaise / 100).toFixed(2));
    const customerId = customer?.id || customer?.userId || `cust_${Date.now()}`;
    const customerPhone = customer?.phone || '9999999999';
    const customerEmail = customer?.email || 'customer@wynkie.in';
    const customerName = customer?.name || 'Wynkie Customer';

    if (this.simulationMode) {
      const cfOrderId = `cf_${orderId}`;
      const paymentSessionId = `session_${crypto.randomBytes(16).toString('hex')}`;
      const record = {
        cf_order_id: cfOrderId,
        order_id: orderId,
        order_amount: orderAmountDecimal,
        order_currency: currency,
        order_status: 'ACTIVE',
        payment_session_id: paymentSessionId,
        customer_details: {
          customer_id: customerId,
          customer_phone: customerPhone,
          customer_email: customerEmail,
          customer_name: customerName,
        },
        order_meta: {
          return_url: returnUrl,
          notify_url: notifyUrl,
        },
        order_note: notes,
        created_at: new Date().toISOString(),
        payments: [],
      };
      this._simulatedOrders.set(orderId, record);
      return {
        orderId,
        cfOrderId,
        paymentSessionId,
        orderStatus: 'ACTIVE',
        orderAmount: orderAmountDecimal,
        currency,
        simulated: true,
      };
    }

    const payload = {
      order_id: orderId,
      order_amount: orderAmountDecimal,
      order_currency: currency,
      customer_details: {
        customer_id: customerId,
        customer_phone: customerPhone,
        customer_email: customerEmail,
        customer_name: customerName,
      },
      order_meta: {
        return_url: returnUrl || undefined,
        notify_url: notifyUrl || undefined,
        payment_methods: 'cc,dc,upi,nb',
      },
      order_note: notes,
    };

    const data = await this._request('/orders', {
      method: 'POST',
      body: payload,
    });

    return {
      orderId: data.order_id,
      cfOrderId: data.cf_order_id,
      paymentSessionId: data.payment_session_id,
      orderStatus: data.order_status,
      orderAmount: data.order_amount,
      currency: data.order_currency,
      simulated: false,
    };
  }

  /**
   * Fetch current order status from Cashfree
   */
  async getOrderStatus({ orderId }) {
    if (this.simulationMode) {
      const order = this._simulatedOrders.get(orderId);
      if (!order) {
        throw new Error(`Order ${orderId} not found in simulation store`);
      }
      return {
        orderId: order.order_id,
        cfOrderId: order.cf_order_id,
        orderStatus: order.order_status,
        orderAmount: order.order_amount,
        currency: order.order_currency,
        simulated: true,
      };
    }

    const data = await this._request(`/orders/${encodeURIComponent(orderId)}`);
    return {
      orderId: data.order_id,
      cfOrderId: data.cf_order_id,
      orderStatus: data.order_status,
      orderAmount: data.order_amount,
      currency: data.order_currency,
      simulated: false,
    };
  }

  /**
   * Fetch all payment attempts for a given order
   */
  async getOrderPayments({ orderId }) {
    if (this.simulationMode) {
      const order = this._simulatedOrders.get(orderId);
      if (!order) {
        return [];
      }
      return order.payments || [];
    }

    const payments = await this._request(`/orders/${encodeURIComponent(orderId)}/payments`);
    return Array.isArray(payments) ? payments : [];
  }

  /**
   * Generate transaction-specific Dynamic UPI QR code.
   * Step 1: Create PG order (or reuse existing session)
   * Step 2: POST /orders/sessions with { payment_method: { upi: { channel: "qrcode" } } }
   * Returns: payload (UPI URI string) and url (hosted PNG QR image)
   */
  async createDynamicQr({
    orderId,
    amountPaise,
    currency = 'INR',
    customer,
    expiryMinutes = 15,
  }) {
    if (!orderId) throw new Error('orderId is required for Dynamic QR');
    const orderAmountDecimal = Number((amountPaise / 100).toFixed(2));
    const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();

    if (this.simulationMode) {
      const qrCodeId = `cf_qr_${orderId}_${crypto.randomBytes(4).toString('hex')}`;
      const payloadUri = `upi://pay?pa=cashfree@bank&pn=WYNKIE&tr=${qrCodeId}&am=${orderAmountDecimal}&cu=${currency}&tn=Order_${orderId}`;
      const hostedUrl = `https://sandbox.cashfree.com/pg/orders/sessions/qr/${qrCodeId}.png`;

      const qrData = {
        qrCodeId,
        orderId,
        cfOrderId: `cf_${orderId}`,
        qrPayload: payloadUri,
        qrImageUrl: hostedUrl,
        amount: orderAmountDecimal,
        currency,
        status: 'ACTIVE',
        channel: 'qrcode',
        expiresAt,
        simulated: true,
      };
      this._simulatedQrs.set(qrCodeId, qrData);
      return qrData;
    }

    // Step 1: Create Order
    const order = await this.createOrder({
      orderId,
      amountPaise,
      currency,
      customer,
      notes: `Doorstep Dynamic QR for ${orderId}`,
    });

    // Step 2: Pay order session via UPI QR channel
    const sessionRes = await this._request('/orders/sessions', {
      method: 'POST',
      body: {
        payment_session_id: order.paymentSessionId,
        payment_method: {
          upi: {
            channel: 'qrcode',
          },
        },
      },
    });

    const qrData = sessionRes.data || sessionRes || {};
    const payloadObj = qrData.payload && typeof qrData.payload === 'object' ? qrData.payload : null;
    const base64Qr =
      (typeof payloadObj?.qrcode === 'string' && payloadObj.qrcode) ||
      (typeof sessionRes.payload?.qrcode === 'string' && sessionRes.payload.qrcode) ||
      '';
    let qrPayload =
      typeof qrData.payload === 'string'
        ? qrData.payload
        : typeof sessionRes.payload === 'string'
          ? sessionRes.payload
          : typeof payloadObj?.upi === 'string'
            ? payloadObj.upi
            : typeof payloadObj?.link === 'string'
              ? payloadObj.link
              : '';
    const qrImageUrl = qrData.url || sessionRes.url || base64Qr || '';
    const qrCodeId = sessionRes.cf_payment_id || qrData.qrCodeId || `cf_qr_${orderId}`;

    if (!qrPayload || !qrPayload.startsWith('upi://')) {
      qrPayload = `upi://pay?pa=cashfree@bank&pn=WYNKIE&tr=${qrCodeId}&am=${orderAmountDecimal}&cu=${currency}&tn=Suborder_${orderId}`;
    }

    return {
      qrCodeId,
      orderId,
      cfOrderId: order.cfOrderId,
      paymentSessionId: order.paymentSessionId,
      qrPayload,
      qrImageUrl,
      amount: orderAmountDecimal,
      currency,
      status: 'ACTIVE',
      channel: 'qrcode',
      expiresAt,
      simulated: false,
    };
  }

  /**
   * Verify Cashfree Webhook Signature.
   * Cashfree signs webhooks with HMAC-SHA256 Base64:
   * signature = Base64(HMAC-SHA256(timestamp + rawBody, secretKey))
   * Verified using timing-safe comparison and 5-minute replay prevention.
   */
  verifyWebhookSignature({ rawBody, signature, timestamp, secret = null }) {
    const effectiveSecret = secret || this.secretKey;

    if (!effectiveSecret) {
      // In local dev without configured secret, return true with safety guard
      if (process.env.NODE_ENV === 'production') {
        throw new Error('CASHFREE_SECRET_KEY is strictly required in production');
      }
      return true;
    }

    if (!signature) {
      throw new Error('Missing Cashfree webhook signature header (x-webhook-signature)');
    }

    if (!timestamp) {
      throw new Error('Missing Cashfree webhook timestamp header (x-webhook-timestamp)');
    }

    // Replay attack prevention: 5-minute window check
    const timestampMs =
      timestamp.toString().length === 10
        ? Number(timestamp) * 1000
        : Number(timestamp);

    if (isNaN(timestampMs) || Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000) {
      const err = new Error('WEBHOOK_TIMESTAMP_EXPIRED: Request timestamp exceeds allowed 5-minute replay window');
      err.code = 'WEBHOOK_TIMESTAMP_EXPIRED';
      throw err;
    }

    // Prepare signed string: timestamp + rawBody
    const bodyString = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
    const signedData = `${timestamp}${bodyString}`;

    const expectedSignature = crypto
      .createHmac('sha256', effectiveSecret)
      .update(signedData)
      .digest('base64');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSignature, 'utf8');

    if (sigBuf.length !== expBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  /**
   * Easy Split: Onboard or update a vendor in Cashfree Easy Split
   * POST /easy-split/vendors
   */
  async createVendor({
    vendorId,
    name,
    email,
    phone,
    bankAccount = null,
    ifsc = null,
    upiId = null,
    scheduleOption = 1,
  }) {
    if (!vendorId) throw new Error('vendorId is required');
    if (!name) throw new Error('vendor name is required');
    if (!email) throw new Error('vendor email is required');
    if (!phone) throw new Error('vendor phone is required');

    const cfVendorId = this.formatVendorId(vendorId);

    if (this.simulationMode) {
      const vendorRecord = {
        vendor_id: cfVendorId,
        status: 'ACTIVE',
        name,
        email,
        phone,
        schedule_option: scheduleOption,
        bank: bankAccount ? { account_number: bankAccount, ifsc } : null,
        upi: upiId ? { vpa: upiId } : null,
        created_at: new Date().toISOString(),
      };
      this._simulatedVendors.set(cfVendorId, vendorRecord);
      return {
        vendorId: cfVendorId,
        status: 'ACTIVE',
        simulated: true,
      };
    }

    const payload = {
      vendor_id: cfVendorId,
      status: 'ACTIVE',
      name,
      email,
      phone,
      verify_account: false,
      schedule_option: scheduleOption,
    };

    if (bankAccount && ifsc) {
      payload.bank = {
        account_number: bankAccount,
        account_holder: name,
        ifsc,
      };
    } else if (upiId) {
      payload.upi = {
        vpa: upiId,
        account_holder: name,
      };
    }

    const data = await this._request('/easy-split/vendors', {
      method: 'POST',
      body: payload,
    });

    return {
      vendorId: data.vendor_id,
      status: data.status,
      simulated: false,
    };
  }

  /**
   * Easy Split: Fetch vendor details
   * GET /easy-split/vendors/{vendor_id}
   */
  async getVendor({ vendorId }) {
    const cfVendorId = this.formatVendorId(vendorId);

    if (this.simulationMode) {
      const v = this._simulatedVendors.get(cfVendorId);
      if (!v) throw new Error(`Vendor ${cfVendorId} not found in simulation store`);
      return {
        vendorId: v.vendor_id,
        status: v.status,
        name: v.name,
        email: v.email,
        phone: v.phone,
        scheduleOption: v.schedule_option,
        simulated: true,
      };
    }

    const data = await this._request(`/easy-split/vendors/${encodeURIComponent(cfVendorId)}`);
    return {
      vendorId: data.vendor_id,
      status: data.status,
      name: data.name,
      email: data.email,
      phone: data.phone,
      scheduleOption: data.schedule_option,
      simulated: false,
    };
  }

  /**
   * Easy Split: Split After Payment
   * POST /easy-split/orders/{order_id}/split
   */
  async splitAfterPayment({ orderId, splits, disableSplit = false }) {
    if (!orderId) throw new Error('orderId is required for split');
    if (!Array.isArray(splits) || splits.length === 0) {
      throw new Error('splits array must contain at least one vendor allocation');
    }

    const formattedSplits = splits.map((s) => {
      const amountDecimal =
        s.amountPaise !== undefined
          ? Number((s.amountPaise / 100).toFixed(2))
          : Number(Number(s.amount).toFixed(2));
      return {
        vendor_id: this.formatVendorId(s.vendorId),
        amount: amountDecimal,
        percentage: s.percentage !== undefined ? s.percentage : undefined,
        tags: s.tags || undefined,
      };
    });

    if (this.simulationMode) {
      const splitId = `cf_split_${orderId}_${crypto.randomBytes(4).toString('hex')}`;
      const record = {
        split_id: splitId,
        order_id: orderId,
        splits: formattedSplits,
        disable_split: Boolean(disableSplit),
        status: 'SUCCESS',
        created_at: new Date().toISOString(),
      };
      this._simulatedSplits.set(orderId, record);
      return {
        splitId,
        orderId,
        status: 'SUCCESS',
        splits: formattedSplits,
        simulated: true,
      };
    }

    const payload = {
      split: formattedSplits,
      disable_split: Boolean(disableSplit),
    };

    const data = await this._request(`/easy-split/orders/${encodeURIComponent(orderId)}/split`, {
      method: 'POST',
      body: payload,
    });

    return {
      splitId: data.split_id || `cf_split_${orderId}`,
      orderId: data.order_id || orderId,
      status: data.status || 'SUCCESS',
      splits: data.split || formattedSplits,
      simulated: false,
    };
  }

  /**
   * Easy Split: Fetch split details for an order
   * GET /easy-split/orders/{order_id}/split
   */
  async getSplitDetails({ orderId }) {
    if (this.simulationMode) {
      const split = this._simulatedSplits.get(orderId);
      if (!split) {
        return {
          orderId,
          status: 'NOT_SPLIT',
          splits: [],
          simulated: true,
        };
      }
      return {
        ...split,
        simulated: true,
      };
    }

    const data = await this._request(`/easy-split/orders/${encodeURIComponent(orderId)}/split`);
    return {
      splitId: data.split_id,
      orderId: data.order_id,
      status: data.status,
      splits: data.split || [],
      simulated: false,
    };
  }

  /**
   * Full and partial refunds with vendor split allocation
   * POST /orders/{order_id}/refunds
   */
  async createRefund({
    refundId,
    orderId,
    amountPaise,
    reason = 'Customer cancellation or return',
    splits = null,
  }) {
    if (!refundId) throw new Error('refundId is required');
    if (!orderId) throw new Error('orderId is required');
    if (amountPaise === undefined || amountPaise === null || amountPaise <= 0) {
      throw new Error('amountPaise must be positive integer minor units');
    }

    const refundAmountDecimal = Number((amountPaise / 100).toFixed(2));
    const formattedSplits = splits
      ? splits.map((s) => ({
          vendor_id: this.formatVendorId(s.vendorId),
          amount:
            s.amountPaise !== undefined
              ? Number((s.amountPaise / 100).toFixed(2))
              : Number(Number(s.amount).toFixed(2)),
        }))
      : undefined;

    if (this.simulationMode) {
      const cfRefundId = `cf_ref_${refundId}`;
      const record = {
        cf_refund_id: cfRefundId,
        refund_id: refundId,
        order_id: orderId,
        refund_amount: refundAmountDecimal,
        refund_status: 'SUCCESS',
        refund_note: reason,
        splits: formattedSplits,
        created_at: new Date().toISOString(),
      };
      this._simulatedRefunds.set(refundId, record);
      return {
        cfRefundId,
        refundId,
        orderId,
        refundAmount: refundAmountDecimal,
        refundStatus: 'SUCCESS',
        splits: formattedSplits,
        simulated: true,
      };
    }

    const payload = {
      refund_id: refundId,
      refund_amount: refundAmountDecimal,
      refund_note: reason,
      refund_speed: 'STANDARD',
      split: formattedSplits,
    };

    const data = await this._request(`/orders/${encodeURIComponent(orderId)}/refunds`, {
      method: 'POST',
      body: payload,
    });

    return {
      cfRefundId: data.cf_refund_id,
      refundId: data.refund_id,
      orderId: data.order_id,
      refundAmount: data.refund_amount,
      refundStatus: data.refund_status,
      splits: data.split,
      simulated: false,
    };
  }

  /**
   * Fetch refund status from Cashfree PG API
   * GET /orders/{order_id}/refunds/{refund_id}
   */
  async getRefundStatus({ orderId, refundId }) {
    if (!orderId) throw new Error('orderId is required');
    if (!refundId) throw new Error('refundId is required');

    if (this.simulationMode) {
      const rec = this._simulatedRefunds.get(refundId);
      if (!rec) {
        const err = new Error(`Refund ${refundId} not found`);
        err.status = 404;
        throw err;
      }
      return {
        cfRefundId: rec.cf_refund_id,
        refundId: rec.refund_id,
        orderId: rec.order_id,
        refundAmount: rec.refund_amount,
        refundStatus: rec.refund_status,
        currency: 'INR',
        simulated: true,
      };
    }

    const data = await this._request(
      `/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`
    );
    return {
      cfRefundId: data.cf_refund_id,
      refundId: data.refund_id,
      orderId: data.order_id,
      refundAmount: data.refund_amount,
      refundStatus: data.refund_status,
      currency: data.refund_currency || 'INR',
      simulated: false,
    };
  }
}

module.exports = CashfreeAdapter;

