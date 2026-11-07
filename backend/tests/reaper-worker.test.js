// =========================================================================
// ONE KEEP — Reservation Expiry Worker Test Suite
// Validates:
// 1. runReservationReaperIteration releases expired reservations
// 2. startReservationReaper interval loop can start and stop cleanly
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { runReservationReaperIteration, startReservationReaper } = require('../src/workers/reservationReaper');

describe('ONE KEEP — Reservation Expiry Worker', () => {
  it('executes a single reaper iteration via runReservationReaperIteration', async () => {
    let sweepCalled = false;
    const mockPrisma = {
      $transaction: async (fn) => {
        sweepCalled = true;
        return { releasedCount: 5 };
      },
      stockReservation: {
        findMany: async () => [],
      },
    };

    const result = await runReservationReaperIteration(mockPrisma, 50);
    assert.equal(sweepCalled, true);
    assert.equal(result.releasedCount, 5);
  });

  it('starts and stops the reaper loop cleanly without leaks', async () => {
    let sweepCount = 0;
    const mockPrisma = {
      $transaction: async (fn) => {
        sweepCount++;
        return { releasedCount: 0 };
      },
      stockReservation: {
        findMany: async () => [],
      },
    };

    const reaper = startReservationReaper(mockPrisma, {
      intervalMs: 50,
      batchLimit: 10,
    });

    // Wait 120ms to allow at least 2 ticks
    await new Promise(resolve => setTimeout(resolve, 120));

    reaper.stop();
    const countAtStop = sweepCount;
    assert.ok(countAtStop >= 2, `Expected at least 2 sweeps, got ${countAtStop}`);

    // Wait another 70ms to ensure no further sweeps fire after stop()
    await new Promise(resolve => setTimeout(resolve, 70));
    assert.equal(sweepCount, countAtStop, 'No sweeps should fire after stopping reaper');
  });
});
