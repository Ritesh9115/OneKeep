const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const { RedisClientManager } = require('../src/infrastructure/cache/redis.client');
const DeliveryService = require('../src/services/DeliveryService');
const SmartDispatchService = require('../src/services/SmartDispatchService');
const AdminDeliveryControlRepository = require('../src/repositories/AdminDeliveryControlRepository');
const { OsrmRoutingAdapter } = require('../src/infrastructure/routing/osrm.adapter');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

test(
  'Phase 4A Disposable PostgreSQL & Redis Integration: Live GPS Telemetry, OSRM Tracking, Vendor Dispatch Idempotency & Fleet Geo-Scope',
  { skip: !RUN_PG },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.DELIVERY_OTP_SECRET =
      process.env.DELIVERY_OTP_SECRET || 'ci_disposable_delivery_otp_secret_min_32_chars';

    const prisma = getPrismaClient();
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    const realRedis = new RedisClientManager({ url: redisUrl });
    const connected = await realRedis.connect();
    assert.strictEqual(connected, true, 'Real RedisClientManager must connect to disposable Redis');
    const redisRaw = realRedis.getClient();

    const suffix = crypto.randomUUID().slice(0, 8);
    const ids = {
      customer: crypto.randomUUID(),
      partner: crypto.randomUUID(),
      admin: crypto.randomUUID(),
      region: crypto.randomUUID(),
      districtA: crypto.randomUUID(),
      districtB: crypto.randomUUID(),
      vendor: crypto.randomUUID(),
      branch: crypto.randomUUID(),
      order: crypto.randomUUID(),
      vendorOrder: crypto.randomUUID(),
      app: crypto.randomUUID(),
      media: crypto.randomUUID(),
    };

    const osrmFixture = new OsrmRoutingAdapter({
      baseUrl: 'https://osrm.ci-fixture.internal',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          code: 'Ok',
          routes: [
            {
              distance: 2100,
              duration: 420,
              legs: [{ distance: 2100, duration: 420 }],
              geometry: { type: 'LineString', coordinates: [[75.5762, 31.326], [75.585, 31.335]] },
            },
          ],
        }),
      }),
    });

    const deliveryService = new DeliveryService({ prisma, redis: realRedis, routingProvider: osrmFixture });
    const smartDispatch = new SmartDispatchService({ prisma, redis: realRedis, routingProvider: osrmFixture });
    const controlRepo = new AdminDeliveryControlRepository(prisma);
    let dispatchedTaskId = null;
    let dispatchedShipmentId = null;

    try {
      await prisma.user.createMany({
        data: [
          { id: ids.customer, email: `p4a_c_${suffix}@wynkie.test`, displayName: 'P4A Customer', isActive: true },
          { id: ids.partner, email: `p4a_p_${suffix}@wynkie.test`, displayName: 'P4A Partner', isActive: true },
          { id: ids.admin, email: `p4a_a_${suffix}@wynkie.test`, displayName: 'P4A Admin', isActive: true },
        ],
      });
      await prisma.platformRegion.create({
        data: { id: ids.region, regionCode: `P4A-R-${suffix}`, name: 'P4A Region', countryCode: 'IN', isActive: true },
      });
      await prisma.platformDistrict.createMany({
        data: [
          { id: ids.districtA, districtCode: `P4A-DA-${suffix}`, name: 'P4A Dist A', state: 'Punjab', countryCode: 'IN', regionId: ids.region, isActive: true },
          { id: ids.districtB, districtCode: `P4A-DB-${suffix}`, name: 'P4A Dist B', state: 'Punjab', countryCode: 'IN', regionId: ids.region, isActive: true },
        ],
      });
      await prisma.vendor.create({
        data: {
          id: ids.vendor,
          legalName: `P4A Vendor ${suffix}`,
          tradeName: `P4A Store ${suffix}`,
          slug: `p4a-store-${suffix}`,
          status: 'ACTIVE',
          primaryContactName: 'Owner',
          primaryContactEmail: `p4a_v_${suffix}@wynkie.test`,
          primaryContactPhone: '+919900000044',
        },
      });
      await prisma.vendorBranch.create({
        data: {
          id: ids.branch,
          vendorId: ids.vendor,
          districtJurisdictionCode: `P4A-DA-${suffix}`,
          branchCode: `P4A-B-${suffix}`,
          name: 'P4A Hub',
          slug: `p4a-hub-${suffix}`,
          phoneNumber: '+919900000045',
          addressLine1: 'Model Town',
          city: 'Jalandhar',
          state: 'Punjab',
          postalCode: '144001',
          latitude: 31.326,
          longitude: 75.5762,
          isActive: true,
        },
      });

      const role = await prisma.platformRole.upsert({
        where: { roleCode: 'DELIVERY_PARTNER' },
        update: {},
        create: { roleCode: 'DELIVERY_PARTNER', name: 'Delivery Partner' },
      });
      await prisma.userPlatformRole.create({
        data: { userId: ids.partner, roleId: role.id, grantedByUserId: ids.admin },
      });
      await prisma.employee.create({
        data: {
          userId: ids.partner,
          employeeId: `94${suffix.slice(0, 3)}`,
          idRange: 'DELIVERY_FLEET',
          primaryRole: 'DELIVERY_PARTNER',
          status: 'ACTIVE',
          privateEmail: `p4a_e_${suffix}@wynkie.test`,
          fullName: 'P4A Partner',
        },
      });
      await prisma.deliveryPartnerApplication.create({
        data: {
          id: ids.app,
          userId: ids.partner,
          applicationNumber: `DPA-P4A-${suffix}`,
          fullName: 'P4A Partner',
          phoneNumber: '+919800000044',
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
          userId: ids.partner,
          applicationId: ids.app,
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
          activatedByUserId: ids.admin,
          activatedAt: new Date(),
        },
      });
      await prisma.mediaAsset.create({
        data: {
          id: ids.media,
          uploadedByUserId: ids.partner,
          s3Bucket: 'wynkie-kyc-ci',
          s3Key: `kyc/p4a/${suffix}.jpg`,
          originalFileName: 'id.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 102400n,
          contentSha256: crypto.createHash('sha256').update(ids.media).digest('hex'),
        },
      });
      await prisma.deliveryPartnerDocument.create({
        data: {
          applicationId: ids.app,
          partnerProfileId: profile.id,
          mediaAssetId: ids.media,
          documentType: 'IDENTITY_PROOF',
          reviewStatus: 'VERIFIED',
          expiresAt: new Date(Date.now() + 365 * 86400000),
        },
      });

      await prisma.customerOrder.create({
        data: {
          id: ids.order,
          orderNumber: `ORD-P4A-${suffix}`,
          userId: ids.customer,
          shippingAddressSnapshot: {
            recipientName: 'P4A Customer',
            addressLine1: 'Confidential House 99',
            city: 'Jalandhar',
            postalCode: '144001',
            phone: '+919879999999',
            latitude: 31.335,
            longitude: 75.585,
          },
          subtotalAmount: '450.00',
          totalAmount: '450.00',
          paymentStatus: 'PAID',
          orderStatus: 'CONFIRMED',
        },
      });
      await prisma.vendorOrder.create({
        data: {
          id: ids.vendorOrder,
          vendorOrderNumber: `VO-P4A-${suffix}`,
          customerOrderId: ids.order,
          vendorId: ids.vendor,
          branchId: ids.branch,
          subtotalAmount: '450.00',
          totalAmount: '450.00',
          vendorPayoutAmount: '405.00',
          fulfillmentStatus: 'READY_FOR_PICKUP',
          paymentStatus: 'PAID',
        },
      });

      // 1. Vendor dispatch & duplicate prevention
      const dispatchRes = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: ids.vendorOrder,
        assignedRiderId: ids.partner,
        vendorId: ids.vendor,
      });
      dispatchedTaskId = dispatchRes.deliveryTask.id;
      dispatchedShipmentId = dispatchRes.shipment.id;

      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: ids.vendorOrder, vendorId: ids.vendor }),
        /already in progress/
      );

      // 2. Partner live GPS ping & Redis TTLs
      const ping = await deliveryService.updateRiderLocation({
        riderId: ids.partner,
        latitude: 31.3265,
        longitude: 75.5765,
        accuracyMeters: 12,
      });
      assert.strictEqual(ping.accepted, true);
      const ttlLoc = await redisRaw.ttl(`rider:location:${ids.partner}`);
      const ttlPres = await redisRaw.ttl(`rider:presence:${ids.partner}`);
      assert.ok(ttlLoc > 0 && ttlLoc <= 120);
      assert.ok(ttlPres > 0 && ttlPres <= 180);

      // 3. Move task to OUT_FOR_DELIVERY & verify privacy-safe public tracking + OSRM route
      await deliveryService.updateDeliveryTaskStatus({ taskId: dispatchedTaskId, newStatus: 'ACCEPTED', riderId: ids.partner });
      await deliveryService.updateDeliveryTaskStatus({ taskId: dispatchedTaskId, newStatus: 'AT_PICKUP', riderId: ids.partner });
      await deliveryService.updateDeliveryTaskStatus({ taskId: dispatchedTaskId, newStatus: 'PICKED_UP', riderId: ids.partner });
      await deliveryService.updateDeliveryTaskStatus({ taskId: dispatchedTaskId, newStatus: 'OUT_FOR_DELIVERY', riderId: ids.partner });

      const opRoute = await deliveryService.getTaskRoute({ taskId: dispatchedTaskId, riderId: ids.partner });
      assert.strictEqual(opRoute.originSource, 'LIVE_PARTNER_GPS');
      assert.strictEqual(opRoute.etaMinutes, 7);

      const pub = await deliveryService.getPublicTracking({ trackingNumber: dispatchRes.shipment.trackingNumber });
      assert.strictEqual(pub.liveTelemetry.gpsStatus, 'LIVE');
      assert.strictEqual(JSON.stringify(pub).includes('Confidential House 99'), false);
      assert.strictEqual(JSON.stringify(pub).includes('31.3265'), false);

      // 4. Geo-scoped Admin fleet telemetry & SmartDispatch live state via real RedisClientManager
      const liveState = await smartDispatch.getPartnerLiveState(ids.partner);
      assert.strictEqual(liveState.isOnline, true);
      assert.strictEqual(liveState.gpsFresh, true);

      const fleetA = await controlRepo.getDeliveryFleetTelemetry({
        actorContext: { userId: ids.admin, activeRole: 'DISTRICT_ADMIN', districtId: ids.districtA },
        redis: realRedis,
      });
      assert.strictEqual(fleetA.partners.some((p) => p.userId === ids.partner && p.gpsStatus === 'LIVE'), true);

      const fleetB = await controlRepo.getDeliveryFleetTelemetry({
        actorContext: { userId: ids.admin, activeRole: 'DISTRICT_ADMIN', districtId: ids.districtB },
        redis: realRedis,
      });
      assert.strictEqual(fleetB.partners.length, 0);

      // 4b. Stale GPS exclusion + Redis disconnect false-success prevention + reconnect recovery
      await realRedis.set(
        `rider:location:${ids.partner}`,
        JSON.stringify({
          riderId: ids.partner,
          latitude: 31.3265,
          longitude: 75.5765,
          capturedAt: new Date(Date.now() - 3600 * 1000).toISOString(),
        }),
        120
      );
      const staleState = await smartDispatch.getPartnerLiveState(ids.partner);
      assert.strictEqual(staleState.gpsFresh, false);

      await realRedis.disconnect();
      await assert.rejects(
        () => deliveryService.updateRiderLocation({ riderId: ids.partner, latitude: 31.327, longitude: 75.577, accuracyMeters: 10, bypassThrottle: true }),
        (err) => err.statusCode === 503
      );
      await assert.rejects(
        () => deliveryService.updateRiderAvailability({ riderId: ids.partner, isOnline: true }),
        (err) => err.statusCode === 503
      );

      realRedis.url = redisUrl;
      realRedis._initClient();
      assert.strictEqual(await realRedis.connect(), true);
      const pingAfterReconnect = await deliveryService.updateRiderLocation({
        riderId: ids.partner,
        latitude: 31.327,
        longitude: 75.577,
        accuracyMeters: 10,
        bypassThrottle: true,
      });
      assert.strictEqual(pingAfterReconnect.accepted, true);

      // 5. Offline cleanup
      await deliveryService.updateRiderAvailability({ riderId: ids.partner, isOnline: false });
      assert.strictEqual(await realRedis.get(`rider:location:${ids.partner}`), null);
      assert.strictEqual(await realRedis.get(`rider:presence:${ids.partner}`), null);
    } finally {
      try {
        if (dispatchedTaskId) {
          await prisma.transactionalOutboxEvent.deleteMany({ where: { aggregateId: { in: [ids.vendorOrder, dispatchedTaskId] } } });
          await prisma.deliveryTrackingEvent.deleteMany({ where: { deliveryTaskId: dispatchedTaskId } });
          await prisma.deliveryTask.deleteMany({ where: { id: dispatchedTaskId } });
        }
        if (dispatchedShipmentId) {
          await prisma.shipment.deleteMany({ where: { id: dispatchedShipmentId } });
        }
        await prisma.orderStatusHistory.deleteMany({ where: { vendorOrderId: ids.vendorOrder } });
        await prisma.vendorOrder.deleteMany({ where: { id: ids.vendorOrder } });
        await prisma.customerOrder.deleteMany({ where: { id: ids.order } });
        await prisma.deliveryPartnerDocument.deleteMany({ where: { applicationId: ids.app } });
        await prisma.deliveryPartnerProfile.deleteMany({ where: { userId: ids.partner } });
        await prisma.deliveryPartnerApplication.deleteMany({ where: { id: ids.app } });
        await prisma.employee.deleteMany({ where: { userId: ids.partner } });
        await prisma.userPlatformRole.deleteMany({ where: { userId: ids.partner } });
        await prisma.mediaAsset.deleteMany({ where: { id: ids.media } });
        await prisma.vendorBranch.deleteMany({ where: { id: ids.branch } });
        await prisma.vendor.deleteMany({ where: { id: ids.vendor } });
        await prisma.platformDistrict.deleteMany({ where: { id: { in: [ids.districtA, ids.districtB] } } });
        await prisma.platformRegion.deleteMany({ where: { id: ids.region } });
        await prisma.user.deleteMany({ where: { id: { in: [ids.customer, ids.partner, ids.admin] } } });
        await realRedis.del(
          `rider:availability:${ids.partner}`,
          `rider:presence:${ids.partner}`,
          `rider:location:${ids.partner}`,
          `rider:location:throttle:${ids.partner}`
        );
      } finally {
        await realRedis.disconnect().catch(() => {});
        try {
          const { redisManager } = require('../src/infrastructure/cache/redis.client');
          await redisManager.disconnect().catch(() => {});
        } catch (_) {}
        await disconnectPrisma().catch(() => {});
      }
    }
  }
);
