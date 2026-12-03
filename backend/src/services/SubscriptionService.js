// =========================================================================
// ONE KEEP — Vendor Subscriptions Service (MOD-11)
// Enforces subscription entitlements, launch ₹0 pricing rule, and tier limits
// =========================================================================

const SubscriptionRepository = require('../repositories/SubscriptionRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const { Prisma } = require('@prisma/client');

class SubscriptionService {
  /**
   * @param {Object} [deps]
   * @param {SubscriptionRepository} [deps.subscriptionRepo]
   * @param {CacheService} [deps.cacheService]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor({
    subscriptionRepo = null,
    cacheService = null,
    prisma = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.subscriptionRepo = subscriptionRepo || new SubscriptionRepository(this.prisma);
    this.cacheService = cacheService || new CacheService();
  }

  /**
   * List available subscription plans (API-SUB-01).
   */
  async getSubscriptionPlans(query = {}) {
    const cacheKey = `subscriptions:plans:${JSON.stringify(query)}`;
    const cached = await this.cacheService.get(cacheKey);
    if (cached) return cached;

    const isActive = query.isActive !== undefined ? query.isActive === 'true' || query.isActive === true : true;
    const skip = Number(query.skip || 0);
    const take = Number(query.take || 50);

    const result = await this.subscriptionRepo.getSubscriptionPlans({ isActive, skip, take });
    await this.cacheService.set(cacheKey, result, 300); // 5 min TTL
    return result;
  }

  /**
   * Retrieve a single subscription plan by ID (API-SUB-02).
   */
  async getSubscriptionPlanById(planId) {
    const cacheKey = `subscriptions:plan:${planId}`;
    const cached = await this.cacheService.get(cacheKey);
    if (cached) return cached;

    const plan = await this.subscriptionRepo.getSubscriptionPlanById(planId);
    if (!plan) {
      throw new AppError(`Subscription plan ${planId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    await this.cacheService.set(cacheKey, plan, 300);
    return plan;
  }

  /**
   * Subscribe a vendor to a plan (API-SUB-03).
   *
   * BUSINESS INVARIANT / LAUNCH MONETIZATION RULE:
   * Vendor subscriptions must NOT be charged ₹999 at platform launch.
   * While the standard list price may be ₹999/month, the launch promotion grants a 100% discount,
   * setting the effective charge to ₹0.00. No external payment gateway / Cashfree recurring
   * transaction is invoked for ₹0 subscriptions.
   */
  async subscribeVendor(data, userContext = {}) {
    const vendorId = userContext.vendorId || data.vendorId;
    if (!vendorId) {
      throw new AppError('Vendor ID is required to create a subscription', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Role verification
    const isVendorOwner = Boolean(userContext.isCoreAdmin) || [
      'VENDOR_OWNER',
      'OWNER',
      'VENDOR_MANAGER',
      'STORE_MANAGER',
      'VENDOR_ADMIN',
      'CORE_ADMIN',
      'ADMIN',
      'SUPER_ADMIN',
    ].includes(userContext.role);
    if (!isVendorOwner) {
      throw new AppError('Unauthorized: Only vendor owners or platform admins can manage subscriptions', 403, ErrorCodes.FORBIDDEN);
    }

    const plan = await this.subscriptionRepo.getSubscriptionPlanById(data.planId);
    if (!plan) {
      throw new AppError(`Subscription plan ${data.planId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (!plan.isActive) {
      throw new AppError(`Subscription plan ${plan.name} is inactive`, 400, ErrorCodes.BAD_REQUEST);
    }

    // Server-side launch promotion control:
    // Configurable via process.env.LAUNCH_PROMO_ENABLED (defaults to true for launch phase)
    // List price: plan list price (e.g. ₹999).
    // Promotional discount: 100% list price discount during introductory launch.
    // Effective price: ₹0.00 during launch; full list price if launch promotion is explicitly disabled.
    const isLaunchPromo = process.env.LAUNCH_PROMO_ENABLED !== 'false';
    const listPrice = new Prisma.Decimal(plan.price);
    const promotionalDiscount = isLaunchPromo ? listPrice : new Prisma.Decimal('0.00');
    const effectivePrice = listPrice.minus(promotionalDiscount);

    const subscription = await this.subscriptionRepo.createVendorSubscription({
      vendorId,
      planId: plan.id,
      billingInterval: data.billingInterval || plan.billingInterval,
      status: 'ACTIVE',
      effectivePrice: effectivePrice.toFixed(2),
      currency: plan.currency || 'INR',
    });

    await this.cacheService.del(`subscriptions:vendor:${vendorId}`);
    return {
      ...subscription,
      pricingDetails: {
        listPrice: listPrice.toFixed(2),
        launchDiscountAmount: isLaunchPromo ? listPrice.toFixed(2) : '0.00',
        effectivePrice: effectivePrice.toFixed(2),
        currency: plan.currency || 'INR',
        isLaunchPromotionApplied: isLaunchPromo,
        cashfreeChargeInvoked: false,
      },
    };
  }

  /**
   * Update a vendor subscription (API-SUB-04).
   */
  async updateVendorSubscription(subscriptionId, data, userContext = {}) {
    const isVendorAdmin = Boolean(userContext.isCoreAdmin) || [
      'VENDOR_OWNER',
      'OWNER',
      'VENDOR_MANAGER',
      'STORE_MANAGER',
      'VENDOR_ADMIN',
      'CORE_ADMIN',
      'ADMIN',
      'SUPER_ADMIN',
    ].includes(userContext.role);
    if (!isVendorAdmin) {
      throw new AppError('Unauthorized: Only authorized vendor staff or admins can update subscriptions', 403, ErrorCodes.FORBIDDEN);
    }

    const updated = await this.subscriptionRepo.updateVendorSubscription({
      subscriptionId,
      vendorId: userContext.vendorId || null,
      cancelAtPeriodEnd: data.cancelAtPeriodEnd,
      status: data.status,
    });

    if (userContext.vendorId) {
      await this.cacheService.del(`subscriptions:vendor:${userContext.vendorId}`);
    }

    return updated;
  }

  /**
   * Check vendor entitlement limits against active subscription.
   */
  async getVendorEntitlements(vendorId) {
    const cacheKey = `subscriptions:entitlements:${vendorId}`;
    const cached = await this.cacheService.get(cacheKey);
    if (cached) return cached;

    const entitlements = await this.subscriptionRepo.checkVendorEntitlements(vendorId);
    await this.cacheService.set(cacheKey, entitlements, 60); // 60s TTL
    return entitlements;
  }
}

module.exports = SubscriptionService;

