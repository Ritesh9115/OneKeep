// =========================================================================
// WYNKIE — Mock & In-House Fleet Logistics Adapter (MOD-08)
// Used for sandbox, testing, and WYNKIE direct fleet operations
// =========================================================================

const crypto = require('crypto');
const ILogisticsProvider = require('./logistics-provider.interface');

class MockLogisticsAdapter extends ILogisticsProvider {
  /**
   * @param {Object} [config]
   * @param {string} [config.carrierCode='MOCK_3PL']
   * @param {string} [config.webhookSecret]
   */
  constructor(config = {}) {
    super();
    this._carrierCode = config.carrierCode || 'MOCK_3PL';
    this.webhookSecret = config.webhookSecret || process.env.MOCK_LOGISTICS_WEBHOOK_SECRET || 'mock_logistics_secret_key_3pl';
  }

  get carrierCode() {
    return this._carrierCode;
  }

  /**
   * Check serviceability for pickup and drop coordinates / pincodes.
   */
  async checkServiceability({ pickupLocation, dropLocation, deliveryType = 'STANDARD' }) {
    if (!pickupLocation || !dropLocation) {
      return { serviceable: false, estimatedTransitMinutes: 0, reason: 'Missing pickup or drop location' };
    }

    // Standard serviceability mock logic
    const isExpress = deliveryType === 'EXPRESS';
    const estimatedTransitMinutes = isExpress ? 30 : 60;

    return {
      serviceable: true,
      estimatedTransitMinutes,
      carrier: this.carrierCode,
      cutoffTime: new Date(Date.now() + 180 * 60 * 1000).toISOString(),
    };
  }

  /**
   * Create an external shipment / dispatch job with 3PL carrier.
   */
  async createShipment({
    shipmentNumber,
    vendorOrderId,
    pickupAddress,
    dropAddress,
    deliveryType = 'STANDARD',
    packageWeightKg = null,
    dimensions = null,
    metadata = null,
  }) {
    const randomSuffix = crypto.randomBytes(4).toString('hex').toUpperCase();
    const trackingNumber = `TRK-${this.carrierCode.substring(0, 4)}-${randomSuffix}`;
    const externalShipmentId = `EXT-${this.carrierCode.toLowerCase()}-${randomSuffix}`;
    const trackingUrl = `https://tracking.wynkie.in/v1/shipments/${trackingNumber}`;
    const labelUrl = `https://cdn.wynkie.in/labels/shipment-mock-${shipmentNumber}-${randomSuffix}.pdf`;

    return {
      externalShipmentId,
      trackingNumber,
      trackingUrl,
      labelUrl,
      status: 'BOOKED',
      carrierCode: this.carrierCode,
      isMock: true,
      simulationMode: true,
      estimatedDeliveryAt: new Date(Date.now() + (deliveryType === 'EXPRESS' ? 45 : 120) * 60 * 1000),
    };
  }

  /**
   * Generate or retrieve a shipping label URL/PDF from the carrier.
   */
  async generateLabel({ shipmentNumber, externalShipmentId, trackingNumber }) {
    const labelUrl = `https://cdn.wynkie.in/labels/shipment-mock-${shipmentNumber || 'UNKNOWN'}.pdf`;
    return {
      labelUrl,
      labelFormat: 'PDF',
      dimensions: '4x6 inches',
      isMock: true,
      generatedAt: new Date(),
    };
  }

  /**
   * Retrieve live tracking status from carrier.
   */
  async getTracking({ trackingNumber, externalShipmentId }) {
    const now = new Date();
    return {
      trackingNumber: trackingNumber || 'TRK-MOCK-DEFAULT',
      externalShipmentId: externalShipmentId || 'EXT-MOCK-DEFAULT',
      carrierCode: this.carrierCode,
      status: 'IN_TRANSIT',
      carrierStatus: 'DISPATCHED_TO_HUB',
      events: [
        {
          status: 'BOOKED',
          description: 'Shipment booking created with carrier',
          timestamp: new Date(now.getTime() - 3600000),
        },
        {
          status: 'PICKED_UP',
          description: 'Package picked up from vendor branch',
          timestamp: new Date(now.getTime() - 1800000),
        },
        {
          status: 'IN_TRANSIT',
          description: 'Package in transit to customer delivery address',
          timestamp: now,
        },
      ],
      estimatedDeliveryAt: new Date(now.getTime() + 1800000),
    };
  }

  /**
   * Cancel a dispatched shipment.
   */
  async cancelShipment({ externalShipmentId, reason }) {
    return {
      success: true,
      externalShipmentId,
      status: 'CANCELLED',
      reason: reason || 'Customer or vendor cancellation',
      cancelledAt: new Date(),
    };
  }

  /**
   * Authenticate and verify incoming carrier webhook signatures.
   * Expects 'x-carrier-signature' or 'x-wynkie-signature' containing HMAC-SHA256 of rawBody.
   */
  async verifyWebhookSignature({ headers = {}, rawBody = '', payload = {} }) {
    const signature = headers['x-carrier-signature'] || headers['x-wynkie-signature'] || headers['x-hub-signature-256'];
    if (!signature) {
      return false;
    }

    const bodyString = typeof rawBody === 'string' ? rawBody : JSON.stringify(payload);
    const expectedSignature = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(bodyString)
      .digest('hex');

    try {
      const sigBuffer = Buffer.from(signature.replace(/^sha256=/, ''), 'hex');
      const expectedBuffer = Buffer.from(expectedSignature, 'hex');
      if (sigBuffer.length !== expectedBuffer.length) {
        return false;
      }
      return crypto.timingSafeEqual(sigBuffer, expectedBuffer);
    } catch (_) {
      return false;
    }
  }

  /**
   * Normalize carrier-specific webhook payload into standard WYNKIE milestone.
   */
  normalizeWebhookPayload(payload = {}) {
    const providerEventId = payload.event_id || payload.eventId || `evt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const rawStatus = (payload.status || payload.event_type || 'IN_TRANSIT').toUpperCase();

    // Map common raw statuses to canonical DeliveryTask statuses
    let status = 'IN_TRANSIT';
    if (rawStatus.includes('PICK') || rawStatus === 'OUT_FOR_PICKUP') {
      status = 'PICKED_UP';
    } else if (rawStatus.includes('OUT_FOR_DELIVERY') || rawStatus === 'DISPATCHED') {
      status = 'OUT_FOR_DELIVERY';
    } else if (rawStatus.includes('DELIVER') && !rawStatus.includes('FAILED')) {
      status = 'DELIVERED';
    } else if (rawStatus.includes('FAIL') || rawStatus.includes('UNDELIVERED')) {
      status = 'FAILED';
    } else if (rawStatus.includes('CANCEL')) {
      status = 'CANCELLED';
    }

    return {
      providerEventId,
      eventType: payload.event_type || payload.eventType || `CARRIER_${status}`,
      status,
      description: payload.description || payload.message || `Carrier milestone: ${status}`,
      latitude: payload.latitude ? Number(payload.latitude) : null,
      longitude: payload.longitude ? Number(payload.longitude) : null,
      accuracyMeters: payload.accuracy_meters ? Number(payload.accuracy_meters) : null,
      timestamp: payload.timestamp ? new Date(payload.timestamp) : new Date(),
      metadata: payload.metadata || payload.extra || null,
    };
  }
}

module.exports = MockLogisticsAdapter;

