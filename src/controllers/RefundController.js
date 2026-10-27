// =========================================================================
// ONE KEEP — Refund Controller
// HTTP request handling for partial/full refunds and order cancellations
// =========================================================================

class RefundController {
  /**
   * @param {import('../services/RefundService')} refundService
   */
  constructor(refundService) {
    this.refundService = refundService;
  }

  /**
   * POST /api/v1/refunds
   */
  async processRefund(req, res) {
    try {
      const {
        vendorOrderId,
        paymentIntentId,
        amount,
        reason,
        idempotencyKey,
        refundItems,
        initiatedByUserId,
      } = req.body;

      const result = await this.refundService.processRefund({
        vendorOrderId,
        paymentIntentId,
        amount,
        reason,
        idempotencyKey,
        refundItems,
        initiatedByUserId,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message,
      });
    }
  }

  /**
   * POST /api/v1/orders/:id/cancel
   */
  async cancelOrder(req, res) {
    try {
      const vendorOrderId = req.params.id;
      const { reason, changedByUserId } = req.body;

      const result = await this.refundService.cancelAndRefundOrder({
        vendorOrderId,
        reason,
        changedByUserId,
      });

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      return res.status(400).json({
        success: false,
        error: err.message,
      });
    }
  }
}

module.exports = RefundController;
