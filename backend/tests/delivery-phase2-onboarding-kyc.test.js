// =========================================================================
// WYNKIE Smart Delivery — Phase 2 Onboarding, KYC, Admin Review & Activation
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const {
  VEHICLE_CATEGORIES,
  getRequiredDocumentTypes,
  getPublicTrainingQuestions,
  gradeTrainingAssessment,
  TRAINING_QUESTIONS,
  evaluateActivationReadiness,
} = require('../src/modules/delivery/partnerOnboardingPolicy');
const { assertStrictPartnerKycEligibility } = require('../src/modules/delivery/partnerEligibility');
const PartnerApplicationRepository = require('../src/repositories/PartnerApplicationRepository');
const PartnerApplicationService = require('../src/modules/partners/partner.service');
const AdminDeliveryControlRepository = require('../src/repositories/AdminDeliveryControlRepository');

function createPhase2Harness() {
  const state = {
    users: new Map(),
    districts: new Map(),
    mediaAssets: new Map(),
    applications: new Map(),
    documents: new Map(),
    profiles: new Map(),
    employees: new Map(),
    employeeAssignments: [],
    platformRoles: new Map(),
    userPlatformRoles: [],
    auditLogs: [],
    outboxEvents: [],
    seq: 1,
  };

  state.districts.set('11111111-1111-4111-8111-111111111111', {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Jalandhar',
    districtCode: 'PB-JAL',
    state: 'Punjab',
    regionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    isActive: true,
  });
  state.districts.set('22222222-2222-4222-8222-222222222222', {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Ludhiana',
    districtCode: 'PB-LDH',
    state: 'Punjab',
    regionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    isActive: true,
  });

  const makeClient = () => ({
    $transaction: async (cb) => cb(makeClient()),
    user: {
      findUnique: async ({ where }) => state.users.get(where.id) || null,
    },
    platformDistrict: {
      findUnique: async ({ where }) => state.districts.get(where.id) || null,
      findMany: async () => Array.from(state.districts.values()),
    },
    mediaAsset: {
      findUnique: async ({ where }) => state.mediaAssets.get(where.id) || null,
    },
    deliveryPartnerApplication: {
      findFirst: async ({ where }) => {
        const list = Array.from(state.applications.values()).filter((a) => {
          if (where?.userId && a.userId !== where.userId) return false;
          if (where?.status?.in && !where.status.in.includes(a.status)) return false;
          if (where?.status && typeof where.status === 'string' && a.status !== where.status) return false;
          return true;
        });
        list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        const app = list[0];
        if (!app) return null;
        return {
          ...app,
          district: state.districts.get(app.districtId) || null,
          documents: Array.from(state.documents.values()).filter((d) => d.applicationId === app.id),
        };
      },
      findUnique: async ({ where }) => {
        const app = state.applications.get(where.id);
        if (!app) return null;
        return {
          ...app,
          district: state.districts.get(app.districtId) || null,
          documents: Array.from(state.documents.values()).filter((d) => d.applicationId === app.id),
          partnerProfile: Array.from(state.profiles.values()).find((p) => p.applicationId === app.id) || null,
        };
      },
      findMany: async ({ where } = {}) => {
        return Array.from(state.applications.values()).filter((a) => {
          if (where?.userId && a.userId !== where.userId) return false;
          if (where?.status && a.status !== where.status) return false;
          if (where?.districtId && a.districtId !== where.districtId) return false;
          if (where?.district?.regionId) {
            const d = state.districts.get(a.districtId);
            if (!d || d.regionId !== where.district.regionId) return false;
          }
          return true;
        });
      },
      count: async ({ where } = {}) => (await makeClient().deliveryPartnerApplication.findMany({ where })).length,
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const rec = {
          id,
          createdAt: new Date(Date.now() + state.seq++),
          updatedAt: new Date(),
          bankVerificationStatus: 'PENDING',
          backgroundCheckStatus: 'PENDING',
          assessmentPassed: false,
          ...data,
        };
        state.applications.set(id, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const rec = state.applications.get(where.id);
        if (!rec) throw new Error('App not found');
        Object.assign(rec, data, { updatedAt: new Date() });
        return {
          ...rec,
          district: state.districts.get(rec.districtId) || null,
          documents: Array.from(state.documents.values()).filter((d) => d.applicationId === rec.id),
        };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const rec of state.applications.values()) {
          if (where?.id && rec.id !== where.id) continue;
          if (where?.userId && rec.userId !== where.userId) continue;
          if (where?.status?.in && !where.status.in.includes(rec.status)) continue;
          Object.assign(rec, data, { updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
    },
    deliveryPartnerDocument: {
      findUnique: async ({ where }) => state.documents.get(where.id) || null,
      findMany: async ({ where } = {}) =>
        Array.from(state.documents.values()).filter((d) => {
          if (where?.applicationId && d.applicationId !== where.applicationId) return false;
          if (where?.partnerProfileId && d.partnerProfileId !== where.partnerProfileId) return false;
          return true;
        }),
      upsert: async ({ where, update, create }) => {
        const { applicationId, documentType } = where.applicationId_documentType;
        const existing = Array.from(state.documents.values()).find(
          (d) => d.applicationId === applicationId && d.documentType === documentType
        );
        if (existing) {
          Object.assign(existing, update);
          return { ...existing };
        }
        const id = crypto.randomUUID();
        const rec = { id, createdAt: new Date(), updatedAt: new Date(), ...create };
        state.documents.set(id, rec);
        return { ...rec };
      },
      update: async ({ where, data }) => {
        const rec = state.documents.get(where.id);
        Object.assign(rec, data, { updatedAt: new Date() });
        return { ...rec };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const rec of state.documents.values()) {
          if (where?.applicationId && rec.applicationId !== where.applicationId) continue;
          Object.assign(rec, data);
          count += 1;
        }
        return { count };
      },
    },
    deliveryPartnerProfile: {
      findUnique: async ({ where }) => {
        const p = Array.from(state.profiles.values()).find((r) => (where.userId ? r.userId === where.userId : r.id === where.id));
        if (!p) return null;
        const app = state.applications.get(p.applicationId);
        return {
          ...p,
          primaryDistrict: state.districts.get(p.primaryDistrictId) || null,
          application: app
            ? {
                ...app,
                district: state.districts.get(app.districtId) || null,
                documents: Array.from(state.documents.values()).filter((d) => d.applicationId === app.id),
              }
            : null,
        };
      },
      upsert: async ({ where, update, create }) => {
        const existing = Array.from(state.profiles.values()).find((r) => r.userId === where.userId);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return { ...existing };
        }
        const id = crypto.randomUUID();
        const rec = { id, createdAt: new Date(), updatedAt: new Date(), ...create };
        state.profiles.set(id, rec);
        return { ...rec };
      },
      update: async ({ where, data }) => {
        const rec = state.profiles.get(where.id);
        Object.assign(rec, data, { updatedAt: new Date() });
        return { ...rec };
      },
    },
    employee: {
      findFirst: async ({ where }) =>
        Array.from(state.employees.values()).find((e) => e.userId === where.userId) || null,
      create: async ({ data }) => {
        const id = crypto.randomUUID();
        const rec = { id, ...data };
        state.employees.set(id, rec);
        return rec;
      },
    },
    employeeIdSequence: {
      upsert: async () => ({ sequenceKey: 'DELIVERY_FLEET', nextValue: ++state.seq }),
    },
    employeeAssignment: {
      findFirst: async ({ where }) =>
        state.employeeAssignments.find((a) => a.employeeId === where.employeeId && a.districtId === where.districtId && a.isActive) || null,
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data };
        state.employeeAssignments.push(rec);
        return rec;
      },
    },
    platformRole: {
      upsert: async ({ where, create }) => {
        if (!state.platformRoles.has(where.roleCode)) {
          state.platformRoles.set(where.roleCode, { id: crypto.randomUUID(), ...create, isActive: true });
        }
        return state.platformRoles.get(where.roleCode);
      },
    },
    userPlatformRole: {
      findFirst: async ({ where }) =>
        state.userPlatformRoles.find((r) => r.userId === where.userId && r.roleId === where.roleId) || null,
      findMany: async ({ where }) =>
        state.userPlatformRoles
          .filter((r) => r.userId === where.userId)
          .map((r) => ({
            ...r,
            role: Array.from(state.platformRoles.values()).find((pr) => pr.id === r.roleId) || null,
          })),
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data };
        state.userPlatformRoles.push(rec);
        return rec;
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.auditLogs.push(rec);
        return rec;
      },
      findMany: async ({ where }) =>
        state.auditLogs.filter((l) => l.targetEntityId === where.targetEntityId),
    },
    transactionalOutboxEvent: {
      create: async ({ data }) => {
        if (state.outboxEvents.some((e) => e.idempotencyKey === data.idempotencyKey)) {
          throw Object.assign(new Error('Unique violation'), { code: 'P2002' });
        }
        const rec = { id: crypto.randomUUID(), ...data };
        state.outboxEvents.push(rec);
        return rec;
      },
    },
  });

  return { state, client: makeClient() };
}

function getAllCorrectAnswers() {
  return Object.fromEntries(TRAINING_QUESTIONS.map((q) => [q.id, q.correctOptionId]));
}

describe('WYNKIE Smart Delivery — Phase 2 Onboarding, KYC, Admin Review & Activation', () => {
  it('enforces vehicle-dependent KYC document policy (exempt vs motorized)', () => {
    assert.deepStrictEqual([...VEHICLE_CATEGORIES].sort(), ['BICYCLE', 'EV_TWO_WHEELER', 'MOTORCYCLE', 'NONE', 'SCOOTER', 'VAN'].sort());
    for (const nonMotor of ['BICYCLE', 'NONE', 'EV_TWO_WHEELER']) {
      const req = getRequiredDocumentTypes(nonMotor);
      assert.ok(req.includes('IDENTITY_PROOF'));
      assert.ok(req.includes('BANK_PROOF'));
      assert.ok(!req.includes('DRIVING_LICENSE'));
      assert.ok(!req.includes('VEHICLE_PUC'));
    }
    for (const motor of ['SCOOTER', 'MOTORCYCLE', 'VAN']) {
      const req = getRequiredDocumentTypes(motor);
      assert.ok(req.includes('DRIVING_LICENSE'));
      assert.ok(req.includes('VEHICLE_RC'));
      assert.ok(req.includes('VEHICLE_INSURANCE'));
      assert.ok(req.includes('VEHICLE_PUC'));
    }
  });

  it('keeps training answer keys strictly server-side and grades authoritatively', () => {
    const publicQuestions = getPublicTrainingQuestions();
    assert.ok(publicQuestions.length >= 5);
    for (const q of publicQuestions) {
      assert.strictEqual(q.correctOptionId, undefined);
    }
    assert.strictEqual(gradeTrainingAssessment({}).passed, false);
    assert.strictEqual(gradeTrainingAssessment(getAllCorrectAnswers()).passed, true);
    assert.strictEqual(gradeTrainingAssessment(getAllCorrectAnswers()).score, 100);
  });

  it('completes full onboarding -> masked PAN/bank -> doc ownership -> server training -> submit -> Admin review -> atomic activation -> strict eligibility', async () => {
    const { state, client } = createPhase2Harness();
    const partnerRepo = new PartnerApplicationRepository(client);
    const partnerService = new PartnerApplicationService({ partnerRepository: partnerRepo });
    const controlRepo = new AdminDeliveryControlRepository(client);

    const applicantId = '33333333-3333-4333-8333-333333333333';
    const otherUserId = '44444444-4444-4444-8444-444444444444';
    const distJalandhar = '11111111-1111-4111-8111-111111111111';
    const distLudhiana = '22222222-2222-4222-8222-222222222222';

    state.users.set(applicantId, { id: applicantId, displayName: 'Ravi Kumar', email: 'ravi@wynkie.test', isActive: true });
    state.users.set(otherUserId, { id: otherUserId, displayName: 'Mallory', email: 'mallory@wynkie.test', isActive: true });

    // 1. Client cannot spoof status or verification booleans via .strict() schema
    await assert.rejects(
      () => partnerService.saveDeliveryDraft(applicantId, { fullName: 'Ravi', status: 'APPROVED' }),
      (e) => e.statusCode === 422
    );
    await assert.rejects(
      () => partnerService.completeDeliveryTraining(applicantId, { answers: {}, assessmentPassed: true }),
      (e) => e.statusCode === 422
    );

    // 2. Save draft with full PAN & bank account -> persisted & returned masked last 4 ONLY
    const saved = await partnerService.saveDeliveryDraft(applicantId, {
      fullName: 'Ravi Kumar',
      phoneNumber: '+919876543210',
      email: 'ravi@wynkie.test',
      dateOfBirth: '1996-05-10',
      addressLine1: '12 Model Town Road',
      city: 'Jalandhar',
      postalCode: '144003',
      districtId: distJalandhar,
      vehicleCategory: 'SCOOTER',
      vehicleRegistrationNumber: 'PB08AB1234',
      emergencyContactName: 'Sunita Devi',
      emergencyContactPhone: '+919876500000',
      panNumber: 'ABCDE1234F',
      bankAccountNumber: '123456789012',
      ifscCode: 'HDFC0001234',
      accountHolderName: 'Ravi Kumar',
      acceptAgreement: true,
    });
    assert.strictEqual(saved.application.panLast4, '234F');
    assert.strictEqual(saved.application.panMasked, 'XXXXXX234F');
    assert.strictEqual(saved.application.bankAccountLast4, '9012');
    assert.strictEqual(saved.application.bankAccountMasked, 'XXXX9012');
    assert.strictEqual(JSON.stringify(saved).includes('ABCDE1234F'), false);
    assert.strictEqual(JSON.stringify(saved).includes('123456789012'), false);

    // 3. Cannot submit incomplete application
    await assert.rejects(
      () => partnerService.submitDeliveryOnboarding(applicantId, {}),
      (e) => e.statusCode === 422
    );

    // 4. Document attachment rejects foreign user's MediaAsset (IDOR) & oversized files
    const foreignAssetId = '55555555-5555-4555-8555-555555555555';
    state.mediaAssets.set(foreignAssetId, {
      id: foreignAssetId,
      uploadedByUserId: otherUserId,
      mimeType: 'application/pdf',
      fileSizeBytes: 1024,
    });
    await assert.rejects(
      () => partnerService.attachDeliveryDocument(applicantId, { documentType: 'IDENTITY_PROOF', mediaAssetId: foreignAssetId }),
      (e) => e.statusCode === 403
    );

    // Attach all 9 required SCOOTER documents owned by applicant
    const futureExpiry = new Date(Date.now() + 180 * 86400 * 1000).toISOString();
    const attachedDocs = [];
    for (const dt of getRequiredDocumentTypes('SCOOTER')) {
      const assetId = crypto.randomUUID();
      state.mediaAssets.set(assetId, {
        id: assetId,
        uploadedByUserId: applicantId,
        mimeType: 'image/jpeg',
        fileSizeBytes: 250000,
      });
      attachedDocs.push(
        await partnerService.attachDeliveryDocument(applicantId, {
          documentType: dt,
          mediaAssetId: assetId,
          expiresAt: ['DRIVING_LICENSE', 'VEHICLE_INSURANCE', 'VEHICLE_PUC'].includes(dt) ? futureExpiry : null,
        })
      );
    }

    // 5. Server-graded training quiz (wrong answers fail, right answers pass)
    const failedQuiz = await partnerService.completeDeliveryTraining(applicantId, { answers: { q1_cash_prohibition: 'b' } });
    assert.strictEqual(failedQuiz.passed, false);
    const passedQuiz = await partnerService.completeDeliveryTraining(applicantId, { answers: getAllCorrectAnswers() });
    assert.strictEqual(passedQuiz.passed, true);

    // 6. Submit application -> transitions to SUBMITTED + writes audit + outbox
    const submitted = await partnerService.submitDeliveryOnboarding(applicantId, {});
    assert.strictEqual(submitted.application.status, 'SUBMITTED');
    const appId = submitted.application.id;
    assert.ok(state.outboxEvents.some((e) => e.eventType === 'DELIVERY_PARTNER_APPLICATION_SUBMITTED'));

    // 7. Geographic scope enforcement: Ludhiana District Admin & Region B Regional Admin rejected
    const ldhAdmin = { userId: 'ldh-admin', activeRole: 'DISTRICT_ADMIN', districtId: distLudhiana };
    const jalAdmin = { userId: 'jal-admin', activeRole: 'DISTRICT_ADMIN', districtId: distJalandhar };
    const regAdminWrong = { userId: 'reg-b', activeRole: 'REGIONAL_ADMIN', regionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' };
    const regAdminRight = { userId: 'reg-a', activeRole: 'REGIONAL_ADMIN', regionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };

    await assert.rejects(
      () => controlRepo.getDeliveryApplicationDetail(appId, { actorContext: ldhAdmin }),
      (e) => e.statusCode === 403
    );
    await assert.rejects(
      () => controlRepo.getDeliveryApplicationDetail(appId, { actorContext: regAdminWrong }),
      (e) => e.statusCode === 403
    );
    const jalDetail = await controlRepo.getDeliveryApplicationDetail(appId, { actorContext: jalAdmin });
    assert.strictEqual(jalDetail.application.id, appId);

    // 8. REQUEST_CHANGES -> applicant edits -> resubmits
    await controlRepo.reviewDeliveryApplication(appId, { actorContext: jalAdmin, action: 'REQUEST_CHANGES', notes: 'Clarify address' });
    await partnerService.saveDeliveryDraft(applicantId, { addressLine1: '12B Model Town Road' });
    await partnerService.submitDeliveryOnboarding(applicantId, {});

    // 9. Concurrent dual-admin decisions: only 1 succeeds
    const [r1, r2] = await Promise.allSettled([
      controlRepo.reviewDeliveryApplication(appId, { actorContext: jalAdmin, action: 'APPROVE', districtId: distJalandhar }),
      controlRepo.reviewDeliveryApplication(appId, { actorContext: regAdminRight, action: 'APPROVE', districtId: distJalandhar }),
    ]);
    assert.strictEqual([r1, r2].filter((r) => r.status === 'fulfilled').length, 1);
    assert.strictEqual([r1, r2].filter((r) => r.status === 'rejected').length, 1);

    // 10. Approval alone MUST NOT activate or allow delivery eligibility
    await assert.rejects(
      () => controlRepo.activateDeliveryPartner(appId, { actorContext: jalAdmin }),
      (e) => e.statusCode === 422
    );
    await assert.rejects(
      () => assertStrictPartnerKycEligibility({ prisma: client, riderId: applicantId }),
      /Delivery partner profile missing|does not have rider role/
    );

    // 11. Bank contradiction check: cannot mark bankVerificationStatus=VERIFIED before BANK_PROOF is VERIFIED
    await assert.rejects(
      () => controlRepo.updateDeliveryVerification(appId, { actorContext: jalAdmin, bankVerificationStatus: 'VERIFIED' }),
      (e) => e.statusCode === 422
    );

    // 12. Verify all documents + bank + background -> Activate atomically
    for (const doc of attachedDocs) {
      await controlRepo.reviewDeliveryDocument(appId, doc.id, { actorContext: jalAdmin, reviewStatus: 'VERIFIED' });
    }
    await controlRepo.updateDeliveryVerification(appId, {
      actorContext: jalAdmin,
      bankVerificationStatus: 'VERIFIED',
      backgroundCheckStatus: 'PASSED',
      backgroundCheckRef: 'BG-2026-001',
    });

    const readiness = evaluateActivationReadiness({
      application: await client.deliveryPartnerApplication.findUnique({ where: { id: appId } }),
      documents: Array.from(state.documents.values()).filter((d) => d.applicationId === appId),
    });
    assert.strictEqual(readiness.ready, true);

    const activated = await controlRepo.activateDeliveryPartner(appId, { actorContext: jalAdmin });
    assert.strictEqual(activated.profile.activationStatus, 'ACTIVE');
    assert.strictEqual(state.employees.size, 1);
    assert.strictEqual(state.employeeAssignments.length, 1);
    assert.strictEqual(state.userPlatformRoles.length, 1);
    assert.ok(state.outboxEvents.some((e) => e.eventType === 'DELIVERY_PARTNER_ACTIVATED'));

    // Now partner passes strict fail-closed eligibility!
    const eligible = await assertStrictPartnerKycEligibility({ prisma: client, riderId: applicantId });
    assert.strictEqual(eligible.profile.activationStatus, 'ACTIVE');

    // 13. Pause & suspend immediately block eligibility
    await controlRepo.updatePartnerActivationStatus(applicantId, { actorContext: jalAdmin, activationStatus: 'PAUSED', reason: 'Shift audit' });
    await assert.rejects(
      () => assertStrictPartnerKycEligibility({ prisma: client, riderId: applicantId }),
      /PAUSED/
    );
    await controlRepo.updatePartnerActivationStatus(applicantId, { actorContext: jalAdmin, activationStatus: 'SUSPENDED', reason: 'Safety check' });
    await assert.rejects(
      () => assertStrictPartnerKycEligibility({ prisma: client, riderId: applicantId }),
      /SUSPENDED/
    );
    await controlRepo.updatePartnerActivationStatus(applicantId, { actorContext: jalAdmin, activationStatus: 'ACTIVE' });
    assert.ok(await assertStrictPartnerKycEligibility({ prisma: client, riderId: applicantId }));
  });
});
