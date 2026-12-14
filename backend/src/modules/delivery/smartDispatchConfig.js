// =========================================================================
// WYNKIE Smart Delivery — Phase 3 Smart Dispatch Configuration
// Centralized environment-driven thresholds with safe defaults.
// =========================================================================

function parsePositiveInt(val, fallback) {
  const n = Number.parseInt(String(val ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parsePositiveFloat(val, fallback) {
  const n = Number.parseFloat(String(val ?? ''));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function getSmartDispatchConfig(env = process.env) {
  const maxBatchSize = Math.min(5, parsePositiveInt(env.DELIVERY_MAX_BATCH_SIZE, 5));
  const maxPartnerActiveTasks = Math.min(5, parsePositiveInt(env.DELIVERY_MAX_PARTNER_ACTIVE_TASKS, 5));
  const h3Resolution = Math.min(11, Math.max(5, parsePositiveInt(env.DELIVERY_H3_RESOLUTION, 8)));

  return Object.freeze({
    maxBatchSize,
    maxPartnerActiveTasks,
    h3Resolution,
    h3NeighborRing: Math.min(3, Math.max(0, Number.parseInt(String(env.DELIVERY_H3_NEIGHBOR_RING ?? '1'), 10) || 1)),
    maxDropClusterRadiusKm: parsePositiveFloat(env.DELIVERY_MAX_DROP_CLUSTER_RADIUS_KM, 5.0),
    maxPickupToPartnerKm: parsePositiveFloat(env.DELIVERY_MAX_PICKUP_TO_PARTNER_KM, 8.0),
    maxDetourRatio: parsePositiveFloat(env.DELIVERY_MAX_DETOUR_RATIO, 1.8),
    minBatchSavingsSeconds: Math.max(0, Number.parseInt(String(env.DELIVERY_MIN_BATCH_SAVINGS_SECONDS ?? '0'), 10) || 0),
    presenceTtlSeconds: parsePositiveInt(env.DELIVERY_PARTNER_PRESENCE_TTL_SECONDS, 180),
    gpsFreshnessSeconds: parsePositiveInt(env.DELIVERY_PARTNER_GPS_FRESHNESS_SECONDS, 120),
    routingProvider: String(env.DELIVERY_ROUTING_PROVIDER || 'osrm').trim().toLowerCase(),
    osrmBaseUrl: String(env.OSRM_BASE_URL || '').trim().replace(/\/+$/, ''),
    osrmProfile: String(env.OSRM_ROUTING_PROFILE || 'driving').trim().toLowerCase(),
    osrmTimeoutMs: parsePositiveInt(env.OSRM_TIMEOUT_MS, 5000),
    osrmMaxRetries: Math.min(3, Math.max(0, Number.parseInt(String(env.OSRM_MAX_RETRIES ?? '1'), 10) || 1)),
    routingVersion: 'osrm-v1',
  });
}

const DISPATCHABLE_TASK_STATUSES = Object.freeze(['ASSIGNED', 'PENDING']);
const ACTIVE_BATCH_STATUSES = Object.freeze(['ASSIGNED', 'ACCEPTED', 'IN_PROGRESS']);
const TERMINAL_TASK_STATUSES = Object.freeze(['DELIVERED', 'CANCELLED', 'FAILED']);

module.exports = {
  getSmartDispatchConfig,
  DISPATCHABLE_TASK_STATUSES,
  ACTIVE_BATCH_STATUSES,
  TERMINAL_TASK_STATUSES,
};
