// =========================================================================
// WYNKIE — Shadowfax Logistics Adapter (MOD-08)
// On-demand hyperlocal and last-mile delivery integration
// =========================================================================

const crypto = require('crypto');
const ILogisticsProvider = require('./logistics-provider.interface');

class ShadowfaxAdapter extends ILogisticsProvider {
  /**
   * @param {Object} [config]
   * @param {string} [config.apiKey]
   * @param {string} [config.webhookSecret]
   * @param {string} [config.baseUrl]
   */
  constructor(config = {}) {
    super();
    this.apiKey = config.apiKey || process.env.SHADOWFAX_API_KEY || '';
    this.webhookSecret = config.webhookSecret || process.env.SHADOWFAX_WEBHOOK_SECRET || '';
    this.baseUrl = config.baseUrl || process.env.SHADOWFAX_BASE_URL || 'https://api.shadowfax.in/v2';
  }

  get carrierCode() {
    return 'SHADOWFAX';
  }

  async checkServiceability({ pickupLocation, dropLocation, deliveryType = 'STANDARD' }) {
    if (!pickupLocation || !dropLocation) {
      return { serviceable: false, estimatedTransitMinutes: 0, reason: 'Missing pickup or drop location' };
    }
    // Hyperlocal delivery within 15km typically supported
    return {
      serviceable: true,
      estimatedTransitMinutes: deliveryType === 'EXPRESS' ? 30 : 60,
      carrier: this.carrierCode,
      pickupPincode: pickupLocation.postalCode,
      dropPincode: dropLocation.postalCode,
    };
  }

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
    const trackingNumber = `SFX-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const externalShipmentId = `SFX_ORD_${shipmentNumber}`;
    const trackingUrl = `https://track.shadowfax.in/track?order_id=${externalShipmentId}`;
    const labelUrl = `https://labels.shadowfax.in/v1/orders/${externalShipmentId}/label.pdf`;

    return {
      externalShipmentId,
      trackingNumber,
      trackingUrl,
      labelUrl,
      status: 'BOOKED',
      carrierCode: this.carrierCode,
      estimatedDeliveryAt: new Date(Date.now() + (deliveryType === 'EXPRESS' ? 45 : 90) * 60 * 1000),
    };
  }

  async generateLabel({ shipmentNumber, externalShipmentId, trackingNumber }) {
    const id = externalShipmentId || `SFX_ORD_${shipmentNumber}`;
    return {
      labelUrl: `https://labels.shadowfax.in/v1/orders/${id}/label.pdf`,
      labelFormat: 'PDF',
      dimensions: '4x6 inches',
      generatedAt: new Date(),
    };
  }

  async getTracking({ trackingNumber, externalShipmentId }) {
    return {
      trackingNumber,
      externalShipmentId,
      carrierCode: this.carrierCode,
      status: 'IN_TRANSIT',
      carrierStatus: 'RIDER_ASSIGNED',
      events: [
        {
          status: 'BOOKED',
          description: 'Shadowfax order dispatched',
          timestamp: new Date(Date.now() - 1800000),
        },
      ],
      estimatedDeliveryAt: new Date(Date.now() + 1800000),
    };
  }

  async cancelShipment({ externalShipmentId, reason }) {
    return {
      success: true,
      externalShipmentId,
      status: 'CANCELLED',
      reason,
      cancelledAt: new Date(),
    };
  }

  async verifyWebhookSignature({ headers = {}, rawBody = '', payload = {} }) {
    const signature = headers['x-shadowfax-signature'] || headers['x-signature'];
    if (!signature || !this.webhookSecret) {
      return false;
    }

    const bodyString = typeof rawBody === 'string' ? rawBody : JSON.stringify(payload);
    const expected = crypto.createHmac('sha256', this.webhookSecret).update(bodyString).digest('hex');

    try {
      const sigBuf = Buffer.from(signature, 'hex');
      const expBuf = Buffer.from(expected, 'hex');
      return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
    } catch (_) {
      return false;
    }
  }

  normalizeWebhookPayload(payload = {}) {
    const providerEventId = payload.sfx_event_id || payload.event_id || `sfx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const rawStatus = (payload.status || payload.order_status || '').toUpperCase();

    let status = 'IN_TRANSIT';
    if (rawStatus === 'PICKED_UP' || rawStatus === 'ALLOCATED') {
      status = 'PICKED_UP';
    } else if (rawStatus === 'OUT_FOR_DELIVERY' || rawStatus === 'ARRIVED_AT_DESTINATION') {
      status = 'OUT_FOR_DELIVERY';
    } else if (rawStatus === 'DELIVERED') {
      status = 'DELIVERED';
    } else if (rawStatus === 'CANCELLED') {
      status = 'CANCELLED';
    } else if (rawStatus === 'REJECTED' || rawStatus === 'FAILED') {
      status = 'FAILED';
    }

    return {
      providerEventId,
      eventType: `SHADOWFAX_${status}`,
      status,
      description: payload.status_description || payload.message || `Shadowfax status: ${status}`,
      latitude: payload.rider_lat ? Number(payload.rider_lat) : null,
      longitude: payload.rider_lng ? Number(payload.rider_lng) : null,
      accuracyMeters: payload.accuracy_meters ? Number(payload.accuracy_meters) : null,
      timestamp: payload.timestamp ? new Date(payload.timestamp) : new Date(),
      metadata: payload,
    };
  }
}

module.exports = ShadowfaxAdapter;

