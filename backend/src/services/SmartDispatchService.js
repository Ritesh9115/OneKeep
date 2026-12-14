// =========================================================================
// WYNKIE Smart Delivery — Smart Dispatch Orchestration Service (Phase 3)
// Orchestrates H3 batching, OSRM road routing (always outside DB tx),
// deterministic route optimization, partner ranking, and atomic confirmation.
// =========================================================================

const { getPrismaClient } = require('../infrastructure/prisma/client');
const { redisManager } = require('../infrastructure/cache/redis.client');
const { createRoutingProvider } = require('../infrastructure/routing');
const { haversineDistanceKm, isValidLatLng } = require('../infrastructure/routing/routing-provider.interface');
const DeliveryBatchRepository = require('../repositories/DeliveryBatchRepository');
const { assertStrictPartnerKycEligibility } = require('../modules/delivery/partnerEligibility');
const { getSmartDispatchConfig, TERMINAL_TASK_STATUSES } = require('../modules/delivery/smartDispatchConfig');
const { optimizeStopSequence } = require('../modules/delivery/routeOptimizer');
const {
  clusterBatchCandidates,
  computePlanHash,
  rankPartnerCandidates,
} = require('../modules/delivery/batchingEngine');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');

class SmartDispatchService {
  constructor({ prisma = null, redis = null, routingProvider = null, batchRepo = null, config = null } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.redis = redis || redisManager;
    this.routingProvider = routingProvider || null;
    this.batchRepo = batchRepo || new DeliveryBatchRepository(this.prisma);
    this.config = config || getSmartDispatchConfig();
  }

  _getRoutingProvider() {
    if (this.routingProvider) return this.routingProvider;
    return createRoutingProvider();
  }

  _assertBranchOrGeoScope(actorContext, { branch = null, districtId = null } = {}) {
    if (!actorContext) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    const roles = Array.isArray(actorContext.roles) ? actorContext.roles : [];
    const activeRole = actorContext.activeRole || '';
    if (activeRole === 'CORE_ADMIN' || actorContext.isCoreAdmin || roles.includes('CORE_ADMIN')) {
      return { scope: 'GLOBAL' };
    }
    const targetDistrictId = branch?.district?.id || branch?.districtId || districtId || null;
    const targetRegionId = branch?.district?.regionId || null;

    if (activeRole === 'REGIONAL_ADMIN' || actorContext.isRegionalAdmin || roles.includes('REGIONAL_ADMIN')) {
      if (!actorContext.regionId || (targetRegionId && targetRegionId !== actorContext.regionId)) {
        throw new AppError('Forbidden: batch/branch outside Regional Admin scope', 403, ErrorCodes.FORBIDDEN);
      }
      return { scope: 'REGION', regionId: actorContext.regionId };
    }
    if (activeRole === 'DISTRICT_ADMIN' || actorContext.isDistrictAdmin || roles.includes('DISTRICT_ADMIN')) {
      if (!actorContext.districtId || (targetDistrictId && targetDistrictId !== actorContext.districtId)) {
        throw new AppError('Forbidden: batch/branch outside District Admin scope', 403, ErrorCodes.FORBIDDEN);
      }
      return { scope: 'DISTRICT', districtId: actorContext.districtId };
    }
    if (actorContext.vendorId) {
      if (branch?.vendorId && branch.vendorId !== actorContext.vendorId) {
        throw new AppError('Forbidden: branch outside authorized vendor scope', 403, ErrorCodes.FORBIDDEN);
      }
      return { scope: 'VENDOR', vendorId: actorContext.vendorId };
    }
    throw new AppError('Forbidden: dispatcher or vendor manager authority required', 403, ErrorCodes.FORBIDDEN);
  }

  async getPartnerLiveState(partnerId) {
    const cfg = this.config;
    const nowMs = Date.now();
    let presence = null;
    let location = null;

    try {
      if (this.redis && typeof this.redis.isAvailable === 'function' && this.redis.isAvailable()) {
        const [rawPresence, rawLocation] = await Promise.all([
          this.redis.get(`rider:presence:${partnerId}`),
          this.redis.get(`rider:location:${partnerId}`),
        ]);
        if (rawPresence) presence = JSON.parse(rawPresence);
        if (rawLocation) location = JSON.parse(rawLocation);
      }
    } catch (_) {}

    const isOnline = Boolean(presence?.isOnline === true);
    const presenceAgeSeconds = presence?.heartbeatAt
      ? Math.max(0, Math.round((nowMs - new Date(presence.heartbeatAt).getTime()) / 1000))
      : null;
    const presenceFresh = isOnline && presenceAgeSeconds !== null && presenceAgeSeconds <= cfg.presenceTtlSeconds;

    const hasValidCoords = location && isValidLatLng(location.latitude, location.longitude);
    const gpsAgeSeconds = location?.capturedAt
      ? Math.max(0, Math.round((nowMs - new Date(location.capturedAt).getTime()) / 1000))
      : null;
    const gpsFresh = Boolean(hasValidCoords && gpsAgeSeconds !== null && gpsAgeSeconds <= cfg.gpsFreshnessSeconds);

    return {
      partnerId,
      isOnline: presenceFresh,
      presenceAgeSeconds,
      gpsFresh,
      gpsAgeSeconds,
      latitude: gpsFresh ? Number(location.latitude) : null,
      longitude: gpsFresh ? Number(location.longitude) : null,
      reason: !isOnline
        ? 'PARTNER_OFFLINE'
        : !presenceFresh
          ? 'PRESENCE_STALE'
          : !hasValidCoords
            ? 'GPS_MISSING'
            : !gpsFresh
              ? 'GPS_STALE'
              : null,
    };
  }

  async _recommendPartnersForCluster({ cluster, provider }) {
    const profiles = await this.batchRepo.listActivePartnersInDistrict({
      districtId: cluster.districtId || null,
    });
    const recommended = [];
    const excludedPartners = [];

    for (const profile of profiles) {
      const partnerId = profile.userId;
      try {
        await assertStrictPartnerKycEligibility({ prisma: this.prisma, riderId: partnerId });
      } catch (err) {
        excludedPartners.push({ partnerId, reason: err.code || 'KYC_INELIGIBLE' });
        continue;
      }

      const activeTasks = await this.prisma.deliveryTask.count({
        where: {
          assignedRiderId: partnerId,
          taskStatus: { notIn: [...TERMINAL_TASK_STATUSES] },
        },
      });
      if (activeTasks > 0) {
        excludedPartners.push({ partnerId, reason: `HAS_ACTIVE_TASKS:${activeTasks}` });
        continue;
      }

      const live = await this.getPartnerLiveState(partnerId);
      if (!live.isOnline || !live.gpsFresh) {
        excludedPartners.push({ partnerId, reason: live.reason || 'UNAVAILABLE' });
        continue;
      }

      const distKm = haversineDistanceKm(
        live.latitude,
        live.longitude,
        cluster.pickup.latitude,
        cluster.pickup.longitude
      );
      if (distKm > this.config.maxPickupToPartnerKm) {
        excludedPartners.push({ partnerId, reason: 'TOO_FAR_FROM_PICKUP' });
        continue;
      }

      // Query real road time/distance from partner -> pickup branch
      const leg = await provider.getRoute([
        { latitude: live.latitude, longitude: live.longitude },
        cluster.pickup,
      ]);

      recommended.push({
        partnerId,
        displayName: profile.user?.displayName || 'Delivery Partner',
        vehicleCategory: profile.vehicleCategory,
        pickupDistanceKm: Math.round((leg.distanceMeters / 1000) * 100) / 100,
        pickupDistanceMeters: leg.distanceMeters,
        pickupDurationSeconds: leg.durationSeconds,
        activeTasks: 0,
        remainingCapacity: this.config.maxPartnerActiveTasks,
        gpsAgeSeconds: live.gpsAgeSeconds,
        gpsFresh: true,
        isOnline: true,
        reason: `Closest eligible partner (${Math.round(leg.durationSeconds / 60)} min road ETA to pickup, fresh GPS)`,
      });
    }

    return {
      recommendedPartners: rankPartnerCandidates(recommended),
      excludedPartners,
    };
  }

  async previewSmartBatches({ actorContext, branchId = null, districtId = null } = {}) {
    const scopeInfo = this._assertBranchOrGeoScope(actorContext, { districtId });
    if (branchId) {
      const branch = await this.prisma.vendorBranch.findUnique({
        where: { id: branchId },
        include: { district: { select: { id: true, regionId: true } } },
      });
      if (!branch) throw new AppError('Branch not found', 404, ErrorCodes.NOT_FOUND);
      this._assertBranchOrGeoScope(actorContext, { branch });
    }

    const tasks = await this.batchRepo.listCandidateTasks({
      branchId,
      districtId: scopeInfo.scope === 'DISTRICT' ? scopeInfo.districtId : districtId,
      regionId: scopeInfo.scope === 'REGION' ? scopeInfo.regionId : null,
      vendorId: scopeInfo.scope === 'VENDOR' ? scopeInfo.vendorId : null,
    });

    const activeBatchTaskIds = new Set();
    for (const t of tasks) {
      if (Array.isArray(t.batchMemberships) && t.batchMemberships.length > 0) {
        activeBatchTaskIds.add(t.id);
      }
    }

    const { clusters, excluded } = clusterBatchCandidates(tasks, {
      activeBatchTaskIds,
      config: this.config,
    });

    if (clusters.length === 0) {
      return {
        batches: [],
        excludedTasks: excluded,
        routingProvider: this.config.routingProvider,
        message: 'No eligible WYNKIE_FLEET READY_FOR_PICKUP tasks available for batching.',
      };
    }

    const provider = this._getRoutingProvider();
    const batches = [];

    for (const cluster of clusters) {
      // Routing HTTP calls execute strictly outside any database transaction
      const points = [cluster.pickup, ...cluster.items.map((it) => it.drop)];
      const matrix = await provider.getMatrix(points);
      const optimized = optimizeStopSequence({
        durationsSeconds: matrix.durationsSeconds,
        distancesMeters: matrix.distancesMeters,
        stopCount: cluster.items.length,
        maxStops: this.config.maxBatchSize,
      });

      const orderedPoints = [
        cluster.pickup,
        ...optimized.orderedStopIndices.map((idx) => cluster.items[idx].drop),
      ];
      const route = await provider.getRoute(orderedPoints);

      const orderedStops = optimized.orderedStopIndices.map((idx, pos) => {
        const item = cluster.items[idx];
        const leg = route.legs[pos] || optimized.legs[pos];
        return {
          taskId: item.task.id,
          taskNumber: item.task.taskNumber,
          stopSequence: pos + 1,
          latitude: item.drop.latitude,
          longitude: item.drop.longitude,
          h3Cell: item.h3Cell,
          legDistanceMeters: leg.distanceMeters,
          legDurationSeconds: leg.durationSeconds,
          dropSummary: {
            city: item.task.dropAddressSnapshot?.city || null,
            postalCode: item.task.dropAddressSnapshot?.postalCode || null,
          },
        };
      });

      const planHash = computePlanHash({
        branchId: cluster.branchId,
        deliveryType: cluster.deliveryType,
        orderedStops,
        routingProvider: route.provider,
        totalDistanceMeters: route.distanceMeters,
        totalDurationSeconds: route.durationSeconds,
      });

      const { recommendedPartners, excludedPartners } = await this._recommendPartnersForCluster({
        cluster,
        provider,
      });

      batches.push({
        branchId: cluster.branchId,
        branchName: cluster.items[0].task.branch?.name || null,
        districtId: cluster.districtId,
        deliveryType: cluster.deliveryType,
        h3Resolution: cluster.h3Resolution,
        stopCount: orderedStops.length,
        pickup: cluster.pickup,
        routingProvider: route.provider,
        routingProfile: route.profile,
        routingVersion: this.config.routingVersion,
        isRoadEstimate: route.isRoadEstimate === true,
        solver: optimized.solver,
        totalDistanceMeters: route.distanceMeters,
        totalDurationSeconds: route.durationSeconds,
        individualDistanceMeters: optimized.individualDistanceMeters,
        individualDurationSeconds: optimized.individualDurationSeconds,
        savingsDistanceMeters: Math.max(0, optimized.individualDistanceMeters - route.distanceMeters),
        savingsDurationSeconds: Math.max(0, optimized.individualDurationSeconds - route.durationSeconds),
        routeGeometry: route.geometry,
        stops: orderedStops,
        planHash,
        recommendedPartners,
        excludedPartners,
      });
    }

    return {
      batches,
      excludedTasks: excluded,
      routingProvider: provider.name,
      isRoadEstimate: true,
    };
  }

  async confirmBatch({ actorContext, idempotencyKey, partnerId, plan }) {
    const branch = await this.prisma.vendorBranch.findUnique({
      where: { id: plan.branchId },
      include: { district: { select: { id: true, regionId: true } } },
    });
    if (!branch) {
      throw new AppError('Pickup branch not found', 404, ErrorCodes.NOT_FOUND);
    }
    this._assertBranchOrGeoScope(actorContext, { branch });

    return this.batchRepo.confirmBatchAtomic({
      actorContext,
      idempotencyKey,
      partnerId,
      plan,
      verifyPartnerLiveState: async (pid) => {
        const live = await this.getPartnerLiveState(pid);
        if (!live.isOnline) {
          throw new AppError(`Delivery partner is not online (${live.reason || 'OFFLINE'})`, 409, ErrorCodes.CONFLICT);
        }
        if (!live.gpsFresh) {
          throw new AppError(`Delivery partner GPS location is stale or missing (${live.reason || 'GPS_STALE'})`, 409, ErrorCodes.CONFLICT);
        }
      },
    });
  }

  async getBatchById({ actorContext, batchId }) {
    const batch = await this.batchRepo.getBatchById(batchId);
    if (!batch) throw new AppError('Delivery batch not found', 404, ErrorCodes.NOT_FOUND);

    if (batch.assignedPartnerId && batch.assignedPartnerId === actorContext?.userId) {
      return batch;
    }
    this._assertBranchOrGeoScope(actorContext, { branch: batch.branch });
    return batch;
  }

  async getActiveBatchForPartner({ partnerId }) {
    if (!partnerId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }
    await assertStrictPartnerKycEligibility({ prisma: this.prisma, riderId: partnerId });
    return this.batchRepo.getActiveBatchForPartner(partnerId);
  }

  async cancelBatch({ actorContext, batchId, reason }) {
    const batch = await this.batchRepo.getBatchById(batchId);
    if (!batch) throw new AppError('Delivery batch not found', 404, ErrorCodes.NOT_FOUND);
    this._assertBranchOrGeoScope(actorContext, { branch: batch.branch });
    return this.batchRepo.cancelBatchAtomic({ actorContext, batchId, reason });
  }
}

module.exports = SmartDispatchService;
