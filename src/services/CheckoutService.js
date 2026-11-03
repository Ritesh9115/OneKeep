// =========================================================================
// ONE KEEP — Checkout Application Service
// Orchestrates multi-vendor cart, atomic stock reservations, and order splitting
// =========================================================================

const { Prisma } = require('@prisma/client');

class CheckoutService {
  /**
   * @param {Object} params
   * @param {import('@prisma/client').PrismaClient} params.prisma
   * @param {import('../repositories/CheckoutRepository')} params.checkoutRepo
   * @param {import('../repositories/OrderRepository')} params.orderRepo
   * @param {import('../repositories/InventoryRepository')} params.inventoryRepo
   */
  constructor({ prisma, checkoutRepo, orderRepo, inventoryRepo }) {
    this.prisma = prisma;
    this.checkoutRepo = checkoutRepo;
    this.orderRepo = orderRepo;
    this.inventoryRepo = inventoryRepo;
  }

  /**
   * Create or retrieve active cart.
   */
  async getOrCreateCart(params) {
    return this.checkoutRepo.getOrCreateCart(params);
  }

  /**
   * Add or update an item in cart with server-side price validation.
   */
  async addItemToCart(params) {
    return this.checkoutRepo.addItemToCart(params);
  }

  /**
   * Initialize a checkout session with atomic stock reservations.
   * Locks prices server-side, validates quantities, and reserves inventory with strict 5-min TTL.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.cartId]
   * @param {string} [params.shippingAddressId]
   * @param {string} [params.billingAddressId]
   * @param {Array<Object>} params.items - [{ listingVariantId, quantity, vendorId, branchId }]
   * @param {number|string} [params.deliveryFeeAmount=0]
   * @param {number|string} [params.discountAmount=0]
   * @param {number} [params.reservationTtlMinutes=5]
   */
  async initiateCheckout({
    userId,
    cartId = null,
    shippingAddressId = null,
    billingAddressId = null,
    items,
    deliveryFeeAmount = 0,
    discountAmount = 0,
    reservationTtlMinutes = 5,
  }) {
    if (!items || items.length === 0) {
      throw new Error('Checkout requires at least one item');
    }

    // Run inside interactive transaction to guarantee atomicity between checkout session and stock reservations
    return this.prisma.$transaction(async (tx) => {
      // 1. Create Checkout Session with frozen price snapshots
      const session = await this.checkoutRepo.createCheckoutSession({
        userId,
        cartId,
        shippingAddressId,
        billingAddressId,
        items,
        deliveryFeeAmount,
        discountAmount,
        ttlMinutes: reservationTtlMinutes,
        tx,
      });

      // 2. Atomically reserve inventory for each checkout item
      const reservations = [];
      for (const item of session.items) {
        const reservation = await this.inventoryRepo.atomicReserveStock({
          branchId: item.branchId,
          listingVariantId: item.listingVariantId,
          quantity: item.quantity,
          cartId: session.id, // Using checkout session ID as checkout session reference
          ttlMinutes: reservationTtlMinutes,
          tx,
        });

        if (!reservation || reservation.success === false) {
          throw new Error(
            `INSUFFICIENT_STOCK: Failed to reserve stock for item ${item.itemTitleSnapshot || item.listingVariantId}: ${reservation?.error || 'INSUFFICIENT_STOCK'}`
          );
        }
        reservations.push(reservation);
      }

      return {
        checkoutSession: session,
        reservations,
      };
    });
  }

  /**
   * Convert an active checkout session into decomposed customer and vendor orders.
   * 
   * @param {Object} params
   * @param {string} params.checkoutSessionId
   */
  async placeOrderFromCheckout({ checkoutSessionId }) {
    return this.prisma.$transaction(async (tx) => {
      return this.orderRepo.createSplitOrdersFromCheckout({
        checkoutSessionId,
        tx,
      });
    });
  }
}

module.exports = CheckoutService;
