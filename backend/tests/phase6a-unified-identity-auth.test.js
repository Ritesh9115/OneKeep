const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const AuthService = require('../src/modules/auth/auth.service');
const UserRepository = require('../src/repositories/UserRepository');
const AccountReconciliationService = require('../src/services/AccountReconciliationService');

test('Phase 6A: Unified Identity Provisioning, Role Separation, and Password Recovery Security', async () => {
  const users = [];
  const profiles = [];
  const memberships = [];
  const otpChallenges = [];
  const auditEvents = [];
  const sentEmails = [];
  const revokedUsers = [];
  const updatedPasswords = [];

  const shopUserId = crypto.randomUUID();
  const vendorUserId = crypto.randomUUID();

  users.push({
    id: shopUserId,
    email: 'shopper@wynkie.in',
    emailVerifiedAt: new Date(),
    phoneNumber: null,
    displayName: 'Shopper One',
    isActive: true,
    isSuspended: false,
  });
  profiles.push({ id: 'prof-1', userId: shopUserId, preferredLanguage: 'en' });

  users.push({
    id: vendorUserId,
    email: 'merchant@wynkie.in',
    emailVerifiedAt: new Date(),
    phoneNumber: null,
    displayName: 'Merchant One',
    isActive: true,
    isSuspended: false,
  });
  profiles.push({ id: 'prof-2', userId: vendorUserId, preferredLanguage: 'en' });
  memberships.push({
    id: 'mem-1',
    userId: vendorUserId,
    vendorId: 'vnd-pending-1',
    status: 'ACTIVE',
    vendorStatus: 'DRAFT',
    isVerified: false,
    verificationStatus: 'PENDING',
  });

  const mockUserRepo = {
    findUserByEmail: async (email) => users.find((u) => u.email === email) || null,
    bootstrapUserFromAuth: async ({ authId, email, displayName, isEmailVerified }) => {
      let u = users.find((x) => x.id === authId || (email && x.email === email));
      if (!u) {
        u = {
          id: authId,
          email,
          emailVerifiedAt: isEmailVerified ? new Date() : null,
          displayName,
          isActive: true,
          isSuspended: false,
        };
        users.push(u);
        profiles.push({ id: `prof-${profiles.length + 1}`, userId: u.id, preferredLanguage: 'en' });
      }
      return u;
    },
    findUserWithRolesAndPermissions: async (userId) => {
      const u = users.find((x) => x.id === userId);
      if (!u) return null;
      const userMems = memberships.filter((m) => m.userId === userId);
      return {
        user: { ...u, userProfile: profiles.find((p) => p.userId === userId) || null },
        platformRoles: ['CUSTOMER'],
        permissions: ['ORDER_READ'],
        vendorScopes: userMems.map((m) => ({
          vendorId: m.vendorId,
          vendorStatus: m.vendorStatus,
          isVerified: m.isVerified,
          verificationStatus: m.verificationStatus,
        })),
        isActive: u.isActive,
        isSuspended: u.isSuspended,
      };
    },
    createOtpChallenge: async ({ phoneNumber, plaintextOtp, purpose, ttlMinutes }) => {
      const hash = crypto.createHash('sha256').update(plaintextOtp).digest('hex');
      const rec = {
        id: `otp-${otpChallenges.length + 1}`,
        phoneNumber,
        hash,
        purpose,
        expiresAt: new Date(Date.now() + ttlMinutes * 60000),
        used: false,
      };
      otpChallenges.push(rec);
      return rec;
    },
    verifyOtp: async ({ phoneNumber, plaintextOtp, purpose }) => {
      const hash = crypto.createHash('sha256').update(plaintextOtp).digest('hex');
      const idx = otpChallenges.findIndex(
        (c) => c.phoneNumber === phoneNumber && c.purpose === purpose && !c.used
      );
      if (idx === -1) return { verified: false, reason: 'NOT_FOUND' };
      const c = otpChallenges[idx];
      if (c.expiresAt.getTime() < Date.now()) return { verified: false, reason: 'EXPIRED' };
      if (c.hash !== hash) return { verified: false, reason: 'MISMATCH' };
      c.used = true;
      return { verified: true };
    },
  };

  const mockSessionService = {
    createSession: async ({ userId }) => ({ sessionId: `sess-${userId.slice(0, 6)}`, expiresAt: new Date(Date.now() + 86400000) }),
    revokeAllUserSessions: async (userId, reason) => {
      revokedUsers.push({ userId, reason });
    },
  };

  const mockEmailService = {
    sendAuthenticationEmail: async (payload) => sentEmails.push({ ...payload }),
    sendAccountSecurityNotification: async (payload) => sentEmails.push({ ...payload }),
  };

  const mockSupabaseAdmin = {
    auth: {
      admin: {
        updateUserById: async (id, attrs) => {
          updatedPasswords.push({ id, hasPassword: Boolean(attrs.password) });
          return { data: { user: { id } }, error: null };
        },
      },
    },
  };

  const mockPrisma = {
    authAuditEvent: {
      create: async ({ data }) => {
        auditEvents.push(data);
        return data;
      },
    },
    transactionalOutboxEvent: {
      findUnique: async () => null,
      create: async () => ({}),
    },
  };

  const authService = new AuthService({
    userRepository: mockUserRepo,
    sessionService: mockSessionService,
    emailService: mockEmailService,
    supabaseAdmin: mockSupabaseAdmin,
    prisma: mockPrisma,
  });

  // 1. Shop-only login/session bootstrap does NOT create Vendor or Delivery roles
  const shopSession = await authService.bootstrapSession({
    tokenPayload: {
      userId: shopUserId,
      email: 'shopper@wynkie.in',
      rawPayload: { email_confirmed_at: new Date().toISOString() },
    },
  });
  assert.equal(shopSession.user.isVerifiedVendor, false);
  assert.equal(shopSession.vendorScopes.length, 0);
  assert.equal(memberships.some((m) => m.userId === shopUserId), false);
  assert.equal(shopSession.roles.includes('DELIVERY_PARTNER'), false);

  // Shop-only user cannot SSO into verified Vendor Dashboard without allowOnboarding
  await assert.rejects(
    () => authService.issuePortalSsoHandoff({ userId: shopUserId, targetPortal: 'VENDOR', allowOnboarding: false }),
    (e) => e.statusCode === 403
  );

  // 2. Open redirect protection on password reset request
  await assert.rejects(
    () => authService.requestPasswordReset({ email: 'merchant@wynkie.in', portal: 'VENDOR', redirectTo: 'https://evil.example/reset-password' }),
    (e) => e.statusCode === 400
  );

  // 3. Indistinguishable generic response for existing vs unknown email
  const knownReset = await authService.requestPasswordReset({ email: 'merchant@wynkie.in', portal: 'VENDOR' });
  const unknownReset = await authService.requestPasswordReset({ email: 'nobody@wynkie.in', portal: 'VENDOR' });
  assert.equal(knownReset.success, true);
  assert.equal(unknownReset.success, true);
  assert.equal(knownReset.message, unknownReset.message);

  // Recovery email contains allowlisted vendor reset link + token
  const recoveryMail = sentEmails.find((e) => e.actionType === 'recovery');
  assert.ok(recoveryMail);
  assert.ok(recoveryMail.redirectTo.startsWith('https://vendor.wynkie.in/reset-password?token='));
  const parsedUrl = new URL(recoveryMail.redirectTo);
  const linkToken = parsedUrl.searchParams.get('token');
  assert.ok(linkToken);

  // 4. Weak password rejected
  await assert.rejects(
    () => authService.confirmPasswordReset({ email: 'merchant@wynkie.in', token: linkToken, newPassword: 'weak', portal: 'VENDOR' }),
    (e) => e.statusCode === 400
  );

  // 5. Invalid token rejected
  await assert.rejects(
    () => authService.confirmPasswordReset({ email: 'merchant@wynkie.in', token: 'wrong-token', newPassword: 'StrongPassword@2026', portal: 'VENDOR' }),
    (e) => e.statusCode === 400
  );

  // 6. Expired token rejected
  const linkChallenge = otpChallenges.find((c) => c.purpose === 'PASSWORD_RESET_LINK');
  const origExp = linkChallenge.expiresAt;
  linkChallenge.expiresAt = new Date(Date.now() - 1000);
  await assert.rejects(
    () => authService.confirmPasswordReset({ email: 'merchant@wynkie.in', token: linkToken, newPassword: 'StrongPassword@2026', portal: 'VENDOR' }),
    (e) => e.statusCode === 400
  );
  linkChallenge.expiresAt = origExp;

  // 7. Valid link token updates password, revokes sessions, preserves PENDING vendor status, and blocks replay
  const resetDone = await authService.confirmPasswordReset({
    email: 'merchant@wynkie.in',
    token: linkToken,
    newPassword: 'StrongPassword@2026',
    portal: 'VENDOR',
  });
  assert.equal(resetDone.success, true);
  assert.equal(updatedPasswords.length, 1);
  assert.equal(revokedUsers.some((r) => r.userId === vendorUserId && r.reason === 'PASSWORD_RESET'), true);
  // Pending vendor MUST remain DRAFT/PENDING after password reset
  assert.equal(memberships[0].vendorStatus, 'DRAFT');
  assert.equal(memberships[0].verificationStatus, 'PENDING');

  // Replayed link token rejected
  await assert.rejects(
    () => authService.confirmPasswordReset({ email: 'merchant@wynkie.in', token: linkToken, newPassword: 'AnotherStrong@2026', portal: 'VENDOR' }),
    (e) => e.statusCode === 400
  );

  // Audit events recorded safely with NO plaintext tokens or passwords
  assert.equal(auditEvents.some((a) => a.eventType === 'PASSWORD_RESET_REQUESTED' && a.portal === 'VENDOR'), true);
  assert.equal(auditEvents.some((a) => a.eventType === 'PASSWORD_RESET_COMPLETED' && a.portal === 'VENDOR'), true);
  assert.equal(JSON.stringify(auditEvents).includes(linkToken), false);
  assert.equal(JSON.stringify(auditEvents).includes('StrongPassword@2026'), false);
});

test('Phase 6A: Account Inventory Dry-Run Classification, Vendor->Shop Provisioning, and Transactional Duplicate Merge', async () => {
  const uShopOnly = { id: 'u-shop-1', email: 'shoponly@wynkie.in', emailVerifiedAt: new Date(), userProfile: { userId: 'u-shop-1' }, vendorMemberships: [], userRoles: [], authIdentities: [], isActive: true };
  const uVendorOnly = { id: 'u-vend-1', email: 'vendoronly@wynkie.in', emailVerifiedAt: new Date(), userProfile: null, vendorMemberships: [{ id: 'vm-1', vendorId: 'v-1' }], userRoles: [], authIdentities: [], isActive: true };
  const uDupVendor = { id: 'u-dup-v', email: 'dual@wynkie.in', emailVerifiedAt: new Date(), userProfile: null, vendorMemberships: [{ id: 'vm-2', vendorId: 'v-2' }], userRoles: [], authIdentities: [{ provider: 'email', providerSubject: 'u-dup-v' }], isActive: true };
  const uDupShop = { id: 'u-dup-s', email: 'dual@wynkie.in', emailVerifiedAt: new Date(), userProfile: { userId: 'u-dup-s' }, vendorMemberships: [], userRoles: [], authIdentities: [{ provider: 'google', providerSubject: 'g-sub-1' }], isActive: true };
  const uUnver1 = { id: 'u-unv-1', email: 'unverified@wynkie.in', emailVerifiedAt: new Date(), userProfile: { userId: 'u-unv-1' }, vendorMemberships: [], userRoles: [], authIdentities: [], isActive: true };
  const uUnver2 = { id: 'u-unv-2', email: 'unverified@wynkie.in', emailVerifiedAt: null, userProfile: null, vendorMemberships: [{ id: 'vm-3', vendorId: 'v-3' }], userRoles: [], authIdentities: [], isActive: true };
  const uAdmin = { id: 'u-adm-1', email: 'admin@wynkie.in', emailVerifiedAt: new Date(), userProfile: null, vendorMemberships: [], userRoles: [{ role: { code: 'CORE_ADMIN' } }], authIdentities: [], isActive: true };

  const allUsers = [uShopOnly, uVendorOnly, uDupVendor, uDupShop, uUnver1, uUnver2, uAdmin];
  const orders = [{ id: 'ord-1', userId: 'u-dup-s' }];
  const reviews = [{ id: 'rev-1', reviewerUserId: 'u-dup-s' }];
  const authIdentities = [
    { id: 'ai-1', userId: 'u-dup-v', provider: 'email', providerSubject: 'u-dup-v' },
    { id: 'ai-2', userId: 'u-dup-s', provider: 'google', providerSubject: 'g-sub-1' },
  ];
  const gcMembers = [
    { id: 'gcm-1', groupCartId: 'gc-1', userId: 'u-dup-v', status: 'ACTIVE' },
    { id: 'gcm-2', groupCartId: 'gc-1', userId: 'u-dup-s', status: 'ACTIVE' },
  ];
  const mergeAudits = [];

  const mockPrisma = {
    user: {
      findMany: async () => allUsers,
      findUnique: async ({ where }) => allUsers.find((u) => u.id === where.id) || null,
      update: async ({ where, data }) => {
        const u = allUsers.find((x) => x.id === where.id);
        Object.assign(u, data);
        return u;
      },
    },
    authIdentity: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const ai of authIdentities) {
          if (ai.userId === where.userId) {
            ai.userId = data.userId;
            count += 1;
          }
        }
        return { count };
      },
    },
    userProfile: {
      create: async ({ data }) => {
        const u = allUsers.find((x) => x.id === data.userId);
        u.userProfile = { id: 'prof-new', ...data };
        return u.userProfile;
      },
      updateMany: async ({ where, data }) => {
        if (where.userId === 'u-dup-s') {
          uDupVendor.userProfile = { userId: data.userId };
          uDupShop.userProfile = null;
          return { count: 1 };
        }
        return { count: 0 };
      },
    },
    customerOrder: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const o of orders) {
          if (o.userId === where.userId) {
            o.userId = data.userId;
            count += 1;
          }
        }
        return { count };
      },
    },
    verifiedReview: {
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of reviews) {
          if (r.reviewerUserId === where.reviewerUserId) {
            r.reviewerUserId = data.reviewerUserId;
            count += 1;
          }
        }
        return { count };
      },
    },
    groupCartMember: {
      findMany: async ({ where }) => gcMembers.filter((m) => m.userId === where.userId),
      findFirst: async ({ where }) => gcMembers.find((m) => m.groupCartId === where.groupCartId && m.userId === where.userId) || null,
      update: async ({ where, data }) => {
        const m = gcMembers.find((x) => x.id === where.id);
        Object.assign(m, data);
        return m;
      },
    },
    accountMergeAudit: {
      create: async ({ data }) => {
        mergeAudits.push(data);
        return data;
      },
    },
    $transaction: async (fn) => fn(mockPrisma),
  };

  const recon = new AccountReconciliationService({ prisma: mockPrisma });

  // 1. Dry-run classification
  const report = await recon.generateDryRunReport();
  assert.equal(report.counts.SHOP_ONLY, 1);
  assert.equal(report.counts.VENDOR_ONLY, 1);
  assert.equal(report.counts.SHOP_VENDOR_DUPLICATE, 1);
  assert.equal(report.counts.UNVERIFIED_CONFLICTING_EMAIL, 1);
  assert.equal(report.counts.ADMIN_OR_DELIVERY_ONLY, 1);

  // 2. Provision Shop profile for Vendor-only user without creating second Auth user
  const prov = await recon.provisionShopProfileForVendorOnly({ userId: 'u-vend-1' });
  assert.equal(prov.provisioned, true);
  assert.equal(uVendorOnly.userProfile.userId, 'u-vend-1');

  // 3. Unverified matching emails MUST NOT auto-merge
  await assert.rejects(
    () => recon.reconcileDuplicateShopVendorUsers({ canonicalUserId: 'u-unv-1', duplicateUserId: 'u-unv-2' }),
    (e) => e.statusCode === 409
  );

  // 4. Verified Shop + Vendor duplicate merges safely, preserving AuthIdentity, historical FKs & collision handling
  const merged = await recon.reconcileDuplicateShopVendorUsers({
    canonicalUserId: 'u-dup-v',
    duplicateUserId: 'u-dup-s',
    executedByUserId: 'u-adm-1',
  });
  assert.equal(merged.reassignedCounts['customerOrder.userId'], 1);
  assert.equal(merged.reassignedCounts['verifiedReview.reviewerUserId'], 1);
  assert.equal(merged.reassignedCounts['authIdentity.userId'], 1);
  assert.equal(orders[0].userId, 'u-dup-v');
  assert.equal(reviews[0].reviewerUserId, 'u-dup-v');
  assert.equal(authIdentities[1].userId, 'u-dup-v');
  assert.equal(gcMembers[1].status, 'REMOVED'); // Collision safely resolved without P2002
  assert.equal(uDupShop.isActive, false);
  assert.equal(mergeAudits.length, 1);
  assert.equal(mergeAudits[0].classification, 'SHOP_VENDOR_DUPLICATE');
});

test('Phase 6A Remediation: Schema Relation Matrix Integrity, Collision Blocking, Atomic OTP Concurrency, and Supabase Session Revocation', async () => {
  // 1. Exhaustive programmatic validation of ALL 68 direct User relations & ALL matrix entries against schema.prisma
  const schemaText = fs.readFileSync(path.resolve(__dirname, '../prisma/schema.prisma'), 'utf8');
  const modelMap = new Map();
  const discoveredDirectUserRelations = [];
  for (const block of schemaText.split(/^model /m).slice(1)) {
    const name = block.split(/\s+/)[0];
    const camel = name.charAt(0).toLowerCase() + name.slice(1);
    const fields = new Set();
    for (const line of block.split('\n')) {
      const m = line.trim().match(/^([a-zA-Z0-9_]+)\s+/);
      if (m && !m[1].startsWith('@@')) fields.add(m[1]);
      if (line.includes('@relation') && /\bUser[?\s]/.test(line)) {
        const fm = line.match(/fields:\s*\[([^\]]+)\]/);
        if (fm) discoveredDirectUserRelations.push(`${camel}.${fm[1].trim()}`);
      }
    }
    modelMap.set(camel, fields);
  }

  const matrix = AccountReconciliationService.getRelationMatrix();
  const supportedPolicies = new Set([
    'KEEP_CANONICAL_OR_REASSIGN',
    'BLOCK_ON_COLLISION',
    'BLOCK_PRIVILEGED_ESCALATION',
    'SKIP_ON_COLLISION',
    'DEDUP_AND_PREVENT_SELF_FOLLOW',
    'DEDUP_AND_PREVENT_SELF_BLOCK',
  ]);
  const coveredSet = new Set();
  for (const entry of [...matrix.identityOwnership, ...matrix.customerAndContent, ...matrix.uniqueOrPrivileged]) {
    const fields = modelMap.get(entry.model);
    assert.ok(fields, `Model ${entry.model} missing in schema.prisma`);
    assert.equal(fields.has(entry.field), true, `Field ${entry.model}.${entry.field} missing in schema.prisma`);
    if (entry.policy) assert.equal(supportedPolicies.has(entry.policy), true, `Unsupported policy ${entry.policy}`);
    coveredSet.add(`${entry.model}.${entry.field}`);
  }
  for (const imm of matrix.immutableAuditActors) {
    const [m, f] = imm.split('.');
    const fields = modelMap.get(m);
    assert.ok(fields, `Immutable model ${m} missing in schema.prisma`);
    assert.equal(fields.has(f), true, `Immutable field ${imm} missing in schema.prisma`);
    coveredSet.add(imm);
  }
  const missingDirect = discoveredDirectUserRelations.filter((rel) => !coveredSet.has(rel));
  assert.deepEqual(missingDirect, [], `Direct User relations missing from USER_RELATION_MATRIX: ${missingDirect.join(', ')}`);
  assert.equal(discoveredDirectUserRelations.length, 68);

  // 2. VendorMembership collision & privileged role escalation MUST block automatic merge
  const uC = { id: 'uc-1', email: 'c@wynkie.in', emailVerifiedAt: new Date(), userProfile: { userId: 'uc-1' }, vendorMemberships: [{ vendorId: 'v-shared' }], userRoles: [], authIdentities: [], isActive: true };
  const uD = { id: 'ud-1', email: 'c@wynkie.in', emailVerifiedAt: new Date(), userProfile: null, vendorMemberships: [{ vendorId: 'v-shared' }], userRoles: [{ role: { code: 'CORE_ADMIN' } }], authIdentities: [], isActive: true };
  const collisionRecon = new AccountReconciliationService({
    prisma: {
      user: { findUnique: async ({ where }) => (where.id === 'uc-1' ? uC : uD) },
      $transaction: async (fn) => fn({ user: { findUnique: async ({ where }) => (where.id === 'uc-1' ? uC : uD) } }),
    },
  });
  const preflight = await collisionRecon.preflightDuplicateMerge({ canonicalUserId: 'uc-1', duplicateUserId: 'ud-1' });
  assert.equal(preflight.eligible, false);
  assert.equal(preflight.manualResolutionReasons.includes('VENDOR_MEMBERSHIP_COLLISION:v-shared'), true);
  assert.equal(preflight.manualResolutionReasons.includes('PRIVILEGED_ROLE_ESCALATION_BLOCKED:CORE_ADMIN'), true);
  await assert.rejects(
    () => collisionRecon.reconcileDuplicateShopVendorUsers({ canonicalUserId: 'uc-1', duplicateUserId: 'ud-1' }),
    (e) => e.statusCode === 409
  );

  // 3. Atomic OTP consumption under concurrent verifyOtp calls (UserRepository)
  const challengeRows = [];
  const atomicPrisma = {
    otpChallenge: {
      create: async ({ data }) => {
        const row = { id: `ch-${challengeRows.length + 1}`, consumedAt: null, ...data };
        challengeRows.push(row);
        return row;
      },
      findFirst: async ({ where }) =>
        challengeRows.find(
          (r) => r.phoneNumber === where.phoneNumber && r.purpose === where.purpose && r.consumedAt === null && r.expiresAt > where.expiresAt.gt
        ) || null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of challengeRows) {
          const matchId = !where.id || r.id === where.id;
          const matchHash = !where.otpCodeHash || r.otpCodeHash === where.otpCodeHash;
          const matchConsumed = where.consumedAt !== null || r.consumedAt === null;
          const matchAttempts = !where.attemptCount?.lt || r.attemptCount < where.attemptCount.lt;
          const matchExp = !where.expiresAt?.gt || r.expiresAt > where.expiresAt.gt;
          if (matchId && matchHash && matchConsumed && matchAttempts && matchExp) {
            if (data.consumedAt) r.consumedAt = data.consumedAt;
            if (data.attemptCount?.increment) r.attemptCount += data.attemptCount.increment;
            count += 1;
          }
        }
        return { count };
      },
    },
    $transaction: async (fn) => fn(atomicPrisma),
  };
  const realUserRepo = new UserRepository(atomicPrisma);
  await realUserRepo.createOtpChallenge({ phoneNumber: 'e_testatomic', plaintextOtp: '654321', purpose: 'PASSWORD_RESET', ttlMinutes: 15 });

  // Fire two concurrent verifyOtp calls with the exact same OTP -> only ONE may succeed
  const [resA, resB] = await Promise.all([
    realUserRepo.verifyOtp({ phoneNumber: 'e_testatomic', plaintextOtp: '654321', purpose: 'PASSWORD_RESET' }),
    realUserRepo.verifyOtp({ phoneNumber: 'e_testatomic', plaintextOtp: '654321', purpose: 'PASSWORD_RESET' }),
  ]);
  const passCount = [resA, resB].filter((r) => r.verified).length;
  assert.equal(passCount, 1);

  // Concurrent brute-force attempts cannot exceed maxAttempts (5)
  await realUserRepo.createOtpChallenge({ phoneNumber: 'e_bruteforce', plaintextOtp: '999999', purpose: 'PASSWORD_RESET', ttlMinutes: 15 });
  await Promise.all(
    Array.from({ length: 8 }, () =>
      realUserRepo.verifyOtp({ phoneNumber: 'e_bruteforce', plaintextOtp: '000000', purpose: 'PASSWORD_RESET' })
    )
  );
  const bfRow = challengeRows.find((r) => r.phoneNumber === 'e_bruteforce');
  assert.equal(bfRow.attemptCount <= 5, true);

  // 4. Verified Recovery JWT ownership binding, crash-safe claim/lease, & Supabase global sign-out
  const signOutCalls = [];
  const revokedLocalUsers = [];
  let failSignOut = false;
  let failUpdate = false;
  const ownerJwt = 'owner.jwt.token';
  const attackerJwt = 'attacker.jwt.token';
  const revUser = { id: 'u-rev-1', email: 'rev@wynkie.in', isActive: true, isSuspended: false };
  const challengeStore = [];

  const leasePrisma = {
    otpChallenge: {
      create: async ({ data }) => {
        const row = { id: `lch-${challengeStore.length + 1}`, claimedAt: null, consumedAt: null, ...data };
        challengeStore.push(row);
        return row;
      },
      findFirst: async ({ where }) =>
        challengeStore.find((r) => r.phoneNumber === where.phoneNumber && r.purpose === where.purpose && r.consumedAt === null && r.expiresAt > where.expiresAt.gt) || null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of challengeStore) {
          const matchId = !where.id || r.id === where.id;
          const matchHash = !where.otpCodeHash || r.otpCodeHash === where.otpCodeHash;
          const matchConsumed = where.consumedAt !== null || r.consumedAt === null;
          const matchAttempts = !where.attemptCount?.lt || r.attemptCount < where.attemptCount.lt;
          const matchExp = !where.expiresAt?.gt || r.expiresAt > where.expiresAt.gt;
          const matchLease = !where.OR || r.claimedAt === null || r.claimedAt < where.OR[1].claimedAt.lt;
          if (matchId && matchHash && matchConsumed && matchAttempts && matchExp && matchLease) {
            if (data.claimedAt !== undefined) r.claimedAt = data.claimedAt;
            if (data.consumedAt !== undefined) r.consumedAt = data.consumedAt;
            if (data.attemptCount?.increment) r.attemptCount += data.attemptCount.increment;
            count += 1;
          }
        }
        return { count };
      },
    },
  };
  const leaseUserRepo = new UserRepository(leasePrisma);
  leaseUserRepo.findUserByEmail = async () => revUser;

  const revAuth = new AuthService({
    userRepository: leaseUserRepo,
    sessionService: { revokeAllUserSessions: async (uid) => { revokedLocalUsers.push(uid); } },
    emailService: { sendAccountSecurityNotification: async () => {} },
    supabaseAnon: {
      auth: {
        getUser: async (tok) => {
          if (tok === ownerJwt) return { data: { user: { id: 'u-rev-1', email: 'rev@wynkie.in' } }, error: null };
          if (tok === attackerJwt) return { data: { user: { id: 'u-other-999', email: 'other@wynkie.in' } }, error: null };
          return { data: { user: null }, error: { message: 'Invalid JWT' } };
        },
      },
    },
    supabaseAdmin: {
      auth: {
        admin: {
          updateUserById: async () => {
            if (failUpdate) throw new Error('ETIMEDOUT');
            return { data: { user: revUser }, error: null };
          },
          signOut: async (token, scope) => {
            signOutCalls.push({ token, scope });
            if (failSignOut) return { error: { message: 'upstream error' } };
            return { data: null, error: null };
          },
        },
      },
    },
    prisma: leasePrisma,
  });

  await leaseUserRepo.createOtpChallenge({ phoneNumber: 'e_' + crypto.createHash('sha256').update('rev@wynkie.in').digest('hex').slice(0, 18), plaintextOtp: '123456', purpose: 'PASSWORD_RESET', ttlMinutes: 15 });

  // (a) Invalid JWT rejected (401) BEFORE claiming OTP
  await assert.rejects(
    () => revAuth.confirmPasswordReset({ email: 'rev@wynkie.in', otp: '123456', newPassword: 'StrongPassword@2026', recoveryAccessToken: 'bad.jwt' }),
    (e) => e.statusCode === 401
  );
  assert.equal(challengeStore[0].claimedAt, null);

  // (b) Valid JWT belonging to ANOTHER user rejected (403) BEFORE claiming OTP
  await assert.rejects(
    () => revAuth.confirmPasswordReset({ email: 'rev@wynkie.in', otp: '123456', newPassword: 'StrongPassword@2026', recoveryAccessToken: attackerJwt }),
    (e) => e.statusCode === 403
  );
  assert.equal(challengeStore[0].claimedAt, null);

  // (c) Provider timeout releases claim so legitimate retry still succeeds (not burned)
  failUpdate = true;
  await assert.rejects(
    () => revAuth.confirmPasswordReset({ email: 'rev@wynkie.in', otp: '123456', newPassword: 'StrongPassword@2026', recoveryAccessToken: ownerJwt }),
    (e) => e.statusCode === 503
  );
  assert.equal(challengeStore[0].claimedAt, null);
  assert.equal(challengeStore[0].consumedAt, null);
  failUpdate = false;

  // (d) Valid owner JWT succeeds, revokes Wynkie sessions & calls signOut(ownerJwt, 'global')
  const okRev = await revAuth.confirmPasswordReset({
    email: 'rev@wynkie.in',
    otp: '123456',
    newPassword: 'StrongPassword@2026',
    recoveryAccessToken: ownerJwt,
  });
  assert.equal(okRev.supabaseSessionRevoked, true);
  assert.equal(okRev.wynkieSessionsRevoked, true);
  assert.equal(signOutCalls[0].token, ownerJwt);
  assert.equal(signOutCalls[0].scope, 'global');

  // (e) Missing recoveryAccessToken revokes Wynkie sessions safely without calling signOut(user.id)
  await leaseUserRepo.createOtpChallenge({ phoneNumber: 'e_' + crypto.createHash('sha256').update('rev@wynkie.in').digest('hex').slice(0, 18), plaintextOtp: '222333', purpose: 'PASSWORD_RESET', ttlMinutes: 15 });
  const noJwtRev = await revAuth.confirmPasswordReset({ email: 'rev@wynkie.in', otp: '222333', newPassword: 'StrongPassword@2026' });
  assert.equal(noJwtRev.supabaseSessionRevoked, false);
  assert.equal(noJwtRev.wynkieSessionsRevoked, true);
  assert.equal(signOutCalls.length, 1);

  // (f) Supabase signOut failure STILL revokes WYNKIE sessions & reports supabaseSessionRevoked: false honestly
  await leaseUserRepo.createOtpChallenge({ phoneNumber: 'e_' + crypto.createHash('sha256').update('rev@wynkie.in').digest('hex').slice(0, 18), plaintextOtp: '444555', purpose: 'PASSWORD_RESET', ttlMinutes: 15 });
  failSignOut = true;
  const signOutErrRes = await revAuth.confirmPasswordReset({ email: 'rev@wynkie.in', otp: '444555', newPassword: 'StrongPassword@2026', recoveryAccessToken: ownerJwt });
  assert.equal(signOutErrRes.wynkieSessionsRevoked, true);
  assert.equal(signOutErrRes.supabaseSessionRevoked, false);
  assert.ok(signOutErrRes.warning);
});
