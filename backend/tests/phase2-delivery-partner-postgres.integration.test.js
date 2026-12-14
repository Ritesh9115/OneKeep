const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('pg');
const { getPrismaClient, disconnectPrisma } = require('../src/infrastructure/prisma/client');
const PartnerApplicationRepository = require('../src/repositories/PartnerApplicationRepository');
const AdminDeliveryControlRepository = require('../src/repositories/AdminDeliveryControlRepository');
const { assertStrictPartnerKycEligibility } = require('../src/modules/delivery/partnerEligibility');
const {
  getRequiredDocumentTypes,
  TRAINING_QUESTIONS,
  AGREEMENT_VERSION,
} = require('../src/modules/delivery/partnerOnboardingPolicy');

const RUN_PG = process.env.RUN_POSTGRES_INTEGRATION === 'true' && Boolean(process.env.TEST_DATABASE_URL);

function buildPassingAnswers() {
  return Object.fromEntries(TRAINING_QUESTIONS.map((q) => [q.id, q.correctOptionId]));
}

function buildFailingAnswers() {
  return Object.fromEntries(
    TRAINING_QUESTIONS.map((q) => [q.id, q.options.find((o) => o.id !== q.correctOptionId).id])
  );
}

test(
  'Phase 2 Disposable PostgreSQL Integration: Onboarding Lifecycle, KYC Docs, Geo-Scoped Review, Atomic Activation & Eligibility',
  { skip: !RUN_PG },
  async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

    const prisma = getPrismaClient();
    const pgClient = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await pgClient.connect();

    const partnerRepo = new PartnerApplicationRepository(prisma);
    const controlRepo = new AdminDeliveryControlRepository(prisma);

    const suffix = crypto.randomUUID().slice(0, 8);
    const ids = {
      applicant: crypto.randomUUID(),
      otherUser: crypto.randomUUID(),
      districtAdmin: crypto.randomUUID(),
      regionalAdmin: crypto.randomUUID(),
      coreAdmin: crypto.randomUUID(),
      regionA: crypto.randomUUID(),
      regionB: crypto.randomUUID(),
      districtA1: crypto.randomUUID(),
      districtA2: crypto.randomUUID(),
      districtB1: crypto.randomUUID(),
      missingDistrict: crypto.randomUUID(),
    };

    const createdMediaIds = [];
    const createdAppIds = [];
    let createdProfileId = null;

    const districtAdminA1Ctx = {
      userId: ids.districtAdmin,
      activeRole: 'DISTRICT_ADMIN',
      districtId: ids.districtA1,
      regionId: ids.regionA,
    };
    const districtAdminA2Ctx = {
      userId: ids.districtAdmin,
      activeRole: 'DISTRICT_ADMIN',
      districtId: ids.districtA2,
      regionId: ids.regionA,
    };
    const regionalAdminACtx = {
      userId: ids.regionalAdmin,
      activeRole: 'REGIONAL_ADMIN',
      regionId: ids.regionA,
    };
    const regionalAdminBCtx = {
      userId: ids.regionalAdmin,
      activeRole: 'REGIONAL_ADMIN',
      regionId: ids.regionB,
    };
    const coreAdminCtx = {
      userId: ids.coreAdmin,
      activeRole: 'CORE_ADMIN',
    };

    const futureExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    const pastExpiry = new Date(Date.now() - 24 * 60 * 60 * 1000);

    async function createMediaAsset(ownerUserId, label, mimeType = 'image/jpeg', sizeBytes = 204800n) {
      const id = crypto.randomUUID();
      createdMediaIds.push(id);
      return prisma.mediaAsset.create({
        data: {
          id,
          uploadedByUserId: ownerUserId,
          s3Bucket: 'wynkie-kyc-ci',
          s3Key: `kyc/p2/${suffix}/${label}-${id.slice(0, 6)}.jpg`,
          originalFileName: `${label}.jpg`,
          mimeType,
          fileSizeBytes: sizeBytes,
          contentSha256: crypto.createHash('sha256').update(`${suffix}-${label}-${id}`).digest('hex'),
        },
      });
    }

    try {
      console.log('[Phase2-PG] 1/6 Seeding canonical users, regions, and districts...');
      await prisma.user.createMany({
        data: [
          { id: ids.applicant, email: `p2_app_${suffix}@wynkie.test`, displayName: 'P2 Applicant', isActive: true },
          { id: ids.otherUser, email: `p2_other_${suffix}@wynkie.test`, displayName: 'P2 Other User', isActive: true },
          { id: ids.districtAdmin, email: `p2_dadmin_${suffix}@wynkie.test`, displayName: 'P2 District Admin', isActive: true },
          { id: ids.regionalAdmin, email: `p2_radmin_${suffix}@wynkie.test`, displayName: 'P2 Regional Admin', isActive: true },
          { id: ids.coreAdmin, email: `p2_cadmin_${suffix}@wynkie.test`, displayName: 'P2 Core Admin', isActive: true },
        ],
      });

      await prisma.platformRegion.createMany({
        data: [
          { id: ids.regionA, regionCode: `P2-RA-${suffix}`, name: `P2 Region A ${suffix}`, countryCode: 'IN', isActive: true },
          { id: ids.regionB, regionCode: `P2-RB-${suffix}`, name: `P2 Region B ${suffix}`, countryCode: 'IN', isActive: true },
        ],
      });
      await prisma.platformDistrict.createMany({
        data: [
          { id: ids.districtA1, districtCode: `P2-DA1-${suffix}`, name: 'P2 Jalandhar', state: 'Punjab', countryCode: 'IN', regionId: ids.regionA, isActive: true },
          { id: ids.districtA2, districtCode: `P2-DA2-${suffix}`, name: 'P2 Ludhiana', state: 'Punjab', countryCode: 'IN', regionId: ids.regionA, isActive: true },
          { id: ids.districtB1, districtCode: `P2-DB1-${suffix}`, name: 'P2 Jaipur', state: 'Rajasthan', countryCode: 'IN', regionId: ids.regionB, isActive: true },
        ],
      });

      console.log('[Phase2-PG] 2/6 Testing DRAFT lifecycle, masking, FK integrity & incomplete submission...');
      // Invalid district FK rejected by PostgreSQL
      await assert.rejects(
        () =>
          pgClient.query(
            `INSERT INTO delivery_partner_applications (id, user_id, application_number, full_name, phone_number, city, vehicle_type, district_id, status)
             VALUES ($1, $2, $3, 'Bad FK', '+919900000011', 'Nowhere', 'SCOOTER', $4, 'DRAFT')`,
            [crypto.randomUUID(), ids.otherUser, `DPA-FK-${suffix}`, ids.missingDistrict]
          ),
        (err) => err.code === '23503'
      );

      // Create & update DRAFT with sensitive fields masked to last-4
      const draft1 = await partnerRepo.upsertDeliveryDraft(ids.applicant, {
        fullName: 'P2 Rider One',
        phoneNumber: '+919876543210',
        dateOfBirth: '1997-05-15',
        addressLine1: '42 Model Town',
        city: 'Jalandhar',
        postalCode: '144003',
        districtId: ids.districtA1,
        vehicleCategory: 'SCOOTER',
        vehicleRegistrationNumber: 'PB08AB1234',
        emergencyContactName: 'Emergency Contact',
        emergencyContactPhone: '+919811112222',
        panNumber: 'ABCDE1234F',
        bankAccountNumber: '123456789012',
        ifscCode: 'ICIC0000123',
        accountHolderName: 'P2 Rider One',
        availabilityType: 'FULL_TIME',
      });
      const appId = draft1.application.id;
      createdAppIds.push(appId);
      assert.strictEqual(draft1.application.status, 'DRAFT');

      const rawAppRow = await prisma.deliveryPartnerApplication.findUnique({ where: { id: appId } });
      assert.strictEqual(rawAppRow.panLast4, '234F');
      assert.strictEqual(rawAppRow.bankAccountLast4, '9012');
      assert.strictEqual(rawAppRow.districtId, ids.districtA1);

      // Incomplete submission rejected (missing documents, training, agreement)
      await assert.rejects(
        () => partnerRepo.submitDeliveryApplication(ids.applicant, { acceptAgreement: false }),
        (err) => err.statusCode === 422
      );

      console.log('[Phase2-PG] 3/6 Testing KYC document policy, ownership, uniqueness & expiry...');
      const otherAsset = await createMediaAsset(ids.otherUser, 'stolen-doc');
      await assert.rejects(
        () =>
          partnerRepo.attachDeliveryDocument(ids.applicant, {
            documentType: 'PROFILE_PHOTO',
            mediaAssetId: otherAsset.id,
          }),
        (err) => err.statusCode === 403
      );

      // Vehicle-specific required documents: SCOOTER requires 9; BICYCLE requires 5
      const scooterDocs = getRequiredDocumentTypes('SCOOTER');
      const bicycleDocs = getRequiredDocumentTypes('BICYCLE');
      assert.strictEqual(scooterDocs.length, 9);
      assert.strictEqual(bicycleDocs.length, 5);
      assert.ok(scooterDocs.includes('DRIVING_LICENSE'));
      assert.ok(!bicycleDocs.includes('DRIVING_LICENSE'));

      // Expired document attachment rejected
      const expiredAsset = await createMediaAsset(ids.applicant, 'expired-dl');
      await assert.rejects(
        () =>
          partnerRepo.attachDeliveryDocument(ids.applicant, {
            documentType: 'DRIVING_LICENSE',
            mediaAssetId: expiredAsset.id,
            expiresAt: pastExpiry.toISOString(),
          }),
        (err) => err.statusCode === 422
      );

      // Attach all 9 required documents for SCOOTER
      const docIdsByType = {};
      for (const docType of scooterDocs) {
        const asset = await createMediaAsset(ids.applicant, docType.toLowerCase());
        const needsExpiry = ['DRIVING_LICENSE', 'VEHICLE_INSURANCE', 'VEHICLE_PUC'].includes(docType);
        const attached = await partnerRepo.attachDeliveryDocument(ids.applicant, {
          documentType: docType,
          mediaAssetId: asset.id,
          expiresAt: needsExpiry ? futureExpiry.toISOString() : null,
        });
        docIdsByType[docType] = attached.id;
      }

      // Database-level unique constraint on (application_id, document_type)
      const dupAsset = await createMediaAsset(ids.applicant, 'dup-pan');
      await assert.rejects(
        () =>
          pgClient.query(
            `INSERT INTO delivery_partner_documents (id, application_id, media_asset_id, document_type, review_status)
             VALUES ($1, $2, $3, 'PAN_CARD', 'PENDING')`,
            [crypto.randomUUID(), appId, dupAsset.id]
          ),
        (err) => err.code === '23505'
      );

      // Server-graded training: failing score rejected, passing score saved
      const failTrain = await partnerRepo.completeDeliveryTraining(ids.applicant, buildFailingAnswers());
      assert.strictEqual(failTrain.passed, false);
      assert.strictEqual(failTrain.trainingCompletedAt, null);

      const passTrain = await partnerRepo.completeDeliveryTraining(ids.applicant, buildPassingAnswers());
      assert.strictEqual(passTrain.passed, true);
      assert.ok(passTrain.trainingCompletedAt);

      // Submit complete application
      const submitted = await partnerRepo.submitDeliveryApplication(ids.applicant, { acceptAgreement: true });
      assert.strictEqual(submitted.application.status, 'SUBMITTED');
      assert.ok(submitted.application.submittedAt);
      assert.strictEqual(submitted.application.agreementVersion, AGREEMENT_VERSION);

      console.log('[Phase2-PG] 4/6 Testing geo-scoped Admin review, CHANGES_REQUESTED resubmission, concurrency & audit immutability...');
      // Cross-district and cross-region admins blocked
      await assert.rejects(
        () => controlRepo.getDeliveryApplicationDetail(appId, { actorContext: districtAdminA2Ctx }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => controlRepo.getDeliveryApplicationDetail(appId, { actorContext: regionalAdminBCtx }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () =>
          controlRepo.reviewDeliveryApplication(appId, {
            actorContext: districtAdminA2Ctx,
            action: 'REQUEST_CHANGES',
            notes: 'Wrong district',
          }),
        (err) => err.statusCode === 403
      );

      // Authorized district & regional & core admins allowed
      const dAdminList = await controlRepo.listDeliveryApplications({ actorContext: districtAdminA1Ctx });
      assert.ok(dAdminList.applications.some((a) => a.id === appId));
      const rAdminList = await controlRepo.listDeliveryApplications({ actorContext: regionalAdminACtx });
      assert.ok(rAdminList.applications.some((a) => a.id === appId));
      const cAdminDetail = await controlRepo.getDeliveryApplicationDetail(appId, { actorContext: coreAdminCtx });
      assert.strictEqual(cAdminDetail.application.id, appId);

      // REQUEST_CHANGES -> applicant can edit & resubmit
      const changesReq = await controlRepo.reviewDeliveryApplication(appId, {
        actorContext: districtAdminA1Ctx,
        action: 'REQUEST_CHANGES',
        notes: 'Please confirm address line',
      });
      assert.strictEqual(changesReq.status, 'CHANGES_REQUESTED');

      const editedDraft = await partnerRepo.upsertDeliveryDraft(ids.applicant, {
        addressLine1: '42B Model Town, Near Park',
      });
      assert.strictEqual(editedDraft.application.status, 'CHANGES_REQUESTED');

      const resubmitted = await partnerRepo.submitDeliveryApplication(ids.applicant, { acceptAgreement: false });
      assert.strictEqual(resubmitted.application.status, 'SUBMITTED');

      // Cannot mark bank verified before BANK_PROOF is verified
      await assert.rejects(
        () =>
          controlRepo.updateDeliveryVerification(appId, {
            actorContext: coreAdminCtx,
            bankVerificationStatus: 'VERIFIED',
          }),
        (err) => err.statusCode === 422
      );

      // Verify all 9 documents
      for (const docType of scooterDocs) {
        const reviewed = await controlRepo.reviewDeliveryDocument(appId, docIdsByType[docType], {
          actorContext: coreAdminCtx,
          reviewStatus: 'VERIFIED',
          notes: 'PG verified',
        });
        assert.strictEqual(reviewed.reviewStatus, 'VERIFIED');
      }

      // Concurrent review race: exactly ONE succeeds, one gets 409 CONFLICT
      const [revA, revB] = await Promise.allSettled([
        controlRepo.reviewDeliveryApplication(appId, {
          actorContext: coreAdminCtx,
          action: 'APPROVE',
          districtId: ids.districtA1,
          notes: 'Concurrent approve A',
        }),
        controlRepo.reviewDeliveryApplication(appId, {
          actorContext: regionalAdminACtx,
          action: 'APPROVE',
          districtId: ids.districtA1,
          notes: 'Concurrent approve B',
        }),
      ]);
      const revFulfilled = [revA, revB].filter((r) => r.status === 'fulfilled');
      const revRejected = [revA, revB].filter((r) => r.status === 'rejected');
      assert.strictEqual(revFulfilled.length, 1);
      assert.strictEqual(revRejected.length, 1);
      assert.strictEqual(revRejected[0].reason.statusCode, 409);

      // Finalized APPROVED application cannot be modified by applicant
      await assert.rejects(
        () => partnerRepo.upsertDeliveryDraft(ids.applicant, { city: 'Changed' }),
        (err) => err.statusCode === 409
      );

      // Immutable security_audit_logs trigger blocks DELETE
      const auditRow = await prisma.securityAuditLog.findFirst({
        where: { targetEntityId: appId, action: 'DELIVERY_PARTNER_APP_APPROVED' },
      });
      assert.ok(auditRow, 'Expected DELIVERY_PARTNER_APP_APPROVED audit row');
      await assert.rejects(
        () => pgClient.query('DELETE FROM security_audit_logs WHERE id = $1', [auditRow.id]),
        /immutable|cannot be deleted|audit/i
      );

      console.log('[Phase2-PG] 5/6 Testing activation gates, rollback atomicity, provisioning & idempotency...');
      // APPROVED alone MUST NOT grant eligibility
      const partnerRole = await prisma.platformRole.upsert({
        where: { roleCode: 'DELIVERY_PARTNER' },
        update: {},
        create: { roleCode: 'DELIVERY_PARTNER', name: 'Delivery Partner' },
      });
      await prisma.userPlatformRole.create({
        data: { userId: ids.applicant, roleId: partnerRole.id, grantedByUserId: ids.coreAdmin },
      });
      await assert.rejects(
        () => assertStrictPartnerKycEligibility({ prisma, riderId: ids.applicant }),
        (err) => err.code === 'DELIVERY_PARTNER_PROFILE_MISSING'
      );

      // Missing bank & background verification blocks activation
      await assert.rejects(
        () => controlRepo.activateDeliveryPartner(appId, { actorContext: coreAdminCtx }),
        (err) => err.statusCode === 422 && err.details?.failedGates?.includes('bankKycVerified')
      );

      // Complete bank + background verification
      await controlRepo.updateDeliveryVerification(appId, {
        actorContext: coreAdminCtx,
        bankVerificationStatus: 'VERIFIED',
        backgroundCheckStatus: 'PASSED',
        backgroundCheckRef: `BG-${suffix}`,
      });

      // Missing district blocks activation even when all other gates pass
      await prisma.deliveryPartnerApplication.update({
        where: { id: appId },
        data: { districtId: null },
      });
      await assert.rejects(
        () => controlRepo.activateDeliveryPartner(appId, { actorContext: coreAdminCtx }),
        (err) => err.statusCode === 422 && err.details?.failedGates?.includes('districtAssigned')
      );
      await prisma.deliveryPartnerApplication.update({
        where: { id: appId },
        data: { districtId: ids.districtA1 },
      });

      // Injected provisioning failure inside transaction MUST roll back ALL records
      const failingPrismaProxy = {
        ...prisma,
        $transaction: (fn) =>
          prisma.$transaction((tx) => {
            const wrappedTx = new Proxy(tx, {
              get(target, prop) {
                if (prop === 'transactionalOutboxEvent') {
                  return {
                    ...target.transactionalOutboxEvent,
                    create: async () => {
                      throw new Error('INJECTED_OUTBOX_PROVISIONING_FAILURE');
                    },
                  };
                }
                return target[prop];
              },
            });
            return fn(wrappedTx);
          }),
      };
      const failingControlRepo = new AdminDeliveryControlRepository(failingPrismaProxy);
      await assert.rejects(
        () => failingControlRepo.activateDeliveryPartner(appId, { actorContext: coreAdminCtx }),
        /INJECTED_OUTBOX_PROVISIONING_FAILURE/
      );
      assert.strictEqual(await prisma.deliveryPartnerProfile.findUnique({ where: { userId: ids.applicant } }), null);
      assert.strictEqual(await prisma.employee.findFirst({ where: { userId: ids.applicant } }), null);

      // Real atomic activation succeeds and provisions the complete graph
      const activation = await controlRepo.activateDeliveryPartner(appId, { actorContext: coreAdminCtx });
      createdProfileId = activation.profile.id;
      assert.strictEqual(activation.profile.activationStatus, 'ACTIVE');
      assert.strictEqual(activation.profile.isAvailable, false);
      assert.strictEqual(activation.employee.status, 'ACTIVE');
      assert.strictEqual(activation.employee.idRange, 'DELIVERY_FLEET');

      const assignmentCount = await prisma.employeeAssignment.count({
        where: { employeeId: activation.employee.id, districtId: ids.districtA1, isActive: true },
      });
      assert.strictEqual(assignmentCount, 1);
      const roleCount = await prisma.userPlatformRole.count({
        where: { userId: ids.applicant, roleId: partnerRole.id },
      });
      assert.strictEqual(roleCount, 1);
      const linkedDocCount = await prisma.deliveryPartnerDocument.count({
        where: { applicationId: appId, partnerProfileId: createdProfileId },
      });
      assert.strictEqual(linkedDocCount, 9);
      const actAuditCount = await prisma.securityAuditLog.count({
        where: { targetEntityId: appId, action: 'DELIVERY_PARTNER_ACTIVATED' },
      });
      assert.strictEqual(actAuditCount, 1);
      const actOutboxCount = await prisma.transactionalOutboxEvent.count({
        where: { aggregateId: createdProfileId, eventType: 'DELIVERY_PARTNER_ACTIVATED' },
      });
      assert.strictEqual(actOutboxCount, 1);

      // Second activation call reuses records idempotently (no duplicates)
      const reactivation = await controlRepo.activateDeliveryPartner(appId, { actorContext: coreAdminCtx });
      assert.strictEqual(reactivation.profile.id, createdProfileId);
      assert.strictEqual(reactivation.employee.id, activation.employee.id);
      assert.strictEqual(await prisma.employee.count({ where: { userId: ids.applicant } }), 1);

      console.log('[Phase2-PG] 6/6 Testing PostgreSQL-backed fail-closed eligibility states...');
      // Fully verified ACTIVE partner -> eligible
      const eligible = await assertStrictPartnerKycEligibility({ prisma, riderId: ids.applicant });
      assert.strictEqual(eligible.profile.id, createdProfileId);

      // PENDING_ACTIVATION -> rejected
      await prisma.deliveryPartnerProfile.update({
        where: { id: createdProfileId },
        data: { activationStatus: 'PENDING_ACTIVATION' },
      });
      await assert.rejects(
        () => assertStrictPartnerKycEligibility({ prisma, riderId: ids.applicant }),
        (err) => err.code === 'DELIVERY_PARTNER_NOT_ACTIVE'
      );

      // Missing bank verification -> rejected
      await prisma.deliveryPartnerProfile.update({
        where: { id: createdProfileId },
        data: { activationStatus: 'ACTIVE', bankKycVerified: false },
      });
      await assert.rejects(
        () => assertStrictPartnerKycEligibility({ prisma, riderId: ids.applicant }),
        (err) => err.code === 'DELIVERY_PARTNER_BANK_KYC_MISSING'
      );
      await prisma.deliveryPartnerProfile.update({
        where: { id: createdProfileId },
        data: { bankKycVerified: true },
      });

      // Expired required document -> rejected
      await prisma.deliveryPartnerDocument.update({
        where: { id: docIdsByType.VEHICLE_INSURANCE },
        data: { expiresAt: pastExpiry },
      });
      await assert.rejects(
        () => assertStrictPartnerKycEligibility({ prisma, riderId: ids.applicant }),
        (err) => err.code === 'DELIVERY_PARTNER_DOCUMENT_INVALID'
      );
      await prisma.deliveryPartnerDocument.update({
        where: { id: docIdsByType.VEHICLE_INSURANCE },
        data: { expiresAt: futureExpiry },
      });

      // PAUSED / SUSPENDED / TERMINATED via Admin lifecycle -> rejected
      for (const status of ['PAUSED', 'SUSPENDED', 'TERMINATED']) {
        await controlRepo.updatePartnerActivationStatus(ids.applicant, {
          actorContext: coreAdminCtx,
          activationStatus: status,
          reason: `CI lifecycle check: ${status}`,
        });
        await assert.rejects(
          () => assertStrictPartnerKycEligibility({ prisma, riderId: ids.applicant }),
          (err) => err.statusCode === 403
        );
      }

      // Missing linked documents -> rejected even if profile says ACTIVE
      await prisma.deliveryPartnerProfile.update({
        where: { id: createdProfileId },
        data: { activationStatus: 'ACTIVE', suspendedReason: null },
      });
      await prisma.deliveryPartnerDocument.updateMany({
        where: { partnerProfileId: createdProfileId },
        data: { partnerProfileId: null },
      });
      await assert.rejects(
        () => assertStrictPartnerKycEligibility({ prisma, riderId: ids.applicant }),
        (err) => err.code === 'DELIVERY_PARTNER_DOCUMENTS_MISSING'
      );

      console.log('[Phase2-PG] All Phase 2 PostgreSQL integration assertions passed.');
    } finally {
      console.log('[Phase2-PG] Cleaning up mutable test records (retaining immutable SecurityAuditLog + actors)...');
      try {
        await prisma.transactionalOutboxEvent.deleteMany({
          where: {
            aggregateId: { in: [...createdAppIds, ...(createdProfileId ? [createdProfileId] : [])] },
          },
        });
        if (createdAppIds.length > 0) {
          await prisma.deliveryPartnerDocument.deleteMany({
            where: { applicationId: { in: createdAppIds } },
          });
        }
        if (createdProfileId) {
          await prisma.deliveryPartnerProfile.deleteMany({ where: { id: createdProfileId } });
        }
        if (createdAppIds.length > 0) {
          await prisma.deliveryPartnerApplication.deleteMany({ where: { id: { in: createdAppIds } } });
        }
        const emp = await prisma.employee.findFirst({ where: { userId: ids.applicant }, select: { id: true } });
        if (emp) {
          await prisma.employeeAssignment.deleteMany({ where: { employeeId: emp.id } });
          await prisma.employee.deleteMany({ where: { id: emp.id } });
        }
        await prisma.userPlatformRole.deleteMany({ where: { userId: ids.applicant } });
        if (createdMediaIds.length > 0) {
          await prisma.mediaAsset.deleteMany({ where: { id: { in: createdMediaIds } } });
        }
        await prisma.platformDistrict.deleteMany({
          where: { id: { in: [ids.districtA1, ids.districtA2, ids.districtB1] } },
        });
        await prisma.platformRegion.deleteMany({
          where: { id: { in: [ids.regionA, ids.regionB] } },
        });
        await prisma.user.deleteMany({ where: { id: ids.otherUser } });
      } finally {
        await pgClient.end().catch(() => {});
        await disconnectPrisma().catch(() => {});
        console.log('[Phase2-PG] Cleanup complete.');
      }
    }
  }
);
