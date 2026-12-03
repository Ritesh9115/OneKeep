// =========================================================================
// WYNKIE — Phase 5: Group Commerce Controller
// =========================================================================

const GroupCommerceService = require('./groupCommerce.service');
const {
  uuidSchema,
  createGroupCartSchema,
  createInviteSchema,
  respondInviteSchema,
  removeMemberSchema,
  addGroupCartItemSchema,
  updateGroupCartItemSchema,
  removeGroupCartItemSchema,
  sendGroupMessageSchema,
  reportGroupContentSchema,
  initiateGroupCheckoutSchema,
  initiateContributionPaymentSchema,
  reviseCheckoutSchema,
  confirmRevisionSchema,
  vendorCommitmentSchema,
  adminModerationSchema,
} = require('./groupCommerce.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class GroupCommerceController {
  constructor(service = null) {
    this.service = service || new GroupCommerceService();
    for (const fn of [
      'createGroupCart',
      'listMyGroupCarts',
      'getGroupCartDetails',
      'createInvite',
      'respondToInvite',
      'leaveGroup',
      'removeMember',
      'addCartItem',
      'updateCartItem',
      'removeCartItem',
      'getGroupMessages',
      'sendGroupMessage',
      'reportGroupContent',
      'initiateGroupCheckout',
      'initiateContributionPayment',
      'handleContributionWebhook',
      'reviseGroupCheckout',
      'confirmRevisedContribution',
      'updateVendorCommitment',
      'getAdminOverview',
      'moderateReport',
    ]) {
      this[fn] = this[fn].bind(this);
    }
  }

  _validateUuid(val, name = 'id') {
    if (!uuidSchema.safeParse(val).success) {
      throw new AppError(`Invalid ${name}`, 400, ErrorCodes.VALIDATION_ERROR);
    }
  }

  async createGroupCart(req, res, next) {
    try {
      const parsed = createGroupCartSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.createGroupCart(parsed.data, req.auth.userId);
      return res.status(201).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async listMyGroupCarts(req, res, next) {
    try {
      const groupCarts = await this.service.listMyGroupCarts(req.auth.userId);
      return res.status(200).json(formatSuccessResponse({ groupCarts }, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getGroupCartDetails(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const data = await this.service.getGroupCartDetails(req.params.groupCartId, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async createInvite(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const parsed = createInviteSchema.safeParse(req.body || {});
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.createInvite(req.params.groupCartId, parsed.data, req.auth.userId);
      return res.status(201).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async respondToInvite(req, res, next) {
    try {
      const parsed = respondInviteSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.respondToInvite(parsed.data, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async leaveGroup(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const data = await this.service.leaveGroup(req.params.groupCartId, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async removeMember(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      this._validateUuid(req.params.userId, 'userId');
      const parsed = removeMemberSchema.safeParse(req.body || {});
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.removeMember(req.params.groupCartId, req.params.userId, parsed.data, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async addCartItem(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const parsed = addGroupCartItemSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.addCartItem(req.params.groupCartId, parsed.data, req.auth.userId);
      return res.status(201).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async updateCartItem(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      this._validateUuid(req.params.itemId, 'itemId');
      const parsed = updateGroupCartItemSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.updateCartItem(req.params.groupCartId, req.params.itemId, parsed.data, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async removeCartItem(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      this._validateUuid(req.params.itemId, 'itemId');
      const parsed = removeGroupCartItemSchema.safeParse({
        expectedVersion: req.body?.expectedVersion ?? req.query?.expectedVersion,
      });
      if (!parsed.success) throw new AppError('expectedVersion is required to remove cart item', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.removeCartItem(req.params.groupCartId, req.params.itemId, parsed.data, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getGroupMessages(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const data = await this.service.getGroupMessages(req.params.groupCartId, req.auth.userId, {
        limit: req.query.limit,
        cursor: req.query.cursor,
      });
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async sendGroupMessage(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const parsed = sendGroupMessageSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.sendGroupMessage(req.params.groupCartId, parsed.data, req.auth.userId);
      return res.status(201).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async reportGroupContent(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const parsed = reportGroupContentSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.reportGroupContent(req.params.groupCartId, parsed.data, req.auth.userId);
      return res.status(201).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async initiateGroupCheckout(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const parsed = initiateGroupCheckoutSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.initiateGroupCheckout(req.params.groupCartId, parsed.data, req.auth.userId);
      return res.status(data.isDuplicate ? 200 : 201).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async initiateContributionPayment(req, res, next) {
    try {
      this._validateUuid(req.params.contributionId, 'contributionId');
      const parsed = initiateContributionPaymentSchema.safeParse(req.body || {});
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.initiateContributionPayment(req.params.contributionId, parsed.data, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async handleContributionWebhook(req, res, next) {
    try {
      const signature = req.headers['x-webhook-signature'] || req.headers['X-Webhook-Signature'] || null;
      const timestamp = req.headers['x-webhook-timestamp'] || req.headers['X-Webhook-Timestamp'] || null;
      if (!req.rawBody || !signature || !timestamp) {
        throw new AppError('Missing Cashfree webhook signature, timestamp, or raw body', 401, ErrorCodes.UNAUTHORIZED);
      }
      const orderId = req.body?.data?.order?.order_id || req.body?.order_id || req.body?.gatewayOrderId;
      const paymentId = req.body?.data?.payment?.cf_payment_id || req.body?.payment_id || null;
      const status = String(req.body?.data?.payment?.payment_status || req.body?.status || 'SUCCESS').toUpperCase();
      const amount = req.body?.data?.payment?.payment_amount ?? req.body?.data?.order?.order_amount ?? req.body?.amount ?? null;
      const currency = req.body?.data?.payment?.payment_currency || req.body?.data?.order?.order_currency || req.body?.currency || 'INR';

      const data = await this.service.verifyContributionWebhook({
        gatewayOrderId: orderId,
        gatewayPaymentId: paymentId ? String(paymentId) : null,
        amount,
        currency,
        status,
        rawBody: req.rawBody,
        signature,
        timestamp,
        headers: req.headers,
      });
      return res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async reviseGroupCheckout(req, res, next) {
    try {
      this._validateUuid(req.params.groupCartId, 'groupCartId');
      const parsed = reviseCheckoutSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.reviseGroupCheckout(req.params.groupCartId, parsed.data, req.auth.userId);
      return res.status(data.isDuplicate ? 200 : 201).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async confirmRevisedContribution(req, res, next) {
    try {
      this._validateUuid(req.params.contributionId, 'contributionId');
      const parsed = confirmRevisionSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.confirmRevisedContribution(req.params.contributionId, parsed.data, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async updateVendorCommitment(req, res, next) {
    try {
      this._validateUuid(req.params.vendorOrderId, 'vendorOrderId');
      const parsed = vendorCommitmentSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.updateVendorGroupOrderCommitment(req.params.vendorOrderId, parsed.data, {
        vendorId: req.vendorScopeId,
        userId: req.auth.userId,
      });
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async getAdminOverview(req, res, next) {
    try {
      const data = await this.service.getAdminGroupOverview();
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }

  async moderateReport(req, res, next) {
    try {
      this._validateUuid(req.params.reportId, 'reportId');
      const parsed = adminModerationSchema.safeParse(req.body);
      if (!parsed.success) throw new AppError('Validation failed', 422, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      const data = await this.service.moderateGroupReport(req.params.reportId, parsed.data, req.auth.userId);
      return res.status(200).json(formatSuccessResponse(data, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = GroupCommerceController;
