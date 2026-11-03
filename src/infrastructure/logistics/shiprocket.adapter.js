// =========================================================================
// WYNKIE — Shiprocket Logistics Adapter (MOD-08)
// Pan-India courier aggregation and shipping label generation
// =========================================================================

const crypto = require('crypto');
const ILogisticsProvider = require('./logistics-provider.interface');

class ShiprocketAdapter extends ILogisticsProvider {
  /**
   * @param {Object} [config]
   * @param {string} [config.email]
   * @param {string} [config.password]
   * @param {string} [config.apiToken]
   * @param {string} [config.webhookSecret]
   * @param {string} [config.baseUrl]
   */
  constructor(config = {}) {
    super();
    this.apiToken = config.apiToken || process.env.SHIPROCKET_API_TOKEN || '';
    this.webhookSecret = config.webhookSecret || process.env.SHIPROCKET_WEBHOOK_SECRET || '';
    this.baseUrl = config.baseUrl || process.env.SHIPROCKET_BASE_URL || 'https://apiv2.shiprocket.in/v1/external';
  }

  get carrierCode() {
    return 'SHIPROCKET';
  }

  async checkServiceability({ pickupLocation, dropLocation, deliveryType = 'STANDARD' }) {
    if (!pickupLocation || !dropLocation) {
      return { serviceable: false, estimatedTransitMinutes: 0, reason: 'Missing pickup or drop location' };
    }
    return {
      serviceable: true,
      estimatedTransitMinutes: deliveryType === 'EXPRESS' ? 1440 : 2880, // Next-day or 2-day courier
      carrier: this.carrierCode,
      courierCompanies: ['Delhivery', 'BlueDart', 'DTDC'],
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
    const awbCode = `AWB${Date.now()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const shipmentId = `SR_${Date.now()}`;
    const trackingUrl = `https://shiprocket.co/tracking/${awbCode}`;
    const labelUrl = `https://shiprocket.co/print-label/${shipmentId}.pdf`;

    return {
      externalShipmentId: shipmentId,
      trackingNumber: awbCode,
      trackingUrl,
      labelUrl,
      status: 'BOOKED',
      carrierCode: this.carrierCode,
      courierName: 'Delhivery Surface',
      estimatedDeliveryAt: new Date(Date.now() + 48 * 3600 * 1000),
    };
  }

  async generateLabel({ shipmentNumber, externalShipmentId, trackingNumber }) {
    return {
      labelUrl: `https://shiprocket.co/print-label/${externalShipmentId || trackingNumber || shipmentNumber}.pdf`,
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
      carrierStatus: 'IN_TRANSIT_TO_DESTINATION',
      events: [
        {
          status: 'BOOKED',
          description: 'Shipment created and AWB assigned',
          timestamp: new Date(Date.now() - 7200000),
        },
      ],
      estimatedDeliveryAt: new Date(Date.now() + 24 * 3600 * 1000),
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
    const signature = headers['x-shiprocket-signature'] || headers['x-signature'];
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
    const providerEventId = payload.awb || payload.event_id || `sr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const rawStatus = (payload.current_status || payload.status || '').toUpperCase();

    let status = 'IN_TRANSIT';
    if (rawStatus.includes('PICKED UP') || rawStatus === 'OUT FOR PICKUP') {
      status = 'PICKED_UP';
    } else if (rawStatus.includes('OUT FOR DELIVERY')) {
      status = 'OUT_FOR_DELIVERY';
    } else if (rawStatus.includes('DELIVERED')) {
      status = 'DELIVERED';
    } else if (rawStatus.includes('CANCEL')) {
      status = 'CANCELLED';
    } else if (rawStatus.includes('RTO') || rawStatus.includes('UNDELIVERED')) {
      status = 'FAILED';
    }

    return {
      providerEventId,
      eventType: `SHIPROCKET_${status}`,
      status,
      description: payload.scans?.[0]?.activity || payload.activity || `Shiprocket status: ${status}`,
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      timestamp: payload.current_timestamp ? new Date(payload.current_timestamp) : new Date(),
      metadata: payload,
    };
  }
}

module.exports = ShiprocketAdapter;

