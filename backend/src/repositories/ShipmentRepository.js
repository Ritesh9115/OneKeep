// =========================================================================
// WYNKIE — Shipment Repository (MOD-08)
// Encapsulates all data access for shipments, carrier tracking, and parcels
// =========================================================================

const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../infrastructure/prisma/client');

class ShipmentRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  /**
   * Create a new shipment record.
   */
  async createShipment({
    shipmentNumber,
    vendorOrderId,
    carrierCode = 'WYNKIE_FLEET',
    trackingNumber = null,
    labelUrl = null,
    externalShipmentId = null,
    status = 'PREPARED',
    packageWeightKg = null,
    dimensionsLengthCm = null,
    dimensionsWidthCm = null,
    dimensionsHeightCm = null,
    parcelMetadata = null,
    tx = null,
  }) {
    const client = tx || this.prisma;

    return client.shipment.create({
      data: {
        shipmentNumber,
        vendorOrderId,
        carrierCode,
        trackingNumber,
        labelUrl,
        externalShipmentId,
        status,
        packageWeightKg: packageWeightKg != null ? new Prisma.Decimal(packageWeightKg) : null,
        dimensionsLengthCm: dimensionsLengthCm != null ? new Prisma.Decimal(dimensionsLengthCm) : null,
        dimensionsWidthCm: dimensionsWidthCm != null ? new Prisma.Decimal(dimensionsWidthCm) : null,
        dimensionsHeightCm: dimensionsHeightCm != null ? new Prisma.Decimal(dimensionsHeightCm) : null,
        parcelMetadata: parcelMetadata ? JSON.parse(JSON.stringify(parcelMetadata)) : null,
      },
      include: {
        vendorOrder: true,
      },
    });
  }

  /**
   * Find shipment by UUID.
   */
  async getShipmentById(id, { includeTasks = true, tx = null } = {}) {
    const client = tx || this.prisma;

    return client.shipment.findUnique({
      where: { id },
      include: {
        vendorOrder: {
          include: {
            vendor: true,
            branch: true,
            customerOrder: true,
          },
        },
        deliveryTasks: includeTasks
          ? {
              include: {
                trackingEvents: {
                  orderBy: { eventTimestamp: 'desc' },
                },
                assignedRider: {
                  select: {
                    id: true,
                    displayName: true,
                    phoneNumber: true,
                  },
                },
              },
            }
          : false,
      },
    });
  }

  /**
   * Find shipment by tracking number.
   */
  async getShipmentByTrackingNumber(trackingNumber, { tx = null } = {}) {
    const client = tx || this.prisma;

    return client.shipment.findUnique({
      where: { trackingNumber },
      include: {
        vendorOrder: {
          include: {
            vendor: true,
            branch: true,
          },
        },
        deliveryTasks: {
          include: {
            assignedRider: {
              select: { id: true, displayName: true },
            },
            trackingEvents: {
              orderBy: { eventTimestamp: 'desc' },
            },
          },
        },
      },
    });
  }

  /**
   * List shipments by vendor order ID.
   */
  async getShipmentsByVendorOrderId(vendorOrderId, { tx = null } = {}) {
    const client = tx || this.prisma;

    return client.shipment.findMany({
      where: { vendorOrderId },
      include: {
        deliveryTasks: {
          include: {
            assignedRider: {
              select: { id: true, displayName: true },
            },
            trackingEvents: {
              orderBy: { eventTimestamp: 'desc' },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Update shipment status.
   */
  async updateShipmentStatus(id, status, { tx = null } = {}) {
    const client = tx || this.prisma;

    const data = { status, updatedAt: new Date() };
    if (status === 'PICKED_UP' || status === 'IN_TRANSIT') {
      data.pickedUpAt = new Date();
    } else if (status === 'DELIVERED') {
      data.deliveredAt = new Date();
    }

    return client.shipment.update({
      where: { id },
      data,
    });
  }

  /**
   * Set shipping label URL.
   */
  async setLabelUrl(id, labelUrl, { tx = null } = {}) {
    const client = tx || this.prisma;

    return client.shipment.update({
      where: { id },
      data: {
        labelUrl,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Generic shipment update.
   */
  async updateShipment(id, data, { tx = null } = {}) {
    const client = tx || this.prisma;

    return client.shipment.update({
      where: { id },
      data: {
        ...data,
        updatedAt: new Date(),
      },
    });
  }
}

module.exports = ShipmentRepository;

