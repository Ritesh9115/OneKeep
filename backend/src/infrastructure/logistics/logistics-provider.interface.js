// =========================================================================
// WYNKIE — Provider-Neutral Logistics & 3PL Interface (MOD-08)
// Abstract contract for last-mile and courier delivery adapters
// =========================================================================

/**
 * @interface ILogisticsProvider
 */
class ILogisticsProvider {
  /**
   * Carrier/provider identifier code (e.g. 'WYNKIE_FLEET', 'MOCK_3PL', 'SHADOWFAX', 'DUNZO', 'SHIPROCKET')
   * @returns {string}
   */
  get carrierCode() {
    throw new Error('getter carrierCode must be implemented by logistics adapter');
  }

  /**
   * Check serviceability for pickup and drop coordinates / pincodes.
   * @param {Object} params
   * @param {Object} params.pickupLocation - { latitude, longitude, postalCode }
   * @param {Object} params.dropLocation - { latitude, longitude, postalCode }
   * @param {string} [params.deliveryType='STANDARD'] - 'STANDARD' | 'EXPRESS'
   * @returns {Promise<{ serviceable: boolean, estimatedTransitMinutes: number, reason?: string }>}
   */
  async checkServiceability(params) {
    throw new Error('checkServiceability() must be implemented by logistics adapter');
  }

  /**
   * Create an external shipment / dispatch job with 3PL carrier.
   * @param {Object} params
   * @param {string} params.shipmentNumber - WYNKIE internal shipment number
   * @param {string} params.vendorOrderId - Associated vendor order UUID
   * @param {Object} params.pickupAddress - Detailed pickup snapshot
   * @param {Object} params.dropAddress - Detailed drop snapshot
   * @param {string} [params.deliveryType='STANDARD'] - 'STANDARD' | 'EXPRESS'
   * @param {number} [params.packageWeightKg=null]
   * @param {Object} [params.dimensions=null] - { length, width, height }
   * @param {Object} [params.metadata=null]
   * @returns {Promise<{ externalShipmentId: string, trackingNumber: string, trackingUrl?: string, labelUrl?: string, status: string }>}
   */
  async createShipment(params) {
    throw new Error('createShipment() must be implemented by logistics adapter');
  }

  /**
   * Generate or retrieve a shipping label URL/PDF from the carrier.
   * @param {Object} params
   * @param {string} params.shipmentNumber
   * @param {string} [params.externalShipmentId]
   * @param {string} [params.trackingNumber]
   * @returns {Promise<{ labelUrl: string, labelFormat: string }>}
   */
  async generateLabel(params) {
    throw new Error('generateLabel() must be implemented by logistics adapter');
  }

  /**
   * Retrieve live tracking status from carrier.
   * @param {Object} params
   * @param {string} [params.trackingNumber]
   * @param {string} [params.externalShipmentId]
   * @returns {Promise<{ status: string, carrierStatus: string, events: Array<Object>, estimatedDeliveryAt?: Date }>}
   */
  async getTracking(params) {
    throw new Error('getTracking() must be implemented by logistics adapter');
  }

  /**
   * Cancel a dispatched shipment if supported by carrier.
   * @param {Object} params
   * @param {string} params.externalShipmentId
   * @param {string} params.reason
   * @returns {Promise<{ success: boolean, cancelledAt: Date }>}
   */
  async cancelShipment(params) {
    throw new Error('cancelShipment() must be implemented by logistics adapter');
  }

  /**
   * Authenticate and verify incoming carrier webhook signatures.
   * @param {Object} params
   * @param {Object} params.headers - HTTP request headers
   * @param {Buffer|string} params.rawBody - Raw unparsed request body
   * @param {Object} params.payload - Parsed JSON payload
   * @returns {Promise<boolean>}
   */
  async verifyWebhookSignature(params) {
    throw new Error('verifyWebhookSignature() must be implemented by logistics adapter');
  }

  /**
   * Normalize carrier-specific webhook payload into standard WYNKIE milestone.
   * @param {Object} payload
   * @returns {{ providerEventId: string, eventType: string, status: string, description?: string, latitude?: number, longitude?: number, timestamp: Date }}
   */
  normalizeWebhookPayload(payload) {
    throw new Error('normalizeWebhookPayload() must be implemented by logistics adapter');
  }
}

module.exports = ILogisticsProvider;

