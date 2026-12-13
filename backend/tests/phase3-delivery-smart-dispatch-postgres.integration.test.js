const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const Redis = require('ioredis');
const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const DeliveryService = require('../src/services/DeliveryService');
const SmartDispatchService = require('../src/services/SmartDispatchService');
const DeliveryBatchRepository = require('../src/repositories/DeliveryBatchRepository');
const { OsrmRoutingAdapter } = require('../src/infrastructure/routing/osrm.adapter');
const { RoutingProviderUnavailableError } = require('../src/infrastructure/routing/routing-provider.interface');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

function createDeterministicOsrmAdapter() {
  return new OsrmRoutingAdapter({
    baseUrl: 'https://osrm.ci-fixture.internal',
    profile: 'driving',
    fetchImpl: async (url) => {
      if (url.includes('/table/v1/')) {
        const coordsStr = url.split('/table/v1/driving/')[1].split('?')[0];
        const pts = coordsStr.split(';').map((pair) => {
          const [lng, lat] = pair.split(',').map(Number);
          return { lat, lng };
        });
        const n = pts.length;
        const durations = Array.from({ length: n }, (_, i) =>
          Array.from({ length: n }, (_, j) => {
            if (i === j) return 0;
            const d = Math.hypot(pts[i].lat - pts[j].lat, pts[i].lng - pts[j].lng);
            return Math.max(60, Math.round(d * 18000));
          })
        );
        const distances = Array.from({ length: n }, (_, i) =>
          Array.from({ length: n }, (_, j) => {
            if (i === j) return 0;
            const d = Math.hypot(pts[i].lat - pts[j].lat, pts[i].lng - pts[j].lng);
            return Math.max(300, Math.round(d * 110000));
          })
        );
        return { ok: true, json: async () => ({ code: 'Ok', durations, distances }) };
      }

      const coordsStr = url.split('/route/v1/driving/')[1].split('?')[0];
      const pts = coordsStr.split(';').map((pair) => {
        const [lng, lat] = pair.split(',').map(Number);
        return { lat, lng };
      });
      const legs = [];
      let totalDist = 0;
      let totalDur = 0;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const d = Math.hypot(pts[i].lat - pts[i + 1].lat, pts[i].lng - pts[i + 1].lng);
        const dist = Math.max(300, Math.round(d * 110000));
        const dur = Math.max(60, Math.round(d * 18000));
        legs.push({ distance: dist, duration: dur });
        totalDist += dist;
        totalDur += dur;
      }
      return {
        ok: true,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              distance: totalDist,
              duration: totalDur,
              legs,
              geometry: {
                type: 'LineString',
                coordinates: pts.map((p) => [p.lng, p.lat]),
              },
            },
          ],
        }),
      };
    },
  });
}

test(
  'Phase 3 Disposable PostgreSQL & Redis Integration: Smart Batching, H3, OSRM Routing, Atomic Confirmation, Concurrency & Security',
  { skip: !RUN_PG },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.DELIVERY_OTP_SECRET =
      process.env.DELIVERY_OTP_SECRET || 'ci_disposable_delivery_otp_secret_min_32_chars';

    const prisma = getPrismaClient();
    const pgClient = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await pgClient.connect();

    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    const redisRaw = new Redis(redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
    await redisRaw.connect();
    assert.strictEqual(await redisRaw.ping(), 'PONG');

    const redisAdapter = {
      isAvailable: () => redisRaw.status === 'ready',
      isReady: () => redisRaw.status === 'ready',
      getClient: () => redisRaw,
      get: (k) => redisRaw.get(k),
      set: (k, v, ttlSec = 86400) => redisRaw.set(k, v, 'EX', ttlSec),
      del: (...keys) => redisRaw.del(...keys),
    };

    const suffix = crypto.randomUUID().slice(0, 8);
    const ids = {
      customer: crypto.randomUUID(),
      partner1: crypto.randomUUID(),
      partner2: crypto.randomUUID(),
      unapprovedPartner: crypto.randomUUID(),
      districtAdminA: crypto.randomUUID(),
      districtAdminB: crypto.randomUUID(),
      coreAdmin: crypto.randomUUID(),
      regionA: crypto.randomUUID(),
      regionB: crypto.randomUUID(),
      districtA: crypto.randomUUID(),
      districtB: crypto.randomUUID(),
      vendor: crypto.randomUUID(),
      branch1: crypto.randomUUID(),
      branch2: crypto.randomUUID(),
      app1: crypto.randomUUID(),
      app2: crypto.randomUUID(),
    };
    const createdOrderIds = [];
    const createdVendorOrderIds = [];
    const createdShipmentIds = [];
    const createdTaskIds = [];
    const createdBatchIds = [];
    const createdMediaIds = [];

    const deliveryService = new DeliveryService({ prisma, redis: redisAdapter });
    const osrmAdapter = createDeterministicOsrmAdapter();
    const smartDispatch = new SmartDispatchService({
      prisma,
      redis: redisAdapter,
      routingProvider: osrmAdapter,
    });
    const batchRepo = new DeliveryBatchRepository(prisma);

    const coreCtx = { userId: ids.coreAdmin, activeRole: 'CORE_ADMIN', isCoreAdmin: true };
    const districtACtx = { userId: ids.districtAdminA, activeRole: 'DISTRICT_ADMIN', isDistrictAdmin: true, districtId: ids.districtA, regionId: ids.regionA };
    const districtBCtx = { userId: ids.districtAdminB, activeRole: 'DISTRICT_ADMIN', isDistrictAdmin: true, districtId: ids.districtB, regionId: ids.regionB };

    async function seedOrderAndTask({
      label,
      branchId,
      dropLat,
      dropLng,
      fulfillmentStatus = 'READY_FOR_PICKUP',
      providerName = 'WYNKIE_FLEET',
      deliveryType = 'STANDARD',
    }) {
      const orderId = crypto.randomUUID();
      const voId = crypto.randomUUID();
      const shipId = crypto.randomUUID();
      const taskId = crypto.randomUUID();
      createdOrderIds.push(orderId);
      createdVendorOrderIds.push(voId);
      createdShipmentIds.push(shipId);
      createdTaskIds.push(taskId);

      await prisma.customerOrder.create({
        data: {
          id: orderId,
          orderNumber: `ORD-P3-${suffix}-${label}`,
          userId: ids.customer,
          shippingAddressSnapshot: {
            recipientName: 'P3 Customer',
            addressLine1: `Private Street ${label}`,
            city: 'Jalandhar',
            postalCode: '144001',
            phone: '+919871111111',
          },
          subtotalAmount: '300.00',
          totalAmount: '300.00',
          paymentStatus: 'PAID',
          orderStatus: 'CONFIRMED',
        },
      });
      await prisma.vendorOrder.create({
        data: {
          id: voId,
          vendorOrderNumber: `VO-P3-${suffix}-${label}`,
          customerOrderId: orderId,
          vendorId: ids.vendor,
          branchId,
          subtotalAmount: '300.00',
          totalAmount: '300.00',
          vendorPayoutAmount: '270.00',
          fulfillmentStatus,
          paymentStatus: 'PAID',
        },
      });
      await prisma.shipment.create({
        data: {
          id: shipId,
          shipmentNumber: `SHP-P3-${suffix}-${label}`,
          vendorOrderId: voId,
          carrierCode: providerName,
          trackingNumber: `TRK-P3-${suffix}-${label}`,
          status: 'PREPARED',
        },
      });
      const otp = '123456';
      const otpHash = crypto
        .createHmac('sha256', process.env.DELIVERY_OTP_SECRET)
        .update(otp)
        .digest('hex');

      return prisma.deliveryTask.create({
        data: {
          id: taskId,
          taskNumber: `TASK-P3-${suffix}-${label}`,
          shipmentId: shipId,
          branchId,
          vendorOrderId: voId,
          providerName,
          taskStatus: 'ASSIGNED',
          deliveryType,
          pickupAddressSnapshot: { name: 'Hub', city: 'Jalandhar' },
          dropAddressSnapshot: {
            recipientName: 'P3 Customer',
            addressLine1: `Private Street ${label}`,
            city: 'Jalandhar',
            postalCode: '144001',
            phone: '+919871111111',
          },
          pickupLatitude: 31.326,
          pickupLongitude: 75.5762,
          deliveryLatitude: dropLat,
          deliveryLongitude: dropLng,
          otpHash,
          otpExpiresAt: new Date(Date.now() + 3600000),
        },
      });
    }

    async function seedVerifiedPartner(userId, appId, empSuffix) {
      const role = await prisma.platformRole.upsert({
        where: { roleCode: 'DELIVERY_PARTNER' },
        update: {},
        create: { roleCode: 'DELIVERY_PARTNER', name: 'Delivery Partner' },
      });
      await prisma.userPlatformRole.create({
        data: { userId, roleId: role.id, grantedByUserId: ids.coreAdmin },
      });
      const emp = await prisma.employee.create({
        data: {
          userId,
          employeeId: `9${empSuffix}`,
          idRange: 'DELIVERY_FLEET',
          primaryRole: 'DELIVERY_PARTNER',
          status: 'ACTIVE',
          privateEmail: `p3_${empSuffix}@wynkie.test`,
          fullName: `P3 Partner ${empSuffix}`,
        },
      });
      await prisma.deliveryPartnerApplication.create({
        data: {
          id: appId,
          userId,
          applicationNumber: `DPA-P3-${suffix}-${empSuffix}`,
          fullName: `P3 Partner ${empSuffix}`,
          phoneNumber: '+919800000010',
          city: 'Jalandhar',
          districtId: ids.districtA,
          vehicleType: 'SCOOTER',
          vehicleCategory: 'SCOOTER',
          status: 'APPROVED',
          bankVerificationStatus: 'VERIFIED',
          backgroundCheckStatus: 'PASSED',
          trainingCompletedAt: new Date(),
          assessmentPassed: true,
          agreementAcceptedAt: new Date(),
          agreementVersion: '2026-12-v1',
        },
      });
      const profile = await prisma.deliveryPartnerProfile.create({
        data: {
          userId,
          applicationId: appId,
          employeeId: emp.id,
          primaryDistrictId: ids.districtA,
          vehicleCategory: 'SCOOTER',
          identityKycVerified: true,
          vehicleKycVerified: true,
          bankKycVerified: true,
          documentsVerified: true,
          backgroundVerified: true,
          trainingCompleted: true,
          agreementSigned: true,
          activationStatus: 'ACTIVE',
          activatedByUserId: ids.coreAdmin,
          activatedAt: new Date(),
        },
      });
      const mediaId = crypto.randomUUID();
      createdMediaIds.push(mediaId);
      await prisma.mediaAsset.create({
        data: {
          id: mediaId,
          uploadedByUserId: userId,
          s3Bucket: 'wynkie-kyc-ci',
          s3Key: `kyc/p3/${suffix}/${userId}.jpg`,
          originalFileName: 'id.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 102400n,
          contentSha256: crypto.createHash('sha256').update(mediaId).digest('hex'),
        },
      });
      await prisma.deliveryPartnerDocument.create({
        data: {
          applicationId: appId,
          partnerProfileId: profile.id,
          mediaAssetId: mediaId,
          documentType: 'IDENTITY_PROOF',
          reviewStatus: 'VERIFIED',
          expiresAt: new Date(Date.now() + 365 * 86400000),
        },
      });
      return { emp, profile };
    }

    try {
      console.log('[Phase3-PG] 1/6 Verifying Phase 3 migration tables & partial unique index...');
      const tblRes = await pgClient.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('delivery_batches', 'delivery_batch_tasks') ORDER BY tablename"
      );
      assert.deepStrictEqual(
        tblRes.rows.map((r) => r.tablename),
        ['delivery_batch_tasks', 'delivery_batches']
      );
      const idxRes = await pgClient.query(
        "SELECT indexname FROM pg_indexes WHERE tablename = 'delivery_batch_tasks' AND indexname = 'uq_dbt_active_task'"
      );
      assert.strictEqual(idxRes.rows.length, 1);

      console.log('[Phase3-PG] 2/6 Seeding geo hierarchy, vendor branches, users & verified partners...');
      await prisma.user.createMany({
        data: [
          { id: ids.customer, email: `p3_cust_${suffix}@wynkie.test`, displayName: 'P3 Customer', isActive: true },
          { id: ids.partner1, email: `p3_p1_${suffix}@wynkie.test`, displayName: 'P3 Partner 1', isActive: true },
          { id: ids.partner2, email: `p3_p2_${suffix}@wynkie.test`, displayName: 'P3 Partner 2', isActive: true },
          { id: ids.unapprovedPartner, email: `p3_unapp_${suffix}@wynkie.test`, displayName: 'Unapproved', isActive: true },
          { id: ids.districtAdminA, email: `p3_da_${suffix}@wynkie.test`, displayName: 'DA A', isActive: true },
          { id: ids.districtAdminB, email: `p3_db_${suffix}@wynkie.test`, displayName: 'DB B', isActive: true },
          { id: ids.coreAdmin, email: `p3_ca_${suffix}@wynkie.test`, displayName: 'Core Admin', isActive: true },
        ],
      });
      await prisma.platformRegion.createMany({
        data: [
          { id: ids.regionA, regionCode: `P3-RA-${suffix}`, name: 'P3 Region A', countryCode: 'IN', isActive: true },
          { id: ids.regionB, regionCode: `P3-RB-${suffix}`, name: 'P3 Region B', countryCode: 'IN', isActive: true },
        ],
      });
      await prisma.platformDistrict.createMany({
        data: [
          { id: ids.districtA, districtCode: `P3-DA-${suffix}`, name: 'P3 Jalandhar', state: 'Punjab', countryCode: 'IN', regionId: ids.regionA, isActive: true },
          { id: ids.districtB, districtCode: `P3-DB-${suffix}`, name: 'P3 Jaipur', state: 'Rajasthan', countryCode: 'IN', regionId: ids.regionB, isActive: true },
        ],
      });
      await prisma.vendor.create({
        data: {
          id: ids.vendor,
          legalName: `P3 Vendor ${suffix}`,
          tradeName: `P3 Store ${suffix}`,
          slug: `p3-store-${suffix}`,
          status: 'ACTIVE',
          primaryContactName: 'Owner',
          primaryContactEmail: `p3_v_${suffix}@wynkie.test`,
          primaryContactPhone: '+919900000011',
        },
      });
      await prisma.vendorBranch.createMany({
        data: [
          {
            id: ids.branch1,
            vendorId: ids.vendor,
            districtJurisdictionCode: `P3-DA-${suffix}`,
            branchCode: `P3-B1-${suffix}`,
            name: 'Hub 1',
            slug: `p3-hub1-${suffix}`,
            phoneNumber: '+919900000012',
            addressLine1: 'Model Town',
            city: 'Jalandhar',
            state: 'Punjab',
            postalCode: '144001',
            latitude: 31.326,
            longitude: 75.5762,
            isActive: true,
          },
          {
            id: ids.branch2,
            vendorId: ids.vendor,
            districtJurisdictionCode: `P3-DA-${suffix}`,
            branchCode: `P3-B2-${suffix}`,
            name: 'Hub 2',
            slug: `p3-hub2-${suffix}`,
            phoneNumber: '+919900000013',
            addressLine1: 'Urban Estate',
            city: 'Jalandhar',
            state: 'Punjab',
            postalCode: '144022',
            latitude: 31.305,
            longitude: 75.591,
            isActive: true,
          },
        ],
      });

      await seedVerifiedPartner(ids.partner1, ids.app1, suffix.slice(0, 4));
      await seedVerifiedPartner(ids.partner2, ids.app2, `2${suffix.slice(0, 3)}`);

      // Seed tasks: 2 eligible at branch1, 1 different branch, 1 external 3PL, 1 not ready, 1 missing coords
      const t1 = await seedOrderAndTask({ label: '1', branchId: ids.branch1, dropLat: 31.334, dropLng: 75.584 });
      const t2 = await seedOrderAndTask({ label: '2', branchId: ids.branch1, dropLat: 31.329, dropLng: 75.579 });
      await seedOrderAndTask({ label: 'b2', branchId: ids.branch2, dropLat: 31.329, dropLng: 75.579 });
      await seedOrderAndTask({ label: '3pl', branchId: ids.branch1, dropLat: 31.33, dropLng: 75.58, providerName: 'SHADOWFAX' });
      await seedOrderAndTask({ label: 'nr', branchId: ids.branch1, dropLat: 31.33, dropLng: 75.58, fulfillmentStatus: 'PREPARING' });
      await seedOrderAndTask({ label: 'noc', branchId: ids.branch1, dropLat: null, dropLng: null });

      console.log('[Phase3-PG] 3/6 Testing presence TTL, stale GPS exclusion, routing failure & batch preview...');
      // Partner1 online with fresh GPS; Partner2 offline
      await deliveryService.updateRiderAvailability({
        riderId: ids.partner1,
        isOnline: true,
        latitude: 31.3265,
        longitude: 75.5765,
      });

      // Stale GPS check: overwrite location with expired capturedAt (> 120s)
      await redisRaw.set(
        `rider:location:${ids.partner2}`,
        JSON.stringify({ riderId: ids.partner2, latitude: 31.3265, longitude: 75.5765, capturedAt: new Date(Date.now() - 300 * 1000).toISOString() }),
        'EX',
        120
      );
      await redisRaw.set(
        `rider:presence:${ids.partner2}`,
        JSON.stringify({ riderId: ids.partner2, isOnline: true, heartbeatAt: new Date().toISOString() }),
        'EX',
        180
      );

      // District B admin cannot preview District A branch
      await assert.rejects(
        () => smartDispatch.previewSmartBatches({ actorContext: districtBCtx, branchId: ids.branch1 }),
        (err) => err.statusCode === 403
      );

      // Unavailable routing provider fails safely (503)
      const brokenDispatch = new SmartDispatchService({
        prisma,
        redis: redisAdapter,
        routingProvider: new OsrmRoutingAdapter({ baseUrl: '' }),
      });
      await assert.rejects(
        () => brokenDispatch.previewSmartBatches({ actorContext: districtACtx, branchId: ids.branch1 }),
        (err) => err instanceof RoutingProviderUnavailableError && err.statusCode === 503
      );

      // Valid preview for branch1: excludes 3PL, PREPARING, missing coords; recommends ONLY partner1
      const preview = await smartDispatch.previewSmartBatches({ actorContext: districtACtx, branchId: ids.branch1 });
      assert.strictEqual(preview.batches.length, 1);
      const plan = preview.batches[0];
      assert.strictEqual(plan.stopCount, 2);
      assert.strictEqual(plan.stops[0].taskId, t2.id); // closer stop first!
      assert.strictEqual(plan.stops[1].taskId, t1.id);
      assert.strictEqual(plan.recommendedPartners.length, 1);
      assert.strictEqual(plan.recommendedPartners[0].partnerId, ids.partner1);
      assert.ok(plan.excludedPartners.some((p) => p.partnerId === ids.partner2 && p.reason === 'GPS_STALE'));

      console.log('[Phase3-PG] 4/6 Testing rollback atomicity, stale GPS block, concurrency & idempotency...');
      // Stale GPS partner cannot be confirmed
      await assert.rejects(
        () => smartDispatch.confirmBatch({ actorContext: coreCtx, idempotencyKey: `stale-${suffix}`, partnerId: ids.partner2, plan }),
        (err) => err.statusCode === 409
      );

      // Unapproved partner cannot be confirmed
      await assert.rejects(
        () => smartDispatch.confirmBatch({ actorContext: coreCtx, idempotencyKey: `unapp-${suffix}`, partnerId: ids.unapprovedPartner, plan }),
        (err) => err.statusCode === 403 || err.statusCode === 404
      );

      // Injected failure rolls back entire batch + task assignments
      const failingPrisma = new Proxy(prisma, {
        get(target, prop) {
          if (prop === '$transaction') {
            return (fn) =>
              target.$transaction((tx) => {
                const wrapped = new Proxy(tx, {
                  get(t, p) {
                    if (p === 'transactionalOutboxEvent') {
                      return { create: async () => { throw new Error('INJECTED_BATCH_TX_FAIL'); } };
                    }
                    return t[p];
                  },
                });
                return fn(wrapped);
              });
          }
          return target[prop];
        },
      });
      const failingDispatch = new SmartDispatchService({ prisma: failingPrisma, redis: redisAdapter, routingProvider: osrmAdapter });
      await assert.rejects(
        () => failingDispatch.confirmBatch({ actorContext: coreCtx, idempotencyKey: `fail-${suffix}`, partnerId: ids.partner1, plan }),
        /INJECTED_BATCH_TX_FAIL/
      );
      assert.strictEqual((await prisma.deliveryTask.findUnique({ where: { id: t1.id } })).assignedRiderId, null);

      // Concurrent confirmations on the same tasks: ONLY ONE succeeds, other gets 409 CONFLICT
      const [c1, c2] = await Promise.allSettled([
        smartDispatch.confirmBatch({ actorContext: coreCtx, idempotencyKey: `race-a-${suffix}`, partnerId: ids.partner1, plan }),
        smartDispatch.confirmBatch({ actorContext: coreCtx, idempotencyKey: `race-b-${suffix}`, partnerId: ids.partner1, plan }),
      ]);
      const okConfirm = [c1, c2].filter((r) => r.status === 'fulfilled');
      const failConfirm = [c1, c2].filter((r) => r.status === 'rejected');
      assert.strictEqual(okConfirm.length, 1);
      assert.strictEqual(failConfirm.length, 1);
      assert.strictEqual(failConfirm[0].reason.statusCode, 409);

      const confirmedBatch = okConfirm[0].value.batch;
      createdBatchIds.push(confirmedBatch.id);

      // Idempotent retry returns the exact same batch
      const idempReplay = await smartDispatch.confirmBatch({
        actorContext: coreCtx,
        idempotencyKey: confirmedBatch.idempotencyKey,
        partnerId: ids.partner1,
        plan,
      });
      assert.strictEqual(idempReplay.idempotentReplay, true);
      assert.strictEqual(idempReplay.batch.id, confirmedBatch.id);

      // DB partial unique index uq_dbt_active_task blocks inserting an active task into another batch
      const secondBatchId = crypto.randomUUID();
      createdBatchIds.push(secondBatchId);
      await prisma.deliveryBatch.create({
        data: {
          id: secondBatchId,
          batchNumber: `BAT-DUP-${suffix}`,
          branchId: ids.branch1,
          routingProvider: 'osrm',
          totalDistanceMeters: 500,
          totalDurationSeconds: 100,
          planSnapshot: {},
          idempotencyKey: `dup-batch-${suffix}`,
        },
      });
      await assert.rejects(
        () =>
          pgClient.query(
            `INSERT INTO delivery_batch_tasks (id, batch_id, delivery_task_id, stop_sequence, leg_distance_meters, leg_duration_seconds, is_active)
             VALUES ($1, $2, $3, 1, 100, 30, true)`,
            [crypto.randomUUID(), secondBatchId, t1.id]
          ),
        (err) => err.code === '23505'
      );

      console.log('[Phase3-PG] 5/6 Testing partner visibility, individual OTP completion & batch completion...');
      const activeForP1 = await smartDispatch.getActiveBatchForPartner({ partnerId: ids.partner1 });
      assert.strictEqual(activeForP1.id, confirmedBatch.id);
      const activeForP2 = await smartDispatch.getActiveBatchForPartner({ partnerId: ids.partner2 });
      assert.strictEqual(activeForP2, null);

      // Public tracking must NOT expose private customer street or partner GPS
      const tracking = await deliveryService.getPublicTracking({ trackingNumber: `TRK-P3-${suffix}-1` });
      assert.strictEqual(JSON.stringify(tracking).includes('Private Street'), false);
      assert.strictEqual(JSON.stringify(tracking).includes('31.3265'), false);

      // Complete task 2 only -> batch MUST stay ASSIGNED (not COMPLETED until ALL tasks complete)
      await deliveryService.updateDeliveryTaskStatus({ taskId: t2.id, newStatus: 'ACCEPTED', riderId: ids.partner1 });
      await deliveryService.updateDeliveryTaskStatus({ taskId: t2.id, newStatus: 'AT_PICKUP', riderId: ids.partner1 });
      await deliveryService.updateDeliveryTaskStatus({ taskId: t2.id, newStatus: 'PICKED_UP', riderId: ids.partner1 });
      await deliveryService.updateDeliveryTaskStatus({ taskId: t2.id, newStatus: 'OUT_FOR_DELIVERY', riderId: ids.partner1 });
      await deliveryService.verifyDeliveryOtp({
        taskId: t2.id,
        otp: '123456',
        user: { id: ids.partner1, role: 'DELIVERY_PARTNER' },
        riderId: ids.partner1,
      });
      assert.strictEqual((await prisma.deliveryBatch.findUnique({ where: { id: confirmedBatch.id } })).status, 'ASSIGNED');
      assert.strictEqual((await prisma.deliveryTask.findUnique({ where: { id: t1.id } })).taskStatus, 'ASSIGNED');

      // Complete task 1 via its own OTP -> NOW batch becomes COMPLETED
      await deliveryService.updateDeliveryTaskStatus({ taskId: t1.id, newStatus: 'ACCEPTED', riderId: ids.partner1 });
      await deliveryService.updateDeliveryTaskStatus({ taskId: t1.id, newStatus: 'AT_PICKUP', riderId: ids.partner1 });
      await deliveryService.updateDeliveryTaskStatus({ taskId: t1.id, newStatus: 'PICKED_UP', riderId: ids.partner1 });
      await deliveryService.updateDeliveryTaskStatus({ taskId: t1.id, newStatus: 'OUT_FOR_DELIVERY', riderId: ids.partner1 });
      await deliveryService.verifyDeliveryOtp({
        taskId: t1.id,
        otp: '123456',
        user: { id: ids.partner1, role: 'DELIVERY_PARTNER' },
        riderId: ids.partner1,
      });
      assert.strictEqual((await prisma.deliveryBatch.findUnique({ where: { id: confirmedBatch.id } })).status, 'COMPLETED');

      console.log('[Phase3-PG] 6/6 Testing batch cancellation & offline presence cleanup...');
      // Cancel secondBatch cleanly
      const cancelled = await batchRepo.cancelBatchAtomic({
        actorContext: coreCtx,
        batchId: secondBatchId,
        reason: 'CI cancellation lifecycle test',
      });
      assert.strictEqual(cancelled.status, 'CANCELLED');

      // Going offline deletes presence + location keys
      await deliveryService.updateRiderAvailability({ riderId: ids.partner1, isOnline: false });
      assert.strictEqual(await redisRaw.get(`rider:presence:${ids.partner1}`), null);
      assert.strictEqual(await redisRaw.get(`rider:location:${ids.partner1}`), null);

      console.log('[Phase3-PG] All Phase 3 PostgreSQL & Redis integration assertions passed.');
    } finally {
      console.log('[Phase3-PG] Cleaning up mutable test records (preserving immutable SecurityAuditLog + actors)...');
      try {
        await prisma.transactionalOutboxEvent.deleteMany({
          where: { aggregateId: { in: [...createdBatchIds, ...createdTaskIds] } },
        });
        await prisma.deliveryBatchTask.deleteMany({
          where: { batchId: { in: createdBatchIds } },
        });
        await prisma.deliveryBatch.deleteMany({
          where: { id: { in: createdBatchIds } },
        });
        await prisma.deliveryTrackingEvent.deleteMany({
          where: { deliveryTaskId: { in: createdTaskIds } },
        });
        await prisma.deliveryTask.deleteMany({
          where: { id: { in: createdTaskIds } },
        });
        await prisma.orderStatusHistory.deleteMany({
          where: { vendorOrderId: { in: createdVendorOrderIds } },
        });
        await prisma.shipment.deleteMany({
          where: { id: { in: createdShipmentIds } },
        });
        await prisma.vendorOrder.deleteMany({
          where: { id: { in: createdVendorOrderIds } },
        });
        await prisma.customerOrder.deleteMany({
          where: { id: { in: createdOrderIds } },
        });
        await prisma.deliveryPartnerDocument.deleteMany({
          where: { applicationId: { in: [ids.app1, ids.app2] } },
        });
        await prisma.deliveryPartnerProfile.deleteMany({
          where: { userId: { in: [ids.partner1, ids.partner2] } },
        });
        await prisma.deliveryPartnerApplication.deleteMany({
          where: { id: { in: [ids.app1, ids.app2] } },
        });
        await prisma.employee.deleteMany({
          where: { userId: { in: [ids.partner1, ids.partner2] } },
        });
        await prisma.userPlatformRole.deleteMany({
          where: { userId: { in: [ids.partner1, ids.partner2] } },
        });
        await prisma.mediaAsset.deleteMany({
          where: { id: { in: createdMediaIds } },
        });
        await prisma.vendorBranch.deleteMany({
          where: { id: { in: [ids.branch1, ids.branch2] } },
        });
        await prisma.vendor.deleteMany({
          where: { id: ids.vendor },
        });
        await prisma.platformDistrict.deleteMany({
          where: { id: { in: [ids.districtA, ids.districtB] } },
        });
        await prisma.platformRegion.deleteMany({
          where: { id: { in: [ids.regionA, ids.regionB] } },
        });
        await prisma.user.deleteMany({
          where: { id: { in: [ids.customer, ids.partner1, ids.partner2, ids.unapprovedPartner] } },
        });
        await redisRaw.del(
          `rider:availability:${ids.partner1}`,
          `rider:presence:${ids.partner1}`,
          `rider:location:${ids.partner1}`,
          `rider:availability:${ids.partner2}`,
          `rider:presence:${ids.partner2}`,
          `rider:location:${ids.partner2}`
        );
      } finally {
        await Promise.race([
          redisRaw.quit(),
          new Promise((resolve) => setTimeout(resolve, 1500).unref()),
        ]).catch(() => {});
        try { redisRaw.disconnect(); } catch (_) {}
        try {
          const { redisManager } = require('../src/infrastructure/cache/redis.client');
          await redisManager.disconnect().catch(() => {});
        } catch (_) {}
        await pgClient.end().catch(() => {});
        await disconnectPrisma().catch(() => {});
        console.log('[Phase3-PG] Cleanup complete.');
      }
    }
  }
);
