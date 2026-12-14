const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const Redis = require('ioredis');
const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const DeliveryService = require('../src/services/DeliveryService');
const DeliveryTaskRepository = require('../src/repositories/DeliveryTaskRepository');
const AdminDeliveryControlRepository = require('../src/repositories/AdminDeliveryControlRepository');
const PaymentRepository = require('../src/repositories/PaymentRepository');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

test(
  'Phase 1.1 Disposable PostgreSQL & Redis Integration: Constraints, Strict Eligibility, OTP Concurrency & Handover Atomicity',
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
    };

    const suffix = crypto.randomUUID().slice(0, 8);
    const ids = {
      customer: crypto.randomUUID(),
      rider: crypto.randomUUID(),
      verifiedRider: crypto.randomUUID(),
      admin: crypto.randomUUID(),
      vendor: crypto.randomUUID(),
      branch: crypto.randomUUID(),
      order: crypto.randomUUID(),
      vendorOrder: crypto.randomUUID(),
      podOrder: crypto.randomUUID(),
      podVendorOrder: crypto.randomUUID(),
      podQr: crypto.randomUUID(),
      region: crypto.randomUUID(),
      district: crypto.randomUUID(),
      app: crypto.randomUUID(),
      verifiedApp: crypto.randomUUID(),
      verifiedMedia: crypto.randomUUID(),
    };

    try {
      console.log('[Phase1.1-PG] 1/5 Verifying extensions, migrations, and CHECK constraints...');
      // 1. Verify required extensions (vector & postgis) and applied constraint migration
      const extRes = await pgClient.query(
        "SELECT extname FROM pg_extension WHERE extname IN ('vector', 'postgis') ORDER BY extname"
      );
      assert.deepStrictEqual(
        extRes.rows.map((r) => r.extname),
        ['postgis', 'vector']
      );

      const migRes = await pgClient.query(
        "SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations WHERE migration_name IN ('20261213160000_delivery_task_status_constraint_sync', '20261213180000_delivery_task_status_varchar50', '20261214010000_delivery_phase2_partner_kyc_profiles') ORDER BY migration_name"
      );
      assert.strictEqual(migRes.rows.length, 3);
      for (const migRow of migRes.rows) {
        assert.ok(migRow.finished_at, `Migration ${migRow.migration_name} missing finished_at`);
        assert.strictEqual(migRow.rolled_back_at, null, `Migration ${migRow.migration_name} rolled back`);
      }

      const p2Tables = await pgClient.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('delivery_partner_profiles', 'delivery_partner_documents') ORDER BY tablename"
      );
      assert.deepStrictEqual(
        p2Tables.rows.map((r) => r.tablename),
        ['delivery_partner_documents', 'delivery_partner_profiles']
      );

      const colRes = await pgClient.query(
        "SELECT character_maximum_length FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'delivery_tasks' AND column_name = 'task_status'"
      );
      assert.strictEqual(colRes.rows.length, 1);
      assert.strictEqual(colRes.rows[0].character_maximum_length, 50);

      const chkRes = await pgClient.query(
        "SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN ('chk_dt_status', 'chk_shipments_status') ORDER BY conname"
      );
      const dtDef = chkRes.rows.find((r) => r.conname === 'chk_dt_status')?.def || '';
      const shpDef = chkRes.rows.find((r) => r.conname === 'chk_shipments_status')?.def || '';
      for (const expectedState of ['ACCEPTED', 'AT_PICKUP', 'OUT_FOR_DELIVERY', 'HANDOVER_VERIFIED_PAYMENT_PENDING', 'EXCEPTION', 'FAILED']) {
        assert.ok(dtDef.includes(expectedState), `chk_dt_status missing ${expectedState}: ${dtDef}`);
      }
      assert.ok(shpDef.includes('OUT_FOR_DELIVERY'), `chk_shipments_status missing OUT_FOR_DELIVERY: ${shpDef}`);

      console.log('[Phase1.1-PG] 2/5 Seeding canonical User + UserPlatformRole + Vendor + Order graph...');
      // 2. Seed minimal canonical relational graph (User has no role column; roles live in UserPlatformRole)
      await prisma.user.createMany({
        data: [
          { id: ids.customer, email: `cust_${suffix}@wynkie.test`, displayName: 'PG Customer', isActive: true },
          { id: ids.rider, email: `rider_${suffix}@wynkie.test`, displayName: 'PG Partner', isActive: true },
          { id: ids.verifiedRider, email: `verified_rider_${suffix}@wynkie.test`, displayName: 'PG Verified Partner', isActive: true },
          { id: ids.admin, email: `admin_${suffix}@wynkie.test`, displayName: 'PG Core Admin', isActive: true },
        ],
      });

      const partnerRole = await prisma.platformRole.upsert({
        where: { roleCode: 'DELIVERY_PARTNER' },
        update: {},
        create: { roleCode: 'DELIVERY_PARTNER', name: 'Delivery Partner' },
      });
      const adminRole = await prisma.platformRole.upsert({
        where: { roleCode: 'CORE_ADMIN' },
        update: {},
        create: { roleCode: 'CORE_ADMIN', name: 'Core Admin' },
      });
      await prisma.userPlatformRole.createMany({
        data: [
          { userId: ids.rider, roleId: partnerRole.id, grantedByUserId: ids.admin },
          { userId: ids.verifiedRider, roleId: partnerRole.id, grantedByUserId: ids.admin },
          { userId: ids.admin, roleId: adminRole.id, grantedByUserId: ids.admin },
        ],
      });

      await prisma.vendor.create({
        data: {
          id: ids.vendor,
          legalName: `PG Vendor ${suffix}`,
          tradeName: `PG Store ${suffix}`,
          slug: `pg-store-${suffix}`,
          status: 'ACTIVE',
          primaryContactName: 'Vendor Owner',
          primaryContactEmail: `vendor_${suffix}@wynkie.test`,
          primaryContactPhone: '+919900000001',
        },
      });

      await prisma.vendorBranch.create({
        data: {
          id: ids.branch,
          vendorId: ids.vendor,
          branchCode: `BR-${suffix}`,
          name: 'PG Main Hub',
          slug: `pg-hub-${suffix}`,
          phoneNumber: '+919900000002',
          addressLine1: '100 PG Street',
          city: 'Jalandhar',
          state: 'Punjab',
          postalCode: '144001',
          latitude: 31.326,
          longitude: 75.5762,
        },
      });

      await prisma.customerOrder.create({
        data: {
          id: ids.order,
          orderNumber: `ORD-PG-${suffix}`,
          userId: ids.customer,
          shippingAddressSnapshot: {
            recipientName: 'PG Customer',
            addressLine1: 'Secret Line 1',
            city: 'Jalandhar',
            postalCode: '144001',
            phone: '+919871234567',
          },
          subtotalAmount: '499.00',
          totalAmount: '499.00',
          paymentStatus: 'PAID',
          orderStatus: 'CONFIRMED',
        },
      });

      await prisma.vendorOrder.create({
        data: {
          id: ids.vendorOrder,
          vendorOrderNumber: `VO-PG-${suffix}`,
          customerOrderId: ids.order,
          vendorId: ids.vendor,
          branchId: ids.branch,
          subtotalAmount: '499.00',
          totalAmount: '499.00',
          vendorPayoutAmount: '449.10',
          fulfillmentStatus: 'READY_FOR_PICKUP',
          paymentStatus: 'PAID',
        },
      });

      console.log('[Phase1.1-PG] 3/5 Verifying admin review isolation & fail-closed partner eligibility...');
      // 3. Admin approval & active employee MUST fail closed in Phase 1.1 because DeliveryPartnerProfile does not exist yet
      await prisma.employee.create({
        data: {
          userId: ids.rider,
          employeeId: `9${suffix.slice(0, 4)}`,
          idRange: 'DELIVERY_FLEET',
          primaryRole: 'DELIVERY_PARTNER',
          status: 'ACTIVE',
          privateEmail: `rider_${suffix}@wynkie.test`,
          fullName: 'PG Partner',
        },
      });
      await prisma.platformRegion.create({
        data: {
          id: ids.region,
          regionCode: `REG-PG-${suffix}`,
          name: `PG Region ${suffix}`,
          countryCode: 'IN',
          isActive: true,
        },
      });
      await prisma.platformDistrict.create({
        data: {
          id: ids.district,
          districtCode: `DIST-PG-${suffix}`,
          name: `PG District ${suffix}`,
          state: 'Punjab',
          countryCode: 'IN',
          regionId: ids.region,
          isActive: true,
        },
      });
      await prisma.deliveryPartnerApplication.create({
        data: {
          id: ids.app,
          userId: ids.rider,
          applicationNumber: `DPA-PG-${suffix}`,
          fullName: 'PG Partner',
          phoneNumber: '+919800000009',
          city: 'Jalandhar',
          vehicleType: 'SCOOTER',
          availabilityType: 'FULL_TIME',
          status: 'SUBMITTED',
        },
      });

      const controlRepo = new AdminDeliveryControlRepository(prisma);
      const approved = await controlRepo.reviewDeliveryApplication(ids.app, {
        actorContext: { userId: ids.admin, activeRole: 'CORE_ADMIN' },
        action: 'APPROVE',
        districtId: ids.district,
        notes: 'CI test approval',
      });
      assert.strictEqual(approved.status, 'APPROVED');
      assert.strictEqual(approved.districtId, ids.district);

      // Seed a genuinely KYC-approved & active partner fixture for the valid handover scenario
      await prisma.employee.create({
        data: {
          userId: ids.verifiedRider,
          employeeId: `96${suffix.slice(0, 3)}`,
          idRange: 'DELIVERY_FLEET',
          primaryRole: 'DELIVERY_PARTNER',
          status: 'ACTIVE',
          privateEmail: `verified_rider_${suffix}@wynkie.test`,
          fullName: 'PG Verified Partner',
        },
      });
      await prisma.deliveryPartnerApplication.create({
        data: {
          id: ids.verifiedApp,
          userId: ids.verifiedRider,
          applicationNumber: `DPA-V-PG-${suffix}`,
          fullName: 'PG Verified Partner',
          phoneNumber: '+919800000019',
          city: 'Jalandhar',
          districtId: ids.district,
          vehicleType: 'SCOOTER',
          vehicleCategory: 'SCOOTER',
          bankAccountLast4: '4321',
          ifscCode: 'ICIC0000123',
          status: 'APPROVED',
          bankVerificationStatus: 'VERIFIED',
          backgroundCheckStatus: 'PASSED',
          trainingCompletedAt: new Date(),
          assessmentPassed: true,
          agreementAcceptedAt: new Date(),
          agreementVersion: '2026-12-v1',
        },
      });
      const verifiedProfile = await prisma.deliveryPartnerProfile.create({
        data: {
          userId: ids.verifiedRider,
          applicationId: ids.verifiedApp,
          primaryDistrictId: ids.district,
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
          id: ids.verifiedMedia,
          uploadedByUserId: ids.verifiedRider,
          s3Bucket: 'wynkie-kyc-ci',
          s3Key: `kyc/p11/${suffix}.jpg`,
          originalFileName: 'id.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 102400n,
          contentSha256: crypto.createHash('sha256').update(ids.verifiedMedia).digest('hex'),
        },
      });
      await prisma.deliveryPartnerDocument.create({
        data: {
          applicationId: ids.verifiedApp,
          partnerProfileId: verifiedProfile.id,
          mediaAssetId: ids.verifiedMedia,
          documentType: 'IDENTITY_PROOF',
          reviewStatus: 'VERIFIED',
          expiresAt: new Date(Date.now() + 365 * 86400000),
        },
      });

      const deliveryService = new DeliveryService({ prisma, redis: redisAdapter });
      const taskRepo = new DeliveryTaskRepository(prisma);

      // Customer without DELIVERY_PARTNER role fails role check; Partner with active Employee + APPROVED app fails closed on missing DeliveryPartnerProfile
      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: ids.vendorOrder, assignedRiderId: ids.customer }),
        /does not have rider role/
      );
      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: ids.vendorOrder, assignedRiderId: ids.rider }),
        /Delivery partner profile missing/
      );
      await assert.rejects(
        () => deliveryService.updateRiderAvailability({ riderId: ids.rider, isOnline: true }),
        /Delivery partner profile missing/
      );

      console.log('[Phase1.1-PG] 4/5 Verifying dispatch, chk_dt_status, partner-only handover & concurrent OTP...');
      // 4. Dispatch unassigned task -> verify PostgreSQL chk_dt_status enforcement + Phase 1.1 states + concurrent OTP consumption
      const dispatched = await deliveryService.dispatchDeliveryTask({ vendorOrderId: ids.vendorOrder });
      const taskId = dispatched.deliveryTask.id;

      await assert.rejects(
        () => deliveryService.assignRiderToTask({ taskId, riderId: ids.rider }),
        /Delivery partner profile missing/
      );

      // Bogus status blocked by real chk_dt_status CHECK constraint (SQLSTATE 23514)
      await assert.rejects(
        () =>
          pgClient.query('UPDATE delivery_tasks SET task_status = $1 WHERE id = $2', [
            'BOGUS_UNCHECKED_STATUS',
            taskId,
          ]),
        (err) => err.code === '23514'
      );

      // Phase 1.1 states ACCEPTED -> AT_PICKUP -> PICKED_UP -> OUT_FOR_DELIVERY persist in real PG
      await deliveryService.updateDeliveryTaskStatus({ taskId, newStatus: 'ACCEPTED' });
      await deliveryService.updateDeliveryTaskStatus({ taskId, newStatus: 'AT_PICKUP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId, newStatus: 'OUT_FOR_DELIVERY' });

      // Direct DELIVERED blocked even at repository layer without internal verified flag
      await assert.rejects(
        () => taskRepo.updateDeliveryTaskStatus({ taskId, newStatus: 'DELIVERED' }),
        /Direct transition to DELIVERED is forbidden/
      );

      // Admin and Vendor MUST NOT complete delivery or verify OTP; unassigned partner fails closed
      await assert.rejects(
        () =>
          deliveryService.verifyDeliveryOtp({
            taskId,
            otp: dispatched.customerDeliveryOtp,
            user: { id: ids.admin, role: 'CORE_ADMIN' },
          }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () =>
          deliveryService.completeTaskDelivery({
            taskId,
            user: { id: ids.admin, role: 'CORE_ADMIN' },
          }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () =>
          deliveryService.verifyDeliveryOtp({
            taskId,
            otp: dispatched.customerDeliveryOtp,
            riderId: ids.rider,
          }),
        (err) => err.statusCode === 403
      );

      // Concurrent OTP verification race against real PG + atomic repository single-use consumption + internal finalization
      const [otpA, otpB] = await Promise.allSettled([
        taskRepo.verifyOtp({
          taskId,
          enteredOtp: dispatched.customerDeliveryOtp,
          secretKey: process.env.DELIVERY_OTP_SECRET,
        }),
        taskRepo.verifyOtp({
          taskId,
          enteredOtp: dispatched.customerDeliveryOtp,
          secretKey: process.env.DELIVERY_OTP_SECRET,
        }),
      ]);
      const fulfilled = [otpA, otpB].filter((r) => r.status === 'fulfilled');
      const rejected = [otpA, otpB].filter((r) => r.status === 'rejected');
      assert.strictEqual(fulfilled.length, 1);
      assert.strictEqual(rejected.length, 1);

      const unassignedTask = await prisma.deliveryTask.findUnique({ where: { id: taskId } });
      // Unassigned task MUST fail closed on _finalizeVerifiedDelivery and roll back atomically (Phase 4B invariant)
      await assert.rejects(
        () =>
          deliveryService._finalizeVerifiedDelivery({
            task: unassignedTask,
            changedByUserId: ids.rider,
            reason: 'Unassigned task finalization must fail closed',
          }),
        /assigned partner/
      );
      const taskAfterFailedFinalize = await prisma.deliveryTask.findUnique({ where: { id: taskId } });
      const shipmentAfterFailedFinalize = await prisma.shipment.findUnique({ where: { id: dispatched.shipment.id } });
      assert.notStrictEqual(taskAfterFailedFinalize.taskStatus, 'DELIVERED');
      assert.notStrictEqual(shipmentAfterFailedFinalize.status, 'DELIVERED');

      // Assign genuinely KYC-approved partner for the valid atomic handover scenario
      await deliveryService.assignRiderToTask({ taskId, riderId: ids.verifiedRider });
      const assignedTask = await prisma.deliveryTask.findUnique({ where: { id: taskId } });
      await deliveryService._finalizeVerifiedDelivery({
        task: assignedTask,
        changedByUserId: ids.verifiedRider,
        reason: 'PG integration verified OTP finalization',
      });

      const finalTask = await prisma.deliveryTask.findUnique({ where: { id: taskId } });
      const finalShipment = await prisma.shipment.findUnique({ where: { id: dispatched.shipment.id } });
      const finalVo = await prisma.vendorOrder.findUnique({ where: { id: ids.vendorOrder } });
      assert.strictEqual(finalTask.taskStatus, 'DELIVERED');
      assert.strictEqual(finalTask.isOtpVerified, true);
      assert.strictEqual(finalShipment.status, 'DELIVERED');
      assert.strictEqual(finalVo.fulfillmentStatus, 'DELIVERED');

      console.log('[Phase1.1-PG] 4b/5 Verifying Cashfree webhook separation from DeliveryTask completion...');
      // 4b. Verify Cashfree webhook (PaymentRepository.recordSuborderPaymentSuccess) settles payment WITHOUT marking active DeliveryTask DELIVERED
      await prisma.customerOrder.create({
        data: {
          id: ids.podOrder,
          orderNumber: `ORD-POD-PG-${suffix}`,
          userId: ids.customer,
          shippingAddressSnapshot: {
            recipientName: 'PG Customer',
            addressLine1: 'Secret Line 2',
            city: 'Jalandhar',
            postalCode: '144001',
            phone: '+919871234567',
          },
          subtotalAmount: '299.00',
          totalAmount: '299.00',
          paymentStatus: 'COLLECTION_DUE',
          orderStatus: 'CONFIRMED',
        },
      });
      await prisma.vendorOrder.create({
        data: {
          id: ids.podVendorOrder,
          vendorOrderNumber: `VO-POD-PG-${suffix}`,
          customerOrderId: ids.podOrder,
          vendorId: ids.vendor,
          branchId: ids.branch,
          subtotalAmount: '299.00',
          totalAmount: '299.00',
          vendorPayoutAmount: '269.10',
          fulfillmentStatus: 'READY_FOR_PICKUP',
          paymentStatus: 'PENDING',
        },
      });
      await prisma.doorstepPodQr.create({
        data: {
          id: ids.podQr,
          vendorOrderId: ids.podVendorOrder,
          customerOrderId: ids.podOrder,
          qrCodeId: `QR-PG-${suffix}`,
          qrPayload: 'upi://pay?pa=wynkie@icici',
          amount: '299.00',
          status: 'ACTIVE',
          gatewayProvider: 'CASHFREE',
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
      const podDispatch = await deliveryService.dispatchDeliveryTask({ vendorOrderId: ids.podVendorOrder });
      await deliveryService.updateDeliveryTaskStatus({ taskId: podDispatch.deliveryTask.id, newStatus: 'ACCEPTED' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: podDispatch.deliveryTask.id, newStatus: 'AT_PICKUP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: podDispatch.deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: podDispatch.deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });
      await taskRepo.updateDeliveryTaskStatus({
        taskId: podDispatch.deliveryTask.id,
        newStatus: 'HANDOVER_VERIFIED_PAYMENT_PENDING',
        allowVerifiedDelivered: true,
        description: 'PG OTP verified pending POD payment',
      });

      // Explicitly assert OUT_FOR_DELIVERY -> HANDOVER_VERIFIED_PAYMENT_PENDING (33 chars) succeeded in PG
      const podTaskPending = await prisma.deliveryTask.findUnique({ where: { id: podDispatch.deliveryTask.id } });
      assert.strictEqual(podTaskPending.taskStatus, 'HANDOVER_VERIFIED_PAYMENT_PENDING');

      const paymentRepo = new PaymentRepository(prisma);
      await paymentRepo.recordSuborderPaymentSuccess({
        vendorOrderId: ids.podVendorOrder,
        doorstepPodQrId: ids.podQr,
        gatewayTransactionId: `cf_pg_${suffix}`,
      });

      const podVoAfterWebhook = await prisma.vendorOrder.findUnique({ where: { id: ids.podVendorOrder } });
      const podTaskAfterWebhook = await prisma.deliveryTask.findUnique({ where: { id: podDispatch.deliveryTask.id } });
      assert.strictEqual(podVoAfterWebhook.paymentStatus, 'PAID');
      assert.notStrictEqual(podVoAfterWebhook.fulfillmentStatus, 'DELIVERED');
      assert.strictEqual(podTaskAfterWebhook.taskStatus, 'HANDOVER_VERIFIED_PAYMENT_PENDING');

      console.log('[Phase1.1-PG] 5/5 Verifying SecurityAuditLog and RLS catalog visibility...');
      // 5. Verify SecurityAuditLog and RLS catalog visibility on delivery_tasks
      const auditCount = await prisma.securityAuditLog.count({
        where: { targetEntityId: ids.app, action: 'DELIVERY_PARTNER_APP_APPROVED' },
      });
      assert.strictEqual(auditCount, 1);
      const rlsRes = await pgClient.query(
        "SELECT relname, relrowsecurity FROM pg_class WHERE relname IN ('delivery_tasks', 'shipments', 'vendor_orders') ORDER BY relname"
      );
      assert.strictEqual(rlsRes.rows.length, 3);
      console.log('[Phase1.1-PG] All integration assertions passed.');
    } finally {
      console.log('[Phase1.1-PG] Cleaning up mutable test records and closing PostgreSQL/Redis clients (retaining immutable SecurityAuditLog + actor)...');
      try {
        // Only remove mutable test fixtures; immutable security_audit_logs and its ON DELETE SET NULL actor (ids.admin)
        // are deliberately retained so audit immutability triggers remain intact and strictly enforced.
        await prisma.deliveryTrackingEvent.deleteMany({
          where: { deliveryTask: { vendorOrderId: { in: [ids.vendorOrder, ids.podVendorOrder] } } },
        });
        const taskIds = (
          await prisma.deliveryTask.findMany({
            where: { vendorOrderId: { in: [ids.vendorOrder, ids.podVendorOrder] } },
            select: { id: true },
          })
        ).map((r) => r.id);
        await prisma.transactionalOutboxEvent.deleteMany({
          where: { aggregateId: { in: [ids.vendorOrder, ids.podVendorOrder, ...taskIds] } },
        });
        await prisma.deliveryPartnerLedgerEntry.deleteMany({
          where: { deliveryTaskId: { in: taskIds } },
        });
        await prisma.deliveryTask.deleteMany({ where: { vendorOrderId: { in: [ids.vendorOrder, ids.podVendorOrder] } } });
        await prisma.shipment.deleteMany({ where: { vendorOrderId: { in: [ids.vendorOrder, ids.podVendorOrder] } } });
        await prisma.orderStatusHistory.deleteMany({ where: { vendorOrderId: { in: [ids.vendorOrder, ids.podVendorOrder] } } });
        await prisma.doorstepPodQr.deleteMany({ where: { id: ids.podQr } });
        await prisma.vendorOrder.deleteMany({ where: { id: { in: [ids.vendorOrder, ids.podVendorOrder] } } });
        await prisma.customerOrder.deleteMany({ where: { id: { in: [ids.order, ids.podOrder] } } });
        await prisma.deliveryPartnerDocument.deleteMany({ where: { applicationId: ids.verifiedApp } });
        await prisma.deliveryPartnerProfile.deleteMany({ where: { userId: ids.verifiedRider } });
        await prisma.mediaAsset.deleteMany({ where: { id: ids.verifiedMedia } });
        await prisma.deliveryPartnerApplication.deleteMany({ where: { id: { in: [ids.app, ids.verifiedApp] } } });
        await prisma.employee.deleteMany({ where: { userId: { in: [ids.rider, ids.verifiedRider] } } });
        await prisma.userPlatformRole.deleteMany({ where: { userId: { in: [ids.rider, ids.verifiedRider] } } });
        await prisma.platformDistrict.deleteMany({ where: { id: ids.district } });
        await prisma.platformRegion.deleteMany({ where: { id: ids.region } });
        await prisma.vendorBranch.deleteMany({ where: { id: ids.branch } });
        await prisma.vendor.deleteMany({ where: { id: ids.vendor } });
        await prisma.user.deleteMany({ where: { id: { in: [ids.customer, ids.rider, ids.verifiedRider] } } });
      } finally {
        await Promise.race([
          redisRaw.quit(),
          new Promise((resolve) => setTimeout(resolve, 1500).unref()),
        ]).catch(() => {});
        try {
          redisRaw.disconnect();
        } catch (_) {}
        try {
          const { redisManager } = require('../src/infrastructure/cache/redis.client');
          await redisManager.disconnect().catch(() => {});
        } catch (_) {}
        await pgClient.end().catch(() => {});
        await disconnectPrisma().catch(() => {});
        console.log('[Phase1.1-PG] Cleanup complete.');
      }
    }
  }
);
