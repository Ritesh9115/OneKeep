// =========================================================================
// ONE KEEP — Inventory Repository & Concurrency Lock Manager
// Guarantees atomic checkouts, 5-minute reservations, and audit ledger entries
// =========================================================================

const { Prisma } = require('@prisma/client');

class InventoryRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Atomically reserve stock for an active checkout session without overselling.
   * Enforces 5-minute TTL and atomic balance update in a single transaction.
   * 
   * @param {Object} params
   * @param {string} params.branchId - Branch UUID
   * @param {string} params.listingVariantId - Listing variant (SKU) UUID
   * @param {number|string} params.requestedQty - Quantity to lock (e.g. 2.000)
   * @param {string} params.checkoutSessionId - Part 2 Checkout Session correlation ID
   * @param {string} [params.userId] - Customer User UUID
   * @param {number} [params.ttlMinutes=5] - Reservation time-to-live
   * @returns {Promise<{success: boolean, reservationId?: string, error?: string}>}
   */
  async atomicReserveStock({
    branchId,
    listingVariantId,
    requestedQty,
    checkoutSessionId,
    userId = null,
    ttlMinutes = 5,
  }) {
    const qtyDecimal = new Prisma.Decimal(requestedQty);
    if (qtyDecimal.lte(0)) {
      throw new Error('Requested reservation quantity must be positive');
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Atomically increment reserved_qty only if available stock is sufficient
      const updatedRows = await tx.$executeRaw`
        UPDATE inventory_balances
        SET 
          reserved_qty = reserved_qty + ${qtyDecimal},
          updated_at = CURRENT_TIMESTAMP
        WHERE branch_id = ${branchId}::uuid
          AND listing_variant_id = ${listingVariantId}::uuid
          AND (on_hand_qty - reserved_qty) >= ${qtyDecimal};
      `;

      if (updatedRows === 0) {
        return {
          success: false,
          error: 'INSUFFICIENT_STOCK',
        };
      }

      // 2. Create the 5-minute stock reservation record
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
      const reservation = await tx.stockReservation.create({
        data: {
          branchId,
          listingVariantId,
          quantity: qtyDecimal,
          reservationStatus: 'PENDING',
          checkoutSessionId,
          userId,
          expiresAt,
        },
      });

      return {
        success: true,
        reservationId: reservation.id,
        expiresAt: reservation.expiresAt,
      };
    });
  }

  /**
   * Transition a pending reservation to CONSUMED upon successful order payment,
   * decrementing both on_hand_qty and reserved_qty, and creating an immutable movement.
   * 
   * @param {Object} params
   * @param {string} params.reservationId
   * @param {string} params.referenceOrderId - Order ID
   * @param {string} [params.performedByUserId]
   */
  async consumeReservation({ reservationId, referenceOrderId, performedByUserId = null }) {
    return this.prisma.$transaction(async (tx) => {
      const reservation = await tx.stockReservation.findUnique({
        where: { id: reservationId },
      });

      if (!reservation || reservation.reservationStatus !== 'PENDING') {
        throw new Error('Reservation is not in a valid PENDING state for consumption');
      }

      // Update reservation state
      await tx.stockReservation.update({
        where: { id: reservationId },
        data: {
          reservationStatus: 'CONSUMED',
          consumedAt: new Date(),
        },
      });

      // Atomically decrement both on-hand and reserved stock
      await tx.$executeRaw`
        UPDATE inventory_balances
        SET 
          on_hand_qty = on_hand_qty - ${reservation.quantity},
          reserved_qty = reserved_qty - ${reservation.quantity},
          last_movement_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE branch_id = ${reservation.branchId}::uuid
          AND listing_variant_id = ${reservation.listingVariantId}::uuid;
      `;

      // Read current balance after update for audit record
      const balance = await tx.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId: reservation.branchId,
            listingVariantId: reservation.listingVariantId,
          },
        },
      });

      // Write immutable movement ledger
      await tx.inventoryMovement.create({
        data: {
          branchId: reservation.branchId,
          listingVariantId: reservation.listingVariantId,
          movementType: 'ONLINE_SALE_CONSUME',
          quantityDelta: new Prisma.Decimal(reservation.quantity).negated(),
          balanceAfterOnHand: balance.onHandQty,
          balanceAfterReserved: balance.reservedQty,
          referenceDocumentType: 'ORDER',
          referenceDocumentId: referenceOrderId,
          reason: `Fulfilled checkout reservation ${reservationId}`,
          performedByUserId,
        },
      });

      return { success: true };
    });
  }

  /**
   * Background reaper job: Release all expired pending stock reservations back into available inventory.
   * @returns {Promise<{releasedCount: number}>}
   */
  async releaseExpiredReservations() {
    return this.prisma.$transaction(async (tx) => {
      // Find all expired pending reservations
      const expired = await tx.stockReservation.findMany({
        where: {
          reservationStatus: 'PENDING',
          expiresAt: { lt: new Date() },
        },
        take: 200, // Batch limit for safe lock duration
      });

      if (expired.length === 0) return { releasedCount: 0 };

      for (const res of expired) {
        // Mark reservation expired
        await tx.stockReservation.update({
          where: { id: res.id },
          data: {
            reservationStatus: 'RELEASED_EXPIRED',
            releasedAt: new Date(),
          },
        });

        // Decrement reserved_qty to return stock to available pool
        await tx.$executeRaw`
          UPDATE inventory_balances
          SET 
            reserved_qty = GREATEST(0, reserved_qty - ${res.quantity}),
            updated_at = CURRENT_TIMESTAMP
          WHERE branch_id = ${res.branchId}::uuid
            AND listing_variant_id = ${res.listingVariantId}::uuid;
        `;
      }

      return { releasedCount: expired.length };
    });
  }
}

module.exports = InventoryRepository;
