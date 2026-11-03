// =========================================================================
// ONE KEEP — Monetization (Leads & Advertising) Express Controller (MOD-11)
// =========================================================================

const MonetizationService = require('../../services/MonetizationService');
const {
  uuidSchema,
  createLeadSchema,
  listLeadsQuerySchema,
  updateLeadStatusSchema,
  chargeLeadSchema,
  createCampaignSchema,
  listCampaignsQuerySchema,
  updateCampaignSchema,
  recordAdSpendSchema,
} = require('./monetization.validation');
const { formatSuccessResponse } = require('../../shared/utils/responseFormatter');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class MonetizationController {
  constructor(monetizationService = null) {
    this.monetizationService = monetizationService || new MonetizationService();

    // Leads handlers
    this.createLead = this.createLead.bind(this);
    this.listLeads = this.listLeads.bind(this);
    this.updateLeadStatus = this.updateLeadStatus.bind(this);
    this.chargeLead = this.chargeLead.bind(this);

    // Advertising handlers
    this.createCampaign = this.createCampaign.bind(this);
    this.listCampaigns = this.listCampaigns.bind(this);
    this.getCampaign = this.getCampaign.bind(this);
    this.updateCampaign = this.updateCampaign.bind(this);
    this.recordSpend = this.recordSpend.bind(this);
  }

  // =========================================================================
  // 1. VERIFIED LEADS
  // =========================================================================

  /**
   * POST /api/v1/leads (API-LED-01)
   */
  async createLead(req, res, next) {
    try {
      const parsed = createLeadSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const lead = await this.monetizationService.createVerifiedLead(parsed.data, {
        userId: req.user?.id,
        role: req.user?.role,
      });

      return res.status(201).json(formatSuccessResponse(lead, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/leads (API-LED-02)
   */
  async listLeads(req, res, next) {
    try {
      const parsed = listLeadsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const leads = await this.monetizationService.listVerifiedLeads(parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        branchId: req.user?.branchId,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(leads, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/leads/:id/status (API-LED-03)
   */
  async updateLeadStatus(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid lead ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateLeadStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const updated = await this.monetizationService.updateLeadStatus(req.params.id, parsed.data, {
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
   * POST /api/v1/leads/:id/charge (API-LED-04)
   */
  async chargeLead(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid lead ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = chargeLeadSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const chargeResult = await this.monetizationService.chargeVerifiedLead(req.params.id, parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(chargeResult, req.id));
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 2. ADVERTISING & CAMPAIGNS
  // =========================================================================

  /**
   * POST /api/v1/advertising/campaigns (API-ADV-01)
   */
  async createCampaign(req, res, next) {
    try {
      const parsed = createCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const campaign = await this.monetizationService.createAdCampaign(parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(201).json(formatSuccessResponse(campaign, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/advertising/campaigns (API-ADV-02)
   */
  async listCampaigns(req, res, next) {
    try {
      const parsed = listCampaignsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const campaigns = await this.monetizationService.listAdCampaigns(parsed.data, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(campaigns, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/advertising/campaigns/:id (API-ADV-02 sub)
   */
  async getCampaign(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid campaign ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const campaign = await this.monetizationService.getAdCampaignById(req.params.id, {
        userId: req.user?.id,
        vendorId: req.user?.vendorId,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(campaign, req.id));
    } catch (err) {
      next(err);
    }
  }

  /**
   * PATCH /api/v1/advertising/campaigns/:id (API-ADV-03)
   */
  async updateCampaign(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid campaign ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = updateCampaignSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const updated = await this.monetizationService.updateAdCampaign(req.params.id, parsed.data, {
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
   * POST /api/v1/advertising/campaigns/:id/spend (API-ADV-04)
   */
  async recordSpend(req, res, next) {
    try {
      const paramCheck = uuidSchema.safeParse(req.params.id);
      if (!paramCheck.success) {
        throw new AppError('Invalid campaign ID format', 400, ErrorCodes.VALIDATION_ERROR);
      }

      const parsed = recordAdSpendSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('Validation failed', 400, ErrorCodes.VALIDATION_ERROR, parsed.error.issues);
      }

      const result = await this.monetizationService.recordAdSpend(req.params.id, parsed.data, {
        userId: req.user?.id,
        role: req.user?.role,
      });

      return res.status(200).json(formatSuccessResponse(result, req.id));
    } catch (err) {
      next(err);
    }
  }
}

module.exports = MonetizationController;

