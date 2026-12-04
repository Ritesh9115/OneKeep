const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const AuthService = require('../src/modules/auth/auth.service');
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
  const uDupVendor = { id: 'u-dup-v', email: 'dual@wynkie.in', emailVerifiedAt: new Date(), userProfile: null, vendorMemberships: [{ id: 'vm-2', vendorId: 'v-2' }], userRoles: [], authIdentities: [], isActive: true };
  const uDupShop = { id: 'u-dup-s', email: 'dual@wynkie.in', emailVerifiedAt: new Date(), userProfile: { userId: 'u-dup-s' }, vendorMemberships: [], userRoles: [], authIdentities: [], isActive: true };
  const uUnver1 = { id: 'u-unv-1', email: 'unverified@wynkie.in', emailVerifiedAt: new Date(), userProfile: { userId: 'u-unv-1' }, vendorMemberships: [], userRoles: [], authIdentities: [], isActive: true };
  const uUnver2 = { id: 'u-unv-2', email: 'unverified@wynkie.in', emailVerifiedAt: null, userProfile: null, vendorMemberships: [{ id: 'vm-3', vendorId: 'v-3' }], userRoles: [], authIdentities: [], isActive: true };
  const uAdmin = { id: 'u-adm-1', email: 'admin@wynkie.in', emailVerifiedAt: new Date(), userProfile: null, vendorMemberships: [], userRoles: [{ role: { code: 'CORE_ADMIN' } }], authIdentities: [], isActive: true };

  const allUsers = [uShopOnly, uVendorOnly, uDupVendor, uDupShop, uUnver1, uUnver2, uAdmin];
  const orders = [{ id: 'ord-1', customerUserId: 'u-dup-s' }];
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
          if (o.customerUserId === where.customerUserId) {
            o.customerUserId = data.customerUserId;
            count += 1;
          }
        }
        return { count };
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

  // 4. Verified Shop + Vendor duplicate merges safely, preserving historical order FK and recording audit
  const merged = await recon.reconcileDuplicateShopVendorUsers({
    canonicalUserId: 'u-dup-v',
    duplicateUserId: 'u-dup-s',
    executedByUserId: 'u-adm-1',
  });
  assert.equal(merged.reassignedCounts['customerOrder.customerUserId'], 1);
  assert.equal(orders[0].customerUserId, 'u-dup-v');
  assert.equal(uDupShop.isActive, false);
  assert.equal(mergeAudits.length, 1);
  assert.equal(mergeAudits[0].classification, 'SHOP_VENDOR_DUPLICATE');
});
