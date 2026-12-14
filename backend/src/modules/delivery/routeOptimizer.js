// =========================================================================
// WYNKIE Smart Delivery — Bounded Deterministic Route Optimizer
// Evaluates exact lowest-duration drop-off sequence for up to 5 stops
// starting from a fixed pickup branch origin (index 0).
// Behind a clean solver boundary so OR-Tools can replace it for larger N.
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

function permute(arr) {
  if (arr.length <= 1) return [arr.slice()];
  const result = [];
  for (let i = 0; i < arr.length; i += 1) {
    const rest = arr.slice(0, i).concat(arr.slice(i + 1));
    for (const p of permute(rest)) {
      result.push([arr[i], ...p]);
    }
  }
  return result;
}

/**
 * Solve open-path TSP starting at index 0 (pickup branch) visiting indices 1..k (drop-offs).
 * Ties broken deterministically by distance then lexicographic stop order.
 */
function optimizeStopSequence({
  durationsSeconds,
  distancesMeters,
  stopCount,
  maxStops = 5,
}) {
  if (!Number.isInteger(stopCount) || stopCount < 1 || stopCount > maxStops) {
    throw new AppError(
      `Route optimizer supports between 1 and ${maxStops} drop-off stops (received ${stopCount})`,
      422,
      ErrorCodes.VALIDATION_ERROR
    );
  }
  const expectedSize = stopCount + 1;
  if (
    !Array.isArray(durationsSeconds) ||
    durationsSeconds.length !== expectedSize ||
    !Array.isArray(distancesMeters) ||
    distancesMeters.length !== expectedSize
  ) {
    throw new AppError('Invalid matrix dimensions for route optimizer', 500, ErrorCodes.INTERNAL_ERROR);
  }

  const indices = Array.from({ length: stopCount }, (_, i) => i + 1);
  const candidates = permute(indices);

  let bestOrder = null;
  let bestDuration = Infinity;
  let bestDistance = Infinity;

  for (const order of candidates) {
    let totalDuration = 0;
    let totalDistance = 0;
    let prev = 0;
    for (const next of order) {
      totalDuration += Number(durationsSeconds[prev][next]);
      totalDistance += Number(distancesMeters[prev][next]);
      prev = next;
    }

    const isBetter =
      totalDuration < bestDuration ||
      (totalDuration === bestDuration && totalDistance < bestDistance) ||
      (totalDuration === bestDuration &&
        totalDistance === bestDistance &&
        order.join(',') < (bestOrder || []).join(','));

    if (isBetter) {
      bestDuration = totalDuration;
      bestDistance = totalDistance;
      bestOrder = order;
    }
  }

  const legs = [];
  let prev = 0;
  for (const next of bestOrder) {
    legs.push({
      fromIndex: prev,
      toIndex: next,
      stopIndex: next - 1,
      distanceMeters: Math.round(Number(distancesMeters[prev][next])),
      durationSeconds: Math.round(Number(durationsSeconds[prev][next])),
    });
    prev = next;
  }

  // Individual delivery baseline: separate round-trip-free branch -> drop for each order
  let individualDistanceMeters = 0;
  let individualDurationSeconds = 0;
  for (let i = 1; i <= stopCount; i += 1) {
    individualDistanceMeters += Math.round(Number(distancesMeters[0][i]));
    individualDurationSeconds += Math.round(Number(durationsSeconds[0][i]));
  }

  return {
    solver: 'exact-bounded-js-v1',
    orderedStopIndices: bestOrder.map((idx) => idx - 1),
    legs,
    totalDistanceMeters: Math.round(bestDistance),
    totalDurationSeconds: Math.round(bestDuration),
    individualDistanceMeters,
    individualDurationSeconds,
    savingsDistanceMeters: Math.max(0, individualDistanceMeters - Math.round(bestDistance)),
    savingsDurationSeconds: Math.max(0, individualDurationSeconds - Math.round(bestDuration)),
  };
}

module.exports = {
  optimizeStopSequence,
};
