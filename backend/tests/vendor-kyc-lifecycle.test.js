const test = require('node:test');
const assert = require('node:assert/strict');

const VendorRepository = require('../src/repositories/VendorRepository');
const VendorService = require('../src/modules/vendors/vendor.service');
const VendorController = require('../src/modules/vendors/vendor.controller');

function makeInMemoryPrisma({
  vendorStatus = 'DRAFT',
  verificationStatus = 'PENDING',
  slug = 'acme-local-mart',
  isVerified = false,
  ownerUserId = 'owner-user-1',
  adminUserId = 'admin-user-1',
  hasBranch = true,
  docs = [],
} = {}) {
  const vendor = {
    id: '11111111-2222-3333-4444-555555555555',
    legalName: 'Acme Local Mart Pvt Ltd',
    tradeName: 'Acme Local Mart',
    slug,
    businessType: 'RETAIL',
    status: vendorStatus,
    verificationStatus,
    isVerified,
    taxIdentifier: '29ABCDE1234F1Z5',
    primaryContactName: 'Asha Sharma',
    primaryContactEmail: 'asha@acmemart.in',
    primaryContactPhone: '+919876543210',
    verificationNotes: null,
    rejectionReason: null,
    suspensionReason: null,
    verifiedAt: null,
    verifiedByUserId: null,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-01T10:00:00Z'),
  };

  const branches = hasBranch
    ? [
        {
          id: 'branch-1',
          vendorId: vendor.id,
          name: 'Main Branch',
          addressLine1: '12 MG Road',
          city: 'Noida',
          state: 'Uttar Pradesh',
          postalCode: '201301',
          isPrimary: true,
          isActive: true,
          createdAt: new Date(),
        },
      ]
    : [];

  const complianceDocuments = docs.map((d, idx) => ({
    id: d.id || `doc-${idx + 1}`,
    vendorId: vendor.id,
    documentType: d.documentType,
    documentIdentifier: d.documentIdentifier || 'DOC-123',
    mediaAssetId: d.mediaAssetId !== undefined ? d.mediaAssetId : `asset-${idx + 1}`,
    documentUrl: d.documentUrl || null,
    status: d.status || 'SUBMITTED',
    rejectionReason: null,
    correctionNotes: null,
    verifiedAt: null,
    verifiedByUserId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }));

  const memberships = [
    {
      id: 'mem-1',
      vendorId: vendor.id,
      userId: ownerUserId,
      status: 'ACTIVE',
      vendorRole: { roleCode: 'VENDOR_OWNER', name: 'Owner' },
      user: { id: ownerUserId, displayName: 'Asha', email: 'asha@acmemart.in', phoneNumber: '+919876543210', isActive: true, isSuspended: false },
    },
  ];

  const auditLogs = [];
  const outboxEvents = [];

  const prisma = {
    vendor: {
      findUnique: async ({ where }) => {
        if (where.id !== vendor.id) return null;
        return {
          ...vendor,
          branches,
          complianceDocuments,
          memberships,
        };
      },
      update: async ({ where, data }) => {
        if (where.id !== vendor.id) throw new Error('Not found');
        Object.assign(vendor, data, { updatedAt: new Date() });
        return { ...vendor };
      },
      updateMany: async ({ where, data }) => {
        if (where.id !== vendor.id) return { count: 0 };
        if (where.status && where.status !== vendor.status) return { count: 0 };
        Object.assign(vendor, data, { updatedAt: new Date() });
        return { count: 1 };
      },
    },
    vendorMembership: {
      findFirst: async () => memberships[0],
      findMany: async ({ where }) => (where.userId === ownerUserId ? memberships.map((m) => ({ ...m, vendor: { ...vendor, branches, complianceDocuments } })) : []),
      updateMany: async ({ data }) => {
        memberships.forEach((m) => Object.assign(m, data));
        return { count: memberships.length };
      },
    },
    complianceRule: {
      findMany: async () => [
        { requiredDocumentType: 'GSTIN', isMandatory: true, isActive: true, status: 'ACTIVE' },
      ],
    },
    mediaAsset: {
      findUnique: async ({ where }) => ({ id: where.id, vendorId: vendor.id, visibility: 'PRIVATE' }),
    },
    vendorComplianceDocument: {
      create: async ({ data }) => {
        const created = { id: `doc-${complianceDocuments.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        complianceDocuments.push(created);
        return created;
      },
      findUnique: async ({ where }) => complianceDocuments.find((d) => d.id === where.id) || null,
      update: async ({ where, data }) => {
        const doc = complianceDocuments.find((d) => d.id === where.id);
        if (!doc) throw new Error('Doc not found');
        Object.assign(doc, data, { updatedAt: new Date() });
        return doc;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const d of complianceDocuments) {
          if (d.vendorId === where.vendorId && (!where.documentType?.in || where.documentType.in.includes(d.documentType))) {
            Object.assign(d, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const entry = { id: `audit-${auditLogs.length + 1}`, ...data, createdAt: new Date() };
        auditLogs.unshift(entry);
        return entry;
      },
      findMany: async () => auditLogs,
      findFirst: async ({ where }) =>
        auditLogs.find((l) => l.action === where.action && l.targetEntityId === where.targetEntityId) || null,
    },
    transactionalOutboxEvent: {
      create: async ({ data }) => {
        if (outboxEvents.some((e) => e.idempotencyKey === data.idempotencyKey)) {
          const err = new Error('Unique constraint');
          err.code = 'P2002';
          throw err;
        }
        const ev = { id: `outbox-${outboxEvents.length + 1}`, ...data, createdAt: new Date() };
        outboxEvents.push(ev);
        return ev;
      },
    },
    $transaction: async (fn) => fn(prisma),
  };

  return { prisma, vendor, complianceDocuments, auditLogs, outboxEvents, ownerUserId, adminUserId };
}

test('1-4. Uploading a doc stays DRAFT; incomplete submit fails; complete submit enters PENDING_VERIFICATION; duplicate submit returns 409', async () => {
  const ctx = makeInMemoryPrisma({
    vendorStatus: 'DRAFT',
    verificationStatus: 'PENDING',
    docs: [],
  });
  const repo = new VendorRepository(ctx.prisma);

  // Incomplete submission (no GSTIN doc uploaded yet)
  await assert.rejects(
    () => repo.submitVendorApplication(ctx.vendor.id, { actorUserId: ctx.ownerUserId, declarationsAccepted: true }),
    (err) => err.statusCode === 400 && err.details.missingDocuments.includes('GSTIN')
  );

  // Upload document — must NOT enter review queue automatically
  await repo.submitComplianceDocument({
    vendorId: ctx.vendor.id,
    documentType: 'GSTIN',
    documentIdentifier: '29ABCDE1234F1Z5',
    mediaAssetId: 'asset-1',
    actorUserId: ctx.ownerUserId,
  });
  assert.equal(ctx.vendor.status, 'DRAFT');
  assert.equal(ctx.vendor.verificationStatus, 'PENDING');

  // Missing declarations fails
  await assert.rejects(
    () => repo.submitVendorApplication(ctx.vendor.id, { actorUserId: ctx.ownerUserId, declarationsAccepted: false }),
    (err) => err.statusCode === 400 && err.details.missingFields.includes('declarationsAccepted')
  );

  // Complete explicit submission succeeds
  const submitted = await repo.submitVendorApplication(ctx.vendor.id, {
    actorUserId: ctx.ownerUserId,
    declarationsAccepted: true,
  });
  assert.equal(submitted.status, 'PENDING_VERIFICATION');
  assert.equal(submitted.verificationStatus, 'SUBMITTED');
  assert.match(submitted.applicationReference, /^APP-/);
  assert.equal(ctx.outboxEvents.length, 1);
  assert.equal(ctx.outboxEvents[0].eventType, 'VENDOR_APPLICATION_SUBMITTED');
  assert.equal(ctx.outboxEvents[0].payload.actionUrl, 'https://vendor.wynkie.in');

  // Duplicate submission is prevented
  await assert.rejects(
    () => repo.submitVendorApplication(ctx.vendor.id, { actorUserId: ctx.ownerUserId, declarationsAccepted: true }),
    (err) => err.statusCode === 409
  );

  // Editing while PENDING_VERIFICATION is blocked
  await assert.rejects(
    () => repo.updateVendorProfile(ctx.vendor.id, { tradeName: 'Tampered Name' }, ctx.ownerUserId, { isCoreAdmin: false }),
    (err) => err.statusCode === 403
  );
});

test('8-11. Self-approval, Shop/non-admin approval, and CORE_ADMIN without AAL2 are all blocked', async () => {
  const ctx = makeInMemoryPrisma({
    vendorStatus: 'PENDING_VERIFICATION',
    verificationStatus: 'SUBMITTED',
    docs: [{ documentType: 'GSTIN', status: 'VERIFIED' }],
  });
  const repo = new VendorRepository(ctx.prisma);
  const service = new VendorService({ vendorRepository: repo });
  const controller = new VendorController(service);

  const runController = async (fn, req) => {
    let capturedErr = null;
    await fn(req, { status: () => ({ json: () => {} }) }, (err) => {
      capturedErr = err;
    });
    return capturedErr;
  };

  // Vendor / Shop user without CORE_ADMIN
  const nonAdminErr = await runController(controller.approveAdminApplication, {
    params: { vendorId: ctx.vendor.id },
    auth: { userId: ctx.ownerUserId, isCoreAdmin: false, aal: 'aal2' },
    body: {},
  });
  assert.equal(nonAdminErr.statusCode, 403);

  // CORE_ADMIN without AAL2
  const aal1Err = await runController(controller.approveAdminApplication, {
    params: { vendorId: ctx.vendor.id },
    auth: { userId: ctx.adminUserId, isCoreAdmin: true, aal: 'aal1' },
    body: {},
  });
  assert.equal(aal1Err.statusCode, 403);
  assert.equal(aal1Err.errorCode, 'MFA_REQUIRED');

  // Vendor who is also CORE_ADMIN cannot self-approve
  await assert.rejects(
    () => repo.approveVendorApplication(ctx.vendor.id, { actorUserId: ctx.ownerUserId }),
    (err) => err.statusCode === 403 && /Self-approval/i.test(err.message)
  );
});

test('12-17. Changes requested unlocks only requested fields; resubmission -> review -> approval; rejection persists with audit history', async () => {
  const ctx = makeInMemoryPrisma({
    vendorStatus: 'PENDING_VERIFICATION',
    verificationStatus: 'SUBMITTED',
    docs: [{ id: 'doc-gstin', documentType: 'GSTIN', status: 'SUBMITTED' }],
  });
  const repo = new VendorRepository(ctx.prisma);

  // Start review
  await repo.startAdminApplicationReview(ctx.vendor.id, { actorUserId: ctx.adminUserId });
  assert.equal(ctx.vendor.verificationStatus, 'UNDER_REVIEW');

  // Request changes on tradeName + GSTIN
  await repo.requestVendorApplicationChanges(ctx.vendor.id, {
    actorUserId: ctx.adminUserId,
    reason: 'Trade name does not match GSTIN certificate',
    requestedFields: ['tradeName'],
    requestedDocumentTypes: ['GSTIN'],
  });
  assert.equal(ctx.vendor.status, 'CHANGES_REQUESTED');
  assert.equal(ctx.complianceDocuments[0].status, 'ACTION_REQUIRED');

  // Editing an unrequested field (legalName) is blocked
  await assert.rejects(
    () => repo.updateVendorProfile(ctx.vendor.id, { legalName: 'Different Legal LLC' }, ctx.ownerUserId, { isCoreAdmin: false }),
    (err) => err.statusCode === 403
  );

  // Editing requested field (tradeName) is permitted
  await repo.updateVendorProfile(ctx.vendor.id, { tradeName: 'Acme Verified Mart' }, ctx.ownerUserId, { isCoreAdmin: false });
  assert.equal(ctx.vendor.tradeName, 'Acme Verified Mart');

  // Re-upload GSTIN and resubmit
  const newDoc = await repo.submitComplianceDocument({
    vendorId: ctx.vendor.id,
    documentType: 'GSTIN',
    documentIdentifier: '29ABCDE1234F1Z5',
    mediaAssetId: 'asset-2',
    actorUserId: ctx.ownerUserId,
  });
  const resubmitted = await repo.submitVendorApplication(ctx.vendor.id, {
    actorUserId: ctx.ownerUserId,
    declarationsAccepted: true,
  });
  assert.equal(resubmitted.status, 'PENDING_VERIFICATION');
  assert.equal(resubmitted.isResubmission, true);

  // Verify document + Approve
  await repo.reviewComplianceDocument({
    documentId: newDoc.id,
    status: 'VERIFIED',
    verifiedByUserId: ctx.adminUserId,
  });
  const approved = await repo.approveVendorApplication(ctx.vendor.id, {
    actorUserId: ctx.adminUserId,
    notes: 'All checks passed',
  });
  assert.equal(approved.status, 'ACTIVE');
  assert.equal(approved.isVerified, true);
  assert.equal(approved.verificationStatus, 'VERIFIED');
  assert.ok(ctx.auditLogs.some((l) => l.action === 'VENDOR_APPLICATION_APPROVED'));

  // Separate rejection test
  const rejectCtx = makeInMemoryPrisma({
    vendorStatus: 'PENDING_VERIFICATION',
    verificationStatus: 'SUBMITTED',
    docs: [{ documentType: 'GSTIN', status: 'SUBMITTED' }],
  });
  const rejectRepo = new VendorRepository(rejectCtx.prisma);
  const rejected = await rejectRepo.rejectVendorApplication(rejectCtx.vendor.id, {
    actorUserId: rejectCtx.adminUserId,
    reason: 'Invalid business registration',
  });
  assert.equal(rejected.status, 'REJECTED');
  assert.equal(rejected.rejectionReason, 'Invalid business registration');
});

test('18. Demo vendors cannot enter real KYC submission or Admin approval flow', async () => {
  const ctx = makeInMemoryPrisma({
    vendorStatus: 'DRAFT',
    verificationStatus: 'DEMO_ONLY',
    slug: 'wynkie-demo-retail-electronics',
    docs: [{ documentType: 'GSTIN', status: 'VERIFIED' }],
  });
  const repo = new VendorRepository(ctx.prisma);

  await assert.rejects(
    () => repo.submitVendorApplication(ctx.vendor.id, { actorUserId: ctx.ownerUserId, declarationsAccepted: true }),
    (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
  );
  await assert.rejects(
    () => repo.approveVendorApplication(ctx.vendor.id, { actorUserId: ctx.adminUserId }),
    (err) => err.statusCode === 400
  );
});

test('19. toDbVendorBusinessType maps canonical/UI verticals into chk_vendors_business_type-safe DB values', () => {
  const {
    DB_ALLOWED_VENDOR_BUSINESS_TYPES,
    toDbVendorBusinessType,
  } = require('../src/modules/compliance/business-types');

  assert.equal(toDbVendorBusinessType('FOOD_BEVERAGE', ['FOOD_BEVERAGE']), 'RESTAURANT');
  assert.equal(toDbVendorBusinessType('SERVICE', ['SERVICE']), 'SERVICES');
  assert.equal(toDbVendorBusinessType('RENTAL', ['RENTAL']), 'RENTALS');
  assert.equal(toDbVendorBusinessType('PHARMACY', ['PHARMACY']), 'RETAIL');
  assert.equal(toDbVendorBusinessType('ELECTRONICS'), 'RETAIL');
  assert.equal(toDbVendorBusinessType('GROCERY'), 'GROCERY');
  assert.equal(toDbVendorBusinessType('FOOD_BEVERAGE', ['FOOD_BEVERAGE', 'RETAIL']), 'HYBRID');

  for (const input of ['RETAIL', 'GROCERY', 'PHARMACY', 'FOOD_BEVERAGE', 'SERVICE', 'RENTAL', 'ELECTRONICS', 'FASHION', 'OTHER']) {
    assert.ok(DB_ALLOWED_VENDOR_BUSINESS_TYPES.includes(toDbVendorBusinessType(input)));
  }
});

test('20. evaluateVendorCompliance enforces PHARMACY DRUG_LICENSE via vendorVerticalCapabilities even when vendor.businessType is RETAIL', async () => {
  const { evaluateVendorCompliance } = require('../src/modules/compliance/compliance-evaluator');
  const ctx = makeInMemoryPrisma({ vendorStatus: 'PENDING_VERIFICATION', verificationStatus: 'SUBMITTED', docs: [] });
  ctx.prisma.vendorVerticalCapability = {
    findMany: async () => [{ vendorId: ctx.vendor.id, vertical: 'PHARMACY', status: 'PENDING_REVIEW' }],
  };

  const res = await evaluateVendorCompliance({ vendorId: ctx.vendor.id, prismaClient: ctx.prisma });
  assert.equal(res.isEligible, false);
  assert.ok(res.missingDocuments.some((m) => m.includes('DRUG_LICENSE')));
});

test('21. createBranch falls back to vendor.primaryContactPhone when onboarding omits branch phoneNumber', async () => {
  const ctx = makeInMemoryPrisma({ hasBranch: false });
  let createdBranchPayload = null;
  ctx.prisma.vendorBranch = {
    count: async () => 0,
    create: async ({ data }) => {
      createdBranchPayload = data;
      return { id: 'branch-1', ...data };
    },
  };
  const repo = new VendorRepository(ctx.prisma);

  const branch = await repo.createBranch(ctx.vendor.id, {
    name: 'Main Branch',
    addressLine1: 'GT Road',
    city: 'Phagwara',
    state: 'Punjab',
    postalCode: '144401',
    latitude: 31.224,
    longitude: 75.7708,
  });

  assert.equal(branch.phoneNumber, '+919876543210');
  assert.equal(createdBranchPayload.state, 'Punjab');
});

test('22. createBranch generates globally unique slugs across different vendors sharing "Main Branch" and "MAIN-01"', async () => {
  const createdSlugs = new Set();
  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    vendorBranch: {
      count: async () => 0,
      findUnique: async ({ where }) => (createdSlugs.has(where.slug) ? { id: 'existing' } : null),
      create: async ({ data }) => {
        createdSlugs.add(data.slug);
        return { id: data.slug, ...data };
      },
    },
  };
  const repo = new VendorRepository(mockPrisma);

  const b1 = await repo.createBranch('11111111-aaaa-4111-8111-111111111111', {
    name: 'Main Branch',
    branchCode: 'MAIN-01',
    phoneNumber: '+919876543210',
    addressLine1: 'Line 1',
    city: 'Phagwara',
    state: 'Punjab',
    postalCode: '144401',
    latitude: 31.224,
    longitude: 75.7708,
  });
  const b2 = await repo.createBranch('22222222-bbbb-4222-8222-222222222222', {
    name: 'Main Branch',
    branchCode: 'MAIN-01',
    phoneNumber: '+919876543211',
    addressLine1: 'Line 2',
    city: 'Jalandhar',
    state: 'Punjab',
    postalCode: '144001',
    latitude: 31.326,
    longitude: 75.5762,
  });

  assert.notEqual(b1.slug, b2.slug);
  assert.equal(createdSlugs.size, 2);
});

test('23. submitComplianceDocument verifies MediaAsset without selecting non-existent visibility column', async () => {
  const ctx = makeInMemoryPrisma({ vendorStatus: 'DRAFT', docs: [] });
  let capturedSelect = null;
  ctx.prisma.mediaAsset = {
    findUnique: async ({ select }) => {
      capturedSelect = select;
      return { id: 'asset-1', vendorId: ctx.vendor.id, s3Key: 'private/doc.pdf' };
    },
  };
  const repo = new VendorRepository(ctx.prisma);

  const doc = await repo.submitComplianceDocument({
    vendorId: ctx.vendor.id,
    documentType: 'GSTIN_CERTIFICATE',
    documentIdentifier: '03ABCDE1234F1Z5',
    mediaAssetId: 'asset-1',
    actorUserId: ctx.ownerUserId,
  });

  assert.equal(doc.mediaAssetId, 'asset-1');
  assert.ok(capturedSelect);
  assert.equal('visibility' in capturedSelect, false);
  assert.equal(capturedSelect.s3Key, true);
});

test('24. ComplianceService.reviewDocument accepts both { status } and { decision } payloads', async () => {
  const ComplianceService = require('../src/modules/compliance/compliance.service');
  const fs = require('fs');
  const path = require('path');

  const ctx = makeInMemoryPrisma({
    vendorStatus: 'PENDING_VERIFICATION',
    verificationStatus: 'UNDER_REVIEW',
    docs: [
      { id: 'doc-gst-1', documentType: 'GSTIN_CERTIFICATE', status: 'SUBMITTED' },
      { id: 'doc-gst-2', documentType: 'GSTIN_CERTIFICATE', status: 'SUBMITTED' },
    ],
  });
  const repo = new VendorRepository(ctx.prisma);
  const service = new ComplianceService({ vendorRepository: repo });

  const reviewedFromDecision = await service.reviewDocument(
    'doc-gst-1',
    { decision: 'VERIFIED', reason: null, notes: 'Looks valid' },
    ctx.adminUserId
  );
  assert.equal(reviewedFromDecision.status, 'VERIFIED');

  const reviewedFromStatus = await service.reviewDocument(
    'doc-gst-2',
    { status: 'ACTION_REQUIRED', correctionNotes: 'Upload clearer GSTIN scan' },
    ctx.adminUserId
  );
  assert.equal(reviewedFromStatus.status, 'ACTION_REQUIRED');

  const migrationSql = fs.readFileSync(
    path.join(__dirname, '../prisma/migrations/20261214050000_vendor_status_constraint_sync/migration.sql'),
    'utf8'
  );
  assert.match(migrationSql, /'CHANGES_REQUESTED'/);
  assert.match(migrationSql, /'REJECTED'/);
});
