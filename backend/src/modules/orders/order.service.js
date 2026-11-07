// =========================================================================
// WYNKIE — Order Domain Service (Part 6)
// Customer master orders, vendor suborders, independent acceptance/rejection,
// status state machine, grocery substitutions, and partial refunds
// =========================================================================

const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const {
  OrderRepository,
  InventoryRepository,
  PaymentRepository,
  LedgerRepository,
} = require('../../repositories');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class OrderService {
  /**
   * @param {Object} [deps]
   * @param {OrderRepository} [deps.orderRepo]
   * @param {InventoryRepository} [deps.inventoryRepo]
   * @param {PaymentRepository} [deps.paymentRepo]
   * @param {LedgerRepository} [deps.ledgerRepo]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.orderRepo = deps.orderRepo || new OrderRepository(prisma);
    this.inventoryRepo = deps.inventoryRepo || new InventoryRepository(prisma);
    this.paymentRepo = deps.paymentRepo || new PaymentRepository(prisma);
    this.ledgerRepo = deps.ledgerRepo || new LedgerRepository(prisma);
  }

  // ==========================================
  // 1. CUSTOMER ORDER OPERATIONS
  // ==========================================

  /**
   * Retrieves paginated customer orders for authenticated user.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.status]
   * @param {number} [params.limit=20]
   * @param {number} [params.offset=0]
   */
  async getCustomerOrders({ userId, status = null, limit = 20, offset = 0 }) {
    const where = { userId };
    if (status) where.orderStatus = status;

    const [orders, total] = await Promise.all([
      this.prisma.customerOrder.findMany({
        where,
        include: {
          vendorOrders: {
            include: {
              items: true,
              branch: { select: { id: true, branchName: true } },
              vendor: { select: { id: true, tradeName: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Number(limit) || 20, 100),
        skip: Math.max(Number(offset) || 0, 0),
      }),
      this.prisma.customerOrder.count({ where }),
    ]);

    return { orders, total, limit, offset };
  }

  /**
   * Retrieves single customer order with full hierarchy, verifying ownership.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.orderId
   */
  async getCustomerOrderById({ userId, orderId }) {
    const order = await this.prisma.customerOrder.findUnique({
      where: { id: orderId },
      include: {
        vendorOrders: {
          include: {
            items: {
              include: {
                listingVariant: {
                  select: { id: true, variantTitle: true, sku: true },
                },
                grocerySubstitutions: {
                  include: { proposedVariant: true },
                },
              },
            },
            statusHistory: { orderBy: { createdAt: 'asc' } },
            policySnapshot: true,
            branch: { select: { id: true, branchName: true, phoneNumber: true } },
            vendor: { select: { id: true, tradeName: true, phone: true } },
          },
        },
        paymentIntents: { orderBy: { createdAt: 'desc' } },
        shippingAddress: true,
      },
    });

    if (!order) {
      throw new AppError('Order not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (order.userId !== userId) {
      throw new AppError('Access denied to order', 403, ErrorCodes.FORBIDDEN);
    }

    return order;
  }

  /**
   * Cancels customer order within cancellation window.
   * Releases stock reservations if active, initiates refund if captured, and updates status.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.orderId
   * @param {string} params.reason
   */
  async cancelCustomerOrder({ userId, orderId, reason }) {
    const order = await this.prisma.customerOrder.findUnique({
      where: { id: orderId },
      include: {
        vendorOrders: {
          include: { policySnapshot: true },
        },
        paymentIntents: {
          where: { status: 'SUCCEEDED' },
        },
      },
    });

    if (!order) {
      throw new AppError('Order not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (order.userId !== userId) {
      throw new AppError('Access denied to order', 403, ErrorCodes.FORBIDDEN);
    }

    // Check cancellation eligibility: cannot cancel if already delivered or cancelled
    if (order.orderStatus === 'CANCELLED' || order.orderStatus === 'DELIVERED') {
      throw new AppError(
        `Cannot cancel order in status ${order.orderStatus}`,
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    // Check if any vendor suborder is already dispatched / delivered
    const nonCancellableSuborder = order.vendorOrders.find((vo) =>
      ['IN_TRANSIT', 'DELIVERED'].includes(vo.fulfillmentStatus)
    );
    if (nonCancellableSuborder) {
      throw new AppError(
        `Cannot cancel entire order: suborder ${nonCancellableSuborder.vendorOrderNumber} is already in transit or delivered`,
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Release any held stock reservations
      if (order.checkoutSessionId) {
        const reservations = await tx.stockReservation.findMany({
          where: {
            checkoutSessionId: order.checkoutSessionId,
            reservationStatus: { in: ['PENDING', 'ORDER_COMMITTED'] },
          },
        });

        for (const res of reservations) {
          try {
            await this.inventoryRepo.cancelReservation({
              reservationId: res.id,
              userId,
              reason: `Customer cancelled order: ${reason}`,
              tx,
            });
          } catch (_) {
            // Ignore if already consumed or cancelled
          }
        }
      }

      // 2. Transition all child vendor orders to CANCELLED
      for (const vo of order.vendorOrders) {
        if (vo.fulfillmentStatus !== 'CANCELLED') {
          await this.orderRepo.transitionVendorOrderStatus({
            vendorOrderId: vo.id,
            newStatus: 'CANCELLED',
            changedByUserId: userId,
            reason: `Customer cancelled entire order: ${reason}`,
            tx,
          });
        }
      }

      // 3. Update customer order status
      const hasPaid = order.paymentIntents.length > 0;
      const updatedOrder = await tx.customerOrder.update({
        where: { id: order.id },
        data: {
          orderStatus: 'CANCELLED',
          paymentStatus: hasPaid ? 'REFUND_PENDING' : 'CANCELLED',
        },
      });

      return {
        success: true,
        customerOrderId: updatedOrder.id,
        orderStatus: updatedOrder.orderStatus,
        paymentStatus: updatedOrder.paymentStatus,
        refundQueued: hasPaid,
      };
    });
  }

  // ==========================================
  // 2. VENDOR SUBORDER OPERATIONS
  // ==========================================

  /**
   * Lists vendor suborders filtered by branch, status, etc.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} [params.branchId]
   * @param {string} [params.status]
   * @param {number} [params.limit=20]
   * @param {number} [params.offset=0]
   */
  async listVendorOrders({ vendorId, branchId = null, status = null, limit = 20, offset = 0 }) {
    const where = { vendorId };
    if (branchId) where.branchId = branchId;
    if (status) where.fulfillmentStatus = status;

    const [suborders, total] = await Promise.all([
      this.prisma.vendorOrder.findMany({
        where,
        include: {
          items: true,
          statusHistory: { orderBy: { createdAt: 'desc' }, take: 1 },
          branch: { select: { id: true, branchName: true } },
          customerOrder: {
            select: {
              id: true,
              orderNumber: true,
              placedAt: true,
              shippingAddressSnapshot: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(Number(limit) || 20, 100),
        skip: Math.max(Number(offset) || 0, 0),
      }),
      this.prisma.vendorOrder.count({ where }),
    ]);

    const projected = suborders.map((so) =>
      OrderRepository.toVendorOrderDto(so, so.customerOrder)
    );

    return { suborders: projected, total, limit, offset };
  }

  /**
   * Retrieves single vendor suborder with privacy minimization.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   */
  async getVendorOrder({ vendorId, vendorOrderId }) {
    const suborder = await this.orderRepo.getVendorOrderForFulfillment(vendorOrderId, vendorId);
    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }
    return suborder;
  }

  /**
   * Vendor accepts an incoming suborder.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.changedByUserId
   */
  async acceptVendorOrder({ vendorId, vendorOrderId, changedByUserId }) {
    const suborder = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, vendorId },
    });
    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    return this.orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus: 'ACCEPTED',
      changedByUserId,
      reason: 'Merchant accepted order for fulfillment',
    });
  }

  /**
   * Vendor rejects an incoming suborder.
   * Triggers automatic partial refund for this vendor's portion and releases held inventory.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.reason
   * @param {string} params.changedByUserId
   */
  async rejectVendorOrder({ vendorId, vendorOrderId, reason, changedByUserId }) {
    const suborder = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, vendorId },
      include: {
        customerOrder: {
          include: {
            paymentIntents: { where: { status: 'SUCCEEDED' }, orderBy: { createdAt: 'desc' } },
            vendorOrders: true,
          },
        },
        items: true,
      },
    });

    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (suborder.fulfillmentStatus !== 'PENDING_ACCEPTANCE') {
      throw new AppError(
        `Cannot reject order in status ${suborder.fulfillmentStatus}`,
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Transition vendor order to REJECTED
      await this.orderRepo.transitionVendorOrderStatus({
        vendorOrderId,
        newStatus: 'REJECTED',
        changedByUserId,
        reason: `Merchant rejected order: ${reason}`,
        tx,
      });

      // 2. Release held stock reservations for this vendor's items if any
      const customerOrder = suborder.customerOrder;
      if (customerOrder && customerOrder.checkoutSessionId) {
        const reservations = await tx.stockReservation.findMany({
          where: {
            checkoutSessionId: customerOrder.checkoutSessionId,
            branchId: suborder.branchId,
            reservationStatus: { in: ['PENDING', 'ORDER_COMMITTED'] },
          },
        });

        for (const res of reservations) {
          try {
            await this.inventoryRepo.cancelReservation({
              reservationId: res.id,
              userId: changedByUserId,
              reason: `Vendor rejected suborder: ${reason}`,
              tx,
            });
          } catch (_) {}
        }
      }

      // 3. Initiate partial refund record if master order was already paid
      let refund = null;
      const successfulPayment = customerOrder?.paymentIntents && customerOrder.paymentIntents[0];
      if (successfulPayment) {
        const refundNumber = `REF-${Date.now()}-${suborder.id.slice(0, 6).toUpperCase()}`;
        refund = await tx.refund.create({
          data: {
            refundNumber,
            vendorOrderId: suborder.id,
            paymentIntentId: successfulPayment.id,
            amount: suborder.totalAmount,
            currency: suborder.currency,
            reason: `Vendor rejection: ${reason}`,
            status: 'INITIATED',
            idempotencyKey: `ref_rej_${suborder.id}`,
            initiatedByUserId: changedByUserId,
          },
        });
      }

      // 4. If all sibling suborders under customerOrder are terminated, update master order status
      const siblingOrders = customerOrder?.vendorOrders || [];
      const allTerminated = siblingOrders.every(
        (vo) => vo.id === suborder.id || ['REJECTED', 'CANCELLED'].includes(vo.fulfillmentStatus)
      );

      if (allTerminated && customerOrder) {
        await tx.customerOrder.update({
          where: { id: customerOrder.id },
          data: {
            orderStatus: 'CANCELLED',
            paymentStatus: successfulPayment ? 'REFUND_PENDING' : 'CANCELLED',
          },
        });
      }

      return {
        success: true,
        vendorOrderId: suborder.id,
        fulfillmentStatus: 'REJECTED',
        refundInitiated: Boolean(refund),
        refundId: refund?.id || null,
        refundAmount: refund?.amount || null,
      };
    });
  }

  /**
   * Updates fulfillment status through valid state machine transitions:
   * ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> IN_TRANSIT -> DELIVERED
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.newStatus
   * @param {string} [params.reason]
   * @param {string} params.changedByUserId
   * @param {Object} [params.metadata]
   */
  async updateFulfillmentStatus({
    vendorId,
    vendorOrderId,
    newStatus,
    reason = null,
    changedByUserId,
    metadata = null,
  }) {
    const suborder = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, vendorId },
    });
    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    const result = await this.orderRepo.transitionVendorOrderStatus({
      vendorOrderId,
      newStatus,
      changedByUserId,
      reason,
      metadata,
    });

    // If delivered, check if all vendor suborders under parent order are delivered
    if (newStatus === 'DELIVERED') {
      const parent = await this.prisma.customerOrder.findUnique({
        where: { id: suborder.customerOrderId },
        include: { vendorOrders: true },
      });
      if (parent) {
        const allDelivered = parent.vendorOrders.every(
          (vo) => vo.id === suborder.id || vo.fulfillmentStatus === 'DELIVERED'
        );
        if (allDelivered) {
          await this.prisma.customerOrder.update({
            where: { id: parent.id },
            data: { orderStatus: 'DELIVERED' },
          });
        }
      }
    }

    return result;
  }

  /**
   * Proposes a grocery / variable-weight item substitution.
   * Calculates price difference and creates GrocerySubstitution entry.
   * 
   * @param {Object} params
   * @param {string} params.vendorId
   * @param {string} params.vendorOrderId
   * @param {string} params.orderItemId
   * @param {string} params.proposedVariantId
   * @param {string} [params.reason]
   * @param {string} params.changedByUserId
   */
  async proposeGrocerySubstitution({
    vendorId,
    vendorOrderId,
    orderItemId,
    proposedVariantId,
    reason = null,
    changedByUserId,
  }) {
    const suborder = await this.prisma.vendorOrder.findFirst({
      where: { id: vendorOrderId, vendorId },
      include: {
        items: { where: { id: orderItemId } },
      },
    });

    if (!suborder) {
      throw new AppError('Vendor suborder not found', 404, ErrorCodes.NOT_FOUND);
    }

    const orderItem = suborder.items && suborder.items[0];
    if (!orderItem) {
      throw new AppError('Order item not found in this vendor order', 404, ErrorCodes.NOT_FOUND);
    }

    const proposedVariant = await this.prisma.listingVariant.findUnique({
      where: { id: proposedVariantId },
      include: { listing: true },
    });

    if (!proposedVariant || !proposedVariant.isActive) {
      throw new AppError('Proposed substitution variant is invalid or inactive', 400, ErrorCodes.BAD_REQUEST);
    }

    if (proposedVariant.listing.vendorId !== vendorId) {
      throw new AppError('Cannot substitute with variant from another vendor', 403, ErrorCodes.FORBIDDEN);
    }

    const originalUnitPrice = new Prisma.Decimal(orderItem.unitPrice);
    const proposedUnitPrice = new Prisma.Decimal(proposedVariant.sellingPrice);
    const priceDifference = proposedUnitPrice.sub(originalUnitPrice);

    // Auto-approve if proposed variant is same price or cheaper
    const isAutoApproved = priceDifference.lte(0);
    const status = isAutoApproved ? 'AUTO_APPROVED' : 'PENDING_APPROVAL';

    const substitution = await this.prisma.grocerySubstitution.create({
      data: {
        orderItemId: orderItem.id,
        originalVariantId: orderItem.listingVariantId,
        proposedVariantId: proposedVariant.id,
        originalUnitPrice,
        proposedUnitPrice,
        priceDifference,
        status,
        autoApprovedReason: isAutoApproved ? 'Substitute price is equal to or less than original' : null,
      },
      include: {
        proposedVariant: { select: { id: true, variantTitle: true, sellingPrice: true } },
      },
    });

    return {
      success: true,
      substitution,
      status,
      priceDifference: priceDifference.toFixed(2),
    };
  }
}

module.exports = OrderService;

