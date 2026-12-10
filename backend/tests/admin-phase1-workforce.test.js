const test = require('node:test');
const assert = require('node:assert/strict');

const AdminWorkforceRepository = require('../src/repositories/AdminWorkforceRepository');
const AdminWorkforceService = require('../src/modules/admin-workforce/workforce.service');
const AuthService = require('../src/modules/auth/auth.service');

function makeWorkforcePrisma() {
  const sequences = { CORE_ADMIN: 1, WORKFORCE: 1 };
  const regions = [];
  const districts = [];
  const users = new Map();
  const employees = [];
  const assignments = [];
  const hiringRequests = [];
  const auditLogs = [];
  const sessions = [];
  const otps = [];

  const prisma = {
    employeeIdSequence: {
      upsert: async ({ where, create, update }) => {
        if (sequences[where.sequenceKey] === undefined) {
          sequences[where.sequenceKey] = create.nextValue;
        } else if (update.nextValue?.increment) {
          sequences[where.sequenceKey] += update.nextValue.increment;
        } else if (typeof update.nextValue === 'number') {
          sequences[where.sequenceKey] = update.nextValue;
        }
        return { sequenceKey: where.sequenceKey, nextValue: sequences[where.sequenceKey] };
      },
    },
    platformRegion: {
      findUnique: async ({ where }) => regions.find((r) => r.id === where.id || r.regionCode === where.regionCode) || null,
      findMany: async ({ where = {} } = {}) =>
        regions
          .filter((r) => (where.id ? r.id === where.id : true) && (where.isActive !== undefined ? r.isActive === where.isActive : true))
          .map((r) => ({ ...r, districts: districts.filter((d) => d.regionId === r.id) })),
      create: async ({ data }) => {
        const reg = { id: `reg-${regions.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        regions.push(reg);
        return reg;
      },
      update: async ({ where, data }) => {
        const reg = regions.find((r) => r.id === where.id);
        Object.assign(reg, data);
        return reg;
      },
    },
    platformDistrict: {
      findUnique: async ({ where }) => districts.find((d) => d.id === where.id || d.districtCode === where.districtCode) || null,
      findMany: async ({ where = {} } = {}) =>
        districts
          .filter((d) => (where.regionId ? d.regionId === where.regionId : true) && (where.id ? d.id === where.id : true))
          .map((d) => ({ ...d, region: regions.find((r) => r.id === d.regionId) || null })),
      create: async ({ data }) => {
        const dist = { id: `dist-${districts.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        districts.push(dist);
        return { ...dist, region: regions.find((r) => r.id === dist.regionId) || null };
      },
      update: async ({ where, data }) => {
        const dist = districts.find((d) => d.id === where.id);
        Object.assign(dist, data);
        return { ...dist, region: regions.find((r) => r.id === dist.regionId) || null };
      },
    },
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return users.get(where.id) || null;
        if (where.email) return Array.from(users.values()).find((u) => u.email === where.email) || null;
        return null;
      },
      create: async ({ data }) => {
        const u = {
          id: data.id || `user-${users.size + 1}`,
          passwordSetAt: null,
          ...data,
        };
        users.set(u.id, u);
        return u;
      },
      update: async ({ where, data }) => {
        const u = users.get(where.id);
        Object.assign(u, data);
        return u;
      },
    },
    employee: {
      findUnique: async ({ where }) => {
        const emp = employees.find(
          (e) =>
            (where.id && e.id === where.id) ||
            (where.employeeId && e.employeeId === where.employeeId) ||
            (where.userId && e.userId === where.userId) ||
            (where.privateEmail && e.privateEmail === where.privateEmail)
        );
        if (!emp) return null;
        return {
          ...emp,
          user: users.get(emp.userId) || null,
          assignments: assignments
            .filter((a) => a.employeeId === emp.id)
            .map((a) => ({
              ...a,
              region: regions.find((r) => r.id === a.regionId) || null,
              district: districts.find((d) => d.id === a.districtId) || null,
            })),
        };
      },
      findMany: async () =>
        employees.map((emp) => ({
          ...emp,
          assignments: assignments.filter((a) => a.employeeId === emp.id && a.isActive),
        })),
      count: async () => employees.length,
      create: async ({ data }) => {
        const emp = { id: `emp-${employees.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        employees.push(emp);
        return emp;
      },
      update: async ({ where, data }) => {
        const emp = employees.find((e) => e.id === where.id);
        Object.assign(emp, data, { updatedAt: new Date() });
        return emp;
      },
    },
    employeeAssignment: {
      create: async ({ data }) => {
        const a = { id: `assign-${assignments.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        assignments.push(a);
        return {
          ...a,
          region: regions.find((r) => r.id === a.regionId) || null,
          district: districts.find((d) => d.id === a.districtId) || null,
        };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const a of assignments) {
          if (a.employeeId === where.employeeId && (where.isActive === undefined || a.isActive === where.isActive)) {
            Object.assign(a, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    hiringRequest: {
      findUnique: async ({ where }) => hiringRequests.find((h) => h.id === where.id) || null,
      findMany: async () => hiringRequests,
      count: async () => hiringRequests.length,
      create: async ({ data }) => {
        const h = { id: `hr-${hiringRequests.length + 1}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        hiringRequests.push(h);
        return h;
      },
      update: async ({ where, data }) => {
        const h = hiringRequests.find((x) => x.id === where.id);
        Object.assign(h, data);
        return h;
      },
    },
    authSession: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of sessions) {
          if (s.userId === where.userId && s.revokedAt == null) {
            Object.assign(s, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const log = { id: `audit-${auditLogs.length + 1}`, ...data, createdAt: new Date() };
        auditLogs.unshift(log);
        return log;
      },
      findMany: async () => auditLogs,
      count: async () => auditLogs.length,
    },
    $transaction: async (fn) => fn(prisma),
  };

  return { prisma, sequences, regions, districts, users, employees, assignments, hiringRequests, auditLogs, sessions, otps };
}

test('Root Core Admin bootstrap assigns "01" strictly to admin@wynkie.in and blocks hijack', async () => {
  const ctx = makeWorkforcePrisma();
  const repo = new AdminWorkforceRepository(ctx.prisma);

  await assert.rejects(
    () => repo.bootstrapRootCoreAdmin({ authUserId: 'evil-uuid', email: 'other@wynkie.in' }),
    (err) => err.statusCode === 403
  );

  const boot = await repo.bootstrapRootCoreAdmin({
    authUserId: 'root-auth-uuid',
    email: 'admin@wynkie.in',
  });
  assert.equal(boot.alreadyBootstrapped, false);
  assert.equal(boot.employee.employeeId, '01');
  assert.equal(boot.employee.idRange, 'CORE');
  assert.equal(boot.employee.primaryRole, 'CORE_ADMIN');
  assert.equal(ctx.sequences.CORE_ADMIN, 2);

  // Repeated bootstrap with different UUID is blocked
  await assert.rejects(
    () => repo.bootstrapRootCoreAdmin({ authUserId: 'different-uuid', email: 'admin@wynkie.in' }),
    (err) => err.statusCode === 409
  );
});

test('Atomic Employee ID sequence preserves leading zeroes, prevents duplicates, and never reuses terminated IDs', async () => {
  const ctx = makeWorkforcePrisma();
  const repo = new AdminWorkforceRepository(ctx.prisma);
  const coreBoot = await repo.bootstrapRootCoreAdmin({ authUserId: 'root-1', email: 'admin@wynkie.in' });
  const coreActor = await repo.getEmployeeWorkspaceContext('root-1');

  const reg = await repo.createRegion({ actorUserId: 'root-1', regionCode: 'NORTH', name: 'North Region' });
  const dist = await repo.createDistrict({
    actorUserId: 'root-1',
    districtCode: 'IN-UP-GBN',
    name: 'Noida',
    state: 'Uttar Pradesh',
    regionId: reg.id,
  });

  // Concurrent hiring of 2 workforce employees + 1 additional CORE_ADMIN
  const [emp1, emp2, core2] = await Promise.all([
    repo.createEmployeeDirect({
      actorContext: coreActor,
      fullName: 'Regional One',
      privateEmail: 'reg1@wynkie.in',
      targetRole: 'REGIONAL_ADMIN',
      scopeLevel: 'REGION',
      regionId: reg.id,
    }),
    repo.createEmployeeDirect({
      actorContext: coreActor,
      fullName: 'District One',
      privateEmail: 'dist1@wynkie.in',
      targetRole: 'DISTRICT_ADMIN',
      scopeLevel: 'DISTRICT',
      regionId: reg.id,
      districtId: dist.id,
    }),
    repo.createEmployeeDirect({
      actorContext: coreActor,
      fullName: 'Core Two',
      privateEmail: 'core2@wynkie.in',
      targetRole: 'CORE_ADMIN',
      scopeLevel: 'GLOBAL',
    }),
  ]);

  assert.equal(coreBoot.employee.employeeId, '01');
  assert.equal(core2.generatedEmployeeId, '02');
  assert.equal(emp1.generatedEmployeeId, '00001');
  assert.equal(emp2.generatedEmployeeId, '00002');

  // Terminate 00002 and hire next -> must get 00003, never reuse 00002
  await repo.updateEmployeeStatus({
    actorContext: coreActor,
    targetId: emp2.id,
    status: 'TERMINATED',
    reason: 'Offboarded',
  });
  const emp3 = await repo.createEmployeeDirect({
    actorContext: coreActor,
    fullName: 'Agent Three',
    privateEmail: 'agent3@wynkie.in',
    targetRole: 'CUSTOMER_CARE_AGENT',
    scopeLevel: 'DISTRICT',
    regionId: reg.id,
    districtId: dist.id,
  });
  assert.equal(emp3.generatedEmployeeId, '00003');
});

test('Hiring authority matrix & geographic scope enforcement across Regional, District, and Customer Care', async () => {
  const ctx = makeWorkforcePrisma();
  const repo = new AdminWorkforceRepository(ctx.prisma);
  const service = new AdminWorkforceService(repo);

  await repo.bootstrapRootCoreAdmin({ authUserId: 'root-1', email: 'admin@wynkie.in' });
  const coreActor = await repo.getEmployeeWorkspaceContext('root-1');

  const regA = await repo.createRegion({ actorUserId: 'root-1', regionCode: 'REG_A', name: 'Region A' });
  const regB = await repo.createRegion({ actorUserId: 'root-1', regionCode: 'REG_B', name: 'Region B' });
  const distA = await repo.createDistrict({ actorUserId: 'root-1', districtCode: 'DIST_A', name: 'Dist A', state: 'UP', regionId: regA.id });
  const distB = await repo.createDistrict({ actorUserId: 'root-1', districtCode: 'DIST_B', name: 'Dist B', state: 'MH', regionId: regB.id });

  const regAdmin = await repo.createEmployeeDirect({
    actorContext: coreActor,
    fullName: 'Reg Admin A',
    privateEmail: 'rega@wynkie.in',
    targetRole: 'REGIONAL_ADMIN',
    regionId: regA.id,
  });
  await repo.updateEmployeeStatus({ actorContext: coreActor, targetId: regAdmin.id, status: 'ACTIVE' });
  const regAuth = { userId: regAdmin.userId };

  // Regional Admin cannot hire CORE_ADMIN or assign into Region B
  await assert.rejects(
    () =>
      service.createEmployeeDirect(regAuth, {
        fullName: 'Fake Core',
        privateEmail: 'fakecore@wynkie.in',
        targetRole: 'CORE_ADMIN',
      }),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () =>
      service.createEmployeeDirect(regAuth, {
        fullName: 'Cross Region',
        privateEmail: 'cross@wynkie.in',
        targetRole: 'DISTRICT_ADMIN',
        regionId: regB.id,
        districtId: distB.id,
      }),
    (err) => err.statusCode === 403
  );

  // Regional Admin hires District Admin in Region A
  const distAdmin = await service.createEmployeeDirect(regAuth, {
    fullName: 'Dist Admin A',
    privateEmail: 'dista@wynkie.in',
    targetRole: 'DISTRICT_ADMIN',
    regionId: regA.id,
    districtId: distA.id,
  });
  await repo.updateEmployeeStatus({ actorContext: coreActor, targetId: distAdmin.id, status: 'ACTIVE' });
  const distAuth = { userId: distAdmin.userId };

  // District Admin cannot directly hire CUSTOMER_CARE_AGENT
  await assert.rejects(
    () =>
      service.createEmployeeDirect(distAuth, {
        fullName: 'Direct Agent',
        privateEmail: 'dagent@wynkie.in',
        targetRole: 'CUSTOMER_CARE_AGENT',
        districtId: distA.id,
      }),
    (err) => err.statusCode === 403
  );

  // District Admin can onboard DELIVERY_PARTNER in Dist A
  const rider = await service.createEmployeeDirect(distAuth, {
    fullName: 'Rider A',
    privateEmail: 'ridera@wynkie.in',
    targetRole: 'DELIVERY_PARTNER',
    districtId: distA.id,
  });
  assert.equal(rider.primaryRole, 'DELIVERY_PARTNER');

  // District Admin creates Hiring Request for CUSTOMER_CARE_AGENT -> Regional Admin approves -> UID generated
  const hr = await service.createHiringRequest(distAuth, {
    candidateName: 'Support Agent A',
    candidateEmail: 'agent.a@wynkie.in',
    targetRole: 'CUSTOMER_CARE_AGENT',
    districtId: distA.id,
    justification: 'Peak ticket coverage',
  });
  assert.equal(hr.status, 'PENDING_APPROVAL');
  assert.equal(hr.requiredApproverRole, 'REGIONAL_ADMIN');

  const approved = await service.approveHiringRequest(regAuth, hr.id, { notes: 'Approved for Dist A' });
  assert.equal(approved.request.status, 'APPROVED');
  assert.match(approved.employee.generatedEmployeeId, /^\d{5}$/);
});

test('Employee ID OTP login enforces anti-enumeration, email privacy, and activates INVITED employees', async () => {
  const ctx = makeWorkforcePrisma();
  const repo = new AdminWorkforceRepository(ctx.prisma);
  await repo.bootstrapRootCoreAdmin({ authUserId: 'root-1', email: 'admin@wynkie.in' });
  const coreActor = await repo.getEmployeeWorkspaceContext('root-1');
  const reg = await repo.createRegion({ actorUserId: 'root-1', regionCode: 'R1', name: 'R1' });
  const sup = await repo.createEmployeeDirect({
    actorContext: coreActor,
    fullName: 'Care Sup',
    privateEmail: 'caresup@wynkie.in',
    targetRole: 'CUSTOMER_CARE_SUPERVISOR',
    regionId: reg.id,
    districtId: (await repo.createDistrict({ actorUserId: 'root-1', districtCode: 'D1', name: 'D1', state: 'DL', regionId: reg.id })).id,
  });

  const crypto = require('crypto');
  const expectedChallengeKey = 'e_' + crypto.createHash('sha256').update('caresup@wynkie.in').digest('hex').slice(0, 18);
  const sentIdentifiers = [];
  const fakeUserRepo = {
    verifyOtp: async ({ phoneNumber, plaintextOtp }) => ({
      verified: phoneNumber === expectedChallengeKey && plaintextOtp === '123456',
    }),
    findUserWithRolesAndPermissions: async (userId) => ({
      user: ctx.users.get(userId),
      platformRoles: ['CUSTOMER_CARE_SUPERVISOR'],
      permissions: [],
      vendorScopes: [],
      isActive: true,
      isSuspended: false,
    }),
  };
  const fakeSessionService = {
    findOrCreateByProviderSession: async ({ userId }) => ({ id: `sess-${userId}`, expiresAt: new Date(Date.now() + 3600_000) }),
  };

  const authService = new AuthService({
    prisma: ctx.prisma,
    userRepository: fakeUserRepo,
    sessionService: fakeSessionService,
  });
  authService.sendOtp = async ({ identifier }) => {
    sentIdentifiers.push(identifier);
    return { success: true };
  };

  // Unknown ID returns identical generic response and sends nothing
  const resUnknown = await authService.sendEmployeeLoginOtp({ employeeId: '99999' });
  const resKnown = await authService.sendEmployeeLoginOtp({ employeeId: sup.generatedEmployeeId });
  assert.equal(resUnknown.message, resKnown.message);
  assert.equal(JSON.stringify(resKnown).includes('caresup@wynkie.in'), false);
  assert.deepEqual(sentIdentifiers, ['caresup@wynkie.in']);

  // Verify OTP activates INVITED -> ACTIVE and resolves /support/supervisor
  const loginRes = await authService.verifyEmployeeLoginOtp({
    employeeId: sup.generatedEmployeeId,
    otp: '123456',
  });
  assert.equal(loginRes.success, true);
  assert.equal(loginRes.workspace.workspaceRoute, '/support/supervisor');
  assert.equal(ctx.employees.find((e) => e.id === sup.id).status, 'ACTIVE');
});

test('Global Google signup mandatory password setup preserves canonical User UUID and skips password users', async () => {
  const ctx = makeWorkforcePrisma();
  const googleUser = await ctx.prisma.user.create({
    data: {
      id: 'google-auth-uuid-1',
      email: 'shopper@wynkie.in',
      displayName: 'Google Shopper',
      isActive: true,
      isSuspended: false,
    },
  });

  const authService = new AuthService({
    prisma: ctx.prisma,
    userRepository: {
      findUserById: async (id) => ctx.users.get(id) || null,
    },
  });

  // Google-only without password -> requiresPasswordSetup = true
  const profileBefore = authService.formatUserProfileFromContext(
    {
      user: googleUser,
      authIdentities: [{ provider: 'google' }],
      platformRoles: [],
      permissions: [],
      vendorScopes: [],
      isActive: true,
      isSuspended: false,
    },
    'sess-1'
  );
  assert.equal(profileBefore.requiresPasswordSetup, true);

  // Set password once
  const setupRes = await authService.setupInitialPassword({
    userId: googleUser.id,
    newPassword: 'StrongPassword#2026',
    confirmPassword: 'StrongPassword#2026',
  });
  assert.equal(setupRes.requiresPasswordSetup, false);
  assert.ok(ctx.users.get(googleUser.id).passwordSetAt);

  // Subsequent profile check has requiresPasswordSetup = false
  const profileAfter = authService.formatUserProfileFromContext(
    {
      user: ctx.users.get(googleUser.id),
      authIdentities: [{ provider: 'google' }],
      platformRoles: [],
      permissions: [],
      vendorScopes: [],
      isActive: true,
      isSuspended: false,
    },
    'sess-1'
  );
  assert.equal(profileAfter.requiresPasswordSetup, false);

  // Duplicate setup is blocked
  await assert.rejects(
    () =>
      authService.setupInitialPassword({
        userId: googleUser.id,
        newPassword: 'AnotherPassword#2026',
        confirmPassword: 'AnotherPassword#2026',
      }),
    (err) => err.statusCode === 409
  );
});

test('Phase 1 Production Fix: signFirstPartyToken issues ES256 JWTs verifiable in NODE_ENV=production', async () => {
  const { signFirstPartyToken, verifyToken } = require('../src/infrastructure/auth/supabaseAuth');
  const origEnv = process.env.NODE_ENV;
  const origJwtSecret = process.env.SUPABASE_JWT_SECRET;
  const origSupaUrl = process.env.SUPABASE_URL;

  process.env.NODE_ENV = 'production';
  process.env.SUPABASE_JWT_SECRET = 'prod-test-es256-secret-seed-2026';
  process.env.SUPABASE_URL = 'https://urzdpqitwtliccgjrufh.supabase.co';

  try {
    const token = signFirstPartyToken({
      sub: 'emp-user-01',
      email: 'admin@wynkie.in',
      sessionId: 'sess-es256-01',
      aal: 'aal2',
    });

    const verified = await verifyToken(token);
    assert.equal(verified.userId, 'emp-user-01');
    assert.equal(verified.sessionId, 'sess-es256-01');
    assert.equal(verified.aal, 'aal2');
    assert.equal(verified.email, 'admin@wynkie.in');
  } finally {
    process.env.NODE_ENV = origEnv;
    if (origJwtSecret !== undefined) process.env.SUPABASE_JWT_SECRET = origJwtSecret;
    else delete process.env.SUPABASE_JWT_SECRET;
    if (origSupaUrl !== undefined) process.env.SUPABASE_URL = origSupaUrl;
    else delete process.env.SUPABASE_URL;
  }
});

test('Phase 1 TOTP MFA: secret encryption, RFC 6238 code verification & step replay defense', () => {
  const {
    generateTotpSecret,
    computeHotp,
    verifyTotpCode,
    encryptTotpSecret,
    decryptTotpSecret,
  } = require('../src/modules/admin-workforce/totp.helper');

  const secret = generateTotpSecret();
  assert.ok(secret.length >= 24);

  const encrypted = encryptTotpSecret(secret, 'emp-uuid-01');
  assert.equal(decryptTotpSecret(encrypted, 'emp-uuid-01'), secret);
  // AAD binding rejects decryption for another employee ID
  assert.equal(decryptTotpSecret(encrypted, 'emp-uuid-02'), null);

  // Compute current step code directly from base32
  const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of secret) {
    value = (value << 5) | BASE32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const nowMs = 1_760_000_000_000;
  const step = Math.floor(nowMs / 1000 / 30);
  const code = computeHotp(Buffer.from(bytes), step);

  const validCheck = verifyTotpCode(secret, code, { nowMs });
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.step, step);

  // Replaying same step fails
  const replayCheck = verifyTotpCode(secret, code, { nowMs, lastUsedStep: validCheck.step });
  assert.equal(replayCheck.valid, false);
});
