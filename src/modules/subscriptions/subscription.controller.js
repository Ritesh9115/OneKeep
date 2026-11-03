// =========================================================================
// ONE KEEP — Vendor Subscriptions Express Controller (MOD-11)
// =========================================================================

const SubscriptionService = require('../../services/SubscriptionService');
const {
  uuidSchema,
  subscribeVendorSchema,
  updateSubscriptionSchema,
  listPlansQuerySchema,
} = require('./subscription.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class SubscriptionController {
  constructor(subscriptionService = null) {
    this.subscriptionService = subscriptionService || new SubscriptionService();

    this.listPlans = this.listPlans.bind(this);
    this.getPlan = this.getPlan.bind(this);
    this.subscribe = this.subscribe.bind(this);
    this.updateSubscription = this.updateSubscription.bind(this);
    this.getEntitlements = this.getEntitlements.bind(this);
  }

  /**
   * GET /api/v1/subscriptions/plans (API-SUB-01)
   */
  async listPlans(req, res, next) {
    try {
      const parsed = listPlansQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const plans = await this.subscriptionService.getSubscriptionPlans(parsed.data);
      return res.status(200).json(formatSuccessResponse(plans, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/subscriptions/plans/:id (API-SUB-02)
   */
  async getPlan(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid subscription plan ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const plan = await this.subscriptionService.getSubscriptionPlanById(req.params.id);
      return res.status(200).json(formatSuccessResponse(plan, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/subscriptions/vendor-subscriptions (API-SUB-03)
   */
  async subscribe(req, res, next) {
    try {
      const parsed = subscribeVendorSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const subscription = await this.subscriptionService.subscribeVendor(parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId || req.body.vendorId,
        role: req.user?.role,
      });

      return res.status(201).json(formatSuccessResponse(subscription, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/subscriptions/vendor-subscriptions/:id (API-SUB-04)
   */
  async updateSubscription(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid subscription ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateSubscriptionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const updated = await this.subscriptionService.updateVendorSubscription(req.params.id, parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(updated, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/subscriptions/entitlements
   */
  async getEntitlements(req, res, next) {
    try {
      const vendorId = req.user?.vendorId || req.query.vendorId;
      if (!vendorId) {
        throw new AppError('vendorId is required', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const entitlements = await this.subscriptionService.getVendorEntitlements(vendorId);
      return res.status(200).json(formatSuccessResponse(entitlements, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = SubscriptionController;

