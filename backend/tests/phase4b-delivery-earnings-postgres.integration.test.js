const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const PartnerEarningsRepository = require('../src/repositories/PartnerEarningsRepository');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

test(
  'Phase 4B Disposable PostgreSQL Integration: Policy Earnings, Ledger Immutability, Concurrent Idempotency & Payout Reversal',
  { skip: !RUN_PG },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const prisma = getPrismaClient();
    const pgClient = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await pgClient.connect();
    const repo = new PartnerEarningsRepository(prisma);

    const suffix = crypto.randomUUID().slice(0, 8);
    const ids = {
      customer: crypto.randomUUID(),
      partner: crypto.randomUUID(),
      admin: crypto.randomUUID(),
      region: crypto.randomUUID(),
      district: crypto.randomUUID(),
      vendor: crypto.randomUUID(),
      branch: crypto.randomUUID(),
      order: crypto.randomUUID(),
      vendorOrder: crypto.randomUUID(),
      shipment: crypto.randomUUID(),
      task: crypto.randomUUID(),
      app: crypto.randomUUID(),
      media: crypto.randomUUID(),
    };
    const coreCtx = { userId: ids.admin, activeRole: 'CORE_ADMIN' };
    let policyId = null;
    const createdLedgerIds = [];
    const createdPayoutIds = [];

    try {
      await prisma.user.createMany({
        data: [
          { id: ids.customer, email: `p4b_c_${suffix}@wynkie.test`, displayName: 'P4B Cust', isActive: true },
          { id: ids.partner, email: `p4b_p_${suffix}@wynkie.test`, displayName: 'P4B Partner', isActive: true },
          { id: ids.admin, email: `p4b_a_${suffix}@wynkie.test`, displayName: 'P4B Admin', isActive: true },
        ],
      });
      await prisma.platformRegion.create({
        data: { id: ids.region, regionCode: `P4B-R-${suffix}`, name: 'P4B Reg', countryCode: 'IN', isActive: true },
      });
      await prisma.platformDistrict.create({
        data: { id: ids.district, districtCode: `P4B-D-${suffix}`, name: 'P4B Dist', state: 'Punjab', countryCode: 'IN', regionId: ids.region, isActive: true },
      });
      await prisma.vendor.create({
        data: {
          id: ids.vendor,
          legalName: `P4B V ${suffix}`,
          tradeName: `P4B Store ${suffix}`,
          slug: `p4b-store-${suffix}`,
          status: 'ACTIVE',
          primaryContactName: 'Owner',
          primaryContactEmail: `p4b_v_${suffix}@wynkie.test`,
          primaryContactPhone: '+919900000046',
        },
      });
      await prisma.vendorBranch.create({
        data: {
          id: ids.branch,
          vendorId: ids.vendor,
          districtJurisdictionCode: `P4B-D-${suffix}`,
          branchCode: `P4B-B-${suffix}`,
          name: 'P4B Hub',
          slug: `p4b-hub-${suffix}`,
          phoneNumber: '+919900000047',
          addressLine1: 'Model Town',
          city: 'Jalandhar',
          state: 'Punjab',
          postalCode: '144001',
          latitude: 31.326,
          longitude: 75.5762,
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
          employeeId: `95${suffix.slice(0, 3)}`,
          idRange: 'DELIVERY_FLEET',
          primaryRole: 'DELIVERY_PARTNER',
          status: 'ACTIVE',
          privateEmail: `p4b_e_${suffix}@wynkie.test`,
          fullName: 'P4B Partner',
        },
      });
      await prisma.deliveryPartnerApplication.create({
        data: {
          id: ids.app,
          userId: ids.partner,
          applicationNumber: `DPA-P4B-${suffix}`,
          fullName: 'P4B Partner',
          phoneNumber: '+919800000046',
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
      const profile = await prisma.deliveryPartnerProfile.create({
        data: {
          userId: ids.partner,
          applicationId: ids.app,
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
          id: ids.media,
          uploadedByUserId: ids.partner,
          s3Bucket: 'wynkie-kyc-ci',
          s3Key: `kyc/p4b/${suffix}.jpg`,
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
          orderNumber: `ORD-P4B-${suffix}`,
          userId: ids.customer,
          shippingAddressSnapshot: { city: 'Jalandhar', postalCode: '144001' },
          subtotalAmount: '500.00',
          totalAmount: '500.00',
          paymentStatus: 'PAID',
          orderStatus: 'CONFIRMED',
        },
      });
      await prisma.vendorOrder.create({
        data: {
          id: ids.vendorOrder,
          vendorOrderNumber: `VO-P4B-${suffix}`,
          customerOrderId: ids.order,
          vendorId: ids.vendor,
          branchId: ids.branch,
          subtotalAmount: '500.00',
          totalAmount: '500.00',
          vendorPayoutAmount: '450.00',
          fulfillmentStatus: 'DELIVERED',
          paymentStatus: 'PAID',
        },
      });
      await prisma.shipment.create({
        data: {
          id: ids.shipment,
          shipmentNumber: `SHP-P4B-${suffix}`,
          vendorOrderId: ids.vendorOrder,
          carrierCode: 'WYNKIE_FLEET',
          trackingNumber: `TRK-P4B-${suffix}`,
          status: 'DELIVERED',
        },
      });
      await prisma.deliveryTask.create({
        data: {
          id: ids.task,
          taskNumber: `TSK-P4B-${suffix}`,
          shipmentId: ids.shipment,
          branchId: ids.branch,
          vendorOrderId: ids.vendorOrder,
          providerName: 'WYNKIE_FLEET',
          taskStatus: 'DELIVERED',
          isOtpVerified: true,
          assignedRiderId: ids.partner,
          pickupAddressSnapshot: { city: 'Jalandhar' },
          dropAddressSnapshot: { city: 'Jalandhar' },
          pickupLatitude: 31.326,
          pickupLongitude: 75.5762,
          deliveryLatitude: 31.34,
          deliveryLongitude: 75.59,
        },
      });

      // 1. Configure approved earning policy
      const policy = await repo.upsertEarningPolicy({
        actorContext: coreCtx,
        policyCode: `POL-P4B-${suffix}`,
        districtId: ids.district,
        deliveryType: 'STANDARD',
        basePayAmount: 100,
        perKmRateAmount: 10,
        minPayAmount: 100,
        minPayoutThreshold: 50,
        approve: true,
      });
      policyId = policy.id;

      // 2. Concurrent earning creation -> only ONE TASK_EARNING row created
      const [e1, e2] = await Promise.all([
        repo.recordTaskEarning({ deliveryTaskId: ids.task, createdByUserId: ids.admin }),
        repo.recordTaskEarning({ deliveryTaskId: ids.task, createdByUserId: ids.admin }),
      ]);
      const entryId = e1.entry?.id || e2.entry?.id;
      createdLedgerIds.push(entryId);
      assert.strictEqual(
        await prisma.deliveryPartnerLedgerEntry.count({ where: { deliveryTaskId: ids.task, entryType: 'TASK_EARNING' } }),
        1
      );

      // 3. PostgreSQL trigger enforces ledger immutability (UPDATE & DELETE blocked)
      await assert.rejects(
        () => pgClient.query('UPDATE delivery_partner_ledger_entries SET amount = 9999 WHERE id = $1', [entryId]),
        /immutable/i
      );
      await assert.rejects(
        () => pgClient.query('DELETE FROM delivery_partner_ledger_entries WHERE id = $1', [entryId]),
        /immutable/i
      );

      // 4. Payout request -> balance debited -> reject restores balance via PAYOUT_REVERSAL
      const summaryBefore = await repo.getPartnerEarningsSummary({ partnerId: ids.partner });
      assert.ok(summaryBefore.availableBalance >= 100);

      const payout1 = await repo.requestPayout({
        partnerId: ids.partner,
        amount: 60,
        idempotencyKey: `pay1-${suffix}`,
      });
      createdPayoutIds.push(payout1.payoutRequest.id);

      // Idempotent replay does not double-debit
      const payoutReplay = await repo.requestPayout({
        partnerId: ids.partner,
        amount: 60,
        idempotencyKey: `pay1-${suffix}`,
      });
      assert.strictEqual(payoutReplay.idempotentReplay, true);

      const summaryAfterReq = await repo.getPartnerEarningsSummary({ partnerId: ids.partner });
      assert.strictEqual(summaryAfterReq.availableBalance, Math.round((summaryBefore.availableBalance - 60) * 100) / 100);

      await repo.adjudicatePayoutRequest({
        actorContext: coreCtx,
        requestId: payout1.payoutRequest.id,
        action: 'REJECT',
        reason: 'CI reversal test',
      });
      const summaryAfterReject = await repo.getPartnerEarningsSummary({ partnerId: ids.partner });
      assert.strictEqual(summaryAfterReject.availableBalance, summaryBefore.availableBalance);
    } finally {
      // Immutable ledger entries + actor users retained in disposable CI DB; clean mutable non-ledger rows
      try {
        await prisma.deliveryTask.updateMany({ where: { id: ids.task }, data: { assignedRiderId: null } }).catch(() => {});
        await prisma.deliveryPartnerDocument.deleteMany({ where: { applicationId: ids.app } }).catch(() => {});
        await prisma.deliveryPartnerProfile.deleteMany({ where: { userId: ids.partner } }).catch(() => {});
        await prisma.deliveryPartnerApplication.deleteMany({ where: { id: ids.app } }).catch(() => {});
        await prisma.employee.deleteMany({ where: { userId: ids.partner } }).catch(() => {});
        await prisma.userPlatformRole.deleteMany({ where: { userId: ids.partner } }).catch(() => {});
        await prisma.mediaAsset.deleteMany({ where: { id: ids.media } }).catch(() => {});
        if (policyId) await prisma.deliveryEarningPolicy.deleteMany({ where: { id: policyId } }).catch(() => {});
      } finally {
        await pgClient.end().catch(() => {});
        await disconnectPrisma().catch(() => {});
      }
    }
  }
);
