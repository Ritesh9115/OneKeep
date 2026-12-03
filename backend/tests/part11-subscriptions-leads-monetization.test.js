// =========================================================================
// WYNKIE — Part 11: Subscriptions, Leads & Monetization Test Suite (MOD-11)
// Comprehensive testing for Subscriptions, Verified Leads, and Advertising
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const SubscriptionRepository = require('../src/repositories/SubscriptionRepository');
const MonetizationRepository = require('../src/repositories/MonetizationRepository');
const SubscriptionService = require('../src/services/SubscriptionService');
const MonetizationService = require('../src/services/MonetizationService');
const SubscriptionController = require('../src/modules/subscriptions/subscription.controller');
const MonetizationController = require('../src/modules/monetization/monetization.controller');

/**
 * Creates an in-memory mock Prisma harness for Part 11 models
 */
function createPart11Harness() {
  const state = {
    vendors: new Map(),
    branches: new Map(),
    users: new Map(),
    listings: new Map(),
    serviceOfferings: new Map(),
    subscriptionPlans: new Map(),
    vendorSubscriptions: new Map(),
    verifiedLeads: new Map(),
    leadChargeEvents: new Map(),
    adCampaigns: new Map(),
    adSpendLedgers: new Map(), // key: `${campaignId}_${dateStr}`
    vendorLedgerEntries: [],
  };

  let txLock = Promise.resolve();

  const client = {
    vendor: {
      findUnique: async ({ where }) => state.vendors.get(where.id) || null,
    },
    vendorBranch: {
      findUnique: async ({ where }) => state.branches.get(where.id) || null,
      count: async ({ where }) => {
        let list = Array.from(state.branches.values());
        if (where?.vendorId) list = list.filter((b) => b.vendorId === where.vendorId);
        if (where?.isActive !== undefined) list = list.filter((b) => b.isActive === where.isActive);
        return list.length;
      },
    },
    vendorListing: {
      findUnique: async ({ where }) => state.listings.get(where.id) || null,
      count: async ({ where }) => {
        let list = Array.from(state.listings.values());
        if (where?.vendorId) list = list.filter((l) => l.vendorId === where.vendorId);
        if (where?.isArchived !== undefined) list = list.filter((l) => l.isArchived === where.isArchived);
        return list.length;
      },
    },
    serviceOffering: {
      findUnique: async ({ where, include }) => {
        const off = state.serviceOfferings.get(where.id);
        if (!off) return null;
        const res = { ...off };
        if (include?.listing) res.listing = state.listings.get(off.listingId) || null;
        return res;
      },
    },
    subscriptionPlan: {
      findUnique: async ({ where }) => {
        if (where.id) return state.subscriptionPlans.get(where.id) || null;
        if (where.planCode) {
          for (const p of state.subscriptionPlans.values()) {
            if (p.planCode === where.planCode) return p;
          }
        }
        return null;
      },
      findMany: async ({ where, skip = 0, take = 50 }) => {
        let list = Array.from(state.subscriptionPlans.values());
        if (where?.isActive !== undefined) list = list.filter((p) => p.isActive === where.isActive);
        return list.slice(skip, skip + take);
      },
      count: async ({ where }) => {
        let list = Array.from(state.subscriptionPlans.values());
        if (where?.isActive !== undefined) list = list.filter((p) => p.isActive === where.isActive);
        return list.length;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          price: new Prisma.Decimal(data.price),
          commissionDiscountRate: new Prisma.Decimal(data.commissionDiscountRate || '0.0000'),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.subscriptionPlans.set(id, record);
        return record;
      },
    },
    vendorSubscription: {
      findUnique: async ({ where, include }) => {
        const sub = state.vendorSubscriptions.get(where.id);
        if (!sub) return null;
        const res = { ...sub };
        if (include?.plan) res.plan = state.subscriptionPlans.get(sub.planId) || null;
        return res;
      },
      findFirst: async ({ where, include }) => {
        let list = Array.from(state.vendorSubscriptions.values());
        if (where?.vendorId) list = list.filter((s) => s.vendorId === where.vendorId);
        if (where?.status?.in) list = list.filter((s) => where.status.in.includes(s.status));
        if (where?.currentPeriodEnd?.gte) {
          const gte = new Date(where.currentPeriodEnd.gte).getTime();
          list = list.filter((s) => new Date(s.currentPeriodEnd).getTime() >= gte);
        }
        const sub = list[0] || null;
        if (!sub) return null;
        const res = { ...sub };
        if (include?.plan) res.plan = state.subscriptionPlans.get(sub.planId) || null;
        return res;
      },
      findMany: async ({ where, include, skip = 0, take = 20 }) => {
        let list = Array.from(state.vendorSubscriptions.values());
        if (where?.vendorId) list = list.filter((s) => s.vendorId === where.vendorId);
        return list.slice(skip, skip + take).map((s) => ({
          ...s,
          plan: include?.plan ? state.subscriptionPlans.get(s.planId) || null : undefined,
        }));
      },
      count: async ({ where }) => {
        let list = Array.from(state.vendorSubscriptions.values());
        if (where?.vendorId) list = list.filter((s) => s.vendorId === where.vendorId);
        return list.length;
      },
      create: async ({ data, include }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.vendorSubscriptions.set(id, record);
        const res = { ...record };
        if (include?.plan) res.plan = state.subscriptionPlans.get(record.planId) || null;
        return res;
      },
      update: async ({ where, data, include }) => {
        const sub = state.vendorSubscriptions.get(where.id);
        if (!sub) throw new Error('VendorSubscription not found');
        Object.assign(sub, data);
        const res = { ...sub };
        if (include?.plan) res.plan = state.subscriptionPlans.get(sub.planId) || null;
        return res;
      },
    },
    verifiedLead: {
      findUnique: async ({ where, include }) => {
        const lead = state.verifiedLeads.get(where.id);
        if (!lead) return null;
        const res = { ...lead };
        if (include?.chargeEvent) {
          res.chargeEvent = state.leadChargeEvents.get(lead.id) || null;
        }
        if (include?.branch) {
          res.branch = lead.branchId ? state.branches.get(lead.branchId) || null : null;
        }
        return res;
      },
      findFirst: async ({ where, include }) => {
        for (const lead of state.verifiedLeads.values()) {
          if (where.id && lead.id !== where.id) continue;
          if (where.vendorId && lead.vendorId !== where.vendorId) continue;
          const res = { ...lead };
          if (include?.chargeEvent) res.chargeEvent = state.leadChargeEvents.get(lead.id) || null;
          return res;
        }
        return null;
      },
      findMany: async ({ where, include, skip = 0, take = 20 }) => {
        let list = Array.from(state.verifiedLeads.values());
        if (where?.vendorId) list = list.filter((l) => l.vendorId === where.vendorId);
        if (where?.branchId) list = list.filter((l) => l.branchId === where.branchId);
        if (where?.status) list = list.filter((l) => l.status === where.status);
        if (where?.isCharged !== undefined) list = list.filter((l) => l.isCharged === where.isCharged);
        return list.slice(skip, skip + take).map((l) => ({
          ...l,
          chargeEvent: include?.chargeEvent ? state.leadChargeEvents.get(l.id) || null : undefined,
          branch: include?.branch && l.branchId ? state.branches.get(l.branchId) || null : null,
        }));
      },
      count: async ({ where }) => {
        let list = Array.from(state.verifiedLeads.values());
        if (where?.vendorId) list = list.filter((l) => l.vendorId === where.vendorId);
        if (where?.status) list = list.filter((l) => l.status === where.status);
        if (where?.isCharged !== undefined) list = list.filter((l) => l.isCharged === where.isCharged);
        return list.length;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          isCharged: Boolean(data.isCharged),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.verifiedLeads.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const lead = state.verifiedLeads.get(where.id);
        if (!lead) throw new Error('VerifiedLead not found');
        Object.assign(lead, data);
        return { ...lead };
      },
    },
    leadChargeEvent: {
      findUnique: async ({ where }) => {
        if (where.leadId) {
          return state.leadChargeEvents.get(where.leadId) || null;
        }
        for (const ev of state.leadChargeEvents.values()) {
          if (ev.id === where.id) return ev;
        }
        return null;
      },
      create: async ({ data }) => {
        // Enforce unique lead_id constraint (uq_lce_lead_id)
        if (state.leadChargeEvents.has(data.leadId)) {
          const err = new Error('Unique constraint failed on the fields: (`lead_id`)');
          err.code = 'P2002';
          throw err;
        }
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          chargeAmount: new Prisma.Decimal(data.chargeAmount),
          createdAt: new Date(),
        };
        state.leadChargeEvents.set(data.leadId, record);
        return record;
      },
    },
    adCampaign: {
      findUnique: async ({ where }) => state.adCampaigns.get(where.id) || null,
      findFirst: async ({ where, include }) => {
        for (const c of state.adCampaigns.values()) {
          if (where.id && c.id !== where.id) continue;
          if (where.vendorId && c.vendorId !== where.vendorId) continue;
          const res = { ...c };
          if (include?.spendLedger) {
            res.spendLedger = Array.from(state.adSpendLedgers.values()).filter((l) => l.campaignId === c.id);
          }
          return res;
        }
        return null;
      },
      findMany: async ({ where, include, skip = 0, take = 20 }) => {
        let list = Array.from(state.adCampaigns.values());
        if (where?.vendorId) list = list.filter((c) => c.vendorId === where.vendorId);
        if (where?.status) list = list.filter((c) => c.status === where.status);
        if (where?.campaignType) list = list.filter((c) => c.campaignType === where.campaignType);
        return list.slice(skip, skip + take).map((c) => ({
          ...c,
          spendLedger: include?.spendLedger ? Array.from(state.adSpendLedgers.values()).filter((l) => l.campaignId === c.id) : [],
        }));
      },
      count: async ({ where }) => {
        let list = Array.from(state.adCampaigns.values());
        if (where?.vendorId) list = list.filter((c) => c.vendorId === where.vendorId);
        return list.length;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          dailyBudget: new Prisma.Decimal(data.dailyBudget),
          totalBudget: new Prisma.Decimal(data.totalBudget),
          spentAmount: new Prisma.Decimal(data.spentAmount || '0.00'),
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.adCampaigns.set(id, record);
        return record;
      },
      update: async ({ where, data }) => {
        const c = state.adCampaigns.get(where.id);
        if (!c) throw new Error('AdCampaign not found');
        Object.assign(c, data);
        if (data.spentAmount) c.spentAmount = new Prisma.Decimal(data.spentAmount);
        if (data.dailyBudget) c.dailyBudget = new Prisma.Decimal(data.dailyBudget);
        if (data.totalBudget) c.totalBudget = new Prisma.Decimal(data.totalBudget);
        return { ...c };
      },
    },
    adSpendLedger: {
      findUnique: async ({ where }) => {
        if (where?.campaignId_eventDate) {
          const { campaignId, eventDate } = where.campaignId_eventDate;
          const key = `${campaignId}_${new Date(eventDate).toISOString().split('T')[0]}`;
          return state.adSpendLedgers.get(key) || null;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const dateStr = new Date(data.eventDate).toISOString().split('T')[0];
        const key = `${data.campaignId}_${dateStr}`;
        const record = {
          id,
          ...data,
          spendAmount: new Prisma.Decimal(data.spendAmount),
          createdAt: new Date(),
        };
        state.adSpendLedgers.set(key, record);
        return record;
      },
      update: async ({ where, data }) => {
        const { campaignId, eventDate } = where.campaignId_eventDate;
        const key = `${campaignId}_${new Date(eventDate).toISOString().split('T')[0]}`;
        const entry = state.adSpendLedgers.get(key);
        if (!entry) throw new Error('AdSpendLedger entry not found');

        if (data.impressionsCount?.increment) entry.impressionsCount += data.impressionsCount.increment;
        if (data.clicksCount?.increment) entry.clicksCount += data.clicksCount.increment;
        if (data.conversionsCount?.increment) entry.conversionsCount += data.conversionsCount.increment;
        if (data.spendAmount) entry.spendAmount = new Prisma.Decimal(data.spendAmount);

        return { ...entry };
      },
    },
    vendorLedgerEntry: {
      create: async ({ data }) => {
        const id = data.id || crypto.randomUUID();
        const record = {
          id,
          ...data,
          amount: new Prisma.Decimal(data.amount),
          createdAt: new Date(),
        };
        state.vendorLedgerEntries.push(record);
        return record;
      },
    },
    $transaction: async (fn) => {
      const run = txLock.then(async () => fn(client));
      txLock = run.catch(() => {});
      return run;
    },
  };

  return { state, client };
}

describe('WYNKIE — Part 11: Subscriptions, Leads & Monetization Test Suite (MOD-11)', () => {
  let harness;
  let subRepo;
  let monRepo;
  let subService;
  let monService;
  let subController;
  let monController;

  const vendorId1 = '11111111-1111-4000-a000-000000000001';
  const vendorId2 = '11111111-1111-4000-a000-000000000002';
  const branchId1 = '22222222-2222-4000-a000-000000000001';
  const customerId1 = '33333333-3333-4000-a000-000000000001';
  const customerId2 = '33333333-3333-4000-a000-000000000002';
  const listingId1 = '44444444-4444-4000-a000-000000000001';
  const offeringId1 = '55555555-5555-4000-a000-000000000001';

  beforeEach(async () => {
    harness = createPart11Harness();
    subRepo = new SubscriptionRepository(harness.client);
    monRepo = new MonetizationRepository(harness.client);

    const mockCache = {
      _store: new Map(),
      async get(key) { return this._store.get(key) || null; },
      async set(key, val) { this._store.set(key, val); },
      async del(key) { this._store.delete(key); },
      async delByPattern() { this._store.clear(); },
    };

    subService = new SubscriptionService({
      subscriptionRepo: subRepo,
      cacheService: mockCache,
      prisma: harness.client,
    });

    monService = new MonetizationService({
      monetizationRepo: monRepo,
      cacheService: mockCache,
      prisma: harness.client,
    });

    subController = new SubscriptionController(subService);
    monController = new MonetizationController(monService);

    // Seed master entities
    harness.state.vendors.set(vendorId1, { id: vendorId1, name: 'Royal Furnishings' });
    harness.state.vendors.set(vendorId2, { id: vendorId2, name: 'Metro Mobility' });
    harness.state.branches.set(branchId1, { id: branchId1, vendorId: vendorId1, name: 'MG Road Branch', isActive: true });
    harness.state.listings.set(listingId1, { id: listingId1, vendorId: vendorId1, title: 'Teak Dining Set', isArchived: false });
    harness.state.serviceOfferings.set(offeringId1, { id: offeringId1, listingId: listingId1 });
  });

  // =========================================================================
  // SECTION 1: SUBSCRIPTION PLANS & ENTITLEMENTS (API-SUB-01, API-SUB-02)
  // =========================================================================
  describe('Section 1: Subscription Plans & Entitlements (API-SUB-01, API-SUB-02)', () => {
    it('creates and lists subscription tiers with tier limits and discount rates', async () => {
      const starterPlan = await subRepo.createSubscriptionPlan({
        planCode: 'STARTER_999',
        name: 'Starter Vendor Tier',
        price: '999.00',
        billingInterval: 'MONTHLY',
        maxListings: 100,
        maxBranches: 2,
        commissionDiscountRate: '0.0500', // 5% commission reduction
      });

      const growthPlan = await subRepo.createSubscriptionPlan({
        planCode: 'GROWTH_2499',
        name: 'Growth Vendor Tier',
        price: '2499.00',
        billingInterval: 'MONTHLY',
        maxListings: 500,
        maxBranches: 5,
        commissionDiscountRate: '0.1000', // 10% commission reduction
      });

      const { plans, totalCount } = await subService.getSubscriptionPlans();
      assert.strictEqual(totalCount, 2);
      assert.strictEqual(plans[0].planCode, 'STARTER_999');
      assert.strictEqual(new Prisma.Decimal(plans[0].price).toFixed(2), '999.00');
      assert.strictEqual(plans[1].planCode, 'GROWTH_2499');

      // API-SUB-02: Get single plan
      const retrieved = await subService.getSubscriptionPlanById(starterPlan.id);
      assert.strictEqual(retrieved.id, starterPlan.id);
      assert.strictEqual(retrieved.maxListings, 100);
      assert.strictEqual(retrieved.maxBranches, 2);
    });

    it('evaluates vendor entitlement limits against active subscription', async () => {
      const plan = await subRepo.createSubscriptionPlan({
        planCode: 'PRO_TIER',
        name: 'Pro Merchant',
        price: '1999.00',
        maxListings: 10,
        maxBranches: 2,
      });

      await subRepo.createVendorSubscription({
        vendorId: vendorId1,
        planId: plan.id,
      });

      const entitlements = await subService.getVendorEntitlements(vendorId1);
      assert.strictEqual(entitlements.limits.maxListings, 10);
      assert.strictEqual(entitlements.limits.maxBranches, 2);
      assert.strictEqual(entitlements.usage.listingCount, 1);
      assert.strictEqual(entitlements.usage.branchCount, 1);
      assert.strictEqual(entitlements.canAddListing, true);
      assert.strictEqual(entitlements.canAddBranch, true);
    });
  });

  // =========================================================================
  // SECTION 2: VENDOR SUBSCRIPTIONS & LAUNCH ₹0 MONETIZATION RULE (API-SUB-03, API-SUB-04)
  // =========================================================================
  describe('Section 2: Vendor Subscriptions & Launch ₹0 Monetization Rule (API-SUB-03, API-SUB-04)', () => {
    it('LAUNCH MONETIZATION INVARIANT: vendor is NOT charged ₹999 at launch (effective price ₹0.00)', async () => {
      const plan = await subRepo.createSubscriptionPlan({
        planCode: 'INTRO_999',
        name: 'Introductory Plan',
        price: '999.00',
        billingInterval: 'MONTHLY',
      });

      // Vendor subscribes during launch
      const subscriptionResult = await subService.subscribeVendor({
        planId: plan.id,
      }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });

      assert.strictEqual(subscriptionResult.status, 'ACTIVE');
      assert.strictEqual(subscriptionResult.pricingDetails.listPrice, '999.00');
      assert.strictEqual(subscriptionResult.pricingDetails.launchDiscountAmount, '999.00');
      assert.strictEqual(subscriptionResult.pricingDetails.effectivePrice, '0.00', 'Effective charge must be ₹0.00 at launch');
      assert.strictEqual(subscriptionResult.pricingDetails.isLaunchPromotionApplied, true);
      assert.strictEqual(subscriptionResult.pricingDetails.cashfreeChargeInvoked, false, 'No payment gateway debit invoked for ₹0 subscription');

      // Verify active period
      const start = new Date(subscriptionResult.currentPeriodStart);
      const end = new Date(subscriptionResult.currentPeriodEnd);
      assert.ok(end > start, 'Period end must be strictly in the future');
    });

    it('LAUNCH MONETIZATION CONFIG: respects LAUNCH_PROMO_ENABLED=false and charges list price when launch promo is disabled', async () => {
      const plan = await subRepo.createSubscriptionPlan({
        planCode: 'POST_LAUNCH_999',
        name: 'Standard Paid Plan',
        price: '999.00',
        billingInterval: 'MONTHLY',
      });

      const prevEnv = process.env.LAUNCH_PROMO_ENABLED;
      try {
        process.env.LAUNCH_PROMO_ENABLED = 'false';

        const subResult = await subService.subscribeVendor({
          planId: plan.id,
        }, { vendorId: vendorId2, role: 'VENDOR_OWNER' });

        assert.strictEqual(subResult.pricingDetails.listPrice, '999.00');
        assert.strictEqual(subResult.pricingDetails.launchDiscountAmount, '0.00');
        assert.strictEqual(subResult.pricingDetails.effectivePrice, '999.00');
        assert.strictEqual(subResult.pricingDetails.isLaunchPromotionApplied, false);
      } finally {
        process.env.LAUNCH_PROMO_ENABLED = prevEnv;
      }
    });

    it('updates vendor subscription cancelAtPeriodEnd and manages lifecycle cancellation', async () => {
      const plan = await subRepo.createSubscriptionPlan({
        planCode: 'BASIC',
        name: 'Basic',
        price: '0.00',
      });

      const sub = await subRepo.createVendorSubscription({
        vendorId: vendorId1,
        planId: plan.id,
      });

      // API-SUB-04: Turn on cancel at period end
      const updated = await subService.updateVendorSubscription(sub.id, {
        cancelAtPeriodEnd: true,
      }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });

      assert.strictEqual(updated.cancelAtPeriodEnd, true);
      assert.strictEqual(updated.status, 'ACTIVE');

      // Cancel immediately
      const cancelled = await subService.updateVendorSubscription(sub.id, {
        status: 'CANCELLED',
      }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });

      assert.strictEqual(cancelled.status, 'CANCELLED');
      assert.strictEqual(cancelled.cancelAtPeriodEnd, true);
    });
  });

  // =========================================================================
  // SECTION 3: VERIFIED LEADS & EXPLICIT CUSTOMER CONSENT (API-LED-01, API-LED-02)
  // =========================================================================
  describe('Section 3: Verified Leads & Explicit Customer Consent (API-LED-01, API-LED-02)', () => {
    it('creates verified lead with customer consent and generates unique sequential leadNumber', async () => {
      const lead = await monService.createVerifiedLead({
        vendorId: vendorId1,
        branchId: branchId1,
        serviceOfferingId: offeringId1,
        customerName: 'Rahul Verma',
        customerPhone: '+919876543210',
        customerEmail: 'rahul.verma@example.com',
        inquiryDetails: 'Looking for a custom 8-seater dining table quotation for new apartment',
        consentGiven: true,
      }, { userId: customerId1, role: 'CUSTOMER' });

      assert.ok(lead.id);
      assert.ok(lead.leadNumber.startsWith('LED-'));
      assert.strictEqual(lead.status, 'NEW');
      assert.strictEqual(lead.isCharged, false);
      assert.strictEqual(lead.customerPhone, '+919876543210');
      assert.ok(lead.consentGivenAt instanceof Date);
    });

    it('rejects lead creation without explicit customer consent (statutory compliance)', async () => {
      await assert.rejects(
        () => monService.createVerifiedLead({
          vendorId: vendorId1,
          customerName: 'Aman Singh',
          customerPhone: '9876543210',
          inquiryDetails: 'Inquiry details without consent',
          consentGiven: false, // Consent missing!
        }, { userId: customerId1 }),
        (err) => {
          assert.strictEqual(err.statusCode, 400);
          assert.ok(err.message.includes('Explicit customer consent is required'));
          return true;
        }
      );
    });

    it('lists leads for authorized vendor with tenant isolation', async () => {
      // Lead for Vendor 1
      await monRepo.createLead({
        vendorId: vendorId1,
        customerId: customerId1,
        customerName: 'Customer A',
        customerPhone: '9999999991',
        inquiryDetails: 'Inquiry for Vendor 1',
      });

      // Lead for Vendor 2
      await monRepo.createLead({
        vendorId: vendorId2,
        customerId: customerId2,
        customerName: 'Customer B',
        customerPhone: '9999999992',
        inquiryDetails: 'Inquiry for Vendor 2',
      });

      // Query as Vendor 1
      const vendor1Leads = await monService.listVerifiedLeads({}, { vendorId: vendorId1, role: 'VENDOR_OWNER' });
      assert.strictEqual(vendor1Leads.totalCount, 1);
      assert.strictEqual(vendor1Leads.leads[0].vendorId, vendorId1);

      // Query as Vendor 2
      const vendor2Leads = await monService.listVerifiedLeads({}, { vendorId: vendorId2, role: 'VENDOR_OWNER' });
      assert.strictEqual(vendor2Leads.totalCount, 1);
      assert.strictEqual(vendor2Leads.leads[0].vendorId, vendorId2);
    });
  });

  // =========================================================================
  // SECTION 4: LEAD DISPOSITION & 1-TO-1 CHARGE IDEMPOTENCY (API-LED-03, API-LED-04)
  // =========================================================================
  describe('Section 4: Lead Disposition & 1-to-1 Charge Idempotency (API-LED-03, API-LED-04)', () => {
    it('transitions lead status through sales lifecycle (NEW -> CONTACTED -> QUOTED -> WON)', async () => {
      const lead = await monRepo.createLead({
        vendorId: vendorId1,
        customerId: customerId1,
        customerName: 'Priya Nair',
        customerPhone: '9888888888',
        inquiryDetails: 'Custom wooden sofa set',
      });

      const s1 = await monService.updateLeadStatus(lead.id, { status: 'CONTACTED' }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });
      assert.strictEqual(s1.status, 'CONTACTED');

      const s2 = await monService.updateLeadStatus(lead.id, { status: 'QUOTED' }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });
      assert.strictEqual(s2.status, 'QUOTED');

      const s3 = await monService.updateLeadStatus(lead.id, { status: 'WON' }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });
      assert.strictEqual(s3.status, 'WON');
    });

    it('rejects charging leads marked as SPAM', async () => {
      const spamLead = await monRepo.createLead({
        vendorId: vendorId1,
        customerId: customerId1,
        customerName: 'Robo Caller',
        customerPhone: '1800000000',
        inquiryDetails: 'Spam promotion details',
      });

      await monRepo.updateLeadStatus({ leadId: spamLead.id, status: 'SPAM' });

      await assert.rejects(
        () => monService.chargeVerifiedLead(spamLead.id, {}, { vendorId: vendorId1, role: 'VENDOR_OWNER' }),
        (err) => {
          assert.strictEqual(err.statusCode, 400);
          assert.ok(err.message.includes('Cannot bill for leads marked as SPAM'));
          return true;
        }
      );
    });

    it('1-TO-1 SINGLE-CHARGE IDEMPOTENCY: 100 parallel charge requests against the same lead produce exactly 1 charge event', async () => {
      const lead = await monRepo.createLead({
        vendorId: vendorId1,
        customerId: customerId1,
        customerName: 'High Value Lead',
        customerPhone: '9777777777',
        inquiryDetails: 'Complete home interior package',
      });

      // 100 concurrent charge requests
      const promises = Array.from({ length: 100 }, () =>
        monService.chargeVerifiedLead(lead.id, { chargeAmount: '75.00' }, { vendorId: vendorId1, role: 'VENDOR_OWNER' })
      );

      const results = await Promise.all(promises);

      // Verify all 100 requests completed cleanly
      assert.strictEqual(results.length, 100);

      // Exactly 1 lead charge event stored in database state
      assert.strictEqual(harness.state.leadChargeEvents.size, 1, 'Strict 1-to-1 lead charge invariant');

      const chargeRecord = harness.state.leadChargeEvents.get(lead.id);
      assert.strictEqual(new Prisma.Decimal(chargeRecord.chargeAmount).toFixed(2), '75.00');
      assert.strictEqual(chargeRecord.chargeStatus, 'CHARGED');

      // Lead marked as charged
      const updatedLead = harness.state.verifiedLeads.get(lead.id);
      assert.strictEqual(updatedLead.isCharged, true);

      // Exactly 1 initial execution, 99 idempotent replays
      const replays = results.filter((r) => r.isIdempotentReplay);
      const initial = results.filter((r) => !r.isIdempotentReplay);
      assert.strictEqual(initial.length, 1);
      assert.strictEqual(replays.length, 99);
    });
  });

  // =========================================================================
  // SECTION 5: ADVERTISING CAMPAIGNS & BUDGET CONTROLS (API-ADV-01, API-ADV-02, API-ADV-03)
  // =========================================================================
  describe('Section 5: Advertising Campaigns & Budget Controls (API-ADV-01, API-ADV-02, API-ADV-03)', () => {
    it('creates ad campaign and strictly validates dailyBudget > 0, totalBudget >= dailyBudget, and date range', async () => {
      const now = new Date();
      const nextMonth = new Date(now.getTime() + 30 * 24 * 3600 * 1000);

      // Valid campaign
      const campaign = await monService.createAdCampaign({
        campaignName: 'Diwali Furniture Festive Sale',
        campaignType: 'SPONSORED_LISTING',
        listingId: listingId1,
        dailyBudget: '500.00',
        totalBudget: '5000.00',
        startDate: now.toISOString(),
        endDate: nextMonth.toISOString(),
      }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });

      assert.ok(campaign.id);
      assert.ok(campaign.campaignNumber.startsWith('CMP-'));
      assert.strictEqual(campaign.status, 'ACTIVE');
      assert.strictEqual(new Prisma.Decimal(campaign.dailyBudget).toFixed(2), '500.00');
      assert.strictEqual(new Prisma.Decimal(campaign.totalBudget).toFixed(2), '5000.00');
      assert.strictEqual(new Prisma.Decimal(campaign.spentAmount).toFixed(2), '0.00');

      // Invalid 1: dailyBudget <= 0
      await assert.rejects(
        () => monService.createAdCampaign({
          campaignName: 'Zero Budget Campaign',
          dailyBudget: '0.00',
          totalBudget: '500.00',
          startDate: now.toISOString(),
          endDate: nextMonth.toISOString(),
        }, { vendorId: vendorId1, role: 'VENDOR_OWNER' }),
        /Daily budget must be strictly greater than 0/
      );

      // Invalid 2: totalBudget < dailyBudget
      await assert.rejects(
        () => monService.createAdCampaign({
          campaignName: 'Inconsistent Budget Campaign',
          dailyBudget: '1000.00',
          totalBudget: '500.00', // < dailyBudget!
          startDate: now.toISOString(),
          endDate: nextMonth.toISOString(),
        }, { vendorId: vendorId1, role: 'VENDOR_OWNER' }),
        /Total budget cannot be less than daily budget/
      );

      // Invalid 3: endDate < startDate
      await assert.rejects(
        () => monService.createAdCampaign({
          campaignName: 'Inverted Dates Campaign',
          dailyBudget: '500.00',
          totalBudget: '1000.00',
          startDate: nextMonth.toISOString(),
          endDate: now.toISOString(), // end before start!
        }, { vendorId: vendorId1, role: 'VENDOR_OWNER' }),
        /End date must be greater than or equal to start date/
      );
    });

    it('updates campaign status (ACTIVE <-> PAUSED) and prevents reducing total budget below current spent amount', async () => {
      const now = new Date();
      const campaign = await monRepo.createCampaign({
        vendorId: vendorId1,
        campaignName: 'Monsoon Sale',
        dailyBudget: '200.00',
        totalBudget: '1000.00',
        startDate: now,
        endDate: new Date(now.getTime() + 10 * 86400000),
      });

      // Pause campaign
      const paused = await monService.updateAdCampaign(campaign.id, {
        status: 'PAUSED',
      }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });
      assert.strictEqual(paused.status, 'PAUSED');

      // Reactivate
      const active = await monService.updateAdCampaign(campaign.id, {
        status: 'ACTIVE',
      }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });
      assert.strictEqual(active.status, 'ACTIVE');

      // Simulate spent amount of ₹600.00
      harness.state.adCampaigns.get(campaign.id).spentAmount = new Prisma.Decimal('600.00');

      // Attempt to decrease totalBudget to ₹400.00 (below spent) -> must be rejected
      await assert.rejects(
        () => monService.updateAdCampaign(campaign.id, {
          totalBudget: '400.00',
        }, { vendorId: vendorId1, role: 'VENDOR_OWNER' }),
        /cannot be less than already spent amount/
      );

      // Valid totalBudget increase to ₹2000.00 -> succeeds
      const budgetUpdated = await monService.updateAdCampaign(campaign.id, {
        totalBudget: '2000.00',
      }, { vendorId: vendorId1, role: 'VENDOR_OWNER' });
      assert.strictEqual(new Prisma.Decimal(budgetUpdated.totalBudget).toFixed(2), '2000.00');
    });
  });

  // =========================================================================
  // SECTION 6: AD SPEND QUALIFICATION & CONCURRENCY BUDGET CAPPING (API-ADV-04)
  // =========================================================================
  describe('Section 6: Ad Spend Qualification & Concurrency Budget Capping (API-ADV-04)', () => {
    it('MRC VIEWABILITY QUALIFICATION: rejects display impression with <50% pixels in view or <1000ms duration', async () => {
      const now = new Date();
      const campaign = await monRepo.createCampaign({
        vendorId: vendorId1,
        campaignName: 'Banner Campaign',
        dailyBudget: '500.00',
        totalBudget: '2000.00',
        startDate: new Date(now.getTime() - 86400000),
        endDate: new Date(now.getTime() + 86400000),
      });

      // Unqualified 1: Only 30% visible
      const unq1 = await monService.recordAdSpend(campaign.id, {
        eventType: 'IMPRESSION',
        visibilityPercent: 30, // < 50%
        durationMs: 2000,
      });
      assert.strictEqual(unq1.qualified, false);
      assert.strictEqual(unq1.reason, 'VIEWABILITY_THRESHOLD_NOT_MET');
      assert.strictEqual(unq1.recorded, false);

      // Unqualified 2: 80% visible but only for 400ms (< 1000ms)
      const unq2 = await monService.recordAdSpend(campaign.id, {
        eventType: 'IMPRESSION',
        visibilityPercent: 80,
        durationMs: 400, // < 1000ms
      });
      assert.strictEqual(unq2.qualified, false);
      assert.strictEqual(unq2.reason, 'VIEWABILITY_THRESHOLD_NOT_MET');

      // Qualified display impression: 60% visible for 1500ms -> accepted and charged
      const qual = await monService.recordAdSpend(campaign.id, {
        eventType: 'IMPRESSION',
        visibilityPercent: 60,
        durationMs: 1500,
        costAmount: '0.50',
      });
      assert.strictEqual(qual.qualified, true);
      assert.strictEqual(qual.recorded, true);
      assert.strictEqual(qual.eventRecorded.cost, '0.50');
      assert.strictEqual(qual.dailyLedger.impressionsCount, 1);
    });

    it('FREQUENCY CAPPING: enforces maximum 3 impressions per user per 24 hours per campaign', async () => {
      const now = new Date();
      const campaign = await monRepo.createCampaign({
        vendorId: vendorId1,
        campaignName: 'Capped Campaign',
        dailyBudget: '100.00',
        totalBudget: '1000.00',
        startDate: new Date(now.getTime() - 86400000),
        endDate: new Date(now.getTime() + 86400000),
      });

      const userTargetId = customerId1;

      // Impressions 1, 2, 3 succeed
      const i1 = await monService.recordAdSpend(campaign.id, { eventType: 'IMPRESSION', userId: userTargetId });
      const i2 = await monService.recordAdSpend(campaign.id, { eventType: 'IMPRESSION', userId: userTargetId });
      const i3 = await monService.recordAdSpend(campaign.id, { eventType: 'IMPRESSION', userId: userTargetId });

      assert.strictEqual(i1.qualified, true);
      assert.strictEqual(i2.qualified, true);
      assert.strictEqual(i3.qualified, true);

      // 4th impression from same user in same 24 hours is rejected by frequency cap
      const i4 = await monService.recordAdSpend(campaign.id, { eventType: 'IMPRESSION', userId: userTargetId });
      assert.strictEqual(i4.qualified, false);
      assert.strictEqual(i4.reason, 'FREQUENCY_CAP_EXCEEDED');
      assert.strictEqual(i4.capType, 'DAILY');
      assert.strictEqual(i4.recorded, false);
    });

    it('FREQUENCY CAPPING (7-Day Rolling): enforces maximum 10 impressions across rolling 7-day window', async () => {
      const now = new Date();
      const campaign = await monRepo.createCampaign({
        vendorId: vendorId1,
        campaignName: 'Rolling Window Campaign',
        dailyBudget: '100.00',
        totalBudget: '1000.00',
        startDate: new Date(now.getTime() - 86400000),
        endDate: new Date(now.getTime() + 86400000),
      });

      const userTargetId = 'usr-rolling-test';
      // Pre-populate 7-day counter to 10 in cache
      await monService.cacheService.set(`ads:freq:7d:${campaign.id}:${userTargetId}`, 10, 604800);

      // Impression should now be rejected by rolling 7-day frequency cap
      const result = await monService.recordAdSpend(campaign.id, { eventType: 'IMPRESSION', userId: userTargetId });
      assert.strictEqual(result.qualified, false);
      assert.strictEqual(result.reason, 'FREQUENCY_CAP_EXCEEDED');
      assert.strictEqual(result.capType, 'ROLLING_7_DAY');
      assert.strictEqual(result.recorded, false);
    });

    it('CLICK INTEGRITY: rejects bot traffic and deduplicates identical click events', async () => {
      const now = new Date();
      const campaign = await monRepo.createCampaign({
        vendorId: vendorId1,
        campaignName: 'Click Integrity Campaign',
        dailyBudget: '100.00',
        totalBudget: '1000.00',
        startDate: new Date(now.getTime() - 86400000),
        endDate: new Date(now.getTime() + 86400000),
      });

      // 1. Bot click is rejected
      const botClick = await monService.recordAdSpend(campaign.id, {
        eventType: 'CLICK',
        isBot: true,
      });
      assert.strictEqual(botClick.qualified, false);
      assert.strictEqual(botClick.reason, 'BOT_TRAFFIC_REJECTED');

      // 2. Initial genuine click with eventId succeeds
      const genuineClick = await monService.recordAdSpend(campaign.id, {
        eventType: 'CLICK',
        eventId: 'evt-unique-click-123',
      });
      assert.strictEqual(genuineClick.qualified, true);
      assert.strictEqual(genuineClick.recorded, true);

      // 3. Duplicate click with same eventId is deduplicated
      const dupeClick = await monService.recordAdSpend(campaign.id, {
        eventType: 'CLICK',
        eventId: 'evt-unique-click-123',
      });
      assert.strictEqual(dupeClick.qualified, false);
      assert.strictEqual(dupeClick.reason, 'DUPLICATE_CLICK');
    });

    it('CONCURRENCY-SAFE BUDGET CAPPING: 100 parallel clicks against remaining budget ₹20.00 (at ₹2.00/click) results in exactly 10 accepted and 90 rejected', async () => {
      const now = new Date();
      // Total budget ₹20.00, Daily budget ₹20.00
      const campaign = await monRepo.createCampaign({
        vendorId: vendorId1,
        campaignName: 'Tight Budget Campaign',
        dailyBudget: '20.00',
        totalBudget: '20.00',
        startDate: new Date(now.getTime() - 86400000),
        endDate: new Date(now.getTime() + 86400000),
      });

      // 100 parallel clicks attempting to charge ₹2.00 each
      const promises = Array.from({ length: 100 }, () =>
        monService.recordAdSpend(campaign.id, {
          eventType: 'CLICK',
          costAmount: '2.00',
        }).catch((err) => ({ error: err.message }))
      );

      const results = await Promise.all(promises);

      const successful = results.filter((r) => r.recorded === true);
      const rejected = results.filter((r) => r.error && (/budget|not active/i.test(r.error)));

      // Exactly 10 clicks must succeed (10 * ₹2.00 = ₹20.00)
      assert.strictEqual(successful.length, 10, 'Exactly 10 clicks accepted before budget limit');
      assert.strictEqual(rejected.length, 90, '90 concurrent clicks safely rejected');

      // Verify campaign status transitioned to BUDGET_EXHAUSTED
      const updated = harness.state.adCampaigns.get(campaign.id);
      assert.strictEqual(new Prisma.Decimal(updated.spentAmount).toFixed(2), '20.00');
      assert.strictEqual(updated.status, 'BUDGET_EXHAUSTED');
    });
  });

  // =========================================================================
  // SECTION 7: HTTP CONTROLLERS & ROUTE INTEGRATION
  // =========================================================================
  describe('Section 7: HTTP Controllers & Route Integration', () => {
    function createMockRes() {
      return {
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(data) { this.body = data; return this; },
      };
    }

    it('GET /api/v1/subscriptions/plans (API-SUB-01) & POST /vendor-subscriptions (API-SUB-03) via controller', async () => {
      const plan = await subRepo.createSubscriptionPlan({
        planCode: 'HTTP_TEST_PLAN',
        name: 'HTTP Plan',
        price: '999.00',
      });

      // API-SUB-01
      const reqList = { query: {}, id: 'req-sub-01' };
      const resList = createMockRes();
      await subController.listPlans(reqList, resList, (err) => { if (err) throw err; });
      assert.strictEqual(resList.statusCode, 200);
      assert.ok(resList.body.data.plans.length >= 1);

      // API-SUB-03
      const reqSub = {
        body: { planId: plan.id },
        user: { id: customerId1, vendorId: vendorId1, role: 'VENDOR_OWNER' },
        id: 'req-sub-03',
      };
      const resSub = createMockRes();
      await subController.subscribe(reqSub, resSub, (err) => { if (err) throw err; });
      assert.strictEqual(resSub.statusCode, 201);
      assert.strictEqual(resSub.body.data.pricingDetails.effectivePrice, '0.00');
    });

    it('POST /api/v1/leads (API-LED-01) & POST /leads/:id/charge (API-LED-04) via controller', async () => {
      // API-LED-01
      const reqLead = {
        body: {
          vendorId: vendorId1,
          customerName: 'Ananya Sen',
          customerPhone: '9876543210',
          inquiryDetails: 'Modular kitchen quotation request',
          consentGiven: true,
        },
        user: { id: customerId1, role: 'CUSTOMER' },
        id: 'req-led-01',
      };
      const resLead = createMockRes();
      await monController.createLead(reqLead, resLead, (err) => { if (err) throw err; });
      assert.strictEqual(resLead.statusCode, 201);
      const leadId = resLead.body.data.id;
      assert.ok(leadId);

      // API-LED-04
      const reqCharge = {
        params: { id: leadId },
        body: { chargeAmount: '50.00' },
        user: { id: customerId1, vendorId: vendorId1, role: 'VENDOR_OWNER' },
        id: 'req-led-04',
      };
      const resCharge = createMockRes();
      await monController.chargeLead(reqCharge, resCharge, (err) => { if (err) throw err; });
      assert.strictEqual(resCharge.statusCode, 200);
      assert.strictEqual(resCharge.body.data.chargeStatus, 'CHARGED');
    });

    it('POST /api/v1/advertising/campaigns (API-ADV-01) & POST /campaigns/:id/spend (API-ADV-04) via controller', async () => {
      const now = new Date();
      // API-ADV-01
      const reqCamp = {
        body: {
          campaignName: 'Summer Furniture Carnival',
          campaignType: 'SPONSORED_LISTING',
          dailyBudget: '100.00',
          totalBudget: '1000.00',
          startDate: now.toISOString(),
          endDate: new Date(now.getTime() + 15 * 86400000).toISOString(),
        },
        user: { id: customerId1, vendorId: vendorId1, role: 'VENDOR_OWNER' },
        id: 'req-adv-01',
      };
      const resCamp = createMockRes();
      await monController.createCampaign(reqCamp, resCamp, (err) => { if (err) throw err; });
      assert.strictEqual(resCamp.statusCode, 201);
      const campId = resCamp.body.data.id;

      // API-ADV-04
      const reqSpend = {
        params: { id: campId },
        headers: { 'idempotency-key': `idem-spend-${campId}` },
        body: {
          eventType: 'IMPRESSION',
          visibilityPercent: 100,
          durationMs: 1200,
          costAmount: '0.50',
        },
        user: { id: customerId1, vendorId: vendorId1, role: 'VENDOR_OWNER' },
        id: 'req-adv-04',
      };
      const resSpend = createMockRes();
      await monController.recordSpend(reqSpend, resSpend, (err) => { if (err) throw err; });
      assert.strictEqual(resSpend.statusCode, 200);
      assert.strictEqual(resSpend.body.data.qualified, true);
      assert.strictEqual(resSpend.body.data.recorded, true);
    });
  });
});
