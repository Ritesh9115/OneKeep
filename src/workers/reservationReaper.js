// =========================================================================
// ONE KEEP — Stock Reservation Expiry Reaper Worker
// Periodically identifies and idempotently releases expired stock reservations
// =========================================================================

const { getPrismaClient } = require('../infrastructure/prisma/client');
const InventoryRepository = require('../repositories/InventoryRepository');

/**
 * Execute a single sweep to release expired stock reservations.
 * 
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {number} [batchLimit=100]
 * @returns {Promise<{releasedCount: number}>}
 */
async function runReservationReaperIteration(prisma, batchLimit = 100) {
  const inventoryRepo = new InventoryRepository(prisma);
  return inventoryRepo.releaseExpiredReservations(batchLimit);
}

/**
 * Start a scheduled background reaper loop.
 * 
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {Object} [options]
 * @param {number} [options.intervalMs=60000] - Interval between sweep cycles
 * @param {number} [options.batchLimit=100] - Maximum reservations per sweep
 * @param {(err: Error) => void} [options.onError] - Error handler callback
 * @returns {{ stop: () => void }}
 */
function startReservationReaper(prisma, options = {}) {
  const {
    intervalMs = 60000,
    batchLimit = 100,
    onError = (err) => console.error('[ReservationReaper] Error during sweep:', err),
  } = options;

  let isRunning = false;
  let timer = null;
  let isStopped = false;

  async function sweep() {
    if (isRunning || isStopped) return;
    isRunning = true;
    try {
      const result = await runReservationReaperIteration(prisma, batchLimit);
      if (result.releasedCount > 0) {
        console.log(`[ReservationReaper] Successfully released ${result.releasedCount} expired reservation(s).`);
      }
    } catch (err) {
      onError(err);
    } finally {
      isRunning = false;
    }
  }

  // Trigger initial sweep immediately
  sweep();

  timer = setInterval(sweep, intervalMs);

  return {
    stop: () => {
      isStopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      console.log('[ReservationReaper] Stopped background reaper.');
    },
  };
}

// Standalone execution entrypoint
if (require.main === module) {
  require('dotenv').config();
  const prisma = getPrismaClient({ isWorker: true });
  console.log('[ReservationReaper] Starting standalone reservation expiry worker...');

  const reaper = startReservationReaper(prisma, {
    intervalMs: parseInt(process.env.REAPER_INTERVAL_MS, 10) || 60000,
    batchLimit: parseInt(process.env.REAPER_BATCH_LIMIT, 10) || 100,
  });

  const handleShutdown = async (signal) => {
    console.log(`\n[ReservationReaper] Received ${signal}. Shutting down gracefully...`);
    reaper.stop();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', () => handleShutdown('SIGINT'));
  process.on('SIGTERM', () => handleShutdown('SIGTERM'));
}

module.exports = {
  runReservationReaperIteration,
  startReservationReaper,
};
