// =========================================================================
// ONE KEEP — Vendor Subscriptions & Entitlements Repository (MOD-11)
// Manages subscription tiers, vendor subscriptions, and entitlements
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');

class SubscriptionRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * List all subscription plans with optional active filter.
   */
  async getSubscriptionPlans({ isActive = true, skip = 0, take = 50 } = {}) {
    const where = {};
    if (isActive !== null && isActive !== undefined) {
      where.isActive = isActive;
    }

    const [plans, totalCount] = await Promise.all([
      this.prisma.subscriptionPlan.findMany({
        where,
        orderBy: { price: 'asc' },
        skip,
        take,
      }),
      this.prisma.subscriptionPlan.count({ where }),
    ]);

    return { plans, totalCount };
  }

  /**
   * Retrieve a single subscription plan by ID.
   */
  async getSubscriptionPlanById(id) {
    return this.prisma.subscriptionPlan.findUnique({
      where: { id },
    });
  }

  /**
   * Retrieve a subscription plan by unique plan code (e.g. 'FREE_TIER', 'STARTER', 'GROWTH', 'ENTERPRISE').
   */
  async getSubscriptionPlanByCode(planCode) {
    return this.prisma.subscriptionPlan.findUnique({
      where: { planCode },
    });
  }

  /**
   * Create a new subscription plan (Admin only).
   */
  async createSubscriptionPlan({
    planCode,
    name,
    description = null,
    billingInterval = 'MONTHLY',
    price,
    currency = 'INR',
    maxListings = 50,
    maxBranches = 1,
    commissionDiscountRate = '0.0000',
    featuresJson = {},
    isActive = true,
  }) {
    const discountDecimal = new Prisma.Decimal(commissionDiscountRate || '0.0000');
    if (discountDecimal.lt(0) || discountDecimal.gt(1)) {
      throw new Error('Commission discount rate must be between 0 and 1');
    }

    return this.prisma.subscriptionPlan.create({
      data: {
        planCode,
        name,
        description,
        billingInterval,
        price: new Prisma.Decimal(price),
        currency,
        maxListings,
        maxBranches,
        commissionDiscountRate: discountDecimal,
        featuresJson,
        isActive,
      },
    });
  }

  /**
   * Retrieve current active subscription for a vendor.
   */
  async getActiveVendorSubscription(vendorId) {
    return this.prisma.vendorSubscription.findFirst({
      where: {
        vendorId,
        status: { in: ['TRIAL', 'ACTIVE'] },
        currentPeriodEnd: { gte: new Date() },
      },
      include: {
        plan: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * List subscriptions for a vendor.
   */
  async getVendorSubscriptions(vendorId, { skip = 0, take = 20 } = {}) {
    const where = { vendorId };
    const [subscriptions, totalCount] = await Promise.all([
      this.prisma.vendorSubscription.findMany({
        where,
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.vendorSubscription.count({ where }),
    ]);

    return { subscriptions, totalCount };
  }

  /**
   * Subscribe a vendor to a plan with transaction safety and concurrency check.
   */
  async createVendorSubscription({
    vendorId,
    planId,
    billingInterval = 'MONTHLY',
    status = 'ACTIVE',
    effectivePrice = '0.00',
    currency = 'INR',
    now = new Date(),
    externalSubscriptionId = null,
  }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Verify vendor exists
      const vendor = await tx.vendor.findUnique({
        where: { id: vendorId },
      });
      if (!vendor) {
        throw new Error(`Vendor ${vendorId} not found`);
      }

      // 2. Verify plan exists and is active
      const plan = await tx.subscriptionPlan.findUnique({
        where: { id: planId },
      });
      if (!plan) {
        throw new Error(`Subscription plan ${planId} not found`);
      }
      if (!plan.isActive) {
        throw new Error(`Subscription plan ${plan.name} (${plan.planCode}) is inactive`);
      }

      // 3. Check for existing active subscription
      const existing = await tx.vendorSubscription.findFirst({
        where: {
          vendorId,
          status: { in: ['TRIAL', 'ACTIVE'] },
          currentPeriodEnd: { gte: now },
        },
        include: { plan: true },
      });

      // Calculate period end based on billing interval
      const periodStart = now;
      const periodEnd = new Date(now.getTime());
      const interval = billingInterval || plan.billingInterval;

      if (interval === 'ANNUAL') {
        periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      } else if (interval === 'QUARTERLY') {
        periodEnd.setMonth(periodEnd.getMonth() + 3);
      } else {
        // Default MONTHLY
        periodEnd.setMonth(periodEnd.getMonth() + 1);
      }

      // If an existing subscription exists, transition it to EXPIRED upon upgrade/downgrade
      if (existing) {
        await tx.vendorSubscription.update({
          where: { id: existing.id },
          data: {
            status: 'EXPIRED',
            cancelAtPeriodEnd: true,
          },
        });
      }

      // Generate unique external ID if not supplied
      const extSubId =
        externalSubscriptionId ||
        `SUB-${vendorId.slice(0, 8)}-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

      // Create new active subscription
      return tx.vendorSubscription.create({
        data: {
          vendorId,
          planId,
          status,
          currentPeriodStart: periodStart,
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
          externalSubscriptionId: extSubId,
        },
        include: {
          plan: true,
        },
      });
    });
  }

  /**
   * Update a vendor subscription (e.g. cancel at period end, update status).
   */
  async updateVendorSubscription({
    subscriptionId,
    vendorId,
    cancelAtPeriodEnd = undefined,
    status = undefined,
  }) {
    return this.prisma.$transaction(async (tx) => {
      const sub = await tx.vendorSubscription.findUnique({
        where: { id: subscriptionId },
        include: { plan: true },
      });

      if (!sub) {
        throw new Error(`Subscription ${subscriptionId} not found`);
      }

      if (vendorId && sub.vendorId !== vendorId) {
        throw new Error(`Subscription ${subscriptionId} does not belong to vendor ${vendorId}`);
      }

      const updateData = {};
      if (cancelAtPeriodEnd !== undefined) {
        updateData.cancelAtPeriodEnd = Boolean(cancelAtPeriodEnd);
      }

      if (status !== undefined) {
        const validStatuses = ['TRIAL', 'ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED'];
        if (!validStatuses.includes(status)) {
          throw new Error(`Invalid subscription status: ${status}`);
        }
        updateData.status = status;
        if (status === 'CANCELLED') {
          updateData.cancelAtPeriodEnd = true;
        }
      }

      return tx.vendorSubscription.update({
        where: { id: subscriptionId },
        data: updateData,
        include: { plan: true },
      });
    });
  }

  /**
   * Check entitlement limits for a vendor against active subscription.
   */
  async checkVendorEntitlements(vendorId) {
    const activeSub = await this.getActiveVendorSubscription(vendorId);

    // Default basic tier entitlements if no active paid subscription exists
    const limits = activeSub?.plan || {
      planCode: 'FREE_TIER',
      name: 'Default Basic Tier',
      maxListings: 20,
      maxBranches: 1,
      commissionDiscountRate: new Prisma.Decimal('0.0000'),
    };

    let listingCount = 0;
    let branchCount = 0;

    if (this.prisma.vendorListing?.count) {
      listingCount = await this.prisma.vendorListing.count({
        where: { vendorId, listingStatus: { not: 'ARCHIVED' } },
      });
    }
    if (this.prisma.vendorBranch?.count) {
      branchCount = await this.prisma.vendorBranch.count({
        where: { vendorId, isActive: true },
      });
    }

    return {
      activeSubscription: activeSub,
      limits: {
        maxListings: limits.maxListings,
        maxBranches: limits.maxBranches,
        commissionDiscountRate: limits.commissionDiscountRate,
      },
      usage: {
        listingCount,
        branchCount,
      },
      canAddListing: listingCount < limits.maxListings,
      canAddBranch: branchCount < limits.maxBranches,
    };
  }

  /**
   * Backward-compatible alias for Part 3 test suite
   */
  async verifyVendorEntitlements(vendorId) {
    const res = await this.checkVendorEntitlements(vendorId);
    return {
      isSubscribed: Boolean(res.activeSubscription),
      planCode: res.activeSubscription?.plan?.planCode || 'FREE_TIER',
      maxBranches: res.limits.maxBranches,
      maxListings: res.limits.maxListings,
      commissionDiscountRate: new Prisma.Decimal(res.limits.commissionDiscountRate || '0.0000').toFixed(4),
    };
  }
}

module.exports = SubscriptionRepository;
