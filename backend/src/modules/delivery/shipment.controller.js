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

  _resolveVendorId(req) {
    if (req.auth?.isCoreAdmin) return null;
    if (req.vendorScopeId) return req.vendorScopeId;
    if (req.auth) {
      const scopes = Array.isArray(req.auth.vendorScopes) ? req.auth.vendorScopes : [];
      const explicit = req.headers?.['x-vendor-id'] || req.query?.vendorId || req.body?.vendorId || null;
      if (explicit) {
        const matched = scopes.find((vs) => vs.vendorId === explicit);
        if (!matched) {
          throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
        }
        return matched.vendorId;
      }
      if (scopes.length === 1) return scopes[0].vendorId;
      throw new AppError('Vendor context required for shipment operation', 403, ErrorCodes.FORBIDDEN);
    }
    return req.user?.vendorId || null;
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

      const vendorId = this._resolveVendorId(req);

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

      const vendorId = this._resolveVendorId(req);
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

      const vendorId = this._resolveVendorId(req);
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

