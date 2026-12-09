const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const {
  DEMO_VERTICAL_VENDORS,
  EXPECTED_PROD_REF,
  validateDemoSeedExecution,
  runDemoSeed,
} = require('../prisma/seed-demo');
const { EmailService } = require('../src/infrastructure/email/email.service');
const VendorRepository = require('../src/repositories/VendorRepository');
const CartRepository = require('../src/repositories/CartRepository');
const CheckoutRepository = require('../src/repositories/CheckoutRepository');
const PaymentService = require('../src/modules/payments/payment.service');
const AuthService = require('../src/modules/auth/auth.service');
const PosService = require('../src/modules/pos/pos.service');
const GroupCommerceService = require('../src/modules/group-commerce/groupCommerce.service');
const ServiceBookingService = require('../src/services/ServiceBookingService');
const RentalService = require('../src/services/RentalService');
const PayoutAccountService = require('../src/services/PayoutAccountService');
const RefundService = require('../src/services/RefundService');
const OrderRepository = require('../src/repositories/OrderRepository');
const SettlementService = require('../src/services/SettlementService');

function createInMemorySeedPrisma() {
  const users = new Map();
  const vendors = new Map();
  const memberships = new Map();
  const branches = new Map();
  const categories = new Map();
  const listings = new Map();
  const variants = new Map();
  const vendorRoles = new Map([
    ['role-owner', { id: 'role-owner', roleCode: 'VENDOR_OWNER', name: 'Vendor Business Owner', isOwnerRole: true, isActive: true, vendorId: null }],
  ]);

  const tx = {
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return users.get(where.id) || null;
        if (where.email) {
          for (const u of users.values()) if (u.email === where.email) return u;
        }
        return null;
      },
      create: async ({ data }) => {
        const u = { id: data.id || crypto.randomUUID(), ...data };
        users.set(u.id, u);
        return u;
      },
    },
    vendorRole: {
      findFirst: async ({ where }) => {
        for (const r of vendorRoles.values()) {
          if (r.roleCode === where.roleCode && r.vendorId === (where.vendorId ?? null)) return r;
        }
        return null;
      },
      create: async ({ data }) => {
        const r = { id: crypto.randomUUID(), ...data };
        vendorRoles.set(r.id, r);
        return r;
      },
    },
    vendor: {
      findUnique: async ({ where }) => {
        for (const v of vendors.values()) {
          if (where.slug && v.slug === where.slug) return v;
          if (where.id && v.id === where.id) return v;
        }
        return null;
      },
      create: async ({ data }) => {
        const v = { id: crypto.randomUUID(), ...data };
        vendors.set(v.id, v);
        return v;
      },
      update: async ({ where, data }) => {
        const v = { ...vendors.get(where.id), ...data };
        vendors.set(where.id, v);
        return v;
      },
    },
    vendorMembership: {
      upsert: async ({ where, create, update }) => {
        const key = `${where.userId_vendorId.userId}:${where.userId_vendorId.vendorId}`;
        if (memberships.has(key)) {
          const updated = { ...memberships.get(key), ...update };
          memberships.set(key, updated);
          return updated;
        }
        const m = { id: crypto.randomUUID(), ...create };
        memberships.set(key, m);
        return m;
      },
    },
    vendorBranch: {
      findFirst: async ({ where }) => {
        for (const b of branches.values()) {
          if (b.vendorId === where.vendorId && b.code === where.code) return b;
        }
        return null;
      },
      create: async ({ data }) => {
        const b = { id: crypto.randomUUID(), ...data };
        branches.set(b.id, b);
        return b;
      },
    },
    category: {
      findUnique: async ({ where }) => {
        for (const c of categories.values()) if (c.slug === where.slug) return c;
        return null;
      },
      create: async ({ data }) => {
        const c = { id: crypto.randomUUID(), ...data };
        categories.set(c.id, c);
        return c;
      },
    },
    vendorListing: {
      findUnique: async ({ where }) => {
        for (const l of listings.values()) {
          if (l.vendorId === where.vendorId_slug.vendorId && l.slug === where.vendorId_slug.slug) return l;
        }
        return null;
      },
      create: async ({ data }) => {
        const l = { id: crypto.randomUUID(), ...data };
        listings.set(l.id, l);
        return l;
      },
    },
    listingVariant: {
      findFirst: async ({ where }) => {
        for (const v of variants.values()) {
          if (v.listingId === where.listingId && v.vendorSku === where.vendorSku) return v;
        }
        return null;
      },
      create: async ({ data }) => {
        const v = { id: crypto.randomUUID(), ...data };
        variants.set(v.id, v);
        return v;
      },
    },
  };

  return {
    ...tx,
    users,
    vendors,
    branches,
    categories,
    listings,
    variants,
    $transaction: async (fn) => fn(tx),
  };
}

describe('Demo Seed System & Guardrails', () => {
  it('defaults to dry-run mode and refuses production apply without explicit multi-flag confirmations', () => {
    const dry = validateDemoSeedExecution({ env: { NODE_ENV: 'production' }, argv: [] });
    assert.equal(dry.dryRun, true);
    assert.equal(dry.apply, false);

    assert.throws(
      () =>
        validateDemoSeedExecution({
          env: {
            NODE_ENV: 'production',
            DATABASE_URL: `postgresql://postgres@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres?options=${EXPECTED_PROD_REF}`,
            SUPABASE_URL: `https://${EXPECTED_PROD_REF}.supabase.co`,
          },
          argv: ['--apply'],
        }),
      /DEMO_SEED_PRODUCTION_ENABLED/
    );

    assert.throws(
      () =>
        validateDemoSeedExecution({
          env: {
            NODE_ENV: 'production',
            DEMO_SEED_PRODUCTION_ENABLED: 'true',
            DEMO_SEED_CONFIRM_PRODUCTION: 'I_UNDERSTAND_DEMO_SEED_PRODUCTION_WRITES',
            EXPECTED_SUPABASE_PROJECT_REF: EXPECTED_PROD_REF,
            SUPABASE_URL: 'https://wrongprojectref.supabase.co',
            DATABASE_URL: `postgresql://postgres@db.${EXPECTED_PROD_REF}.supabase.com:5432/postgres`,
          },
          argv: ['--apply'],
        }),
      /does not match EXPECTED_SUPABASE_PROJECT_REF/
    );
  });

  it('seeds all 12 demo vendors across all 6 verticals idempotently when 12 owner identities exist', async () => {
    const prisma = createInMemorySeedPrisma();
    // Pre-existing real merchant must remain completely untouched
    prisma.vendors.set('real-1', { id: 'real-1', slug: 'real-merchant', tradeName: 'Real Store' });

    const ownerEmails = DEMO_VERTICAL_VENDORS.map((_, i) => `demo.owner.${i + 1}@wynkie.in`);
    const supabaseAdmin = {
      auth: {
        admin: {
          listUsers: async () => ({
            data: {
              users: ownerEmails.map((email) => ({
                id: crypto.randomUUID(),
                email,
                user_metadata: { display_name: `Owner ${email}` },
              })),
            },
            error: null,
          }),
        },
      },
    };

    const env = {
      NODE_ENV: 'test',
      DEMO_PRIMARY_VENDOR_EMAIL: ownerEmails[0],
      DEMO_VENDOR_OWNER_EMAILS: ownerEmails.slice(1).join(','),
    };

    const dryReport = await runDemoSeed({ prisma, supabaseAdmin, env, argv: [] });
    assert.equal(dryReport.dryRun, true);
    assert.equal(dryReport.created.vendors, 0);
    assert.equal(prisma.vendors.size, 1);

    const firstRun = await runDemoSeed({ prisma, supabaseAdmin, env, argv: ['--apply'] });
    assert.equal(firstRun.dryRun, false);
    assert.equal(firstRun.created.vendors, 12);
    assert.equal(firstRun.created.branches, 24);
    assert.equal(firstRun.created.listings, 36);
    assert.equal(firstRun.created.variants, 72);
    assert.equal(firstRun.verticalCoverage.RETAIL, 2);
    assert.equal(firstRun.verticalCoverage.GROCERY, 2);
    assert.equal(firstRun.verticalCoverage.PHARMACY, 2);
    assert.equal(firstRun.verticalCoverage.FOOD_BEVERAGE, 2);
    assert.equal(firstRun.verticalCoverage.SERVICE, 2);
    assert.equal(firstRun.verticalCoverage.RENTAL, 2);
    assert.equal(prisma.vendors.get('real-1').tradeName, 'Real Store');

    // Second run is idempotent — creates zero duplicates
    const secondRun = await runDemoSeed({ prisma, supabaseAdmin, env, argv: ['--apply'] });
    assert.equal(secondRun.created.vendors, 0);
    assert.equal(secondRun.updated.vendors, 12);
    assert.equal(prisma.vendors.size, 13);
  });

  it('excludes demo vendors from ordinary public discovery unless demoOnly=true', async () => {
    let capturedWhere = null;
    const mockPrisma = {
      vendor: {
        findMany: async ({ where }) => {
          capturedWhere = where;
          return [];
        },
        count: async () => 0,
      },
    };
    const repo = new VendorRepository(mockPrisma);
    await repo.listPublicVendors({});
    assert.deepEqual(capturedWhere.NOT, { slug: { startsWith: 'wynkie-demo-' } });

    await repo.listPublicVendors({ demoOnly: true });
    assert.deepEqual(capturedWhere.slug, { startsWith: 'wynkie-demo-' });
  });

  it('aborts seed when fewer than 12 distinct verified owner identities are configured or duplicate Auth UUIDs exist', async () => {
    const prisma = createInMemorySeedPrisma();
    const sharedUuid = crypto.randomUUID();
    const emails = DEMO_VERTICAL_VENDORS.map((_, i) => `dup.owner.${i + 1}@wynkie.in`);

    // 1. Fewer than 12 owners -> aborts
    await assert.rejects(
      () => runDemoSeed({ prisma, env: { NODE_ENV: 'test', DEMO_PRIMARY_VENDOR_EMAIL: emails[0] }, argv: [] }),
      /Demo seed requires 12 distinct verified owner identities/
    );

    // 2. Duplicate Auth UUID across two emails -> aborts
    const dupSupa = {
      auth: {
        admin: {
          listUsers: async () => ({
            data: { users: emails.map((email) => ({ id: sharedUuid, email })) },
            error: null,
          }),
        },
      },
    };
    await assert.rejects(
      () =>
        runDemoSeed({
          prisma,
          supabaseAdmin: dupSupa,
          env: {
            NODE_ENV: 'test',
            DEMO_PRIMARY_VENDOR_EMAIL: emails[0],
            DEMO_VENDOR_OWNER_EMAILS: emails.slice(1).join(','),
          },
          argv: ['--apply'],
        }),
      /Duplicate Auth UUIDs detected/
    );
    assert.equal(prisma.vendors.size, 0);
  });

  it('never sets taxIdentifier or verificationNotes as demo markers', async () => {
    const prisma = createInMemorySeedPrisma();
    const ownerEmails = DEMO_VERTICAL_VENDORS.map((_, i) => `clean.owner.${i + 1}@wynkie.in`);
    const supabaseAdmin = {
      auth: {
        admin: {
          listUsers: async () => ({
            data: { users: ownerEmails.map((email) => ({ id: crypto.randomUUID(), email })) },
            error: null,
          }),
        },
      },
    };
    await runDemoSeed({
      prisma,
      supabaseAdmin,
      env: {
        NODE_ENV: 'test',
        DEMO_PRIMARY_VENDOR_EMAIL: ownerEmails[0],
        DEMO_VENDOR_OWNER_EMAILS: ownerEmails.slice(1).join(','),
      },
      argv: ['--apply'],
    });
    for (const v of prisma.vendors.values()) {
      assert.equal(v.slug.startsWith('wynkie-demo-'), true);
      assert.equal(v.taxIdentifier, undefined);
      assert.equal(v.verificationNotes, undefined);
    }
  });
});

describe('Backend Demo Checkout, Cart & Payment Protection', () => {
  it('blocks adding demo listing variants to cart with 403 DEMO_CHECKOUT_FORBIDDEN', async () => {
    const mockPrisma = {
      listingVariant: {
        findUnique: async () => ({
          id: 'var-demo-1',
          isActive: true,
          listing: {
            id: 'list-demo-1',
            vendorId: 'v-demo-1',
            listingStatus: 'PUBLISHED',
            title: 'Demo Lamp',
            vendor: { slug: 'wynkie-demo-retail-electronics' },
          },
        }),
      },
    };
    const cartRepo = new CartRepository(mockPrisma);
    await assert.rejects(
      () => cartRepo.addItem({ cartId: 'cart-1', listingVariantId: 'var-demo-1', quantity: 1 }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );
  });

  it('blocks direct checkout session creation for demo items with 403 DEMO_CHECKOUT_FORBIDDEN', async () => {
    const mockPrisma = {
      listingVariant: {
        findUnique: async () => ({
          id: 'var-demo-1',
          isActive: true,
          sellingPrice: 999,
          listing: {
            id: 'list-demo-1',
            vendorId: 'v-demo-1',
            listingStatus: 'PUBLISHED',
            title: 'Demo Lamp',
            vendor: { slug: 'wynkie-demo-retail-electronics' },
          },
        }),
      },
    };
    const checkoutRepo = new CheckoutRepository(mockPrisma);
    await assert.rejects(
      () =>
        checkoutRepo.createCheckoutSession({
          userId: 'u-1',
          items: [{ listingVariantId: 'var-demo-1', branchId: 'b-1', quantity: 1 }],
        }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );
  });

  it('blocks payment initiation for demo vendor orders with 403 DEMO_CHECKOUT_FORBIDDEN', async () => {
    const mockPrisma = {
      customerOrder: {
        findUnique: async () => ({
          id: 'ord-demo-1',
          userId: 'u-1',
          vendorOrders: [{ id: 'vo-demo-1', vendorId: 'v-demo-1' }],
        }),
      },
      vendor: {
        findMany: async () => [{ id: 'v-demo-1', slug: 'wynkie-demo-retail-electronics' }],
      },
    };
    const paymentSvc = new PaymentService({ prisma: mockPrisma, paymentRepository: {}, orderRepository: {} });
    await assert.rejects(
      () => paymentSvc.initiatePayment({ userId: 'u-1', customerOrderId: 'ord-demo-1' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );
  });

  it('existingAccountOnly Email Code authenticates existing account and refuses creating a new user', async () => {
    const existingUser = { id: 'u-existing-1', email: 'shop.google@wynkie.in', displayName: 'Google Shopper' };
    let bootstrapCalled = false;
    const svc = new AuthService({
      userRepository: {
        verifyOtp: async () => ({ verified: true }),
        findUserByEmail: async (email) => (email === 'shop.google@wynkie.in' ? existingUser : null),
        bootstrapUserFromAuth: async () => {
          bootstrapCalled = true;
          return {};
        },
        findUserWithRolesAndPermissions: async () => ({
          user: existingUser,
          platformRoles: ['CUSTOMER'],
          permissions: [],
          vendorScopes: [],
        }),
      },
      sessionService: {
        findOrCreateByProviderSession: async () => ({ sessionId: 'sess-1', expiresAt: new Date(Date.now() + 86400000) }),
      },
    });

    const okRes = await svc.verifyOtp({
      identifier: 'shop.google@wynkie.in',
      type: 'EMAIL',
      otp: '123456',
      existingAccountOnly: true,
    });
    assert.equal(okRes.user.id, existingUser.id);
    assert.equal(bootstrapCalled, false);

    await assert.rejects(
      () =>
        svc.verifyOtp({
          identifier: 'unknown@wynkie.in',
          type: 'EMAIL',
          otp: '123456',
          existingAccountOnly: true,
        }),
      (err) => err.statusCode === 400
    );
    assert.equal(bootstrapCalled, false);
  });
});

describe('Premium WYNKIE Branded Email Templates', () => {
  it('renders #FF5722 branded HTML, selectable OTP, portal-aware Vendor link, and plain-text fallback', async () => {
    const sent = [];
    const svc = new EmailService({ apiKey: 're_test_123' });
    svc._send = async (payload) => {
      sent.push(payload);
      return { id: 'msg-1' };
    };

    await svc.sendAuthenticationEmail({
      to: 'merchant@wynkie.in',
      actionType: 'signup',
      token: '739201',
      tokenHash: 'hash_v_123',
      redirectTo: 'https://vendor.wynkie.in/auth/callback',
      siteUrl: 'https://shop.wynkie.in',
    });

    assert.equal(sent.length, 1);
    const { html, text } = sent[0];
    assert.match(html, /#FF5722/);
    assert.match(html, /#FF8A65/);
    assert.match(html, /WYNKIE Vendor Hub/);
    assert.match(html, /739201/);
    assert.match(html, /user-select:\s*all/);
    assert.match(html, /https:\/\/vendor\.wynkie\.in\/auth\/callback\?token_hash=hash_v_123&type=signup/);
    assert.doesNotMatch(html, /https:\/\/shop\.wynkie\.in/);
    assert.doesNotMatch(html, /navigator\.clipboard/);
    assert.match(text, /739201/);
    assert.match(text, /Expires in 5 minutes/i);

    await svc.sendWelcomeEmail({ to: 'shopper@wynkie.in', displayName: 'Ramesh', portal: 'SHOP' });
    await svc.sendWelcomeEmail({ to: 'vendor@wynkie.in', displayName: 'Suresh', portal: 'VENDOR' });
    await svc.sendAccountSecurityNotification({ to: 'shopper@wynkie.in', actionType: 'password_changed_notification' });
    assert.equal(sent.length, 4);
    assert.match(sent[1].html, /#FF5722/);
    assert.match(sent[1].html, /https:\/\/shop\.wynkie\.in/);
    assert.match(sent[2].html, /https:\/\/vendor\.wynkie\.in/);
    assert.match(sent[2].html, /WYNKIE Vendor Hub/);
    assert.match(sent[3].html, /support@wynkie\.in/);
  });

  it('prevents Email Code account enumeration in sendOtp and verifyOtp (existingAccountOnly=true)', async () => {
    const dispatches = [];
    const users = new Map([
      ['google@wynkie.in', { id: 'u-g', email: 'google@wynkie.in', isActive: true, isSuspended: false, emailVerified: true }],
      ['pwd@wynkie.in', { id: 'u-p', email: 'pwd@wynkie.in', isActive: true, isSuspended: false, emailVerified: true }],
      ['unverified@wynkie.in', { id: 'u-u', email: 'unverified@wynkie.in', isActive: true, isSuspended: false, emailVerified: false }],
    ]);
    let bootstrapCalled = false;
    const svc = new AuthService({
      userRepository: {
        findUserByEmail: async (e) => users.get(e) || null,
        createOtpChallenge: async () => ({ id: 'chal-1' }),
        verifyOtp: async () => ({ verified: true }),
        bootstrapUserFromAuth: async () => {
          bootstrapCalled = true;
          return {};
        },
      },
      emailService: {
        sendAuthenticationEmail: async (payload) => dispatches.push(payload),
      },
    });

    const rGoogle = await svc.sendOtp({ identifier: 'google@wynkie.in', existingAccountOnly: true });
    const rPwd = await svc.sendOtp({ identifier: 'pwd@wynkie.in', existingAccountOnly: true });
    const rMissing = await svc.sendOtp({ identifier: 'missing@wynkie.in', existingAccountOnly: true });
    const rUnverified = await svc.sendOtp({ identifier: 'unverified@wynkie.in', existingAccountOnly: true });

    // Observable response shape, status, and message are identical
    assert.equal(rMissing.success, rGoogle.success);
    assert.equal(rMissing.message, rGoogle.message);
    assert.equal(rUnverified.message, rPwd.message);
    assert.equal(rGoogle.testOtpCode, undefined);
    // Only eligible existing accounts actually receive an email
    assert.equal(dispatches.length, 2);

    // verifyOtp with nonexistent email returns 400 generic error (not 404), never creates user
    await assert.rejects(
      () => svc.verifyOtp({ identifier: 'missing@wynkie.in', otp: '123456', existingAccountOnly: true }),
      (err) => err.statusCode === 400 && /Invalid or expired verification code/i.test(err.message)
    );
    assert.equal(bootstrapCalled, false);
  });

  it('enforces wynkie-demo- namespace immutability and blocks POS, Group, Service, Rental, Payout, and Refund demo transactions', async () => {
    const demoVendor = { id: 'v-demo', slug: 'wynkie-demo-retail-electronics' };
    const mockPrisma = {
      $transaction: async (fn) => fn(mockPrisma),
      vendor: {
        findUnique: async ({ where }) => (where.id === 'v-demo' ? demoVendor : null),
        findMany: async () => [demoVendor],
      },
      vendorOrder: {
        findUnique: async () => ({ id: 'vo-demo', vendorId: 'v-demo' }),
      },
      groupCart: {
        findUnique: async () => ({ id: 'gc-1', vendorId: 'v-demo', status: 'ACTIVE', members: [{ userId: 'u-1' }], items: [{ vendorId: 'v-demo' }] }),
        findFirst: async () => null,
      },
      groupCheckoutAttempt: {
        findUnique: async () => null,
      },
      serviceOffering: {
        findUnique: async () => ({ id: 'so-1', listing: { vendorId: 'v-demo' } }),
      },
      rentalOffering: {
        findUnique: async () => ({ id: 'ro-1', listing: { vendorId: 'v-demo' } }),
      },
    };

    const vendorRepo = new VendorRepository(mockPrisma);
    await assert.rejects(
      () =>
        vendorRepo.createVendorDraft({
          legalName: 'Fake Demo',
          tradeName: 'Fake Demo',
          slug: 'wynkie-demo-hijack',
          primaryContactName: 'X',
          primaryContactEmail: 'x@wynkie.in',
          primaryContactPhone: '+919999999999',
          ownerUserId: 'u-1',
        }),
      (err) => err.statusCode === 403 && err.errorCode === 'RESERVED_DEMO_SLUG'
    );
    await assert.rejects(
      () => vendorRepo.updateVendorProfile('v-demo', { slug: 'real-live-store' }, 'u-1'),
      (err) => err.statusCode === 403 && err.errorCode === 'RESERVED_DEMO_SLUG'
    );

    const posSvc = new PosService({ prisma: mockPrisma });
    await assert.rejects(
      () => posSvc.createSale({ idempotencyKey: 'k1', shiftId: 's1', branchId: 'b1', registerId: 'r1' }, { vendorId: 'v-demo', userId: 'u1' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    const gcSvc = new GroupCommerceService({ prisma: mockPrisma });
    gcSvc._requireOwner = async () => {};
    await assert.rejects(
      () => gcSvc.initiateGroupCheckout('gc-1', { idempotencyKey: 'gk1' }, 'u-1'),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    const srvSvc = new ServiceBookingService({
      prisma: mockPrisma,
      serviceBookingRepository: { prisma: mockPrisma, getServiceOfferingById: async () => ({ id: 'so-1', listing: { vendorId: 'v-demo' } }) },
    });
    await assert.rejects(
      () => srvSvc.createServiceBooking({ serviceOfferingId: 'so-1', customerId: 'u-1' }, { userId: 'u-1', role: 'CUSTOMER' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    const rntSvc = new RentalService({
      prisma: mockPrisma,
      rentalRepository: { prisma: mockPrisma, getRentalOfferingById: async () => ({ id: 'ro-1', listing: { vendorId: 'v-demo' } }) },
    });
    await assert.rejects(
      () => rntSvc.createRentalBooking({ rentalOfferingId: 'ro-1', customerId: 'u-1', rentalStartTime: new Date().toISOString(), rentalEndTime: new Date(Date.now() + 3600000).toISOString() }, { userId: 'u-1' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    const payoutSvc = new PayoutAccountService({ prisma: mockPrisma });
    await assert.rejects(
      () => payoutSvc.registerPayoutAccount({ vendorId: 'v-demo', accountHolderName: 'A', bankName: 'B', accountNumber: '1234', ifscCode: 'HDFC0000001' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    const refundSvc = new RefundService({ prisma: mockPrisma, fulfilmentRepo: {}, ledgerRepo: {}, orderRepo: {}, inventoryRepo: {} });
    await assert.rejects(
      () => refundSvc.processRefund({ vendorOrderId: 'vo-demo', paymentIntentId: 'pi-1', amount: 100, reason: 'test', idempotencyKey: 'rk1' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    // Direct order creation blocked
    const orderRepo = new OrderRepository({
      ...mockPrisma,
      customerOrder: { findUnique: async () => null },
      checkoutSession: {
        findUnique: async () => ({
          id: 'cs-demo',
          status: 'PENDING',
          expiresAt: new Date(Date.now() + 60000),
          items: [{ vendorId: 'v-demo', branchId: 'b-1', subtotalAmount: 100 }],
        }),
      },
    });
    await assert.rejects(
      () => orderRepo.createSplitOrdersFromCheckout({ checkoutSessionId: 'cs-demo' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    // POS return blocked
    await assert.rejects(
      () => posSvc.processPosReturn({ idempotencyKey: 'pr1', posSaleId: 'ps1' }, { vendorId: 'v-demo', branchId: 'b1', userId: 'u1' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    // Group contribution payment blocked
    mockPrisma.groupContribution = {
      findUnique: async ({ where }) => {
        if (where.paymentIdempotencyKey) return null;
        return {
          id: 'gc-contrib-1',
          userId: 'u-1',
          status: 'PENDING',
          paymentAttemptCount: 0,
          checkoutAttempt: { groupCart: { vendorId: 'v-demo' } },
        };
      },
    };
    await assert.rejects(
      () => gcSvc.initiateContributionPayment('gc-contrib-1', { idempotencyKey: 'ik1' }, 'u-1'),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );

    // Settlement / payout execution blocked
    mockPrisma.payoutRequest = {
      findUnique: async () => ({ id: 'pr-demo', vendorId: 'v-demo', status: 'REQUESTED', vendor: demoVendor }),
    };
    const settlementSvc = new SettlementService({ prisma: mockPrisma });
    await assert.rejects(
      () => settlementSvc.executePayoutRequest({ payoutRequestId: 'pr-demo' }),
      (err) => err.statusCode === 403 && err.errorCode === 'DEMO_CHECKOUT_FORBIDDEN'
    );
  });

  it('enforces per-portal welcome email idempotency (Shop user still receives one Vendor welcome email, deduplicated per portal)', async () => {
    const outboxEvents = new Map();
    const mockPrisma = {
      transactionalOutboxEvent: {
        findUnique: async ({ where }) => outboxEvents.get(where.idempotencyKey) || null,
        create: async ({ data }) => {
          if (outboxEvents.has(data.idempotencyKey)) {
            const err = new Error('Unique constraint');
            err.code = 'P2002';
            throw err;
          }
          outboxEvents.set(data.idempotencyKey, data);
          return data;
        },
      },
    };
    const svc = new AuthService({ prisma: mockPrisma, userRepository: {}, sessionService: {} });
    const user = { id: 'u-portal-welcome', email: 'multi@wynkie.in', displayName: 'Multi User' };

    await svc._ensureWelcomeEmailSent(user, '2026-01-01T00:00:00Z', 'SHOP');
    await svc._ensureWelcomeEmailSent(user, '2026-01-01T00:00:00Z', 'SHOP'); // duplicate suppressed
    await svc._ensureWelcomeEmailSent(user, '2026-01-01T00:00:00Z', 'VENDOR');
    await svc._ensureWelcomeEmailSent(user, '2026-01-01T00:00:00Z', 'VENDOR'); // duplicate suppressed

    assert.equal(outboxEvents.size, 2);
    assert.equal(outboxEvents.get(`welcome_email:${user.id}`).payload.portal, 'SHOP');
    assert.equal(outboxEvents.get(`welcome_email:VENDOR:${user.id}`).payload.portal, 'VENDOR');
  });
});
