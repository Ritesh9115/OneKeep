// =========================================================================
// WYNKIE — Shipment Express Controller (MOD-08)
// =========================================================================

const DeliveryService = require('../../services/DeliveryService');
const { createShipmentSchema, uuidSchema } = require('./delivery.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class ShipmentController {
  constructor(deliveryService = null) {
    this.deliveryService = deliveryService || new DeliveryService();

    this.createShipment = this.createShipment.bind(this);
    this.getShipment = this.getShipment.bind(this);
    this.getShipmentLabel = this.getShipmentLabel.bind(this);
  }

  /**
   * POST /api/v1/shipments
   * Create shipment for a vendor order
   */
  async createShipment(req, res, next) {
    try {
      const parsed = createShipmentSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      // Check vendor isolation if vendor user
      const vendorId = req.user?.vendorId || null;

      const result = await this.deliveryService.createShipment({
        ...parsed.data,
        user: req.user,
        vendorId,
      });

      return res.status(201).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/shipments/:id
   * Get shipment details with delivery tasks and tracking events
   */
  async getShipment(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid shipment ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const vendorId = req.user?.vendorId || null;
      const result = await this.deliveryService.getShipmentById({
        shipmentId: req.params.id,
        user: req.user,
        vendorId,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/shipments/:id/label
   * Generate or retrieve carrier shipping label URL
   */
  async getShipmentLabel(req, res, next) {
    try {
      const idParsed = uuidSchema.safeParse(req.params.id);
      if (!idParsed.success) {
        throw new AppError('Invalid shipment ID', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const vendorId = req.user?.vendorId || null;
      const result = await this.deliveryService.generateShipmentLabel({
        shipmentId: req.params.id,
        user: req.user,
        vendorId,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ShipmentController;

