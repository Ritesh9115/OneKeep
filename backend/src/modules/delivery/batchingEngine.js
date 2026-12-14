// =========================================================================
// WYNKIE Smart Delivery — H3 Batching & Partner Recommendation Engine
// Uses h3-js resolution-8 coarse grouping + exact Haversine/PostGIS radius
// filtering. Never replaces real road-network routing with straight-line math.
// =========================================================================

const crypto = require('crypto');
const { latLngToCell, gridDisk } = require('h3-js');
const {
  isValidLatLng,
  haversineDistanceKm,
} = require('../../infrastructure/routing/routing-provider.interface');
const {
  getSmartDispatchConfig,
  DISPATCHABLE_TASK_STATUSES,
} = require('./smartDispatchConfig');

function computeH3Cell(lat, lng, resolution = 8) {
  if (!isValidLatLng(lat, lng)) return null;
  return latLngToCell(Number(lat), Number(lng), resolution);
}

/**
 * Evaluate whether a single delivery task is eligible for WYNKIE_FLEET smart batching.
 * Returns `{ eligible: boolean, reason: string|null, h3Cell: string|null }`.
 */
function evaluateTaskBatchEligibility(task, { activeBatchTaskIds = new Set(), h3Resolution = 8 } = {}) {
  if (!task) return { eligible: false, reason: 'TASK_MISSING', h3Cell: null };
  if (task.providerName !== 'WYNKIE_FLEET') {
    return { eligible: false, reason: 'EXTERNAL_3PL_TASK', h3Cell: null };
  }
  if (task.assignedRiderId) {
    return { eligible: false, reason: 'ALREADY_ASSIGNED', h3Cell: null };
  }
  if (!DISPATCHABLE_TASK_STATUSES.includes(task.taskStatus)) {
    return { eligible: false, reason: `NON_DISPATCHABLE_STATUS:${task.taskStatus}`, h3Cell: null };
  }
  if (activeBatchTaskIds.has(task.id)) {
    return { eligible: false, reason: 'ALREADY_IN_ACTIVE_BATCH', h3Cell: null };
  }
  const voStatus = task.vendorOrder?.fulfillmentStatus || task.shipment?.vendorOrder?.fulfillmentStatus || null;
  if (voStatus !== 'READY_FOR_PICKUP') {
    return { eligible: false, reason: `ORDER_NOT_READY:${voStatus || 'UNKNOWN'}`, h3Cell: null };
  }
  const branchActive = task.branch?.isActive;
  if (branchActive === false) {
    return { eligible: false, reason: 'BRANCH_INACTIVE', h3Cell: null };
  }
  const pLat = task.pickupLatitude ?? task.branch?.latitude;
  const pLng = task.pickupLongitude ?? task.branch?.longitude;
  const dLat = task.deliveryLatitude;
  const dLng = task.deliveryLongitude;
  if (!isValidLatLng(pLat, pLng) || !isValidLatLng(dLat, dLng)) {
    return { eligible: false, reason: 'INVALID_COORDINATES', h3Cell: null };
  }
  return {
    eligible: true,
    reason: null,
    h3Cell: computeH3Cell(dLat, dLng, h3Resolution),
    pickup: { latitude: Number(pLat), longitude: Number(pLng) },
    drop: { latitude: Number(dLat), longitude: Number(dLng) },
  };
}

/**
 * Group eligible tasks into same-branch, same-deliveryType geographic clusters
 * using H3 gridDisk neighborhood + exact Haversine cluster radius verification.
 */
function clusterBatchCandidates(tasks, { activeBatchTaskIds = new Set(), config = null } = {}) {
  const cfg = config || getSmartDispatchConfig();
  const eligible = [];
  const excluded = [];

  for (const task of tasks || []) {
    const check = evaluateTaskBatchEligibility(task, {
      activeBatchTaskIds,
      h3Resolution: cfg.h3Resolution,
    });
    if (!check.eligible) {
      excluded.push({
        taskId: task?.id || null,
        taskNumber: task?.taskNumber || null,
        reason: check.reason,
      });
      continue;
    }
    eligible.push({
      task,
      h3Cell: check.h3Cell,
      pickup: check.pickup,
      drop: check.drop,
      deliveryType: String(task.deliveryType || 'STANDARD').toUpperCase(),
      branchId: task.branchId,
    });
  }

  // Group strictly by (branchId, deliveryType)
  const buckets = new Map();
  for (const item of eligible) {
    const key = `${item.branchId}::${item.deliveryType}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(item);
  }

  const clusters = [];
  for (const [, bucketItems] of buckets.entries()) {
    const remaining = bucketItems.slice().sort((a, b) => a.task.id.localeCompare(b.task.id));
    const used = new Set();

    for (const seed of remaining) {
      if (used.has(seed.task.id)) continue;
      const neighborCells = new Set(gridDisk(seed.h3Cell, cfg.h3NeighborRing));
      const group = [seed];
      used.add(seed.task.id);

      for (const cand of remaining) {
        if (used.has(cand.task.id)) continue;
        if (group.length >= cfg.maxBatchSize) break;
        // H3 coarse filter
        if (!neighborCells.has(cand.h3Cell)) continue;
        // Authoritative straight-line radius check (preliminary filter only)
        const distKm = haversineDistanceKm(
          seed.drop.latitude,
          seed.drop.longitude,
          cand.drop.latitude,
          cand.drop.longitude
        );
        if (distKm <= cfg.maxDropClusterRadiusKm) {
          group.push(cand);
          used.add(cand.task.id);
        }
      }

      clusters.push({
        branchId: seed.branchId,
        districtId: seed.task.branch?.district?.id || seed.task.branch?.districtId || null,
        deliveryType: seed.deliveryType,
        pickup: seed.pickup,
        h3Resolution: cfg.h3Resolution,
        items: group,
      });
    }
  }

  return { clusters, excluded };
}

/**
 * Deterministic plan hash ensuring confirm() matches the previewed tasks & coordinates.
 */
function computePlanHash({ branchId, deliveryType, orderedStops, routingProvider, totalDistanceMeters, totalDurationSeconds }) {
  const canonical = JSON.stringify({
    branchId,
    deliveryType,
    routingProvider,
    totalDistanceMeters,
    totalDurationSeconds,
    stops: orderedStops.map((s) => ({
      taskId: s.taskId,
      stopSequence: s.stopSequence,
      lat: Number(s.latitude).toFixed(6),
      lng: Number(s.longitude).toFixed(6),
    })),
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Rank eligible partners by distance/time to pickup branch, zero workload, and GPS freshness.
 */
function rankPartnerCandidates(candidates = []) {
  return candidates
    .slice()
    .sort((a, b) => {
      if (a.pickupDurationSeconds !== b.pickupDurationSeconds) {
        return a.pickupDurationSeconds - b.pickupDurationSeconds;
      }
      if (a.pickupDistanceKm !== b.pickupDistanceKm) {
        return a.pickupDistanceKm - b.pickupDistanceKm;
      }
      return (a.gpsAgeSeconds || 0) - (b.gpsAgeSeconds || 0);
    });
}

module.exports = {
  computeH3Cell,
  evaluateTaskBatchEligibility,
  clusterBatchCandidates,
  computePlanHash,
  rankPartnerCandidates,
};
