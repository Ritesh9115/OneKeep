// =========================================================================
// ONE KEEP — Fulfilment & Delivery Controller
// HTTP request handling for 3PL dispatch, tracking events, and grocery substitutions
// =========================================================================

class FulfilmentController {
  /**
   * @param {import('../services/FulfilmentService')} fulfilmentService
   */
  constructor(fulfilmentService) {
    this.fulfilmentService = fulfilmentService;
  }

  /**
   * POST /api/v1/orders/:id/accept
   */
  async acceptOrder(req, res) {
    try {
      const vendorOrderId = req.params.id;
      const { changedByUserId } = req.body;
      const result = await this.fulfilmentService.acceptOrder({
        vendorOrderId,
        changedByUserId,
      });
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/v1/orders/:id/dispatch
   */
  async dispatchShipment(req, res) {
    try {
      const vendorOrderId = req.params.id;
      const {
        branchId,
        providerName,
        pickupAddressSnapshot,
        dropAddressSnapshot,
        deliveryFeeCharged,
        packageWeightKg,
      } = req.body;

      const result = await this.fulfilmentService.dispatchWithDeliveryPartner({
        vendorOrderId,
        branchId,
        providerName,
        pickupAddressSnapshot,
        dropAddressSnapshot,
        deliveryFeeCharged,
        packageWeightKg,
      });

      return res.status(201).json({ success: true, data: result });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/v1/delivery/tracking-events
   */
  async recordTrackingEvent(req, res) {
    try {
      const {
        deliveryTaskId,
        providerEventId,
        eventType,
        status,
        latitude,
        longitude,
        description,
      } = req.body;

      const result = await this.fulfilmentService.ingestTrackingEvent({
        deliveryTaskId,
        providerEventId,
        eventType,
        status,
        latitude,
        longitude,
        description,
      });

      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/v1/substitutions
   */
  async requestSubstitution(req, res) {
    try {
      const {
        orderItemId,
        originalVariantId,
        proposedVariantId,
        originalUnitPrice,
        proposedUnitPrice,
        isSameBrand,
        isSameSpecification,
      } = req.body;

      const result = await this.fulfilmentService.requestGrocerySubstitution({
        orderItemId,
        originalVariantId,
        proposedVariantId,
        originalUnitPrice,
        proposedUnitPrice,
        isSameBrand,
        isSameSpecification,
      });

      return res.status(201).json({ success: true, data: result });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }

  /**
   * POST /api/v1/substitutions/:id/decision
   */
  async decideSubstitution(req, res) {
    try {
      const substitutionId = req.params.id;
      const { approved } = req.body;

      const result = await this.fulfilmentService.handleCustomerSubstitutionDecision({
        substitutionId,
        approved,
      });

      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }
}

module.exports = FulfilmentController;
