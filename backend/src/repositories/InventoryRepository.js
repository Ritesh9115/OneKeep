// =========================================================================
// ONE KEEP — Inventory Repository & Concurrency Lock Manager
// Guarantees atomic checkouts, 5-minute reservations, stock adjustments,
// and immutable audit ledger entries.
// =========================================================================

const { Prisma } = require('@prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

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
   * Available stock strictly respects: on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty).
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
    quantity,
    checkoutSessionId,
    cartId,
    userId = null,
    ttlMinutes = 5,
    tx = null,
  }) {
    const rawQty = requestedQty !== undefined ? requestedQty : quantity;
    if (rawQty === undefined || rawQty === null) {
      throw new Error('Requested reservation quantity is required');
    }
    const qtyDecimal = new Prisma.Decimal(rawQty);
    if (qtyDecimal.lte(0)) {
      throw new Error('Requested reservation quantity must be positive');
    }
    const sessionRef = checkoutSessionId || cartId || 'unassigned';

    const execute = async (client) => {
      // 1. Atomically increment reserved_qty only if available stock is sufficient
      // Available stock = on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)
      const updatedRows = await client.$executeRaw`
        UPDATE inventory_balances
        SET 
          reserved_qty = reserved_qty + ${qtyDecimal},
          updated_at = CURRENT_TIMESTAMP
        WHERE branch_id = ${branchId}::uuid
          AND listing_variant_id = ${listingVariantId}::uuid
          AND (on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)) >= ${qtyDecimal};
      `;

      if (updatedRows === 0) {
        return {
          success: false,
          error: 'INSUFFICIENT_STOCK',
        };
      }

      // 2. Create the 5-minute stock reservation record
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
      const reservation = await client.stockReservation.create({
        data: {
          branchId,
          listingVariantId,
          quantity: qtyDecimal,
          reservationStatus: 'PENDING',
          checkoutSessionId: sessionRef,
          userId,
          expiresAt,
        },
      });

      // 3. Read current balance for movement ledger
      const balance = await client.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId,
            listingVariantId,
          },
        },
      });

      // 4. Log RESERVATION_HOLD in immutable movement ledger
      await client.inventoryMovement.create({
        data: {
          branchId,
          listingVariantId,
          movementType: 'RESERVATION_HOLD',
          quantityDelta: new Prisma.Decimal(0),
          balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
          balanceAfterReserved: balance ? balance.reservedQty : qtyDecimal,
          balanceAfterTransferReserved: balance ? balance.transferReservedQty : new Prisma.Decimal(0),
          balanceAfterDamaged: balance ? balance.damagedQty : new Prisma.Decimal(0),
          referenceDocumentType: 'STOCK_RESERVATION',
          referenceDocumentId: reservation.id,
          reason: `Locked stock for checkout session ${sessionRef}`,
          performedByUserId: userId,
        },
      });

      return {
        success: true,
        reservationId: reservation.id,
        id: reservation.id,
        expiresAt: reservation.expiresAt,
      };
    };

    if (tx) {
      return execute(tx);
    }
    return this.prisma.$transaction(execute);
  }

  /**
   * Transition a pending reservation to CONSUMED upon successful order payment.
   * Atomically decrements on_hand_qty and reserved_qty and records an immutable audit movement.
   * 
   * @param {Object} params
   * @param {string} params.reservationId - Stock reservation UUID
   * @param {string} [params.referenceOrderId] - Order ID
   * @param {string} [params.orderId] - Order ID alias
   * @param {string} [params.performedByUserId] - User ID initiating the consumption
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   * @returns {Promise<{success: boolean}>}
   */
  async consumeReservation({
    reservationId,
    referenceOrderId,
    orderId,
    performedByUserId = null,
    allowInternalFulfillment = false,
    tx = null,
  }) {
    const targetOrderId = referenceOrderId || orderId || null;
    const isInternalTxFlow = Boolean(tx || allowInternalFulfillment);
    const execute = async (client) => {
      // 1. Fetch reservation details
      const reservation = await client.stockReservation.findUnique({
        where: { id: reservationId },
      });

      if (!reservation) {
        throw new AppError('Reservation not found', 404, ErrorCodes.NOT_FOUND);
      }

      // Enforce strict ownership + expiry + checkout-session/order + authoritative PAID verification for non-internal callers
      if (!isInternalTxFlow) {
        if (
          reservation.expiresAt &&
          new Date(reservation.expiresAt).getTime() <= Date.now() &&
          reservation.reservationStatus !== 'ORDER_COMMITTED'
        ) {
          throw new AppError('Reservation has expired and cannot be consumed', 409, ErrorCodes.CONFLICT);
        }
        if (!performedByUserId) {
          throw new AppError('Authentication required to consume reservation', 401, ErrorCodes.AUTH_REQUIRED);
        }
        if (!reservation.userId || reservation.userId !== performedByUserId) {
          throw new AppError('Forbidden: reservation belongs to another user', 403, ErrorCodes.FORBIDDEN);
        }
        if (!targetOrderId) {
          throw new AppError('Authoritative order reference is required to consume reservation', 400, ErrorCodes.BAD_REQUEST);
        }
        let order = null;
        if (client.customerOrder?.findUnique) {
          order = await client.customerOrder.findUnique({
            where: { id: targetOrderId },
            select: { id: true, userId: true, paymentStatus: true, checkoutSessionId: true },
          });
        }
        if (!order && client.vendorOrder?.findUnique) {
          const vo = await client.vendorOrder.findUnique({
            where: { id: targetOrderId },
            select: {
              id: true,
              paymentStatus: true,
              customerOrder: { select: { id: true, userId: true, paymentStatus: true, checkoutSessionId: true } },
            },
          });
          if (vo) {
            order = {
              id: vo.id,
              userId: vo.customerOrder?.userId || null,
              paymentStatus: vo.paymentStatus || vo.customerOrder?.paymentStatus,
              checkoutSessionId: vo.customerOrder?.checkoutSessionId || null,
            };
          }
        }
        if (!order || order.userId !== performedByUserId) {
          throw new AppError('Forbidden: order does not belong to authenticated reservation owner', 403, ErrorCodes.FORBIDDEN);
        }
        if (reservation.checkoutSessionId && order.checkoutSessionId && order.checkoutSessionId !== reservation.checkoutSessionId) {
          throw new AppError('Forbidden: order is not linked to reservation checkout session', 403, ErrorCodes.FORBIDDEN);
        }
        if (String(order.paymentStatus || '').toUpperCase() !== 'PAID') {
          throw new AppError('Conflict: unpaid order cannot consume stock reservation', 409, ErrorCodes.CONFLICT);
        }
      }

      // 2. Atomic conditional state transition: PENDING, ACTIVE, or ORDER_COMMITTED -> CONSUMED
      const updatedRows = await client.$executeRaw`
        UPDATE stock_reservations
        SET 
          reservation_status = 'CONSUMED',
          consumed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${reservationId}::uuid
          AND (reservation_status = 'PENDING' OR reservation_status = 'ACTIVE' OR reservation_status = 'ORDER_COMMITTED');
      `;

      if (updatedRows === 0) {
        throw new Error('Reservation is not in a valid PENDING state for consumption (or ORDER_COMMITTED)');
      }

      // 3. Atomically decrement both on-hand and reserved stock
      await client.$executeRaw`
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
      const balance = await client.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId: reservation.branchId,
            listingVariantId: reservation.listingVariantId,
          },
        },
      });

      // 5. Write immutable movement ledger
      await client.inventoryMovement.create({
        data: {
          branchId: reservation.branchId,
          listingVariantId: reservation.listingVariantId,
          movementType: 'ONLINE_SALE_CONSUME',
          quantityDelta: new Prisma.Decimal(reservation.quantity).negated(),
          balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
          balanceAfterReserved: balance ? balance.reservedQty : new Prisma.Decimal(0),
          balanceAfterTransferReserved: balance ? balance.transferReservedQty : new Prisma.Decimal(0),
          balanceAfterDamaged: balance ? balance.damagedQty : new Prisma.Decimal(0),
          referenceDocumentType: 'ORDER',
          referenceDocumentId: targetOrderId || reservation.checkoutSessionId,
          reason: `Fulfilled checkout reservation ${reservationId}`,
          performedByUserId,
        },
      });

      return { success: true };
    };

    if (tx) {
      return execute(tx);
    }
    return this.prisma.$transaction(execute);
  }

  /**
   * Cancel an active pending reservation (e.g. user abandoned or checkout expired).
   * Atomically transitions status PENDING -> RELEASED_CANCELLED and releases reserved_qty.
   * 
   * @param {Object} params
   * @param {string} params.reservationId - Stock reservation UUID
   * @param {string} [params.userId] - User ID initiating the cancellation
   * @param {string} [params.reason='Checkout cancelled'] - Cancellation reason
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   * @returns {Promise<{success: boolean}>}
   */
  async cancelReservation({
    reservationId,
    userId = null,
    reason = 'Checkout cancelled',
    allowSystemCancel = false,
    tx = null,
  }) {
    const isInternalTxFlow = Boolean(tx || allowSystemCancel);
    const execute = async (client) => {
      const reservation = await client.stockReservation.findUnique({
        where: { id: reservationId },
      });

      if (!reservation) {
        throw new AppError('Reservation not found', 404, ErrorCodes.NOT_FOUND);
      }

      if (!isInternalTxFlow) {
        if (!userId) {
          throw new AppError('Authentication required to cancel reservation', 401, ErrorCodes.AUTH_REQUIRED);
        }
        if (!reservation.userId || reservation.userId !== userId) {
          throw new AppError('Forbidden: cannot cancel another user reservation', 403, ErrorCodes.FORBIDDEN);
        }
      }

      // 1. Atomic conditional state transition: PENDING, ACTIVE, or ORDER_COMMITTED -> RELEASED_CANCELLED
      const updatedRows = await client.$executeRaw`
        UPDATE stock_reservations
        SET 
          reservation_status = 'RELEASED_CANCELLED',
          released_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${reservationId}::uuid
          AND (reservation_status = 'PENDING' OR reservation_status = 'ACTIVE' OR reservation_status = 'ORDER_COMMITTED');
      `;

      if (updatedRows === 0) {
        throw new Error('Reservation is not in a valid PENDING state for cancellation (or ORDER_COMMITTED)');
      }

      // 2. Decrement reserved_qty to return stock to available pool
      await client.$executeRaw`
        UPDATE inventory_balances
        SET 
          reserved_qty = GREATEST(0, reserved_qty - ${reservation.quantity}),
          updated_at = CURRENT_TIMESTAMP
        WHERE branch_id = ${reservation.branchId}::uuid
          AND listing_variant_id = ${reservation.listingVariantId}::uuid;
      `;

      // 3. Read current balance for audit record
      const balance = await client.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId: reservation.branchId,
            listingVariantId: reservation.listingVariantId,
          },
        },
      });

      // 4. Write immutable movement ledger
      await client.inventoryMovement.create({
        data: {
          branchId: reservation.branchId,
          listingVariantId: reservation.listingVariantId,
          movementType: 'RESERVATION_RELEASE_CANCELLED',
          quantityDelta: new Prisma.Decimal(0),
          balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
          balanceAfterReserved: balance ? balance.reservedQty : new Prisma.Decimal(0),
          balanceAfterTransferReserved: balance ? balance.transferReservedQty : new Prisma.Decimal(0),
          balanceAfterDamaged: balance ? balance.damagedQty : new Prisma.Decimal(0),
          referenceDocumentType: 'STOCK_RESERVATION',
          referenceDocumentId: reservationId,
          reason,
          performedByUserId: userId,
        },
      });

      return { success: true };
    };

    if (tx) {
      return execute(tx);
    }
    return this.prisma.$transaction(execute);
  }

  /**
   * Restock a previously CONSUMED reservation when an order is cancelled prior to vendor acceptance/fulfillment.
   * Atomically transitions status CONSUMED -> RELEASED_CANCELLED and restores on_hand_qty.
   *
   * @param {Object} params
   * @param {string} params.reservationId - Stock reservation UUID
   * @param {string} [params.userId] - User ID initiating the cancellation
   * @param {string} [params.reason='Order cancelled prior to fulfillment'] - Cancellation reason
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   * @returns {Promise<{success: boolean, skipped?: boolean}>}
   */
  async restockConsumedReservation({
    reservationId,
    userId = null,
    reason = 'Order cancelled prior to fulfillment',
    tx = null,
  }) {
    const execute = async (client) => {
      const reservation = await client.stockReservation.findUnique({
        where: { id: reservationId },
      });

      if (!reservation) {
        return { success: false, skipped: true };
      }

      const updatedRows = await client.$executeRaw`
        UPDATE stock_reservations
        SET
          reservation_status = 'RELEASED_CANCELLED',
          released_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${reservationId}::uuid
          AND reservation_status = 'CONSUMED';
      `;

      if (updatedRows === 0) {
        return { success: false, skipped: true };
      }

      await client.$executeRaw`
        UPDATE inventory_balances
        SET
          on_hand_qty = on_hand_qty + ${reservation.quantity},
          last_movement_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE branch_id = ${reservation.branchId}::uuid
          AND listing_variant_id = ${reservation.listingVariantId}::uuid;
      `;

      const balance = await client.inventoryBalance.findUnique({
        where: {
          branchId_listingVariantId: {
            branchId: reservation.branchId,
            listingVariantId: reservation.listingVariantId,
          },
        },
      });

      if (client.inventoryMovement?.create) {
        await client.inventoryMovement.create({
          data: {
            branchId: reservation.branchId,
            listingVariantId: reservation.listingVariantId,
            movementType: 'RESERVATION_RELEASE_CANCELLED',
            quantityDelta: new Prisma.Decimal(reservation.quantity),
            balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
            balanceAfterReserved: balance ? balance.reservedQty : new Prisma.Decimal(0),
            balanceAfterTransferReserved: balance ? balance.transferReservedQty : new Prisma.Decimal(0),
            balanceAfterDamaged: balance ? balance.damagedQty : new Prisma.Decimal(0),
            referenceDocumentType: 'STOCK_RESERVATION',
            referenceDocumentId: reservationId,
            reason,
            performedByUserId: userId,
          },
        });
      }

      return { success: true };
    };

    if (tx) {
      return execute(tx);
    }
    return this.prisma.$transaction(execute);
  }

  /**
   * Converts temporary 5-minute checkout stock reservations into persistent
   * order-committed stock allocations (e.g. for Digital Pay on Delivery orders).
   * Committed allocations are immune to the 5-minute background reaper sweep and
   * can only be consumed upon doorstep fulfillment or released upon cancellation/rejection.
   * 
   * @param {Object} params
   * @param {string} params.checkoutSessionId
   * @param {string} [params.customerOrderId]
   * @param {Object} [params.tx]
   * @returns {Promise<{ committedCount: number }>}
   */
  async commitReservationsForOrder({ checkoutSessionId, customerOrderId = null, tx = null }) {
    const execute = async (client) => {
      const updatedRows = await client.$executeRaw`
        UPDATE stock_reservations
        SET 
          reservation_status = 'ORDER_COMMITTED',
          updated_at = CURRENT_TIMESTAMP
        WHERE checkout_session_id = ${checkoutSessionId}
          AND (reservation_status = 'PENDING' OR reservation_status = 'ACTIVE');
      `;

      return { committedCount: updatedRows };
    };

    if (tx) {
      return execute(tx);
    }
    return this.prisma.$transaction(execute);
  }

  /**
   * Background reaper job: Release all expired pending stock reservations back into available inventory.
   * 
   * @param {number} [batchLimit=100] - Batch limit for safe lock duration
   * @returns {Promise<{releasedCount: number}>}
   */
  async releaseExpiredReservations(batchLimit = 100) {
    return this.prisma.$transaction(async (tx) => {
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
          await tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              reserved_qty = GREATEST(0, reserved_qty - ${res.quantity}),
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${res.branchId}::uuid
              AND listing_variant_id = ${res.listingVariantId}::uuid;
          `;

          const balance = await tx.inventoryBalance.findUnique({
            where: {
              branchId_listingVariantId: {
                branchId: res.branchId,
                listingVariantId: res.listingVariantId,
              },
            },
          });

          await tx.inventoryMovement.create({
            data: {
              branchId: res.branchId,
              listingVariantId: res.listingVariantId,
              movementType: 'RESERVATION_RELEASE_EXPIRED',
              quantityDelta: new Prisma.Decimal(0),
              balanceAfterOnHand: balance ? balance.onHandQty : new Prisma.Decimal(0),
              balanceAfterReserved: balance ? balance.reservedQty : new Prisma.Decimal(0),
              balanceAfterTransferReserved: balance ? balance.transferReservedQty : new Prisma.Decimal(0),
              balanceAfterDamaged: balance ? balance.damagedQty : new Prisma.Decimal(0),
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

  /**
   * Adjust inventory balance manually or through operational actions
   * (Cycle count corrections, damaged quarantine, write-offs, expiry disposals).
   * 
   * @param {Object} params
   * @param {string} params.branchId - Branch UUID
   * @param {string} params.listingVariantId - Listing variant UUID
   * @param {string} params.adjustmentType - MANUAL_ADJUSTMENT, DAMAGED_QUARANTINE, QUARANTINE_RESTORE, DAMAGE_WRITE_OFF, EXPIRY_DISPOSAL
   * @param {number|string} params.quantityDelta - Quantity to adjust (positive or negative)
   * @param {string} params.reason - Operational justification
   * @param {string} [params.performedByUserId] - User ID performing the adjustment
   * @param {string} [params.idempotencyKey] - Unique key for replay prevention
   * @param {string} [params.referenceDocumentType] - e.g. 'CYCLE_COUNT', 'DAMAGE_REPORT'
   * @param {string} [params.referenceDocumentId] - Document correlation ID
   * @returns {Promise<{success: boolean, balance: Object, movement: Object}>}
   */
  async adjustStock({
    branchId,
    listingVariantId,
    adjustmentType,
    quantityDelta,
    reason,
    performedByUserId = null,
    idempotencyKey = null,
    referenceDocumentType = 'MANUAL_ADJUSTMENT',
    referenceDocumentId = null,
  }) {
    const qtyDecimal = new Prisma.Decimal(quantityDelta);
    if (!qtyDecimal.isFinite() || qtyDecimal.eq(0)) {
      throw new AppError('Quantity delta must be a valid non-zero number', 400, ErrorCodes.BAD_REQUEST);
    }
    const validTypes = [
      'MANUAL_ADJUSTMENT',
      'DAMAGED_QUARANTINE',
      'QUARANTINE_RESTORE',
      'DAMAGE_WRITE_OFF',
      'EXPIRY_DISPOSAL',
    ];

    if (!validTypes.includes(adjustmentType)) {
      throw new AppError(
        `Invalid adjustment type: ${adjustmentType}. Expected one of: ${validTypes.join(', ')}`,
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // 1. Idempotency check if key is provided
      if (idempotencyKey) {
        const existingMovement = await tx.inventoryMovement.findFirst({
          where: { idempotencyKey },
        });
        if (existingMovement) {
          const currentBal = await tx.inventoryBalance.findUnique({
            where: { branchId_listingVariantId: { branchId, listingVariantId } },
          });
          return {
            success: true,
            isDuplicate: true,
            balance: currentBal,
            movement: existingMovement,
          };
        }
      }

      // 2. Ensure the inventory_balances row exists
      let balance = await tx.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId, listingVariantId } },
      });

      if (!balance) {
        balance = await tx.inventoryBalance.create({
          data: {
            branchId,
            listingVariantId,
            onHandQty: new Prisma.Decimal(0),
            reservedQty: new Prisma.Decimal(0),
            transferReservedQty: new Prisma.Decimal(0),
            damagedQty: new Prisma.Decimal(0),
            inTransitQty: new Prisma.Decimal(0),
          },
        });
      }

      // 3. Execute balance update based on adjustment type
      let updateSql;
      let effectiveMovementQty = qtyDecimal;

      switch (adjustmentType) {
        case 'MANUAL_ADJUSTMENT': {
          // Adjusts on_hand_qty directly (positive or negative)
          // Must maintain on_hand_qty >= (reserved_qty + transfer_reserved_qty + damaged_qty)
          updateSql = tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              on_hand_qty = on_hand_qty + ${qtyDecimal},
              last_movement_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${branchId}::uuid
              AND listing_variant_id = ${listingVariantId}::uuid
              AND (on_hand_qty + ${qtyDecimal}) >= (reserved_qty + transfer_reserved_qty + damaged_qty);
          `;
          break;
        }

        case 'DAMAGED_QUARANTINE': {
          // Moves stock from sellable pool to damaged_qty
          // on_hand_qty remains same; damaged_qty increases by qtyDecimal
          if (qtyDecimal.lte(0)) {
            throw new AppError('Damaged quarantine quantity must be greater than zero', 400, ErrorCodes.BAD_REQUEST);
          }
          updateSql = tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              damaged_qty = damaged_qty + ${qtyDecimal},
              last_movement_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${branchId}::uuid
              AND listing_variant_id = ${listingVariantId}::uuid
              AND (on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)) >= ${qtyDecimal};
          `;
          effectiveMovementQty = new Prisma.Decimal(0); // On-hand delta is 0
          break;
        }

        case 'QUARANTINE_RESTORE': {
          // Restores stock from damaged_qty back to sellable pool
          // damaged_qty decreases by qtyDecimal
          if (qtyDecimal.lte(0)) {
            throw new AppError('Quarantine restore quantity must be greater than zero', 400, ErrorCodes.BAD_REQUEST);
          }
          updateSql = tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              damaged_qty = damaged_qty - ${qtyDecimal},
              last_movement_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${branchId}::uuid
              AND listing_variant_id = ${listingVariantId}::uuid
              AND damaged_qty >= ${qtyDecimal};
          `;
          effectiveMovementQty = new Prisma.Decimal(0);
          break;
        }

        case 'DAMAGE_WRITE_OFF': {
          // Permanently writes off damaged goods (accepts positive count or negative delta)
          // Decrements both damaged_qty and on_hand_qty
          const writeOffQty = qtyDecimal.abs();
          updateSql = tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              on_hand_qty = on_hand_qty - ${writeOffQty},
              damaged_qty = damaged_qty - ${writeOffQty},
              last_movement_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${branchId}::uuid
              AND listing_variant_id = ${listingVariantId}::uuid
              AND damaged_qty >= ${writeOffQty}
              AND on_hand_qty >= ${writeOffQty};
          `;
          effectiveMovementQty = writeOffQty.negated();
          break;
        }

        case 'EXPIRY_DISPOSAL': {
          // Decrements on_hand_qty for expired items (accepts positive count or negative delta)
          const disposalQty = qtyDecimal.abs();
          updateSql = tx.$executeRaw`
            UPDATE inventory_balances
            SET 
              on_hand_qty = on_hand_qty - ${disposalQty},
              last_movement_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
            WHERE branch_id = ${branchId}::uuid
              AND listing_variant_id = ${listingVariantId}::uuid
              AND (on_hand_qty - (reserved_qty + transfer_reserved_qty + damaged_qty)) >= ${disposalQty};
          `;
          effectiveMovementQty = disposalQty.negated();
          break;
        }
      }

      const rowsAffected = await updateSql;
      if (rowsAffected === 0) {
        if (adjustmentType === 'DAMAGE_WRITE_OFF') {
          throw new AppError(
            `Insufficient quarantined damaged stock (Damaged: ${balance.damagedQty ?? 0}). Move units to Damaged Quarantine first, or use Manual Adjustment / Expiry Disposal to reduce sellable stock.`,
            400,
            ErrorCodes.BAD_REQUEST
          );
        }
        throw new AppError(
          `Adjustment failed: Insufficient or invalid stock balance for ${adjustmentType} of ${qtyDecimal}`,
          400,
          ErrorCodes.BAD_REQUEST
        );
      }

      // 4. Fetch updated balance
      const updatedBalance = await tx.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId, listingVariantId } },
      });

      // 5. Create immutable inventory movement
      const movement = await tx.inventoryMovement.create({
        data: {
          branchId,
          listingVariantId,
          movementType: adjustmentType,
          quantityDelta: effectiveMovementQty,
          balanceAfterOnHand: updatedBalance.onHandQty,
          balanceAfterReserved: updatedBalance.reservedQty,
          balanceAfterTransferReserved: updatedBalance.transferReservedQty,
          balanceAfterDamaged: updatedBalance.damagedQty,
          referenceDocumentType,
          referenceDocumentId,
          reason,
          performedByUserId,
          idempotencyKey,
        },
      });

      return {
        success: true,
        balance: {
          ...updatedBalance,
          availableQty: new Prisma.Decimal(updatedBalance.onHandQty)
            .minus(updatedBalance.reservedQty)
            .minus(updatedBalance.transferReservedQty)
            .minus(updatedBalance.damagedQty),
        },
        movement,
      };
    });
  }

  /**
   * List inventory balances for a branch with filtering and pagination.
   * 
   * @param {Object} params
   * @param {string} params.branchId - Branch UUID
   * @param {string} [params.vendorId] - Vendor UUID (for tenant verification)
   * @param {string} [params.search] - SKU or title search
   * @param {string} [params.categoryId] - Category filter
   * @param {boolean} [params.lowStockOnly=false] - Only items at or below safety stock
   * @param {number} [params.limit=50]
   * @param {number} [params.offset=0]
   */
  async getBranchInventory({
    branchId,
    vendorId = null,
    search = null,
    categoryId = null,
    lowStockOnly = false,
    limit = 50,
    offset = 0,
  }) {
    const where = {
      branchId,
    };

    if (vendorId) {
      where.branch = { vendorId };
    }

    if (search) {
      where.listingVariant = {
        OR: [
          { vendorSku: { contains: search, mode: 'insensitive' } },
          { variantTitle: { contains: search, mode: 'insensitive' } },
          { listing: { title: { contains: search, mode: 'insensitive' } } },
        ],
      };
    }

    if (categoryId) {
      where.listingVariant = {
        ...where.listingVariant,
        listing: {
          OR: [
            { categoryId },
            { catalogProduct: { categoryId } },
          ],
        },
      };
    }

    const [total, items] = await Promise.all([
      this.prisma.inventoryBalance.count({ where }),
      this.prisma.inventoryBalance.findMany({
        where,
        include: {
          listingVariant: {
            select: {
              id: true,
              vendorSku: true,
              variantTitle: true,
              quantityUnit: true,
              mrp: true,
              sellingPrice: true,
              attributesJson: true,
              listing: {
                select: {
                  id: true,
                  vendorId: true,
                  title: true,
                  category: {
                    select: { id: true, name: true, slug: true },
                  },
                  catalogProduct: {
                    select: {
                      id: true,
                      canonicalTitle: true,
                      brand: true,
                      category: {
                        select: { id: true, name: true, slug: true },
                      },
                    },
                  },
                },
              },
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
              branchCode: true,
              vendorId: true,
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: Math.min(limit, 100),
        skip: offset,
      }),
    ]);

    const enriched = items.map((item) => {
      const onHand = new Prisma.Decimal(item.onHandQty);
      const reserved = new Prisma.Decimal(item.reservedQty);
      const transferReserved = new Prisma.Decimal(item.transferReservedQty);
      const damaged = new Prisma.Decimal(item.damagedQty);
      const availableQty = onHand.minus(reserved).minus(transferReserved).minus(damaged);
      const safetyStock = new Prisma.Decimal(item.reorderThresholdQty ?? item.safetyStockQty ?? 0);

      return {
        ...item,
        availableQty,
        lowStockThreshold: item.reorderThresholdQty ?? item.safetyStockQty ?? null,
        isLowStock: availableQty.lte(safetyStock),
      };
    });

    const filteredItems = lowStockOnly ? enriched.filter((i) => i.isLowStock) : enriched;

    return {
      total: lowStockOnly ? filteredItems.length : total,
      items: filteredItems,
      limit,
      offset,
    };
  }

  /**
   * Get stock position of a variant across all branches of a vendor.
   * 
   * @param {Object} params
   * @param {string} params.listingVariantId - Listing variant UUID
   * @param {string} params.vendorId - Vendor UUID
   */
  async getVariantStockAcrossBranches({ listingVariantId, vendorId }) {
    const balances = await this.prisma.inventoryBalance.findMany({
      where: {
        listingVariantId,
        branch: { vendorId },
      },
      include: {
        branch: {
          select: {
            id: true,
            name: true,
            branchCode: true,
            city: true,
            isActive: true,
          },
        },
        listingVariant: {
          select: {
            id: true,
            vendorSku: true,
            variantTitle: true,
          },
        },
      },
    });

    let totalOnHand = new Prisma.Decimal(0);
    let totalReserved = new Prisma.Decimal(0);
    let totalTransferReserved = new Prisma.Decimal(0);
    let totalDamaged = new Prisma.Decimal(0);
    let totalInTransit = new Prisma.Decimal(0);

    const branchBreakdown = balances.map((b) => {
      const onHand = new Prisma.Decimal(b.onHandQty);
      const reserved = new Prisma.Decimal(b.reservedQty);
      const transferReserved = new Prisma.Decimal(b.transferReservedQty);
      const damaged = new Prisma.Decimal(b.damagedQty);
      const inTransit = new Prisma.Decimal(b.inTransitQty);
      const available = onHand.minus(reserved).minus(transferReserved).minus(damaged);

      totalOnHand = totalOnHand.plus(onHand);
      totalReserved = totalReserved.plus(reserved);
      totalTransferReserved = totalTransferReserved.plus(transferReserved);
      totalDamaged = totalDamaged.plus(damaged);
      totalInTransit = totalInTransit.plus(inTransit);

      return {
        branchId: b.branch.id,
        branchName: b.branch.name,
        branchCode: b.branch.branchCode,
        city: b.branch.city,
        onHandQty: onHand,
        reservedQty: reserved,
        transferReservedQty: transferReserved,
        damagedQty: damaged,
        inTransitQty: inTransit,
        availableQty: available,
        safetyStockQty: b.safetyStockQty,
      };
    });

    return {
      listingVariantId,
      totalOnHand,
      totalReserved,
      totalTransferReserved,
      totalDamaged,
      totalInTransit,
      totalAvailable: totalOnHand.minus(totalReserved).minus(totalTransferReserved).minus(totalDamaged),
      branches: branchBreakdown,
    };
  }

  /**
   * Retrieve immutable inventory movement audit log with pagination and filters.
   * 
   * @param {Object} params
   * @param {string} params.branchId - Branch UUID
   * @param {string} [params.listingVariantId] - Listing variant UUID
   * @param {string} [params.movementType] - Specific movement type
   * @param {Date} [params.startDate]
   * @param {Date} [params.endDate]
   * @param {number} [params.limit=50]
   * @param {number} [params.offset=0]
   */
  async getInventoryMovementHistory({
    branchId,
    listingVariantId = null,
    movementType = null,
    startDate = null,
    endDate = null,
    limit = 50,
    offset = 0,
  }) {
    const where = { branchId };

    if (listingVariantId) where.listingVariantId = listingVariantId;
    if (movementType) where.movementType = movementType;

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) where.createdAt.lte = new Date(endDate);
    }

    const [total, movements] = await Promise.all([
      this.prisma.inventoryMovement.count({ where }),
      this.prisma.inventoryMovement.findMany({
        where,
        include: {
          listingVariant: {
            select: { id: true, vendorSku: true, variantTitle: true },
          },
          performedBy: {
            select: { id: true, displayName: true, email: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: Math.min(limit, 100),
        skip: offset,
      }),
    ]);

    return {
      total,
      movements,
      limit,
      offset,
    };
  }

  /**
   * Delete a single inventory balance row from a branch safely.
   * Rejects if stock is reserved for checkouts or branch transfers, writes an
   * immutable zero-out movement ledger entry when on-hand stock > 0, and hides
   * the parent listing from live shop/POS if no branch balances remain.
   *
   * @param {Object} params
   * @param {string} params.branchId
   * @param {string} params.listingVariantId
   * @param {string|null} [params.vendorId]
   * @param {string|null} [params.performedByUserId]
   */
  async deleteBranchInventoryItem({
    branchId,
    listingVariantId,
    vendorId = null,
    performedByUserId = null,
  }) {
    const balance = await this.prisma.inventoryBalance.findUnique({
      where: { branchId_listingVariantId: { branchId, listingVariantId } },
      include: {
        branch: { select: { id: true, vendorId: true } },
        listingVariant: {
          select: {
            id: true,
            listingId: true,
            listing: { select: { id: true, vendorId: true } },
          },
        },
      },
    });

    if (!balance) {
      throw new AppError('Inventory record not found for this branch', 404, ErrorCodes.NOT_FOUND);
    }

    if (
      vendorId &&
      ((balance.branch?.vendorId && balance.branch.vendorId !== vendorId) ||
        (balance.listingVariant?.listing?.vendorId && balance.listingVariant.listing.vendorId !== vendorId))
    ) {
      throw new AppError('Unauthorized: inventory record does not belong to vendor', 403, ErrorCodes.FORBIDDEN);
    }

    if (
      Number(balance.reservedQty || 0) > 0 ||
      Number(balance.transferReservedQty || 0) > 0 ||
      Number(balance.inTransitQty || 0) > 0
    ) {
      throw new AppError(
        'Cannot delete inventory item while units are reserved for active checkouts or branch transfers.',
        409,
        ErrorCodes.CONFLICT
      );
    }

    if (this.prisma.stockReservation?.count) {
      const activeReservations = await this.prisma.stockReservation.count({
        where: {
          branchId,
          listingVariantId,
          reservationStatus: { in: ['PENDING', 'ACTIVE', 'ORDER_COMMITTED'] },
        },
      });
      if (activeReservations > 0) {
        throw new AppError(
          'Cannot delete inventory item while active checkout reservations exist.',
          409,
          ErrorCodes.CONFLICT
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.inventoryBalance.findUnique({
        where: { branchId_listingVariantId: { branchId, listingVariantId } },
      });
      if (!current) {
        throw new AppError('Inventory record not found for this branch', 404, ErrorCodes.NOT_FOUND);
      }
      if (
        Number(current.reservedQty || 0) > 0 ||
        Number(current.transferReservedQty || 0) > 0 ||
        Number(current.inTransitQty || 0) > 0
      ) {
        throw new AppError(
          'Cannot delete inventory item while units are reserved for active checkouts or branch transfers.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const onHandDec = new Prisma.Decimal(current.onHandQty || 0);
      if (onHandDec.gt(0) && tx.inventoryMovement?.create) {
        await tx.inventoryMovement.create({
          data: {
            branchId,
            listingVariantId,
            movementType: 'MANUAL_ADJUSTMENT',
            quantityDelta: onHandDec.negated(),
            balanceAfterOnHand: new Prisma.Decimal(0),
            balanceAfterReserved: new Prisma.Decimal(0),
            balanceAfterTransferReserved: new Prisma.Decimal(0),
            balanceAfterDamaged: new Prisma.Decimal(0),
            referenceDocumentType: 'INVENTORY_ITEM_DELETE',
            referenceDocumentId: branchId,
            reason: 'Branch inventory record deleted by vendor',
            performedByUserId,
          },
        });
      }

      await tx.inventoryBalance.delete({
        where: { branchId_listingVariantId: { branchId, listingVariantId } },
      });

      let removedFromShop = false;
      const listingId = balance.listingVariant?.listingId;
      if (listingId && typeof tx.inventoryBalance?.count === 'function' && tx.vendorListing?.update) {
        const remainingListingBalances = await tx.inventoryBalance.count({
          where: { listingVariant: { listingId } },
        });
        if (remainingListingBalances === 0) {
          await tx.vendorListing.update({
            where: { id: listingId },
            data: {
              isAvailableOnline: false,
              isAvailablePos: false,
            },
          });
          removedFromShop = true;
        }
      }

      return {
        deleted: true,
        branchId,
        listingVariantId,
        zeroedOnHandQty: Number(current.onHandQty || 0),
        removedFromShop,
      };
    });
  }
}

module.exports = InventoryRepository;
