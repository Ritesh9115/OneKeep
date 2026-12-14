const test = require('node:test');
const assert = require('node:assert/strict');
const DeliveryService = require('../src/services/DeliveryService');
const DeliveryController = require('../src/modules/delivery/delivery.controller');
const AdminDeliveryControlRepository = require('../src/repositories/AdminDeliveryControlRepository');
const { OsrmRoutingAdapter } = require('../src/infrastructure/routing/osrm.adapter');
const { RoutingProviderUnavailableError } = require('../src/infrastructure/routing/routing-provider.interface');

function makeMemoryRedis() {
  const store = new Map();
  return {
    isReady: () => true,
    isAvailable: () => true,
    get: async (k) => (store.has(k) ? store.get(k).val : null),
    set: async (k, val, ttl) => {
      store.set(k, { val, ttl });
      return 'OK';
    },
    del: async (...keys) => {
      for (const k of keys) store.delete(k);
    },
    _store: store,
  };
}

function makeEligiblePrisma(riderId) {
  return {
    user: {
      findUnique: async ({ where }) =>
        where.id === riderId ? { id: riderId, isActive: true, isSuspended: false } : null,
    },
    userPlatformRole: {
      findMany: async () => [{ role: { roleCode: 'DELIVERY_PARTNER' } }],
    },
    employee: {
      findFirst: async () => ({ id: 'emp-1', status: 'ACTIVE' }),
    },
    deliveryPartnerApplication: {
      findFirst: async () => ({ id: 'app-1', status: 'APPROVED' }),
    },
    deliveryPartnerProfile: {
      findUnique: async () => ({
        id: 'prof-1',
        userId: riderId,
        activationStatus: 'ACTIVE',
        identityKycVerified: true,
        vehicleKycVerified: true,
        bankKycVerified: true,
        documentsVerified: true,
        backgroundVerified: true,
        trainingCompleted: true,
        agreementSigned: true,
        activatedByUserId: 'admin-1',
      }),
    },
    deliveryPartnerDocument: {
      findMany: async () => [
        { documentType: 'IDENTITY_PROOF', reviewStatus: 'VERIFIED', expiresAt: new Date(Date.now() + 86400000) },
      ],
    },
  };
}

test('Phase 4A Unit: Partner GPS telemetry validates coordinates, accuracy, freshness, throttling, and offline cleanup', async () => {
  const riderId = '11111111-1111-4111-8111-111111111111';
  const redis = makeMemoryRedis();
  const service = new DeliveryService({ prisma: makeEligiblePrisma(riderId), redis });

  // Reject coarse accuracy > 500m
  await assert.rejects(
    () => service.updateRiderLocation({ riderId, latitude: 31.326, longitude: 75.576, accuracyMeters: 900 }),
    (err) => err.statusCode === 422
  );

  // Reject stale capturedAt (> 120s old)
  await assert.rejects(
    () =>
      service.updateRiderLocation({
        riderId,
        latitude: 31.326,
        longitude: 75.576,
        capturedAt: new Date(Date.now() - 200 * 1000).toISOString(),
      }),
    (err) => err.statusCode === 422
  );

  // Reject future capturedAt
  await assert.rejects(
    () =>
      service.updateRiderLocation({
        riderId,
        latitude: 31.326,
        longitude: 75.576,
        capturedAt: new Date(Date.now() + 120 * 1000).toISOString(),
      }),
    (err) => err.statusCode === 422
  );

  // Valid ping updates presence (180s) & location (120s)
  const res1 = await service.updateRiderLocation({
    riderId,
    latitude: 31.326,
    longitude: 75.576,
    accuracyMeters: 15,
  });
  assert.strictEqual(res1.accepted, true);
  assert.strictEqual(res1.throttled, false);
  assert.strictEqual(redis._store.get(`rider:presence:${riderId}`).ttl, 180);
  assert.strictEqual(redis._store.get(`rider:location:${riderId}`).ttl, 120);

  // Immediate repeat at same location is throttled
  const res2 = await service.updateRiderLocation({
    riderId,
    latitude: 31.32601,
    longitude: 75.57601,
    accuracyMeters: 15,
  });
  assert.strictEqual(res2.throttled, true);

  // Going offline clears all presence, location, and throttle keys
  await service.updateRiderAvailability({ riderId, isOnline: false });
  assert.strictEqual(redis._store.has(`rider:presence:${riderId}`), false);
  assert.strictEqual(redis._store.has(`rider:location:${riderId}`), false);
  assert.strictEqual(redis._store.has(`rider:location:throttle:${riderId}`), false);
});

test('Phase 4A Unit: IDOR protection blocks client-supplied riderId on location endpoint and rejects suspended partners', async () => {
  const controller = new DeliveryController({});
  const req = {
    auth: { userId: 'rider-1', roles: ['DELIVERY_PARTNER'] },
    body: { riderId: 'rider-2', latitude: 31.326, longitude: 75.576 },
    query: {},
  };
  let caught = null;
  await controller.updateRiderLocation(req, {}, (err) => { caught = err; });
  assert.strictEqual(caught.statusCode, 403);

  const suspendedPrisma = makeEligiblePrisma('rider-1');
  suspendedPrisma.deliveryPartnerProfile.findUnique = async () => ({
    id: 'prof-1',
    userId: 'rider-1',
    activationStatus: 'SUSPENDED',
  });
  const service = new DeliveryService({ prisma: suspendedPrisma, redis: makeMemoryRedis() });
  await assert.rejects(
    () => service.updateRiderLocation({ riderId: 'rider-1', latitude: 31.326, longitude: 75.576 }),
    (err) => err.statusCode === 403
  );
});

test('Phase 4A Unit: Public tracking hides exact customer street/phone and rounds partner GPS while using OSRM ETA', async () => {
  const riderId = 'rider-1';
  const redis = makeMemoryRedis();
  await redis.set(`rider:presence:${riderId}`, JSON.stringify({ riderId, isOnline: true, heartbeatAt: new Date().toISOString() }), 180);
  await redis.set(`rider:location:${riderId}`, JSON.stringify({ riderId, latitude: 31.326489, longitude: 75.576321, capturedAt: new Date().toISOString() }), 120);

  const osrm = new OsrmRoutingAdapter({
    baseUrl: 'https://osrm.test.internal',
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [{ distance: 1850, duration: 360, legs: [{ distance: 1850, duration: 360 }], geometry: { type: 'LineString', coordinates: [[75.576321, 31.326489], [75.585, 31.335]] } }],
      }),
    }),
  });

  const service = new DeliveryService({
    prisma: {},
    redis,
    routingProvider: osrm,
    shipmentRepo: {
      getShipmentByTrackingNumber: async () => ({
        trackingNumber: 'TRK-4A-1',
        carrierCode: 'WYNKIE_FLEET',
        status: 'IN_TRANSIT',
        deliveryTasks: [
          {
            id: 'task-1',
            taskStatus: 'OUT_FOR_DELIVERY',
            assignedRiderId: riderId,
            driverName: 'Ravi Kumar',
            deliveryLatitude: 31.335,
            deliveryLongitude: 75.585,
            pickupAddressSnapshot: { city: 'Jalandhar' },
            dropAddressSnapshot: { addressLine1: 'Secret House 42', phone: '+919876543210', city: 'Jalandhar', postalCode: '144001' },
            trackingEvents: [],
          },
        ],
      }),
    },
  });

  const pub = await service.getPublicTracking({ trackingNumber: 'TRK-4A-1' });
  const serialized = JSON.stringify(pub);
  assert.strictEqual(serialized.includes('Secret House 42'), false);
  assert.strictEqual(serialized.includes('9876543210'), false);
  assert.strictEqual(serialized.includes('31.326489'), false);
  assert.strictEqual(pub.liveTelemetry.gpsStatus, 'LIVE');
  assert.strictEqual(pub.liveTelemetry.partnerFirstName, 'Ravi');
  assert.strictEqual(pub.liveTelemetry.coarsePartnerArea.approximateLatitude, 31.33);
  assert.strictEqual(pub.etaMinutes, 6);
  assert.strictEqual(pub.etaSource, 'OSRM');

  // getTaskRoute fails safely with 503 when OSRM is unavailable
  const downService = new DeliveryService({
    prisma: {},
    redis,
    routingProvider: new OsrmRoutingAdapter({ baseUrl: '' }),
    deliveryTaskRepo: {
      getDeliveryTaskById: async () => ({
        id: 'task-1',
        taskNumber: 'T-1',
        taskStatus: 'OUT_FOR_DELIVERY',
        assignedRiderId: riderId,
        pickupLatitude: 31.326,
        pickupLongitude: 75.576,
        deliveryLatitude: 31.335,
        deliveryLongitude: 75.585,
      }),
    },
  });
  await assert.rejects(
    () => downService.getTaskRoute({ taskId: 'task-1', riderId }),
    (err) => err instanceof RoutingProviderUnavailableError && err.statusCode === 503
  );
});

test('Phase 4A Unit: Admin fleet monitoring enforces district scope', async () => {
  let capturedWhere = null;
  const repo = new AdminDeliveryControlRepository({
    deliveryPartnerProfile: {
      findMany: async ({ where }) => {
        capturedWhere = where;
        return [];
      },
    },
  });
  const res = await repo.getDeliveryFleetTelemetry({
    actorContext: { userId: 'da-1', activeRole: 'DISTRICT_ADMIN', districtId: 'dist-123' },
    redis: makeMemoryRedis(),
  });
  assert.strictEqual(capturedWhere.primaryDistrictId, 'dist-123');
  assert.strictEqual(res.scope, 'DISTRICT_ADMIN');
});

test('Phase 4A Audit Regression: malformed Redis telemetry never crashes public tracking and duplicate dispatch returns 409', async () => {
  const redis = makeMemoryRedis();
  await redis.set('rider:presence:rider-x', '{corrupt-json', 180);
  await redis.set('rider:location:rider-x', '{corrupt-json', 120);

  const service = new DeliveryService({
    prisma: {
      vendorOrder: {
        findUnique: async () => ({ id: 'vo-1', vendorId: 'v-1', fulfillmentStatus: 'READY_FOR_PICKUP' }),
      },
    },
    redis,
    shipmentRepo: {
      getShipmentsByVendorOrderId: async () => [{ id: 'shp-1' }],
      getShipmentByTrackingNumber: async () => ({
        trackingNumber: 'TRK-CORRUPT',
        carrierCode: 'WYNKIE_FLEET',
        status: 'IN_TRANSIT',
        deliveryTasks: [{ id: 't-1', taskStatus: 'OUT_FOR_DELIVERY', assignedRiderId: 'rider-x', trackingEvents: [] }],
      }),
    },
    deliveryTaskRepo: {
      getDeliveryTasksByVendorOrderId: async () => [{ id: 't-1', taskNumber: 'TSK-1', taskStatus: 'ASSIGNED' }],
    },
  });

  const pub = await service.getPublicTracking({ trackingNumber: 'TRK-CORRUPT' });
  assert.strictEqual(pub.liveTelemetry.gpsStatus, 'OFFLINE');

  await assert.rejects(
    () => service.dispatchDeliveryTask({ vendorOrderId: 'vo-1', vendorId: 'v-1' }),
    (err) => err.statusCode === 409
  );
});

test('Production Hardening: Real offline RedisClientManager prevents false GPS/availability success (returns 503)', async () => {
  const { RedisClientManager } = require('../src/infrastructure/cache/redis.client');
  const offlineRedis = new RedisClientManager({ url: '' });
  const riderId = '11111111-1111-4111-8111-111111111111';
  const service = new DeliveryService({ prisma: makeEligiblePrisma(riderId), redis: offlineRedis });

  await assert.rejects(
    () => service.updateRiderAvailability({ riderId, isOnline: true, latitude: 31.326, longitude: 75.576 }),
    (err) => err.statusCode === 503
  );
  await assert.rejects(
    () => service.updateRiderLocation({ riderId, latitude: 31.326, longitude: 75.576, accuracyMeters: 10 }),
    (err) => err.statusCode === 503
  );
  const avail = await service.getRiderAvailability({ riderId });
  assert.strictEqual(avail.isOnline, false);
  assert.strictEqual(avail.redisUnavailable, true);
});
