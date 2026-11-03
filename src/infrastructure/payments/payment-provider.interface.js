// =========================================================================
// WYNKIE — Payment Provider Interface (Part 6.1)
// Standard provider-neutral contract for payment gateways,
// dynamic QR generation, webhooks, and marketplace split settlements.
// =========================================================================

/**
 * @interface PaymentProvider
 */
class PaymentProvider {
  /**
   * @param {Object} params
   * @param {string} params.orderId - Unique merchant order identifier
   * @param {number} params.amountPaise - Amount in integer paise (minor units)
   * @param {string} [params.currency='INR'] - Currency code
   * @param {Object} params.customer - Customer details (id, name, email, phone)
   * @param {string} [params.returnUrl] - Redirect return URL
   * @param {string} [params.notifyUrl] - Webhook notification URL
   * @param {string} [params.notes] - Order description
   * @param {Object} [params.meta] - Custom metadata
   * @returns {Promise<Object>}
   */
  async createOrder(params) {
    throw new Error('createOrder() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.orderId
   * @returns {Promise<Object>}
   */
  async getOrderStatus(params) {
    throw new Error('getOrderStatus() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.orderId
   * @returns {Promise<Array<Object>>}
   */
  async getOrderPayments(params) {
    throw new Error('getOrderPayments() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.orderId
   * @param {number} params.amountPaise
   * @param {string} [params.currency='INR']
   * @param {Object} params.customer
   * @param {number} [params.expiryMinutes=15]
   * @returns {Promise<Object>}
   */
  async createDynamicQr(params) {
    throw new Error('createDynamicQr() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string|Buffer} params.rawBody
   * @param {Object} params.headers
   * @param {string} [params.secret]
   * @returns {boolean}
   */
  verifyWebhookSignature(params) {
    throw new Error('verifyWebhookSignature() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.name
   * @param {string} params.email
   * @param {string} params.phone
   * @param {string} [params.bankAccount]
   * @param {string} [params.ifsc]
   * @param {string} [params.upiId]
   * @param {number} [params.scheduleOption=1]
   * @returns {Promise<Object>}
   */
  async createVendor(params) {
    throw new Error('createVendor() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.vendorId
   * @returns {Promise<Object>}
   */
  async getVendor(params) {
    throw new Error('getVendor() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.orderId
   * @param {Array<{vendorId: string, amountPaise?: number, amount?: number, percentage?: number, tags?: Object}>} params.splits
   * @param {boolean} [params.disableSplit=false]
   * @returns {Promise<Object>}
   */
  async splitAfterPayment(params) {
    throw new Error('splitAfterPayment() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.orderId
   * @returns {Promise<Object>}
   */
  async getSplitDetails(params) {
    throw new Error('getSplitDetails() must be implemented by payment provider adapter');
  }

  /**
   * @param {Object} params
   * @param {string} params.refundId
   * @param {string} params.orderId
   * @param {number} params.amountPaise
   * @param {string} [params.reason]
   * @param {Array<{vendorId: string, amountPaise?: number, amount?: number}>} [params.splits]
   * @returns {Promise<Object>}
   */
  async createRefund(params) {
    throw new Error('createRefund() must be implemented by payment provider adapter');
  }
}

module.exports = PaymentProvider;

