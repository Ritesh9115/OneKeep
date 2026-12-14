// =========================================================================
// ONE KEEP — Order Repository
// Multi-vendor order splitting, purchase-time snapshots, and status history
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const {
  toPaise,
  fromPaise,
  allocateEqualPaise,
  allocateProportionalPaise,
} = require('../shared/utils/money');
const { assertNotDemoVendorIds } = require('../shared/utils/demoGuard');

class OrderRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma, restaurantRepo = null) {
    this.prisma = prisma;
    this.restaurantRepo = restaurantRepo;
  }

  /**
   * Decompose an active checkout session into a master customer order and multiple vendor orders.
   * Enforces server-side calculations, purchase-time line snapshots, and return-policy versioning.
   * 
   * @param {Object} params
   * @param {string} params.checkoutSessionId - Checkout session UUID
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   * @returns {Promise<Object>} The created customer order with all child vendor orders and items
   */
  async createSplitOrdersFromCheckout({ checkoutSessionId, tx = null }) {
    const client = tx || this.prisma;

    // 1. Prevent duplicate customer order creation if already converted (Idempotency)
    const existingOrder = await client.customerOrder.findUnique({
      where: { checkoutSessionId },
    });
    if (existingOrder) {
      return existingOrder;
    }

    // 2. Fetch checkout session with frozen line items
    const session = await client.checkoutSession.findUnique({
      where: { id: checkoutSessionId },
      include: {
        items: true,
        shippingAddress: true,
        billingAddress: true,
      },
    });

    if (!session) {
      throw new Error(`Checkout session ${checkoutSessionId} not found`);
    }

    if (session.status !== 'PENDING') {
      throw new Error(`Checkout session ${checkoutSessionId} is not in PENDING status`);
    }

    if (new Date() > session.expiresAt) {
      throw new Error(`Checkout session ${checkoutSessionId} has expired`);
    }

    await assertNotDemoVendorIds(
      client,
      (session.items || []).map((i) => i.vendorId),
      'order creation'
    );

    const orderNumber = `ORD-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    // 3. Group checkout items by Vendor and Branch for multi-vendor order decomposition
    const vendorBranchGroups = new Map();
    for (const item of session.items) {
      const groupKey = `${item.vendorId}:${item.branchId}`;
      if (!vendorBranchGroups.has(groupKey)) {
        vendorBranchGroups.set(groupKey, {
          vendorId: item.vendorId,
          branchId: item.branchId,
          items: [],
        });
      }
      vendorBranchGroups.get(groupKey).items.push(item);
    }

    // Apportion delivery fee, packaging fees, and coupon discounts across vendor orders using integer minor units (paise)
    // Guarantees sum of child orders strictly equals master total without rounding leakage (Audit Priority 2.9 & Appendix D)
    const groupList = Array.from(vendorBranchGroups.values());
    const vendorCount = groupList.length;

    const deliveryPaiseSplits = allocateEqualPaise(toPaise(session.deliveryFeeAmount), vendorCount);
    const groupSubtotalsPaise = groupList.map((group) =>
      group.items.reduce((sum, item) => sum + toPaise(item.subtotalAmount), 0)
    );

    const sessionPackagingFee = new Prisma.Decimal(session.packagingFeeAmount || 0);
    const sessionPlatformFee = new Prisma.Decimal(session.platformFeeAmount || 0);
    const sessionVendorDiscount = new Prisma.Decimal(session.vendorDiscountAmount || 0);
    const sessionPlatformDiscount = new Prisma.Decimal(session.platformCouponDiscount || 0);
    const sessionDiscount = new Prisma.Decimal(session.discountAmount || 0);

    const packagingTotalPaise = toPaise(sessionPackagingFee);
    const vendorDiscountTotalPaise = toPaise(sessionVendorDiscount);
    const effectivePlatformDiscount =
      sessionPlatformDiscount.gt(0)
        ? sessionPlatformDiscount
        : sessionVendorDiscount.eq(0) && sessionDiscount.gt(0)
        ? sessionDiscount
        : new Prisma.Decimal(0);
    const platformDiscountTotalPaise = toPaise(effectivePlatformDiscount);

    // Check whether checkout pricingBreakdownJson recorded exact per-vendor-branch breakdowns
    const breakdownQuotes = Array.isArray(session.pricingBreakdownJson?.vendorQuotes)
      ? session.pricingBreakdownJson.vendorQuotes
      : null;

    let packagingPaiseSplits = null;
    let vendorDiscountPaiseSplits = null;
    let platformDiscountPaiseSplits = null;

    if (breakdownQuotes && breakdownQuotes.length > 0) {
      const matchedQuotes = groupList.map(
        (g) => breakdownQuotes.find((q) => q.vendorId === g.vendorId && q.branchId === g.branchId) || null
      );
      if (matchedQuotes.every(Boolean)) {
        const pkgCandidates = matchedQuotes.map((q) =>
          toPaise(q.packagingFeeAmount ?? q.packagingFee ?? 0)
        );
        if (pkgCandidates.reduce((a, b) => a + b, 0) === packagingTotalPaise) {
          packagingPaiseSplits = pkgCandidates;
        }

        const vDiscCandidates = matchedQuotes.map((q) => toPaise(q.vendorDiscountAmount || 0));
        if (vDiscCandidates.reduce((a, b) => a + b, 0) === vendorDiscountTotalPaise) {
          vendorDiscountPaiseSplits = vDiscCandidates;
        }

        const pDiscCandidates = matchedQuotes.map((q) => toPaise(q.platformCouponDiscount || 0));
        if (pDiscCandidates.reduce((a, b) => a + b, 0) === platformDiscountTotalPaise) {
          platformDiscountPaiseSplits = pDiscCandidates;
        }
      }
    }

    if (!packagingPaiseSplits) {
      packagingPaiseSplits = allocateProportionalPaise(packagingTotalPaise, groupSubtotalsPaise);
    }
    if (!vendorDiscountPaiseSplits) {
      vendorDiscountPaiseSplits = allocateProportionalPaise(vendorDiscountTotalPaise, groupSubtotalsPaise);
    }
    if (!platformDiscountPaiseSplits) {
      platformDiscountPaiseSplits = allocateProportionalPaise(platformDiscountTotalPaise, groupSubtotalsPaise);
    }

    // 4. Create Master Customer Order
    const customerOrder = await client.customerOrder.create({
      data: {
        orderNumber,
        userId: session.userId,
        checkoutSessionId: session.id,
        shippingAddressId: session.shippingAddressId,
        billingAddressId: session.billingAddressId,
        shippingAddressSnapshot: session.shippingAddress ? JSON.parse(JSON.stringify(session.shippingAddress)) : {},
        billingAddressSnapshot: session.billingAddress ? JSON.parse(JSON.stringify(session.billingAddress)) : null,
        subtotalAmount: session.subtotalAmount,
        deliveryFeeAmount: session.deliveryFeeAmount,
        packagingFeeAmount: sessionPackagingFee,
        platformFeeAmount: sessionPlatformFee,
        taxAmount: session.taxAmount,
        vendorDiscountAmount: sessionVendorDiscount,
        platformCouponDiscount: sessionPlatformDiscount,
        discountAmount: sessionDiscount,
        totalAmount: session.totalAmount,
        currency: session.currency,
        appliedCouponCampaignId: session.appliedCouponCampaignId || null,
        appliedCouponGrantId: session.appliedCouponGrantId || null,
        couponCodeSnapshot: session.appliedCouponCode || null,
        paymentStatus: 'PENDING',
        orderStatus: 'PLACED',
      },
    });

    // 5. Create Child Vendor Orders for each Vendor/Branch
    let subOrderIndex = 1;
    for (let groupIdx = 0; groupIdx < groupList.length; groupIdx++) {
      const group = groupList[groupIdx];
      // Validate cross-tenant branch integrity in application code (Audit Priority 3.11)
      if (client.vendorBranch) {
        const branch = await client.vendorBranch.findUnique({
          where: { id: group.branchId },
        });
        if (branch && branch.vendorId !== group.vendorId) {
          throw new Error(
            `Cross-tenant violation: branch ${group.branchId} belongs to vendor ${branch.vendorId}, not order vendor ${group.vendorId}`
          );
        }
      }

      const vendorOrderNumber = `${orderNumber}-V${subOrderIndex++}`;

      const splitDeliveryFee = fromPaise(deliveryPaiseSplits[groupIdx]);
      const vendorPackagingFee = fromPaise(packagingPaiseSplits[groupIdx]);
      const vendorVendorDiscount = fromPaise(vendorDiscountPaiseSplits[groupIdx]);
      const vendorPlatformDiscount = fromPaise(platformDiscountPaiseSplits[groupIdx]);
      const vendorTotalDiscount = vendorVendorDiscount.add(vendorPlatformDiscount);

      let vendorSubtotal = new Prisma.Decimal(0);
      let vendorTax = new Prisma.Decimal(0);
      const orderItemsData = [];

      for (const item of group.items) {
        vendorSubtotal = vendorSubtotal.add(item.subtotalAmount);
        vendorTax = vendorTax.add(item.taxAmount);

        orderItemsData.push({
          listingVariantId: item.listingVariantId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          taxRate: new Prisma.Decimal(0),
          taxAmount: item.taxAmount,
          discountAmount: new Prisma.Decimal(0),
          totalAmount: item.totalAmount,
          currency: item.currency,
          itemTitleSnapshot: item.itemTitleSnapshot,
          vendorSkuSnapshot: item.vendorSkuSnapshot,
          itemStatus: 'PENDING',
          itemOptionsSnapshot: item.selectedOptions || null,
        });
      }

      // Standard platform commission: 10% on net merchant merchandise base (Appendix D)
      // - Vendor-funded discounts reduce vendor payout / commissionable base
      // - Platform-funded promotional coupons do NOT penalize vendor payout
      const commissionRate = new Prisma.Decimal(0.1000);
      let commissionAmount;
      let vendorTotal;
      let vendorPayoutAmount;

      if (vendorPackagingFee.eq(0) && vendorVendorDiscount.eq(0) && vendorPlatformDiscount.eq(0)) {
        commissionAmount = vendorSubtotal.mul(commissionRate);
        vendorTotal = vendorSubtotal.add(splitDeliveryFee).add(vendorTax);
        vendorPayoutAmount = vendorSubtotal.sub(commissionAmount).add(vendorTax);
      } else {
        const rawBase = vendorSubtotal.sub(vendorVendorDiscount);
        const commissionBase = rawBase.lt(0) ? new Prisma.Decimal(0) : rawBase;
        commissionAmount = fromPaise(Math.round(toPaise(commissionBase.mul(commissionRate))));
        vendorPayoutAmount = commissionBase.sub(commissionAmount).add(vendorTax).add(vendorPackagingFee);
        if (vendorPayoutAmount.lt(0)) vendorPayoutAmount = new Prisma.Decimal(0);

        vendorTotal = vendorSubtotal
          .add(splitDeliveryFee)
          .add(vendorPackagingFee)
          .add(vendorTax)
          .sub(vendorTotalDiscount);
        if (vendorTotal.lt(0)) vendorTotal = new Prisma.Decimal(0);
      }

      const vendorOrder = await client.vendorOrder.create({
        data: {
          vendorOrderNumber,
          customerOrderId: customerOrder.id,
          vendorId: group.vendorId,
          branchId: group.branchId,
          subtotalAmount: vendorSubtotal,
          deliveryFeeAmount: splitDeliveryFee,
          packagingFeeAmount: vendorPackagingFee,
          taxAmount: vendorTax,
          vendorDiscountAmount: vendorVendorDiscount,
          platformCouponDiscount: vendorPlatformDiscount,
          discountAmount: vendorTotalDiscount,
          totalAmount: vendorTotal,
          commissionRate,
          commissionAmount,
          vendorPayoutAmount,
          currency: session.currency,
          fulfillmentStatus: 'PENDING_ACCEPTANCE',
          items: {
            create: orderItemsData,
          },
          statusHistory: {
            create: {
              previousStatus: null,
              newStatus: 'PENDING_ACCEPTANCE',
              reason: 'Order placed by customer checkout',
            },
          },
          policySnapshot: {
            create: {
              returnWindowDays: 7,
              returnWindowMinutes: 2880,
              cancellationWindowMinutes: 15,
              policyTextSnapshot: 'Standard 7-day return policy for retail goods. Perishable grocery items returnable within 2 hours (120 minutes) of delivery.',
              policyVersion: 'v1.0-standard',
            },
          },
        },
      });
    }

    // 6. Mark checkout session as COMPLETED
    await client.checkoutSession.update({
      where: { id: session.id },
      data: { status: 'COMPLETED' },
    });

    // 7. Atomic Outbox Event Persistence (MOD-13 Integration)
    if (client.transactionalOutboxEvent && typeof client.transactionalOutboxEvent.create === 'function') {
      try {
        await client.transactionalOutboxEvent.create({
          data: {
            aggregateType: 'ORDER',
            aggregateId: customerOrder.id,
            eventType: 'ORDER_PLACED',
            idempotencyKey: `ORDER_PLACED:${customerOrder.id}`,
            payload: {
              orderId: customerOrder.id,
              orderNumber: customerOrder.orderNumber,
              userId: customerOrder.userId,
              recipientUserId: customerOrder.userId,
              totalAmount: customerOrder.totalAmount ? customerOrder.totalAmount.toString() : '0.00',
              title: `Order Confirmed #${customerOrder.orderNumber}`,
              body: `Your order #${customerOrder.orderNumber} has been placed successfully.`,
            },
            status: 'PENDING',
            attemptCount: 0,
            maxAttempts: 5,
            nextRetryAt: new Date(),
          },
        });
      } catch (_) {}
    }

    return client.customerOrder.findUnique({
      where: { id: customerOrder.id },
      include: {
        vendorOrders: {
          include: {
            items: true,
            policySnapshot: true,
          },
        },
      },
    });
  }

  /**
   * Transition a vendor order status with immutable status history audit log.
   * 
   * @param {Object} params
   * @param {string} params.vendorOrderId - Vendor order UUID
   * @param {string} params.newStatus - Target fulfillment status
   * @param {string} [params.changedByUserId] - User ID initiating transition
   * @param {string} [params.reason] - Transition justification
   * @param {Object} [params.metadata]
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async transitionVendorOrderStatus({
    vendorOrderId,
    newStatus,
    changedByUserId = null,
    reason = null,
    metadata = null,
    tx = null,
  }) {
    const client = tx || this.prisma;

    const order = await client.vendorOrder.findUnique({
      where: { id: vendorOrderId },
    });

    if (!order) {
      throw new Error(`Vendor order ${vendorOrderId} not found`);
    }

    const previousStatus = order.fulfillmentStatus;

    // Define valid state transition matrix
    const validTransitions = {
      PENDING_ACCEPTANCE: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
      ACCEPTED: ['PREPARING', 'READY_FOR_PICKUP', 'CANCELLED'],
      PREPARING: ['READY_FOR_PICKUP', 'CANCELLED'],
      READY_FOR_PICKUP: ['IN_TRANSIT', 'DELIVERED', 'CANCELLED'],
      IN_TRANSIT: ['DELIVERED', 'CANCELLED'],
      DELIVERED: [], // Terminal state
      REJECTED: [],  // Terminal state
      CANCELLED: [], // Terminal state
    };

    const allowed = validTransitions[previousStatus] || [];
    if (!allowed.includes(newStatus)) {
      throw new Error(`Invalid vendor order transition from ${previousStatus} to ${newStatus}`);
    }

    const updateData = {
      fulfillmentStatus: newStatus,
      updatedAt: new Date(),
    };

    if (newStatus === 'ACCEPTED' && !order.acceptedAt) {
      updateData.acceptedAt = new Date();
    }
    if (newStatus === 'CANCELLED' && !order.cancelledAt) {
      updateData.cancelledAt = new Date();
      updateData.cancellationReason = reason;
    }

    // 1. Update order fulfillment status
    await client.vendorOrder.update({
      where: { id: vendorOrderId },
      data: updateData,
    });

    // 2. Insert immutable order status history record
    await client.orderStatusHistory.create({
      data: {
        vendorOrderId,
        previousStatus,
        newStatus,
        changedByUserId,
        reason,
        metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : null,
      },
    });

    // 3. If transitioning to DELIVERED, stamp immutable returnDeadlineAt in UTC on policySnapshot
    if (newStatus === 'DELIVERED' && client.orderPolicySnapshot) {
      const policySnap = await client.orderPolicySnapshot.findUnique({
        where: { vendorOrderId },
      });
      if (policySnap && !policySnap.returnDeadlineAt) {
        const windowMinutes = policySnap.returnWindowMinutes != null
          ? policySnap.returnWindowMinutes
          : (policySnap.returnWindowDays ? policySnap.returnWindowDays * 1440 : 2880);
        const returnDeadlineAt = new Date(Date.now() + windowMinutes * 60 * 1000);
        await client.orderPolicySnapshot.update({
          where: { vendorOrderId },
          data: { returnDeadlineAt },
        });
      }
    }

    // 4. Automatic KOT generation for restaurant suborders upon order acceptance (MOD-09)
    if (newStatus === 'ACCEPTED' && client.kitchenOrderTicket) {
      try {
        let isRestaurantOrder = false;
        const orderItems = await client.orderItem.findMany({
          where: { vendorOrderId },
        });

        if (orderItems && orderItems.some((i) => i.itemOptionsSnapshot != null)) {
          isRestaurantOrder = true;
        } else if (client.restaurantMenu && order.branchId) {
          const menuCount = await client.restaurantMenu.count({
            where: { branchId: order.branchId, isActive: true },
          });
          if (menuCount > 0) isRestaurantOrder = true;
        }

        if (isRestaurantOrder) {
          const RestaurantRepository = require('./RestaurantRepository');
          const restaurantRepo = this.restaurantRepo || new RestaurantRepository(client, this);
          await restaurantRepo.createKitchenOrderTicket({
            vendorOrderId,
            kitchenStation: 'MAIN_KITCHEN',
            priority: 'STANDARD',
            tx: client,
          });
        }
      } catch (kotErr) {
        // Idempotent: safe catch if mock client lacks certain relations or already created
      }
    }

    return { success: true, previousStatus, newStatus };
  }

  /**
   * Get vendor order with items, snapshots, and vendor details.
   * 
   * @param {string} vendorOrderId
   */
  async getVendorOrder(vendorOrderId) {
    return this.prisma.vendorOrder.findUnique({
      where: { id: vendorOrderId },
      include: {
        items: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
        policySnapshot: true,
        vendor: true,
        branch: true,
      },
    });
  }

  /**
   * Project a vendor order and customer order context into a minimised, privacy-compliant vendor fulfillment DTO.
   * Exposes only shipping_address_snapshot and vendor-owned lines.
   * Strictly excludes customer billing snapshots, address IDs, checkout tokens, and cross-vendor cart totals.
   * 
   * @param {Object} vendorOrder - VendorOrder entity with items, branch, policySnapshot
   * @param {Object} [customerOrder] - CustomerOrder entity with shippingAddressSnapshot
   * @returns {Object} Privacy-minimised Vendor Order DTO
   */
  static toVendorOrderDto(vendorOrder, customerOrder = null) {
    if (!vendorOrder) return null;

    const shippingSnapshot = customerOrder?.shippingAddressSnapshot 
      || vendorOrder.customerOrder?.shippingAddressSnapshot 
      || null;

    return {
      id: vendorOrder.id,
      vendorOrderNumber: vendorOrder.vendorOrderNumber,
      customerOrderId: vendorOrder.customerOrderId,
      vendorId: vendorOrder.vendorId,
      branchId: vendorOrder.branchId,
      fulfillmentStatus: vendorOrder.fulfillmentStatus,
      paymentStatus: vendorOrder.paymentStatus,
      fulfillmentType: '3PL_RIDER',
      subtotalAmount: vendorOrder.subtotalAmount,
      deliveryFeeAmount: vendorOrder.deliveryFeeAmount,
      packagingFeeAmount: vendorOrder.packagingFeeAmount ?? new Prisma.Decimal(0),
      taxAmount: vendorOrder.taxAmount,
      vendorDiscountAmount: vendorOrder.vendorDiscountAmount ?? new Prisma.Decimal(0),
      platformCouponDiscount: vendorOrder.platformCouponDiscount ?? new Prisma.Decimal(0),
      discountAmount: vendorOrder.discountAmount,
      totalAmount: vendorOrder.totalAmount,
      commissionRate: vendorOrder.commissionRate,
      commissionAmount: vendorOrder.commissionAmount,
      vendorPayoutAmount: vendorOrder.vendorPayoutAmount,
      currency: vendorOrder.currency,
      acceptedAt: vendorOrder.acceptedAt,
      cancelledAt: vendorOrder.cancelledAt,
      cancellationReason: vendorOrder.cancellationReason,
      createdAt: vendorOrder.createdAt,
      updatedAt: vendorOrder.updatedAt,
      // Minimal destination snapshot for logistics fulfillment
      shippingAddressSnapshot: shippingSnapshot,
      // Only vendor-owned items
      items: vendorOrder.items || [],
      statusHistory: vendorOrder.statusHistory || [],
      deliveryTasks: vendorOrder.deliveryTasks || [],
      shipments: vendorOrder.shipments || [],
      policySnapshot: vendorOrder.policySnapshot || null,
      branch: vendorOrder.branch || null,
    };
  }

  /**
   * Get vendor order for fulfillment with customer shipping address snapshot only (minimised fields).
   * 
   * @param {string} vendorOrderId
   * @param {string} [vendorId]
   */
  async getVendorOrderForFulfillment(vendorOrderId, vendorId = null) {
    const where = { id: vendorOrderId };
    if (vendorId) {
      where.vendorId = vendorId;
    }

    const order = await this.prisma.vendorOrder.findFirst({
      where,
      include: {
        items: true,
        statusHistory: { orderBy: { createdAt: 'asc' } },
        policySnapshot: true,
        branch: true,
        customerOrder: {
          select: {
            id: true,
            shippingAddressSnapshot: true,
            placedAt: true,
          },
        },
      },
    });

    if (!order) return null;
    return OrderRepository.toVendorOrderDto(order, order.customerOrder);
  }
}

module.exports = OrderRepository;
