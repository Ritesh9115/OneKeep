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
   * Enforces 5-minute TTL, atomic balance update, and RESERVATION_HOLD audit record in a single transaction.
   * 
   * @param {Object} params
   * @param {string} params.branchId - Branch UUID
   * @param {string} params.listingVariantId - Listing variant (SKU) UUID
   * @param {number|string} params.requestedQty - Quantity to lock (e.g. 2.000)
   * @param {string} params.checkoutSessionId - Part 2 Checkout Session correlation ID
   * @param {string} [params.userId] - Customer User UUID
   * @param {number} [params.ttlMinutes=5] - Reservation time-to-live
   * @returns {Promise<{success: boolean, reservationId?: string, expiresAt?: Date, error?: string}>}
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

      // 3. Read current balance for movement ledger
      const balance = await tx.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId,
            listingVariantId,
          },
        },
      });

      // 4. Log RESERVATION_HOLD in immutable movement ledger
      await tx.inventoryMovement.create({
        data: {
          branchId,
          listingVariantId,
          movementType: 'RESERVATION_HOLD',
          quantityDelta: new Prisma.Decimal(0),
          balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
          balanceAfterReserved: balance ? balance.reservedQty : qtyDecimal,
          referenceDocumentType: 'STOCK_RESERVATION',
          referenceDocumentId: reservation.id,
          reason: `Locked stock for checkout session ${checkoutSessionId}`,
          performedByUserId: userId,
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
   * Transition a pending reservation to CONSUMED upon successful order payment.
   * Uses an atomic conditional state transition to guarantee against double-consumption or race with expiry reaper.
   * Decrements both on_hand_qty and reserved_qty, and creates an immutable audit movement.
   * 
   * @param {Object} params
   * @param {string} params.reservationId - Stock reservation UUID
   * @param {string} params.referenceOrderId - Order ID
   * @param {string} [params.performedByUserId] - User ID initiating the consumption
   * @returns {Promise<{success: boolean}>}
   */
  async consumeReservation({ reservationId, referenceOrderId, performedByUserId = null }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch reservation details
      const reservation = await tx.stockReservation.findUnique({
        where: { id: reservationId },
      });

      if (!reservation) {
        throw new Error('Reservation not found');
      }

      // 2. Atomic conditional state transition: PENDING -> CONSUMED
      // Only the first transaction to run this update will succeed (updatedRows === 1)
      const updatedRows = await tx.$executeRaw`
        UPDATE stock_reservations
        SET 
          reservation_status = 'CONSUMED',
          consumed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${reservationId}::uuid
          AND reservation_status = 'PENDING';
      `;

      if (updatedRows === 0) {
        throw new Error('Reservation is not in a valid PENDING state for consumption');
      }

      // 3. Atomically decrement both on-hand and reserved stock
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

      // 4. Read current balance after update for audit record
      const balance = await tx.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId: reservation.branchId,
            listingVariantId: reservation.listingVariantId,
          },
        },
      });

      // 5. Write immutable movement ledger
      await tx.inventoryMovement.create({
        data: {
          branchId: reservation.branchId,
          listingVariantId: reservation.listingVariantId,
          movementType: 'ONLINE_SALE_CONSUME',
          quantityDelta: new Prisma.Decimal(reservation.quantity).negated(),
          balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
          balanceAfterReserved: balance ? balance.reservedQty : new Prisma.Decimal(0),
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
   * Cancel an active pending reservation (e.g. user abandoned or payment failed).
   * Atomically transitions status PENDING -> RELEASED_CANCELLED and releases reserved_qty.
   * 
   * @param {Object} params
   * @param {string} params.reservationId - Stock reservation UUID
   * @param {string} [params.userId] - User ID initiating the cancellation
   * @param {string} [params.reason='Checkout cancelled'] - Cancellation reason
   * @returns {Promise<{success: boolean}>}
   */
  async cancelReservation({ reservationId, userId = null, reason = 'Checkout cancelled' }) {
    return this.prisma.$transaction(async (tx) => {
      const reservation = await tx.stockReservation.findUnique({
        where: { id: reservationId },
      });

      if (!reservation) {
        throw new Error('Reservation not found');
      }

      // 1. Atomic conditional state transition: PENDING -> RELEASED_CANCELLED
      const updatedRows = await tx.$executeRaw`
        UPDATE stock_reservations
        SET 
          reservation_status = 'RELEASED_CANCELLED',
          released_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${reservationId}::uuid
          AND reservation_status = 'PENDING';
      `;

      if (updatedRows === 0) {
        throw new Error('Reservation is not in a valid PENDING state for cancellation');
      }

      // 2. Decrement reserved_qty to return stock to available pool
      await tx.$executeRaw`
        UPDATE inventory_balances
        SET 
          reserved_qty = GREATEST(0, reserved_qty - ${reservation.quantity}),
          updated_at = CURRENT_TIMESTAMP
        WHERE branch_id = ${reservation.branchId}::uuid
          AND listing_variant_id = ${reservation.listingVariantId}::uuid;
      `;

      // 3. Read current balance for audit record
      const balance = await tx.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId: reservation.branchId,
            listingVariantId: reservation.listingVariantId,
          },
        },
      });

      // 4. Write immutable movement ledger
      await tx.inventoryMovement.create({
        data: {
          branchId: reservation.branchId,
          listingVariantId: reservation.listingVariantId,
          movementType: 'RESERVATION_RELEASE_CANCELLED',
          quantityDelta: new Prisma.Decimal(0),
          balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
          balanceAfterReserved: balance ? balance.reservedQty : new Prisma.Decimal(0),
          referenceDocumentType: 'STOCK_RESERVATION',
          referenceDocumentId: reservationId,
          reason,
          performedByUserId: userId,
        },
      });

      return { success: true };
    });
  }

  /**
   * Background reaper job: Release all expired pending stock reservations back into available inventory.
   * Uses conditional atomic transitions to ensure safety against concurrent order consumption and reaper idempotency.
   * 
   * @param {number} [batchLimit=100] - Batch limit for safe lock duration
   * @returns {Promise<{releasedCount: number}>}
   */
  async releaseExpiredReservations(batchLimit = 100) {
    return this.prisma.$transaction(async (tx) => {
      // Find candidate expired pending reservations
      const expired = await tx.stockReservation.findMany({
        where: {
          reservationStatus: 'PENDING',
          expiresAt: { lt: new Date() },
        },
        take: batchLimit,
      });

      if (expired.length === 0) return { releasedCount: 0 };

      let releasedCount = 0;

      for (const res of expired) {
        // Atomic conditional state transition: PENDING -> RELEASED_EXPIRED
        // If consumption or cancellation occurred concurrently, updated will be 0
        const updated = await tx.$executeRaw`
          UPDATE stock_reservations
          SET 
            reservation_status = 'RELEASED_EXPIRED',
            released_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ${res.id}::uuid
            AND reservation_status = 'PENDING';
        `;

        if (updated === 1) {
          // Decrement reserved_qty to return stock to available pool
          await tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              reserved_qty = GREATEST(0, reserved_qty - ${res.quantity}),
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${res.branchId}::uuid
              AND listing_variant_id = ${res.listingVariantId}::uuid;
          `;

          // Read current balance for movement ledger
          const balance = await tx.inventoryBalance.findUnique({
            where: {
              branchId_listingVariantId: {
                branchId: res.branchId,
                listingVariantId: res.listingVariantId,
              },
            },
          });

          // Write immutable audit movement
          await tx.inventoryMovement.create({
            data: {
              branchId: res.branchId,
              listingVariantId: res.listingVariantId,
              movementType: 'RESERVATION_RELEASE_EXPIRED',
              quantityDelta: new Prisma.Decimal(0),
              balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
              balanceAfterReserved: balance ? balance.reservedQty : new Prisma.Decimal(0),
              referenceDocumentType: 'STOCK_RESERVATION',
              referenceDocumentId: res.id,
              reason: `Expired reservation ${res.id} released by reaper`,
            },
          });

          releasedCount++;
        }
      }

      return { releasedCount };
    });
  }
}

module.exports = InventoryRepository;
