// =========================================================================
// ONE KEEP — Fulfilment & Delivery Application Service (LEGACY 3PL MODULE)
// Orchestrates vendor fulfillment, 3PL dispatch, tracking, and grocery substitutions
// @deprecated For new hyperlocal & Digital POD delivery flows, use DeliveryService
// (MOD-08) which enforces OTP verification, strict server-side completion, and
// atomic multi-aggregate synchronization.
// =========================================================================

class FulfilmentService {
  /**
   * @param {Object} params
   * @param {import('@prisma/client').PrismaClient} params.prisma
   * @param {import('../repositories/FulfilmentRepository')} params.fulfilmentRepo
   * @param {import('../repositories/OrderRepository')} params.orderRepo
   */
  constructor({ prisma, fulfilmentRepo, orderRepo }) {
    this.prisma = prisma;
    this.fulfilmentRepo = fulfilmentRepo;
    this.orderRepo = orderRepo;
  }

  /**
   * Vendor accepts an incoming order.
   */
  async acceptOrder({ vendorOrderId, changedByUserId = null }) {
    return this.orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus: 'ACCEPTED',
      changedByUserId,
      reason: 'Vendor accepted order for preparation',
    });
  }

  /**
   * Vendor rejects an incoming order.
   */
  async rejectOrder({ vendorOrderId, changedByUserId = null, reason }) {
    if (!reason) {
      throw new Error('Rejection reason is required');
    }
    return this.orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus: 'REJECTED',
      changedByUserId,
      reason,
    });
  }

  /**
   * Dispatch order with a 3PL delivery partner (e.g. Dunzo, Shadowfax).
   */
  async dispatchWithDeliveryPartner({
    vendorOrderId,
    branchId,
    providerName,
    pickupAddressSnapshot,
    dropAddressSnapshot,
    deliveryFeeCharged = 0,
    packageWeightKg = null,
  }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Create shipment and delivery task
      const result = await this.fulfilmentRepo.createShipmentWithDeliveryTask({
        vendorOrderId,
        branchId,
        providerName,
        pickupAddressSnapshot,
        dropAddressSnapshot,
        deliveryFeeCharged,
        packageWeightKg,
        tx,
      });

      // 2. Transition vendor order to READY_FOR_PICKUP
      await this.orderRepo.transitionVendorOrderStatus({
        vendorOrderId,
        newStatus: 'READY_FOR_PICKUP',
        reason: `Dispatched to 3PL partner ${providerName}`,
        tx,
      });

      return result;
    });
  }

  /**
   * Ingest a delivery tracking event from 3PL partner.
   * If event marks completion, transitions order to DELIVERED.
   */
  async ingestTrackingEvent({
    deliveryTaskId,
    providerEventId = null,
    eventType,
    status,
    latitude = null,
    longitude = null,
    description = null,
  }) {
    const trackingResult = await this.fulfilmentRepo.recordDeliveryTrackingEvent({
      deliveryTaskId,
      providerEventId,
      eventType,
      status,
      latitude,
      longitude,
      description,
    });

    if (trackingResult.isDuplicate) {
      return trackingResult;
    }

    // If delivery task reached DELIVERED state, transition the parent order
    if (status === 'DELIVERED') {
      const task = await this.prisma.deliveryTask.findUnique({
        where: { id: deliveryTaskId },
        include: { shipment: true },
      });

      if (task && task.shipment && task.shipment.vendorOrderId) {
        try {
          await this.orderRepo.transitionVendorOrderStatus({
            vendorOrderId: task.shipment.vendorOrderId,
            newStatus: 'DELIVERED',
            reason: `Confirmed delivered by 3PL tracking event (${deliveryTaskId})`,
          });
        } catch (_) {
          // May already be transitioned
        }
      }
    }

    return trackingResult;
  }

  /**
   * Request a grocery substitution adhering strictly to DEC-08 rules.
   */
  async requestGrocerySubstitution(params) {
    return this.fulfilmentRepo.createGrocerySubstitution(params);
  }

  /**
   * Customer approves or rejects a proposed grocery substitution.
   */
  async handleCustomerSubstitutionDecision(params) {
    return this.fulfilmentRepo.recordCustomerSubstitutionDecision(params);
  }
}

module.exports = FulfilmentService;
