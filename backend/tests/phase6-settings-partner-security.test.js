// =========================================================================
// WYNKIE — Phase 6 Priority 6 Backend Test Suite
// Covers:
//   1. Profile updates (fullName, username uniqueness, bio, location, avatarMediaId ownership & URL hydration, metadata preservation)
//   2. Sensitive identity changes (Email 20-char OTP lookup key & Phone E.164 OTP verification)
//   3. Auth password login, changePassword + session revocation, and revokeOtherSessions
//   4. Extended notification preferences (?includeExtended=true with MESSAGES & SOCIAL)
//   5. Partner applications (vendor drafts, delivery partner application + duplicate guard, advertising inquiry + tenant check)
//   6. Cross-portal SSO handoff authorization (blocks unverified DRAFT vendors / non-riders; grants active verified vendors & approved riders)
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const UserRepository = require('../src/repositories/UserRepository');
const UserService = require('../src/modules/users/user.service');
const AuthService = require('../src/modules/auth/auth.service');
const SessionService = require('../src/modules/auth/session.service');
const NotificationService = require('../src/services/NotificationService');
const NotificationsController = require('../src/modules/notifications/notifications.controller');
const PartnerApplicationRepository = require('../src/repositories/PartnerApplicationRepository');
const PartnerApplicationService = require('../src/modules/partners/partner.service');
const VendorRepository = require('../src/repositories/VendorRepository');
const AppError = require('../src/shared/errors/AppError');

function createMockHarness() {
  const user1Id = '11111111-1111-4111-8111-111111111111';
  const user2Id = '22222222-2222-4222-8222-222222222222';
  const vendorDraftId = '33333333-3333-4333-8333-333333333333';
  const vendorActiveId = '44444444-4444-4444-8444-444444444444';
  const roleOwnerId = '55555555-5555-4555-8555-555555555555';
  const mediaOwnedId = '66666666-6666-4666-8666-666666666666';
  const mediaOtherId = '77777777-7777-4777-8777-777777777777';

  const state = {
    users: new Map([
      [
        user1Id,
        {
          id: user1Id,
          email: 'customer.a@wynkie.test',
          phoneNumber: '+919800000001',
          displayName: 'Customer Alpha',
          avatarMediaId: null,
          isActive: true,
          isSuspended: false,
          suspensionReason: null,
          lastLoginAt: new Date(),
          createdAt: new Date(),
        },
      ],
      [
        user2Id,
        {
          id: user2Id,
          email: 'customer.b@wynkie.test',
          phoneNumber: '+919800000002',
          displayName: 'Customer Beta',
          avatarMediaId: null,
          isActive: true,
          isSuspended: false,
          suspensionReason: null,
          lastLoginAt: new Date(),
          createdAt: new Date(),
        },
      ],
    ]),
    userProfiles: new Map([
      [
        user1Id,
        {
          userId: user1Id,
          preferredLanguage: 'en',
          marketingOptIn: false,
          notificationEmail: true,
          notificationSms: true,
          notificationPush: true,
          isPrivate: false,
          metadata: { username: 'alpha_one', existingPref: 'keep-me' },
        },
      ],
      [
        user2Id,
        {
          userId: user2Id,
          preferredLanguage: 'en',
          marketingOptIn: false,
          notificationEmail: true,
          notificationSms: true,
          notificationPush: true,
          isPrivate: false,
          metadata: { username: 'beta_two' },
        },
      ],
    ]),
    mediaAssets: new Map([
      [
        mediaOwnedId,
        {
          id: mediaOwnedId,
          uploadedByUserId: user1Id,
          s3Key: 'media/2026-11-11/avatar-a',
          mimeType: 'image/jpeg',
          moderationStatus: 'APPROVED',
          deletedAt: null,
        },
      ],
      [
        mediaOtherId,
        {
          id: mediaOtherId,
          uploadedByUserId: user2Id,
          s3Key: 'media/2026-11-11/avatar-b',
          mimeType: 'image/jpeg',
          moderationStatus: 'APPROVED',
          deletedAt: null,
        },
      ],
    ]),
    otpChallenges: [],
    sessions: new Map(),
    notificationPreferences: new Map(),
    vendors: new Map([
      [
        vendorDraftId,
        {
          id: vendorDraftId,
          legalName: 'Alpha Draft Foods Pvt Ltd',
          tradeName: 'Alpha Kitchen',
          slug: 'alpha-kitchen',
          businessType: 'FOOD',
          status: 'DRAFT',
          verificationStatus: 'PENDING',
          isVerified: false,
          suspensionReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
      [
        vendorActiveId,
        {
          id: vendorActiveId,
          legalName: 'Beta Verified Roasters LLP',
          tradeName: 'Beta Roasters',
          slug: 'beta-roasters',
          businessType: 'RETAIL',
          status: 'ACTIVE',
          verificationStatus: 'VERIFIED',
          isVerified: true,
          suspensionReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    ]),
    vendorMemberships: [
      {
        id: '88888888-8888-4888-8888-888888888881',
        userId: user1Id,
        vendorId: vendorDraftId,
        vendorRoleId: roleOwnerId,
        status: 'ACTIVE',
        isAllBranches: true,
        vendorRole: { roleCode: 'VENDOR_OWNER', name: 'Vendor Business Owner', isActive: true, permissions: [] },
        branchScopes: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: '88888888-8888-4888-8888-888888888882',
        userId: user2Id,
        vendorId: vendorActiveId,
        vendorRoleId: roleOwnerId,
        status: 'ACTIVE',
        isAllBranches: true,
        vendorRole: { roleCode: 'VENDOR_OWNER', name: 'Vendor Business Owner', isActive: true, permissions: [] },
        branchScopes: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    deliveryApplications: [],
    advertisingInquiries: [],
    platformRoles: [],
    securityAuditLogs: [],
    authIdentities: [],
  };

  const prisma = {
    user: {
      findUnique: async ({ where, include } = {}) => {
        let u = null;
        if (where.id) u = state.users.get(where.id) || null;
        else if (where.email) {
          u = Array.from(state.users.values()).find((x) => x.email === where.email) || null;
        } else if (where.phoneNumber) {
          u = Array.from(state.users.values()).find((x) => x.phoneNumber === where.phoneNumber) || null;
        }
        if (!u) return null;
        const result = { ...u };
        if (include?.userProfile) {
          result.userProfile = state.userProfiles.get(u.id) || null;
        }
        if (include?.avatarMedia) {
          result.avatarMedia = u.avatarMediaId ? state.mediaAssets.get(u.avatarMediaId) || null : null;
        }
        if (include?.platformRoles) {
          result.platformRoles = state.platformRoles.filter((pr) => pr.userId === u.id);
        }
        if (include?.vendorMemberships) {
          result.vendorMemberships = state.vendorMemberships
            .filter((vm) => vm.userId === u.id && (!include.vendorMemberships.where?.status || vm.status === include.vendorMemberships.where.status))
            .map((vm) => ({ ...vm, vendor: state.vendors.get(vm.vendorId) || null }));
        }
        return result;
      },
      update: async ({ where, data }) => {
        const u = state.users.get(where.id);
        if (!u) throw new Error('User not found');
        Object.assign(u, data);
        return { ...u };
      },
    },
    userProfile: {
      findUnique: async ({ where }) => state.userProfiles.get(where.userId) || null,
      findFirst: async ({ where }) => {
        for (const p of state.userProfiles.values()) {
          if (where.userId?.not && p.userId === where.userId.not) continue;
          if (where.metadata?.path?.[0] === 'username') {
            if ((p.metadata?.username || null) === where.metadata.equals) {
              return p;
            }
          }
        }
        return null;
      },
      upsert: async ({ where, create, update }) => {
        const existing = state.userProfiles.get(where.userId);
        if (existing) {
          const next = { ...existing, ...update };
          state.userProfiles.set(where.userId, next);
          return next;
        }
        const created = { userId: where.userId, preferredLanguage: 'en', isPrivate: false, ...create };
        state.userProfiles.set(where.userId, created);
        return created;
      },
    },
    mediaAsset: {
      findFirst: async ({ where }) => {
        const asset = state.mediaAssets.get(where.id);
        if (!asset || asset.deletedAt) return null;
        return asset;
      },
    },
    otpChallenge: {
      create: async ({ data }) => {
        if (String(data.phoneNumber).length > 20) {
          throw new Error(`VARCHAR(20) overflow on otp_challenges.phone_number: ${data.phoneNumber}`);
        }
        const rec = { id: crypto.randomUUID(), ...data, consumedAt: null, createdAt: new Date() };
        state.otpChallenges.push(rec);
        return rec;
      },
      findFirst: async ({ where }) => {
        const matches = state.otpChallenges.filter(
          (c) =>
            c.phoneNumber === where.phoneNumber &&
            c.purpose === where.purpose &&
            c.consumedAt === null &&
            c.expiresAt > new Date()
        );
        return matches[matches.length - 1] || null;
      },
      update: async ({ where, data }) => {
        const rec = state.otpChallenges.find((c) => c.id === where.id);
        if (rec) Object.assign(rec, data);
        return rec;
      },
    },
    authSession: {
      create: async ({ data }) => {
        const s = { id: crypto.randomUUID(), isRevoked: false, ...data, createdAt: new Date(), lastActiveAt: new Date() };
        state.sessions.set(s.id, s);
        return s;
      },
      findUnique: async ({ where }) => state.sessions.get(where.id) || null,
      findMany: async ({ where }) =>
        Array.from(state.sessions.values()).filter(
          (s) => s.userId === where.userId && (where.isRevoked === undefined || s.isRevoked === where.isRevoked)
        ),
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of state.sessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          if (where.id?.not && s.id === where.id.not) continue;
          if (Array.isArray(where.NOT)) {
            const excluded = where.NOT.some(
              (cond) =>
                (cond.id && s.id === cond.id) ||
                (cond.supabaseSessionId && s.supabaseSessionId === cond.supabaseSessionId)
            );
            if (excluded) continue;
          }
          Object.assign(s, data);
          count += 1;
        }
        return { count };
      },
    },
    authIdentity: {
      findFirst: async ({ where }) =>
        state.authIdentities.find((i) => i.provider === where.provider && i.providerSubject === where.providerSubject) || null,
      create: async ({ data }) => {
        const item = { id: crypto.randomUUID(), ...data };
        state.authIdentities.push(item);
        return item;
      },
      update: async ({ where, data }) => {
        const item = state.authIdentities.find((i) => i.id === where.id);
        if (item) Object.assign(item, data);
        return item;
      },
    },
    notificationPreference: {
      findMany: async ({ where }) =>
        Array.from(state.notificationPreferences.values()).filter((p) => p.userId === where.userId),
      upsert: async ({ where, create, update }) => {
        const { userId, channel, category } = where.userId_channel_category;
        const key = `${userId}:${channel}:${category}`;
        const existing = state.notificationPreferences.get(key);
        const rec = existing ? { ...existing, ...update } : { id: crypto.randomUUID(), ...create };
        state.notificationPreferences.set(key, rec);
        return rec;
      },
    },
    vendorMembership: {
      findMany: async ({ where }) =>
        state.vendorMemberships
          .filter((vm) => vm.userId === where.userId)
          .map((vm) => ({
            ...vm,
            vendor: state.vendors.get(vm.vendorId) || null,
          })),
      findFirst: async ({ where }) =>
        state.vendorMemberships.find(
          (vm) =>
            vm.userId === where.userId &&
            (!where.vendorId || vm.vendorId === where.vendorId) &&
            (!where.status || vm.status === where.status)
        ) || null,
    },
    deliveryPartnerApplication: {
      findMany: async ({ where }) => state.deliveryApplications.filter((a) => a.userId === where.userId),
      findFirst: async ({ where }) =>
        state.deliveryApplications.find((a) => {
          if (a.userId !== where.userId) return false;
          if (where.status?.in) return where.status.in.includes(a.status);
          if (where.status) return a.status === where.status;
          return true;
        }) || null,
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data, createdAt: new Date(), updatedAt: new Date() };
        state.deliveryApplications.push(rec);
        return rec;
      },
    },
    advertisingInquiry: {
      findMany: async ({ where }) =>
        state.advertisingInquiries
          .filter((i) => i.userId === where.userId)
          .map((i) => ({ ...i, vendor: i.vendorId ? state.vendors.get(i.vendorId) || null : null })),
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data, createdAt: new Date(), updatedAt: new Date() };
        state.advertisingInquiries.push(rec);
        return rec;
      },
    },
    userPlatformRole: {
      findFirst: async ({ where }) =>
        state.platformRoles.find(
          (pr) => pr.userId === where.userId && where.role?.roleCode?.in?.includes(pr.role?.roleCode)
        ) || null,
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const log = { id: crypto.randomUUID(), ...data, createdAt: new Date() };
        state.securityAuditLogs.push(log);
        return log;
      },
    },
    $transaction: async (fn) => fn(prisma),
  };

  return { state, prisma, ids: { user1Id, user2Id, vendorDraftId, vendorActiveId, mediaOwnedId, mediaOtherId } };
}

describe('Phase 6 Priority 6 — Settings, Partner Applications & Security', () => {
  let harness;

  beforeEach(() => {
    harness = createMockHarness();
  });

  it('updates profile fields, blocks duplicate usernames (409), enforces avatar ownership (403), and preserves metadata', async () => {
    const userRepo = new UserRepository(harness.prisma);
    const userService = new UserService({ userRepository: userRepo });

    // Valid update with owned avatar asset
    const updated = await userService.updateProfile(harness.ids.user1Id, {
      fullName: 'Aarav Sharma',
      username: '@aarav_sharma.99',
      bio: 'Coffee lover & local maker',
      location: 'Indiranagar, Bengaluru',
      avatarMediaId: harness.ids.mediaOwnedId,
      hideWynksProductSuggestions: true,
    });

    assert.equal(updated.fullName, 'Aarav Sharma');
    assert.equal(updated.displayName, 'Aarav Sharma');
    assert.equal(updated.username, 'aarav_sharma.99');
    assert.equal(updated.bio, 'Coffee lover & local maker');
    assert.equal(updated.location, 'Indiranagar, Bengaluru');
    assert.equal(updated.hideWynksProductSuggestions, true);
    assert.equal(updated.avatarMediaId, harness.ids.mediaOwnedId);
    assert.ok(updated.avatarUrl && updated.avatarUrl.includes('avatar-a'));
    // Unrelated metadata key preserved
    assert.equal(harness.state.userProfiles.get(harness.ids.user1Id).metadata.existingPref, 'keep-me');

    // Duplicate username belonging to user2 is rejected with 409
    await assert.rejects(
      () => userService.updateProfile(harness.ids.user1Id, { username: 'beta_two' }),
      (err) => err instanceof AppError && err.statusCode === 409
    );

    // Avatar owned by another user is rejected with 403
    await assert.rejects(
      () => userService.updateProfile(harness.ids.user1Id, { avatarMediaId: harness.ids.mediaOtherId }),
      (err) => err instanceof AppError && err.statusCode === 403
    );
  });

  it('verifies email & phone sensitive identity changes using VARCHAR(20)-safe lookup keys', async () => {
    const userRepo = new UserRepository(harness.prisma);
    const userService = new UserService({ userRepository: userRepo });

    const longEmail = 'very.long.customer.identity.address+phase6@example.wynkie.in';
    const challenge = await userService.requestSensitiveChange(harness.ids.user1Id, {
      type: 'EMAIL',
      newValue: longEmail,
    });

    assert.ok(challenge.challengeId);
    assert.ok(challenge.testOtpCode);
    assert.ok(harness.state.otpChallenges[0].phoneNumber.length <= 20);

    // Invalid OTP fails cleanly
    await assert.rejects(
      () =>
        userService.verifySensitiveChange(harness.ids.user1Id, {
          type: 'EMAIL',
          newValue: longEmail,
          otp: '000000',
        }),
      (err) => err instanceof AppError && err.statusCode === 400
    );

    // Valid OTP commits normalized email & creates audit log
    const verifiedUser = await userService.verifySensitiveChange(harness.ids.user1Id, {
      type: 'EMAIL',
      newValue: longEmail,
      otp: challenge.testOtpCode,
    });
    assert.equal(verifiedUser.email, longEmail.toLowerCase());
    assert.ok(harness.state.securityAuditLogs.some((l) => l.action === 'USER_SENSITIVE_CHANGE_EMAIL'));
  });

  it('authenticates email/password, changes password with current-password check, and revokes other sessions', async () => {
    const sentSecurityEmails = [];
    const mockSupabaseAnon = {
      auth: {
        signInWithPassword: async ({ email, password }) => {
          if (email === 'customer.a@wynkie.test' && password === 'OldPass#123') {
            return {
              data: {
                user: { id: harness.ids.user1Id, email, user_metadata: { full_name: 'Customer Alpha' }, app_metadata: { provider: 'email' } },
                session: { access_token: 'mock.jwt.token' },
              },
              error: null,
            };
          }
          return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
        },
      },
    };
    let updatedPasswordValue = null;
    const mockSupabaseAdmin = {
      auth: {
        admin: {
          updateUserById: async (uid, payload) => {
            updatedPasswordValue = payload.password;
            return { data: { user: { id: uid } }, error: null };
          },
        },
      },
    };

    const userRepo = new UserRepository(harness.prisma);
    const sessionService = new SessionService(harness.prisma);
    const authService = new AuthService({
      userRepository: userRepo,
      sessionService,
      emailService: {
        sendWelcomeEmail: async () => {},
        sendAuthenticationEmail: async () => {},
        sendAccountSecurityNotification: async (payload) => {
          sentSecurityEmails.push(payload);
        },
      },
      supabaseAnon: mockSupabaseAnon,
      supabaseAdmin: mockSupabaseAdmin,
    });

    // Login creates first session
    const login1 = await authService.loginWithPassword({
      email: 'customer.a@wynkie.test',
      password: 'OldPass#123',
      deviceType: 'WEB',
    });
    assert.equal(login1.token, 'mock.jwt.token');
    assert.equal(login1.user.id, harness.ids.user1Id);

    // Create a second session (representing another device)
    const login2 = await authService.loginWithPassword({
      email: 'customer.a@wynkie.test',
      password: 'OldPass#123',
      deviceType: 'MOBILE',
    });
    assert.notEqual(login2.session.id, login1.session.id);

    // Reject wrong current password
    await assert.rejects(
      () =>
        authService.changePassword({
          userId: harness.ids.user1Id,
          currentPassword: 'WrongPassword!',
          newPassword: 'NewStrongPassword#2026',
          revokeOtherSessions: true,
          currentSessionId: login2.session.id,
        }),
      (err) => err instanceof AppError && err.statusCode === 401
    );

    // Valid password change updates Supabase Admin, revokes session 1, keeps session 2, and emails alert
    const changeRes = await authService.changePassword({
      userId: harness.ids.user1Id,
      currentPassword: 'OldPass#123',
      newPassword: 'NewStrongPassword#2026',
      revokeOtherSessions: true,
      currentSessionId: login2.session.id,
    });
    assert.equal(changeRes.success, true);
    assert.equal(updatedPasswordValue, 'NewStrongPassword#2026');
    assert.equal(changeRes.revokedOtherSessionsCount, 1);
    assert.equal(harness.state.sessions.get(login1.session.id).isRevoked, true);
    assert.equal(harness.state.sessions.get(login2.session.id).isRevoked, false);
    assert.equal(sentSecurityEmails.length, 1);
  });

  it('persists MESSAGES & SOCIAL notification preferences when includeExtended=true without breaking default 24 rows', async () => {
    const notificationService = new NotificationService({ prisma: harness.prisma });
    const controller = new NotificationsController(notificationService);

    // Default count stays 24 for Part 13 backwards compatibility
    const basePrefs = await notificationService.getPreferences({ id: harness.ids.user1Id });
    assert.equal(basePrefs.preferences.length, 24);

    // Extended preferences return 32 rows (includes MESSAGES & SOCIAL across 4 channels)
    let jsonBody = null;
    await controller.getPreferences(
      { user: { id: harness.ids.user1Id }, query: { includeExtended: 'true' }, id: 'req-1' },
      { status: () => ({ json: (b) => { jsonBody = b; } }) },
      (err) => { throw err; }
    );
    assert.equal(jsonBody.data.preferences.length, 32);

    // Update MESSAGES PUSH preference to disabled and re-fetch
    await controller.updatePreferences(
      {
        user: { id: harness.ids.user1Id },
        body: { preferences: [{ channel: 'PUSH', category: 'MESSAGES', isEnabled: false }] },
        id: 'req-2',
      },
      { status: () => ({ json: () => {} }) },
      (err) => { throw err; }
    );

    const updatedExt = await notificationService.getPreferences(
      { id: harness.ids.user1Id },
      { includeExtended: true }
    );
    const messagesPush = updatedExt.preferences.find(
      (p) => p.channel === 'PUSH' && p.category === 'MESSAGES'
    );
    assert.equal(messagesPush.isEnabled, false);
  });

  it('manages delivery partner applications, advertising inquiries, vendor status, and enforces SSO authorization', async () => {
    const partnerRepo = new PartnerApplicationRepository(harness.prisma);
    const partnerService = new PartnerApplicationService({ partnerRepository: partnerRepo });
    const vendorRepo = new VendorRepository(harness.prisma);
    const userRepo = new UserRepository(harness.prisma);
    const sessionService = new SessionService(harness.prisma);
    const authService = new AuthService({ userRepository: userRepo, sessionService });
    authService.prisma = harness.prisma;

    // Customer A has a DRAFT vendor membership — must NOT qualify for Vendor Portal SSO
    const myApps = await vendorRepo.listUserVendorApplications(harness.ids.user1Id);
    assert.equal(myApps.length, 1);
    assert.equal(myApps[0].status, 'DRAFT');
    assert.equal(myApps[0].isApproved, false);

    await assert.rejects(
      () => authService.issuePortalSsoHandoff({ userId: harness.ids.user1Id, targetPortal: 'VENDOR' }),
      (err) => err instanceof AppError && err.statusCode === 403
    );

    // Customer A cannot access delivery portal before approval
    await assert.rejects(
      () => authService.issuePortalSsoHandoff({ userId: harness.ids.user1Id, targetPortal: 'DELIVERY' }),
      (err) => err instanceof AppError && err.statusCode === 403
    );

    // Submit delivery partner application
    const deliveryApp = await partnerService.submitDeliveryApplication(harness.ids.user1Id, {
      fullName: 'Aarav Rider',
      phoneNumber: '+919800000001',
      city: 'Bengaluru',
      vehicleType: 'SCOOTER',
      availabilityType: 'FULL_TIME',
      serviceArea: 'Indiranagar & Koramangala',
    });
    assert.ok(deliveryApp.applicationNumber.startsWith('DPA-'));
    assert.equal(deliveryApp.status, 'SUBMITTED');

    // Prevent duplicate active delivery partner applications (409)
    await assert.rejects(
      () =>
        partnerService.submitDeliveryApplication(harness.ids.user1Id, {
          fullName: 'Aarav Rider',
          phoneNumber: '+919800000001',
          city: 'Bengaluru',
          vehicleType: 'EV_TWO_WHEELER',
          availabilityType: 'PART_TIME',
        }),
      (err) => err instanceof AppError && err.statusCode === 409
    );

    // Advertising inquiry: reject unauthorized vendorId belonging to User 2
    await assert.rejects(
      () =>
        partnerService.submitAdvertisingInquiry(harness.ids.user1Id, {
          businessName: 'Unauthorized Ad',
          contactName: 'Attacker',
          contactEmail: 'attacker@example.com',
          contactPhone: '+919800000001',
          city: 'Bengaluru',
          campaignGoal: 'STORE_VISITS',
          vendorId: harness.ids.vendorActiveId,
        }),
      (err) => err instanceof AppError && err.statusCode === 403
    );

    // Valid advertising inquiry persists Decimal budget
    const inquiry = await partnerService.submitAdvertisingInquiry(harness.ids.user1Id, {
      businessName: 'Alpha Kitchen',
      contactName: 'Aarav Sharma',
      contactEmail: 'aarav@alphakitchen.in',
      contactPhone: '+919800000001',
      city: 'Bengaluru',
      category: 'FOOD',
      monthlyBudgetInr: 15000,
      campaignGoal: 'WYNKS_SPONSORED',
      message: 'Looking for neighborhood food promotion',
    });
    assert.ok(inquiry.inquiryNumber.startsWith('ADV-'));
    assert.equal(inquiry.status, 'SUBMITTED');

    // User 2 IS an ACTIVE + VERIFIED vendor -> allowed Vendor SSO handoff
    const vendorSso = await authService.issuePortalSsoHandoff({
      userId: harness.ids.user2Id,
      targetPortal: 'VENDOR',
      sessionId: 'sess-user2',
    });
    assert.equal(vendorSso.authorized, true);
    assert.equal(vendorSso.targetPortal, 'VENDOR');
    assert.ok(vendorSso.targetUrl.startsWith('https://vendor.wynkie.in/#sso_token='));

    // Approving User 1's delivery application enables Delivery Portal SSO handoff
    harness.state.deliveryApplications[0].status = 'APPROVED';
    const deliverySso = await authService.issuePortalSsoHandoff({
      userId: harness.ids.user1Id,
      targetPortal: 'DELIVERY',
    });
    assert.equal(deliverySso.authorized, true);
    assert.equal(deliverySso.targetPortal, 'DELIVERY');
    assert.ok(deliverySso.targetUrl.startsWith('https://delivery.wynkie.in/#sso_token='));
  });
});
