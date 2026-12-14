// =========================================================================
// ONE KEEP — Concurrency & Reservation Lifecycle Test Suite
// Validates:
// 1. Atomic double-consumption prevention
// 2. Payment vs Expiry reaper race condition safety
// 3. cancelReservation behavior and non-repeatability
// 4. Expiry reaper idempotency
// 5. Complete immutable audit movement tracking
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const InventoryRepository = require('../src/repositories/InventoryRepository');

/**
 * Creates an in-memory Prisma client simulator to test atomic transactions,
 * conditional state transitions, and concurrency guarantees without requiring
 * a live PostgreSQL server.
 */
function createMockPrismaClient() {
  const state = {
    balances: new Map(),
    reservations: new Map(),
    movements: [],
  };

  const client = {
    inventoryBalance: {
      findUnique: async ({ where }) => {
        const key = `${where.branchId_listingVariantId.branchId}:${where.branchId_listingVariantId.listingVariantId}`;
        const b = state.balances.get(key);
        return b ? { ...b } : null;
      },
    },
    stockReservation: {
      findUnique: async ({ where }) => {
        const r = state.reservations.get(where.id);
        return r ? { ...r } : null;
      },
      findMany: async ({ where, take }) => {
        const results = [];
        for (const r of state.reservations.values()) {
          if (where.reservationStatus && r.reservationStatus !== where.reservationStatus) {
            continue;
          }
          if (where.expiresAt && where.expiresAt.lt && !(r.expiresAt < where.expiresAt.lt)) {
            continue;
          }
          results.push({ ...r });
          if (take && results.length >= take) break;
        }
        return results;
      },
      create: async ({ data }) => {
        const id = data.id || `res-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const record = {
          id,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.reservations.set(id, record);
        return { ...record };
      },
    },
    inventoryMovement: {
      create: async ({ data }) => {
        const id = `mov-${state.movements.length + 1}`;
        const record = { id, ...data, createdAt: new Date() };
        state.movements.push(record);
        return record;
      },
    },
    $executeRaw: async (queryParts, ...values) => {
      const sql = queryParts.strings ? queryParts.strings.join('?') : String(queryParts);
      
      // 1. Conditional stock reservation transition
      if (sql.includes('UPDATE stock_reservations')) {
        let targetStatus = null;
        if (sql.includes("'CONSUMED'")) targetStatus = 'CONSUMED';
        else if (sql.includes("'RELEASED_EXPIRED'")) targetStatus = 'RELEASED_EXPIRED';
        else if (sql.includes("'RELEASED_CANCELLED'")) targetStatus = 'RELEASED_CANCELLED';

        // Extract reservation ID
        const resId = values[0];
        const res = state.reservations.get(resId);

        // Atomic check: Only succeed if currently PENDING
        if (res && res.reservationStatus === 'PENDING') {
          res.reservationStatus = targetStatus;
          if (targetStatus === 'CONSUMED') res.consumedAt = new Date();
          else res.releasedAt = new Date();
          res.updatedAt = new Date();
          return 1; // 1 row updated
        }
        return 0; // 0 rows updated
      }

      // 2. Reserve stock increment: (on_hand_qty - reserved_qty) >= requestedQty
      if (sql.includes('UPDATE inventory_balances') && sql.includes('reserved_qty = reserved_qty +')) {
        const qty = values[0];
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);

        if (!bal) return 0;
        const available = bal.onHandQty.sub(bal.reservedQty);
        if (available.gte(qty)) {
          bal.reservedQty = bal.reservedQty.add(qty);
          bal.updatedAt = new Date();
          return 1;
        }
        return 0;
      }

      // 3. Consume stock: decrement on_hand_qty and reserved_qty
      if (sql.includes('UPDATE inventory_balances') && sql.includes('on_hand_qty = on_hand_qty -')) {
        const qtyOnHand = values[0];
        const qtyReserved = values[1];
        const branchId = values[2];
        const listingVariantId = values[3];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);

        if (!bal) return 0;
        bal.onHandQty = bal.onHandQty.sub(qtyOnHand);
        bal.reservedQty = bal.reservedQty.sub(qtyReserved);
        bal.lastMovementAt = new Date();
        bal.updatedAt = new Date();
        return 1;
      }

      // 4. Release stock: decrement reserved_qty
      if (sql.includes('UPDATE inventory_balances') && sql.includes('reserved_qty = GREATEST(0, reserved_qty -')) {
        const qty = values[0];
        const branchId = values[1];
        const listingVariantId = values[2];
        const key = `${branchId}:${listingVariantId}`;
        const bal = state.balances.get(key);

        if (!bal) return 0;
        const newReserved = bal.reservedQty.sub(qty);
        bal.reservedQty = newReserved.lt(0) ? new Prisma.Decimal(0) : newReserved;
        bal.updatedAt = new Date();
        return 1;
      }

      return 1;
    },
    $transaction: async (fn) => {
      // In-memory serialized transaction harness
      return fn(client);
    },
    _state: state,
  };

  return client;
}

describe('ONE KEEP — Inventory Concurrency & Reservation Lifecycle', () => {
  const branchId = '11111111-1111-1111-1111-111111111111';
  const listingVariantId = '22222222-2222-2222-2222-222222222222';
  let mockPrisma;
  let repo;

  beforeEach(() => {
    mockPrisma = createMockPrismaClient();
    repo = new InventoryRepository(mockPrisma);

    // Initial inventory balance: 10 units on hand, 0 reserved
    mockPrisma._state.balances.set(`${branchId}:${listingVariantId}`, {
      branchId,
      listingVariantId,
      onHandQty: new Prisma.Decimal(10),
      reservedQty: new Prisma.Decimal(0),
      updatedAt: new Date(),
    });
  });

  it('atomically reserves stock and creates RESERVATION_HOLD audit record', async () => {
    const res = await repo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty: 3,
      checkoutSessionId: 'sess_abc123',
    });

    assert.equal(res.success, true);
    assert.ok(res.reservationId);

    const bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.onHandQty.toString(), '10');
    assert.equal(bal.reservedQty.toString(), '3');

    // Audit movement verified
    const holdMovement = mockPrisma._state.movements.find(m => m.movementType === 'RESERVATION_HOLD');
    assert.ok(holdMovement, 'RESERVATION_HOLD movement must be recorded');
    assert.equal(holdMovement.quantityDelta.toString(), '0');
    assert.equal(holdMovement.balanceAfterReserved.toString(), '3');
  });

  it('rejects reservation when requested quantity exceeds available stock', async () => {
    const res = await repo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty: 15, // Only 10 available
      checkoutSessionId: 'sess_oversell',
    });

    assert.equal(res.success, false);
    assert.equal(res.error, 'INSUFFICIENT_STOCK');

    const bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.reservedQty.toString(), '0');
  });

  it('prevents double-consumption: only one of two concurrent consume requests wins', async () => {
    // 1. Reserve 2 units
    const reserveRes = await repo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty: 2,
      checkoutSessionId: 'sess_concurrent',
    });
    const reservationId = reserveRes.reservationId;

    // 2. Simulate two concurrent consumption calls (e.g. webhook duplicate or user double-click)
    const [result1, result2] = await Promise.allSettled([
      repo.consumeReservation({ reservationId, referenceOrderId: 'ord_1', allowInternalFulfillment: true }),
      repo.consumeReservation({ reservationId, referenceOrderId: 'ord_2', allowInternalFulfillment: true }),
    ]);

    // Exactly one must succeed and one must fail
    const successes = [result1, result2].filter(r => r.status === 'fulfilled');
    const failures = [result1, result2].filter(r => r.status === 'rejected');

    assert.equal(successes.length, 1, 'Only one consumption call may succeed');
    assert.equal(failures.length, 1, 'The concurrent consumption call must fail');
    assert.match(failures[0].reason.message, /Reservation is not in a valid PENDING state/);

    // Verify balance: on-hand decreased by 2 (10 -> 8), reserved decreased by 2 (2 -> 0)
    const bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.onHandQty.toString(), '8');
    assert.equal(bal.reservedQty.toString(), '0');
  });

  it('resolves payment vs expiry race condition: reaper cannot overwrite consumed reservation', async () => {
    // 1. Create a reservation that is expired in time
    const reserveRes = await repo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty: 2,
      checkoutSessionId: 'sess_race',
      ttlMinutes: -1, // Already expired
    });
    const reservationId = reserveRes.reservationId;

    // 2. Payment consumption occurs first
    const consumeRes = await repo.consumeReservation({
      reservationId,
      referenceOrderId: 'ord_payment_won',
      allowInternalFulfillment: true,
    });
    assert.equal(consumeRes.success, true);

    // 3. Reaper runs sweep
    const reaperRes = await repo.releaseExpiredReservations(100);
    assert.equal(reaperRes.releasedCount, 0, 'Reaper must not release a consumed reservation');

    // Verify stock is decremented once for order, not double-decremented by reaper
    const bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.onHandQty.toString(), '8');
    assert.equal(bal.reservedQty.toString(), '0');
  });

  it('cancels pending reservation and releases reserved quantity idempotently', async () => {
    // 1. Reserve 4 units
    const reserveRes = await repo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty: 4,
      checkoutSessionId: 'sess_cancel',
    });
    const reservationId = reserveRes.reservationId;

    // Verify reserved balance is 4
    let bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.reservedQty.toString(), '4');

    // 2. Cancel reservation
    const cancelRes = await repo.cancelReservation({
      reservationId,
      reason: 'User cancelled cart',
      allowSystemCancel: true,
    });
    assert.equal(cancelRes.success, true);

    // Verify reserved balance is returned to 0
    bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.reservedQty.toString(), '0');
    assert.equal(bal.onHandQty.toString(), '10'); // Physical stock untouched

    // 3. Movement recorded
    const cancelMovement = mockPrisma._state.movements.find(m => m.movementType === 'RESERVATION_RELEASE_CANCELLED');
    assert.ok(cancelMovement, 'RESERVATION_RELEASE_CANCELLED movement must be logged');
    assert.equal(cancelMovement.quantityDelta.toString(), '0');
    assert.equal(cancelMovement.balanceAfterReserved.toString(), '0');

    // 4. Second cancel attempt must fail
    await assert.rejects(
      repo.cancelReservation({ reservationId, allowSystemCancel: true }),
      /Reservation is not in a valid PENDING state for cancellation/
    );

    // 5. Subsequent consume attempt must also fail
    await assert.rejects(
      repo.consumeReservation({ reservationId, referenceOrderId: 'ord_late', allowInternalFulfillment: true }),
      /Reservation is not in a valid PENDING state for consumption/
    );
  });

  it('guarantees expiry reaper idempotency across multiple execution sweeps', async () => {
    // 1. Create 2 expired reservations
    await repo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty: 1,
      checkoutSessionId: 'sess_exp1',
      ttlMinutes: -5,
    });
    await repo.atomicReserveStock({
      branchId,
      listingVariantId,
      requestedQty: 2,
      checkoutSessionId: 'sess_exp2',
      ttlMinutes: -5,
    });

    let bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.reservedQty.toString(), '3');

    // First sweep releases both
    const sweep1 = await repo.releaseExpiredReservations(100);
    assert.equal(sweep1.releasedCount, 2);

    bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.reservedQty.toString(), '0');

    // Second sweep immediately after finds 0 and modifies nothing
    const sweep2 = await repo.releaseExpiredReservations(100);
    assert.equal(sweep2.releasedCount, 0);

    bal = mockPrisma._state.balances.get(`${branchId}:${listingVariantId}`);
    assert.equal(bal.reservedQty.toString(), '0');
    assert.equal(bal.onHandQty.toString(), '10');
  });
});
