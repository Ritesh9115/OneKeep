// =========================================================================
// WYNKIE — Dunzo Logistics Adapter (MOD-08)
// Dunzo for Business (D4B) on-demand task and fleet integration
// =========================================================================

const crypto = require('crypto');
const ILogisticsProvider = require('./logistics-provider.interface');

class DunzoAdapter extends ILogisticsProvider {
  /**
   * @param {Object} [config]
   * @param {string} [config.clientId]
   * @param {string} [config.clientSecret]
   * @param {string} [config.webhookSecret]
   * @param {string} [config.baseUrl]
   */
  constructor(config = {}) {
    super();
    this.clientId = config.clientId || process.env.DUNZO_CLIENT_ID || '';
    this.clientSecret = config.clientSecret || process.env.DUNZO_CLIENT_SECRET || '';
    this.webhookSecret = config.webhookSecret || process.env.DUNZO_WEBHOOK_SECRET || '';
    this.baseUrl = config.baseUrl || process.env.DUNZO_BASE_URL || 'https://api.dunzo.in/api/v1';
  }

  get carrierCode() {
    return 'DUNZO';
  }

  async checkServiceability({ pickupLocation, dropLocation, deliveryType = 'STANDARD' }) {
    if (!pickupLocation || !dropLocation) {
      return { serviceable: false, estimatedTransitMinutes: 0, reason: 'Missing pickup or drop location' };
    }
    return {
      serviceable: true,
      estimatedTransitMinutes: deliveryType === 'EXPRESS' ? 25 : 45,
      carrier: this.carrierCode,
      surgeApplicable: false,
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
    const taskUuid = crypto.randomUUID();
    const trackingNumber = `DNZ-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const externalShipmentId = `DNZ_TSK_${taskUuid}`;
    const trackingUrl = `https://track.dunzo.com/tasks/${taskUuid}`;
    const labelUrl = `https://cdn.dunzo.com/labels/${taskUuid}.pdf`;

    return {
      externalShipmentId,
      trackingNumber,
      trackingUrl,
      labelUrl,
      status: 'BOOKED',
      carrierCode: this.carrierCode,
      estimatedDeliveryAt: new Date(Date.now() + (deliveryType === 'EXPRESS' ? 35 : 60) * 60 * 1000),
    };
  }

  async generateLabel({ shipmentNumber, externalShipmentId, trackingNumber }) {
    return {
      labelUrl: `https://cdn.dunzo.com/labels/${externalShipmentId || shipmentNumber}.pdf`,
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
      carrierStatus: 'RUNNER_ASSIGNED',
      events: [
        {
          status: 'BOOKED',
          description: 'Dunzo task queued',
          timestamp: new Date(Date.now() - 1200000),
        },
      ],
      estimatedDeliveryAt: new Date(Date.now() + 1500000),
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
    const signature = headers['x-dunzo-signature'] || headers['x-signature'];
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
    const providerEventId = payload.task_id || payload.event_id || `dnz_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const rawState = (payload.state || payload.status || '').toUpperCase();

    let status = 'IN_TRANSIT';
    if (rawState === 'PICKED_UP' || rawState === 'RUNNER_REACHED_STORE') {
      status = 'PICKED_UP';
    } else if (rawState === 'STARTED_FOR_DELIVERY' || rawState === 'OUT_FOR_DELIVERY') {
      status = 'OUT_FOR_DELIVERY';
    } else if (rawState === 'DELIVERED') {
      status = 'DELIVERED';
    } else if (rawState === 'CANCELLED') {
      status = 'CANCELLED';
    } else if (rawState === 'FAILED' || rawState === 'TERMINATED') {
      status = 'FAILED';
    }

    return {
      providerEventId,
      eventType: `DUNZO_${status}`,
      status,
      description: payload.state_description || payload.message || `Dunzo state: ${status}`,
      latitude: payload.runner_location?.lat ? Number(payload.runner_location.lat) : null,
      longitude: payload.runner_location?.lng ? Number(payload.runner_location.lng) : null,
      accuracyMeters: payload.runner_location?.accuracy ? Number(payload.runner_location.accuracy) : null,
      timestamp: payload.timestamp ? new Date(payload.timestamp) : new Date(),
      metadata: payload,
    };
  }
}

module.exports = DunzoAdapter;

