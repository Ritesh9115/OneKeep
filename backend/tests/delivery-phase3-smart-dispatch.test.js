const test = require('node:test');
const assert = require('node:assert/strict');
const { OsrmRoutingAdapter } = require('../src/infrastructure/routing/osrm.adapter');
const { RoutingProviderUnavailableError } = require('../src/infrastructure/routing/routing-provider.interface');
const { optimizeStopSequence } = require('../src/modules/delivery/routeOptimizer');
const {
  computeH3Cell,
  evaluateTaskBatchEligibility,
  clusterBatchCandidates,
  rankPartnerCandidates,
} = require('../src/modules/delivery/batchingEngine');

test('Phase 3 Unit: OsrmRoutingAdapter formats lon,lat, validates matrices & geometry, and fails safely when unavailable', async () => {
  const unconfigured = new OsrmRoutingAdapter({ baseUrl: '' });
  await assert.rejects(
    () => unconfigured.getMatrix([{ latitude: 31.326, longitude: 75.576 }, { latitude: 31.33, longitude: 75.58 }]),
    (err) => err instanceof RoutingProviderUnavailableError && err.statusCode === 503
  );

  const requestedUrls = [];
  const adapter = new OsrmRoutingAdapter({
    baseUrl: 'https://osrm.internal.wynkie.test',
    profile: 'driving',
    fetchImpl: async (url) => {
      requestedUrls.push(url);
      if (url.includes('/table/v1/driving/')) {
        return {
          ok: true,
          json: async () => ({
            code: 'Ok',
            durations: [
              [0, 300, 120],
              [300, 0, 200],
              [120, 180, 0],
            ],
            distances: [
              [0, 2400, 900],
              [2400, 0, 1500],
              [900, 1300, 0],
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              distance: 2200,
              duration: 300,
              legs: [
                { distance: 900, duration: 120 },
                { distance: 1300, duration: 180 },
              ],
              geometry: {
                type: 'LineString',
                coordinates: [
                  [75.576, 31.326],
                  [75.58, 31.33],
                  [75.585, 31.335],
                ],
              },
            },
          ],
        }),
      };
    },
  });

  const matrix = await adapter.getMatrix([
    { latitude: 31.326, longitude: 75.576 },
    { latitude: 31.335, longitude: 75.585 },
    { latitude: 31.33, longitude: 75.58 },
  ]);
  assert.ok(requestedUrls[0].includes('75.576,31.326;75.585,31.335;75.58,31.33'));
  assert.strictEqual(matrix.durationsSeconds[0][2], 120);

  const route = await adapter.getRoute([
    { latitude: 31.326, longitude: 75.576 },
    { latitude: 31.33, longitude: 75.58 },
    { latitude: 31.335, longitude: 75.585 },
  ]);
  assert.strictEqual(route.distanceMeters, 2200);
  assert.strictEqual(route.durationSeconds, 300);
  assert.strictEqual(route.geometry.coordinates.length, 3);
  assert.strictEqual(route.isRoadEstimate, true);

  // HTTP 503 from OSRM must throw RoutingProviderUnavailableError (no silent straight-line fallback)
  const downAdapter = new OsrmRoutingAdapter({
    baseUrl: 'https://osrm.internal.wynkie.test',
    maxRetries: 0,
    fetchImpl: async () => ({ ok: false, status: 503 }),
  });
  await assert.rejects(
    () => downAdapter.getRoute([{ latitude: 31.326, longitude: 75.576 }, { latitude: 31.33, longitude: 75.58 }]),
    (err) => err instanceof RoutingProviderUnavailableError
  );
});

test('Phase 3 Unit: optimizeStopSequence chooses lowest-duration route and computes individual savings', () => {
  const res = optimizeStopSequence({
    stopCount: 3,
    durationsSeconds: [
      [0, 400, 120, 500],
      [400, 0, 300, 150],
      [120, 100, 0, 260],
      [500, 150, 260, 0],
    ],
    distancesMeters: [
      [0, 3200, 900, 4000],
      [3200, 0, 2100, 1100],
      [900, 800, 0, 1900],
      [4000, 1100, 1900, 0],
    ],
  });
  // Best path: 0 -> 2 (120s) -> 1 (100s) -> 3 (150s) = 370s (stop indices [1, 0, 2])
  assert.deepStrictEqual(res.orderedStopIndices, [1, 0, 2]);
  assert.strictEqual(res.totalDurationSeconds, 370);
  assert.strictEqual(res.totalDistanceMeters, 2800);
  assert.strictEqual(res.individualDurationSeconds, 1020);
  assert.strictEqual(res.savingsDurationSeconds, 650);
});

test('Phase 3 Unit: H3 clustering, eligibility filtering, and partner ranking enforce Phase 3 rules', () => {
  const h3 = computeH3Cell(31.326, 75.576, 8);
  assert.ok(typeof h3 === 'string' && h3.length > 5);

  const baseBranch = { id: 'br-1', districtId: 'dist-1', isActive: true, latitude: 31.326, longitude: 75.576 };
  const tasks = [
    {
      id: 't-1',
      taskNumber: 'T1',
      branchId: 'br-1',
      branch: baseBranch,
      providerName: 'WYNKIE_FLEET',
      taskStatus: 'ASSIGNED',
      deliveryType: 'STANDARD',
      pickupLatitude: 31.326,
      pickupLongitude: 75.576,
      deliveryLatitude: 31.33,
      deliveryLongitude: 75.58,
      vendorOrder: { fulfillmentStatus: 'READY_FOR_PICKUP' },
    },
    {
      id: 't-2',
      taskNumber: 'T2',
      branchId: 'br-1',
      branch: baseBranch,
      providerName: 'WYNKIE_FLEET',
      taskStatus: 'ASSIGNED',
      deliveryType: 'STANDARD',
      pickupLatitude: 31.326,
      pickupLongitude: 75.576,
      deliveryLatitude: 31.331,
      deliveryLongitude: 75.581,
      vendorOrder: { fulfillmentStatus: 'READY_FOR_PICKUP' },
    },
    {
      id: 't-3pl',
      taskNumber: 'T3PL',
      branchId: 'br-1',
      branch: baseBranch,
      providerName: 'SHADOWFAX',
      taskStatus: 'ASSIGNED',
      deliveryType: 'STANDARD',
      pickupLatitude: 31.326,
      pickupLongitude: 75.576,
      deliveryLatitude: 31.331,
      deliveryLongitude: 75.581,
      vendorOrder: { fulfillmentStatus: 'READY_FOR_PICKUP' },
    },
    {
      id: 't-not-ready',
      taskNumber: 'TNR',
      branchId: 'br-1',
      branch: baseBranch,
      providerName: 'WYNKIE_FLEET',
      taskStatus: 'ASSIGNED',
      deliveryType: 'STANDARD',
      pickupLatitude: 31.326,
      pickupLongitude: 75.576,
      deliveryLatitude: 31.331,
      deliveryLongitude: 75.581,
      vendorOrder: { fulfillmentStatus: 'PREPARING' },
    },
    {
      id: 't-other-branch',
      taskNumber: 'TBR2',
      branchId: 'br-2',
      branch: { ...baseBranch, id: 'br-2' },
      providerName: 'WYNKIE_FLEET',
      taskStatus: 'ASSIGNED',
      deliveryType: 'STANDARD',
      pickupLatitude: 31.326,
      pickupLongitude: 75.576,
      deliveryLatitude: 31.331,
      deliveryLongitude: 75.581,
      vendorOrder: { fulfillmentStatus: 'READY_FOR_PICKUP' },
    },
  ];

  const { clusters, excluded } = clusterBatchCandidates(tasks);
  assert.strictEqual(excluded.length, 2);
  assert.strictEqual(clusters.length, 2); // br-1 (2 tasks) and br-2 (1 task) never mixed
  assert.strictEqual(clusters.find((c) => c.branchId === 'br-1').items.length, 2);

  assert.strictEqual(
    evaluateTaskBatchEligibility({ ...tasks[0], deliveryLatitude: null }).reason,
    'INVALID_COORDINATES'
  );

  const ranked = rankPartnerCandidates([
    { partnerId: 'p2', pickupDurationSeconds: 420, pickupDistanceKm: 2.5, gpsAgeSeconds: 10 },
    { partnerId: 'p1', pickupDurationSeconds: 180, pickupDistanceKm: 1.2, gpsAgeSeconds: 20 },
  ]);
  assert.deepStrictEqual(ranked.map((r) => r.partnerId), ['p1', 'p2']);
});
