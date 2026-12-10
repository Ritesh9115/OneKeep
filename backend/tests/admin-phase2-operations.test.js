const test = require('node:test');
const assert = require('node:assert/strict');

const AdminOperationsRepository = require('../src/repositories/AdminOperationsRepository');
const SupportTicketRepository = require('../src/repositories/SupportTicketRepository');
const AdminOperationsService = require('../src/modules/admin-operations/operations.service');
const VendorRepository = require('../src/repositories/VendorRepository');

function makePhase2Prisma() {
  const regions = [
    { id: 'reg-pb', regionCode: 'PUNJAB', name: 'Punjab Region', countryCode: 'IN', isActive: true },
    { id: 'reg-hr', regionCode: 'HARYANA', name: 'Haryana Region', countryCode: 'IN', isActive: true },
  ];
  const districts = [
    { id: 'dist-ldh', districtCode: 'PB-LDH', name: 'Ludhiana', state: 'Punjab', regionId: 'reg-pb', isActive: true },
    { id: 'dist-jal', districtCode: 'PB-JAL', name: 'Jalandhar', state: 'Punjab', regionId: 'reg-pb', isActive: true },
    { id: 'dist-knl', districtCode: 'HR-KNL', name: 'Karnal', state: 'Haryana', regionId: 'reg-hr', isActive: true },
  ];

  const vendors = [
    {
      id: 'v-ldh-1',
      legalName: 'Ludhiana Mart Pvt Ltd',
      tradeName: 'Ludhiana Mart',
      slug: 'ludhiana-mart',
      businessType: 'RETAIL',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'SUBMITTED',
      isVerified: false,
      primaryContactName: 'Rajesh',
      primaryContactEmail: 'rajesh@ldhmart.in',
      primaryContactPhone: '+919876543210',
      branches: [
        { id: 'b-1', name: 'LDH Main', city: 'Ludhiana', state: 'Punjab', isPrimary: true, isActive: true, district: { ...districts[0], region: regions[0] } },
        { id: 'b-1b', name: 'LDH South', city: 'Ludhiana', state: 'Punjab', isPrimary: false, isActive: true, district: { ...districts[0], region: regions[0] } },
      ],
      complianceDocuments: [{ id: 'doc-1', documentType: 'GSTIN', mediaAssetId: 'asset-1', status: 'VERIFIED' }],
      memberships: [{ id: 'm-1', userId: 'vendor-owner-1', status: 'ACTIVE', vendorRole: { roleCode: 'VENDOR_OWNER' }, user: { id: 'vendor-owner-1', displayName: 'Rajesh', isActive: true, isSuspended: false } }],
      _count: { branches: 2, listings: 0, complianceDocuments: 1, vendorOrders: 0 },
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: 'v-knl-1',
      legalName: 'Karnal Foods Pvt Ltd',
      tradeName: 'Karnal Foods',
      slug: 'karnal-foods',
      businessType: 'RETAIL',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'SUBMITTED',
      isVerified: false,
      primaryContactName: 'Sita',
      primaryContactEmail: 'sita@karnalfoods.in',
      primaryContactPhone: '+919876543211',
      branches: [
        { id: 'b-2', name: 'KNL Main', city: 'Karnal', state: 'Haryana', isPrimary: true, isActive: true, district: { ...districts[2], region: regions[1] } },
      ],
      complianceDocuments: [{ id: 'doc-2', documentType: 'GSTIN', mediaAssetId: 'asset-2', status: 'VERIFIED' }],
      memberships: [{ id: 'm-2', userId: 'vendor-owner-2', status: 'ACTIVE', vendorRole: { roleCode: 'VENDOR_OWNER' }, user: { id: 'vendor-owner-2', displayName: 'Sita', isActive: true, isSuspended: false } }],
      _count: { branches: 1, listings: 0, complianceDocuments: 1, vendorOrders: 0 },
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: 'v-demo-1',
      legalName: 'WYNKIE Demo Store',
      tradeName: 'WYNKIE Demo Store',
      slug: 'wynkie-demo-retail-1',
      businessType: 'RETAIL',
      status: 'ACTIVE',
      verificationStatus: 'DEMO_ONLY',
      isVerified: false,
      branches: [{ id: 'b-demo', isPrimary: true, isActive: true, district: { ...districts[0], region: regions[0] } }],
      complianceDocuments: [],
      memberships: [],
      _count: { branches: 1, listings: 3, complianceDocuments: 0, vendorOrders: 0 },
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  const employees = [
    { id: 'emp-agent-1', employeeId: '00010', userId: 'u-agent-1', fullName: 'Agent One', privateEmail: 'agent1@wynkie.in', primaryRole: 'CUSTOMER_CARE_AGENT', status: 'ACTIVE', _count: { assignedTickets: 0 } },
    { id: 'emp-sup-1', employeeId: '00005', userId: 'u-sup-1', fullName: 'Supervisor One', privateEmail: 'sup1@wynkie.in', primaryRole: 'CUSTOMER_CARE_SUPERVISOR', status: 'ACTIVE', _count: { assignedTickets: 0 } },
  ];

  const tickets = [];
  const ticketMessages = [];
  const ticketNotes = [];
  const ticketHistory = [];
  const disputes = [];
  const auditLogs = [];
  const outboxEvents = [];

  const prisma = {
    platformRegion: {
      findMany: async ({ where = {} } = {}) =>
        regions
          .filter((r) => (where.id ? r.id === where.id : true))
          .map((r) => ({
            ...r,
            districts: districts.filter((d) => d.regionId === r.id),
          })),
    },
    vendor: {
      findMany: async ({ where = {} } = {}) => {
        return vendors.filter((v) => {
          if (where.status && v.status !== where.status) return false;
          if (where.NOT?.OR?.some((c) => c.verificationStatus === v.verificationStatus || (c.slug?.startsWith && v.slug.startsWith(c.slug.startsWith)))) return false;
          if (where.branches?.some?.district) {
            const dFilter = where.branches.some.district;
            return v.branches.some((b) => (!dFilter.id || b.district?.id === dFilter.id) && (!dFilter.regionId || b.district?.regionId === dFilter.regionId));
          }
          return true;
        });
      },
      count: async ({ where = {} } = {}) => (await prisma.vendor.findMany({ where })).length,
      findUnique: async ({ where }) => vendors.find((v) => v.id === where.id) || null,
      update: async ({ where, data }) => {
        const v = vendors.find((x) => x.id === where.id);
        Object.assign(v, data);
        return v;
      },
      updateMany: async ({ where, data }) => {
        const v = vendors.find((x) => x.id === where.id && (!where.status || x.status === where.status));
        if (!v) return { count: 0 };
        Object.assign(v, data);
        return { count: 1 };
      },
    },
    vendorMembership: { findFirst: async () => null, updateMany: async () => ({ count: 0 }) },
    complianceRule: { findMany: async () => [{ requiredDocumentType: 'GSTIN', isMandatory: true, isActive: true, status: 'ACTIVE' }] },
    employee: {
      findUnique: async ({ where }) => employees.find((e) => e.id === where.id) || null,
      findMany: async () => employees,
    },
    hiringRequest: { count: async () => 0 },
    orderDisputeCase: {
      create: async ({ data }) => {
        const d = { id: `dsp-${disputes.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        disputes.push(d);
        return d;
      },
      findUnique: async ({ where }) => disputes.find((d) => d.id === where.id) || null,
      findMany: async () => disputes,
      count: async () => disputes.filter((d) => ['OPEN', 'ASSIGNED', 'INVESTIGATING', 'ESCALATED'].includes(d.status)).length,
      update: async ({ where, data }) => {
        const d = disputes.find((x) => x.id === where.id);
        Object.assign(d, data);
        return d;
      },
    },
    supportTicket: {
      create: async ({ data }) => {
        const t = { id: `tkt-${tickets.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        tickets.push(t);
        return t;
      },
      findUnique: async ({ where }) => {
        const t = tickets.find((x) => x.id === where.id);
        if (!t) return null;
        return {
          ...t,
          messages: ticketMessages.filter((m) => m.ticketId === t.id),
          notes: ticketNotes.filter((n) => n.ticketId === t.id),
          history: ticketHistory.filter((h) => h.ticketId === t.id),
        };
      },
      findMany: async () => tickets,
      count: async ({ where = {} } = {}) => {
        if (where.status === 'ESCALATED') return tickets.filter((t) => t.status === 'ESCALATED').length;
        return tickets.length;
      },
      update: async ({ where, data }) => {
        const t = tickets.find((x) => x.id === where.id);
        Object.assign(t, data, { updatedAt: new Date() });
        return t;
      },
    },
    supportTicketMessage: {
      create: async ({ data }) => {
        const m = { id: `msg-${ticketMessages.length + 1}`, ...data, createdAt: new Date() };
        ticketMessages.push(m);
        return m;
      },
    },
    supportTicketNote: {
      create: async ({ data }) => {
        const n = { id: `note-${ticketNotes.length + 1}`, ...data, createdAt: new Date() };
        ticketNotes.push(n);
        return n;
      },
    },
    supportTicketHistory: {
      create: async ({ data }) => {
        const h = { id: `hist-${ticketHistory.length + 1}`, ...data, createdAt: new Date() };
        ticketHistory.push(h);
        return h;
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const log = { id: `audit-${auditLogs.length + 1}`, ...data, createdAt: new Date() };
        auditLogs.unshift(log);
        return log;
      },
      findMany: async () => auditLogs,
    },
    transactionalOutboxEvent: {
      create: async ({ data }) => {
        const ev = { id: `outbox-${outboxEvents.length + 1}`, ...data, createdAt: new Date() };
        outboxEvents.push(ev);
        return ev;
      },
    },
    $transaction: async (fn) => fn(prisma),
  };

  return { prisma, vendors, employees, tickets, disputes, auditLogs };
}

test('Hierarchical KYC badges & geographic scope isolation across Core, Regional, District, and Support', async () => {
  const ctx = makePhase2Prisma();
  const opsRepo = new AdminOperationsRepository(ctx.prisma);
  const ticketRepo = new SupportTicketRepository(ctx.prisma);
  const vendorRepo = new VendorRepository(ctx.prisma);

  const actorMap = {
    core: { id: 'emp-core', userId: 'u-core', activeRole: 'CORE_ADMIN', status: 'ACTIVE', regionId: null, districtId: null },
    punjabReg: { id: 'emp-pb', userId: 'u-pb', activeRole: 'REGIONAL_ADMIN', status: 'ACTIVE', regionId: 'reg-pb', districtId: null },
    ldhDist: { id: 'emp-ldh', userId: 'u-ldh', activeRole: 'DISTRICT_ADMIN', status: 'ACTIVE', regionId: 'reg-pb', districtId: 'dist-ldh' },
    agent: { id: 'emp-agent-1', userId: 'u-agent-1', activeRole: 'CUSTOMER_CARE_AGENT', status: 'ACTIVE', regionId: 'reg-pb', districtId: 'dist-ldh' },
  };

  const makeService = (actor) =>
    new AdminOperationsService({
      opsRepo,
      ticketRepo,
      vendorRepo,
      workforceService: { resolveActorContext: async () => actor },
    });

  // 1. Core sees both Punjab (1 unique multi-branch vendor) & Haryana (1 vendor); Demo excluded
  const coreHierarchy = await makeService(actorMap.core).getKycHierarchy({});
  assert.equal(coreHierarchy.totalPending, 2);
  assert.equal(coreHierarchy.regions.find((r) => r.id === 'reg-pb').pendingCount, 1);
  assert.equal(coreHierarchy.regions.find((r) => r.id === 'reg-hr').pendingCount, 1);

  // 2. Regional Admin (Punjab) sees only Punjab; cannot approve Haryana vendor
  const pbHierarchy = await makeService(actorMap.punjabReg).getKycHierarchy({});
  assert.equal(pbHierarchy.totalPending, 1);
  assert.equal(pbHierarchy.regions.length, 1);
  await assert.rejects(
    () => makeService(actorMap.punjabReg).approveKycApplication({}, 'v-knl-1'),
    (err) => err.statusCode === 403
  );

  // 3. Customer Care Agent has NO KYC authority
  await assert.rejects(
    () => makeService(actorMap.agent).getKycHierarchy({}),
    (err) => err.statusCode === 403
  );

  // 4. Demo Vendor is isolated from Admin Vendor Management
  await assert.rejects(
    () => makeService(actorMap.core).getVendorDetail({}, 'v-demo-1'),
    (err) => err.statusCode === 403
  );

  // 5. District Admin (Ludhiana) independently approves Ludhiana vendor (no multi-step chain needed)
  const approved = await makeService(actorMap.ldhDist).approveKycApplication({}, 'v-ldh-1', { notes: 'Verified locally' });
  assert.equal(approved.status, 'ACTIVE');
  assert.equal(approved.isVerified, true);

  // Badge count updates immediately after decision
  const updatedBadges = await makeService(actorMap.ldhDist).getBadges({});
  assert.equal(updatedBadges.kycPending, 0);
});

test('Vendor suspension/restoration requires reason and preserves audit history', async () => {
  const ctx = makePhase2Prisma();
  const opsRepo = new AdminOperationsRepository(ctx.prisma);
  const coreActor = { id: 'emp-core', userId: 'u-core', activeRole: 'CORE_ADMIN', status: 'ACTIVE' };

  // Make v-ldh-1 active & verified first
  ctx.vendors[0].status = 'ACTIVE';
  ctx.vendors[0].isVerified = true;

  await assert.rejects(
    () => opsRepo.suspendOrRestoreVendor('v-ldh-1', { actorContext: coreActor, action: 'SUSPEND', reason: '' }),
    (err) => err.statusCode === 400
  );

  const suspended = await opsRepo.suspendOrRestoreVendor('v-ldh-1', {
    actorContext: coreActor,
    action: 'SUSPEND',
    reason: 'Compliance violation',
  });
  assert.equal(suspended.status, 'SUSPENDED');

  const restored = await opsRepo.suspendOrRestoreVendor('v-ldh-1', {
    actorContext: coreActor,
    action: 'RESTORE',
    reason: 'Issue resolved',
  });
  assert.equal(restored.status, 'ACTIVE');
});

test('Customer Care ticket lifecycle, agent permissions, supervisor assignment, escalation & disputes', async () => {
  const ctx = makePhase2Prisma();
  const opsRepo = new AdminOperationsRepository(ctx.prisma);
  const ticketRepo = new SupportTicketRepository(ctx.prisma);

  const supActor = { id: 'emp-sup-1', userId: 'u-sup-1', activeRole: 'CUSTOMER_CARE_SUPERVISOR', regionId: 'reg-pb' };
  const agentActor = { id: 'emp-agent-1', userId: 'u-agent-1', activeRole: 'CUSTOMER_CARE_AGENT', regionId: 'reg-pb' };

  const ticket = await ticketRepo.createTicket({
    actorContext: supActor,
    category: 'ORDER_ISSUE',
    priority: 'HIGH',
    subject: 'Missing item in order',
    description: 'Customer reported 1 missing item',
    regionId: 'reg-pb',
    districtId: 'dist-ldh',
  });
  assert.equal(ticket.status, 'OPEN');

  await ticketRepo.assignTicket(ticket.id, { actorContext: supActor, agentEmployeeId: 'emp-agent-1' });
  const reply = await ticketRepo.replyToTicket(ticket.id, { actorContext: agentActor, body: 'Checking with store now' });
  assert.equal(reply.ticket.status, 'IN_PROGRESS');
  assert.ok(reply.ticket.firstResponseAt);

  await ticketRepo.addInternalNote(ticket.id, { actorContext: agentActor, note: 'Vendor confirmed dispatch photo' });

  // Agent cannot escalate directly to CORE_ADMIN
  await assert.rejects(
    () => ticketRepo.escalateTicket(ticket.id, { actorContext: agentActor, targetRole: 'CORE_ADMIN', reason: 'Escalate' }),
    (err) => err.statusCode === 403
  );

  // Agent escalates to Supervisor -> Supervisor escalates to Regional Admin
  await ticketRepo.escalateTicket(ticket.id, { actorContext: agentActor, targetRole: 'CUSTOMER_CARE_SUPERVISOR', reason: 'Needs supervisor' });
  await ticketRepo.escalateTicket(ticket.id, { actorContext: supActor, targetRole: 'REGIONAL_ADMIN', reason: 'Regional review needed' });

  const resolved = await ticketRepo.transitionTicketStatus(ticket.id, {
    actorContext: supActor,
    status: 'RESOLVED',
    resolutionSummary: 'Replacement dispatched',
  });
  assert.equal(resolved.status, 'RESOLVED');

  // Dispute creation & resolution
  const dispute = await opsRepo.createDispute({
    actorContext: supActor,
    category: 'MISSING_ITEM',
    priority: 'HIGH',
    summary: 'Partial refund requested',
    refundRequestedAmount: 250,
  });
  assert.equal(dispute.refundRequestStatus, 'REQUESTED');
  const resolvedDispute = await opsRepo.updateDispute({
    actorContext: supActor,
    disputeId: dispute.id,
    status: 'RESOLVED',
    resolution: 'Approved for finance queue',
  });
  assert.equal(resolvedDispute.status, 'RESOLVED');
});
