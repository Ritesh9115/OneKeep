// =========================================================================
// ONE KEEP — Monetization Service: Verified Leads & Advertising (MOD-11)
// Enforces 1-to-1 lead charge idempotency, MRC ad viewability qualification,
// frequency capping, and concurrency-safe budget capping
// =========================================================================

const MonetizationRepository = require('../repositories/MonetizationRepository');
const { CacheService } = require('../infrastructure/cache/cache.service');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const { Prisma } = require('@prisma/client');

class MonetizationService {
  /**
   * @param {Object} [deps]
   * @param {MonetizationRepository} [deps.monetizationRepo]
   * @param {CacheService} [deps.cacheService]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor({
    monetizationRepo = null,
    cacheService = null,
    prisma = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.monetizationRepo = monetizationRepo || new MonetizationRepository(this.prisma);
    this.cacheService = cacheService || new CacheService();
  }

  // =========================================================================
  // 1. VERIFIED LEADS
  // =========================================================================

  /**
   * Create a verified lead inquiry with explicit customer consent (API-LED-01).
   */
  async createVerifiedLead(data, userContext = {}) {
    if (!data.consentGiven) {
      throw new AppError(
        'Statutory requirement: Explicit customer consent is required before transmitting inquiry details to vendor',
        400,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    if (!data.vendorId) {
      throw new AppError('vendorId is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    if (!data.customerName || !data.customerPhone) {
      throw new AppError('customerName and customerPhone are mandatory', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const cleanPhone = String(data.customerPhone).replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      throw new AppError('Invalid phone number format: Minimum 10 digits required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const customerId = userContext.userId || data.customerId;
    if (!customerId) {
      throw new AppError('Customer user identification is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const lead = await this.monetizationRepo.createLead({
      vendorId: data.vendorId,
      branchId: data.branchId || null,
      serviceOfferingId: data.serviceOfferingId || null,
      customerId,
      customerName: data.customerName,
      customerPhone: data.customerPhone,
      customerEmail: data.customerEmail || null,
      inquiryDetails: data.inquiryDetails,
      preferredDate: data.preferredDate || null,
      leadSource: data.leadSource || 'ORGANIC_SEARCH',
      consentGivenAt: new Date(),
    });

    await this.cacheService.delByPattern(`leads:vendor:${data.vendorId}*`);
    return lead;
  }

  /**
   * List verified leads with tenant isolation (API-LED-02).
   */
  async listVerifiedLeads(query = {}, userContext = {}) {
    const isVendorStaff = Boolean(userContext.vendorId);
    const isAdmin = Boolean(userContext.isCoreAdmin) || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);

    if (!isVendorStaff && !isAdmin) {
      throw new AppError('Unauthorized: Access restricted to authorized vendor staff or admins', 403, ErrorCodes.FORBIDDEN);
    }

    const vendorId = userContext.vendorId || query.vendorId;
    if (!vendorId) {
      throw new AppError('vendorId is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // Branch scoping for branch staff
    const branchId = userContext.branchId || query.branchId || null;

    const skip = Number(query.skip || 0);
    const take = Number(query.take || 20);

    return this.monetizationRepo.getLeads({
      vendorId,
      branchId,
      status: query.status || null,
      isCharged: query.isCharged !== undefined ? query.isCharged === 'true' || query.isCharged === true : null,
      startDate: query.startDate || null,
      endDate: query.endDate || null,
      skip,
      take,
    });
  }

  /**
   * Update lead disposition status (API-LED-03).
   */
  async updateLeadStatus(leadId, data, userContext = {}) {
    const lead = await this.monetizationRepo.getLeadById(leadId);
    if (!lead) {
      throw new AppError(`Verified lead ${leadId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const isAuthorizedVendor = userContext.vendorId === lead.vendorId;
    const isAdmin = Boolean(userContext.isCoreAdmin) || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(userContext.role);
    if (!isAuthorizedVendor && !isAdmin) {
      throw new AppError('Unauthorized: You do not have permission to manage this lead', 403, ErrorCodes.FORBIDDEN);
    }

    const updated = await this.monetizationRepo.updateLeadStatus({
      leadId,
      vendorId: userContext.vendorId || null,
      status: data.status,
    });

    await this.cacheService.delByPattern(`leads:vendor:${lead.vendorId}*`);
    return updated;
  }

  /**
   * Charge vendor for a verified lead with 1-to-1 idempotency (API-LED-04).
   */
  async chargeVerifiedLead(leadId, data = {}, userContext = {}) {
    const isVendorAdmin = Boolean(userContext.isCoreAdmin) || [
      'VENDOR_OWNER',
      'OWNER',
      'VENDOR_MANAGER',
      'STORE_MANAGER',
      'ADMIN',
      'SUPER_ADMIN',
      'CORE_ADMIN',
    ].includes(userContext.role);
    if (!isVendorAdmin) {
      throw new AppError('Unauthorized: Only authorized admin or vendor owner can charge leads', 403, ErrorCodes.FORBIDDEN);
    }

    const lead = await this.monetizationRepo.getLeadById(leadId);
    if (!lead) {
      throw new AppError(`Verified lead ${leadId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (userContext.vendorId && lead.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: Cross-tenant lead charge prohibited', 403, ErrorCodes.FORBIDDEN);
    }

    if (lead.status === 'SPAM') {
      throw new AppError('Cannot bill for leads marked as SPAM', 400, ErrorCodes.BAD_REQUEST);
    }

    const chargeAmount = data.chargeAmount || '50.00'; // Platform standard ₹50 per verified lead
    const currency = data.currency || 'INR';

    const chargeResult = await this.monetizationRepo.chargeLead({
      leadId,
      vendorId: userContext.vendorId || lead.vendorId,
      chargeAmount,
      currency,
    });

    await this.cacheService.delByPattern(`leads:vendor:${lead.vendorId}*`);
    return chargeResult;
  }

  // =========================================================================
  // 2. ADVERTISING & CAMPAIGNS
  // =========================================================================

  /**
   * Create an advertising campaign (API-ADV-01).
   */
  async createAdCampaign(data, userContext = {}) {
    const vendorId = userContext.vendorId || data.vendorId;
    if (!vendorId) {
      throw new AppError('vendorId is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const isVendorStaff = Boolean(userContext.isCoreAdmin) || [
      'VENDOR_OWNER',
      'OWNER',
      'VENDOR_MANAGER',
      'STORE_MANAGER',
      'VENDOR_ADMIN',
      'ADMIN',
      'SUPER_ADMIN',
      'CORE_ADMIN',
    ].includes(userContext.role);
    if (!isVendorStaff) {
      throw new AppError('Unauthorized: Only authorized vendor staff or admins can create ad campaigns', 403, ErrorCodes.FORBIDDEN);
    }

    const dailyBudget = new Prisma.Decimal(data.dailyBudget || '0.00');
    const totalBudget = new Prisma.Decimal(data.totalBudget || '0.00');

    if (dailyBudget.lte(0)) {
      throw new AppError('Daily budget must be strictly greater than 0', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (totalBudget.lt(dailyBudget)) {
      throw new AppError('Total budget cannot be less than daily budget', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const start = new Date(data.startDate);
    const end = new Date(data.endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError('Invalid startDate or endDate format', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (end < start) {
      throw new AppError('End date must be greater than or equal to start date', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const campaign = await this.monetizationRepo.createCampaign({
      vendorId,
      campaignName: data.campaignName,
      campaignType: data.campaignType || 'SPONSORED_LISTING',
      listingId: data.listingId || null,
      targetBranchId: data.targetBranchId || null,
      targetCategoryId: data.targetCategoryId || null,
      dailyBudget: dailyBudget.toFixed(2),
      totalBudget: totalBudget.toFixed(2),
      startDate: start,
      endDate: end,
      status: data.status || 'ACTIVE',
    });

    await this.cacheService.delByPattern(`ads:vendor:${vendorId}*`);
    return campaign;
  }

  /**
   * List advertising campaigns for a vendor (API-ADV-02).
   */
  async listAdCampaigns(query = {}, userContext = {}) {
    const isVendorStaff = Boolean(userContext.vendorId);
    const isAdmin = Boolean(userContext.isCoreAdmin) || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN', 'DISTRICT_ADMIN'].includes(userContext.role);

    if (!isVendorStaff && !isAdmin) {
      throw new AppError('Unauthorized: Access restricted to authorized vendor staff or admins', 403, ErrorCodes.FORBIDDEN);
    }

    const vendorId = userContext.vendorId || query.vendorId;
    if (!vendorId) {
      throw new AppError('vendorId is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const skip = Number(query.skip || 0);
    const take = Number(query.take || 20);

    return this.monetizationRepo.getCampaigns({
      vendorId,
      status: query.status || null,
      campaignType: query.campaignType || null,
      skip,
      take,
    });
  }

  /**
   * Retrieve a campaign by ID with metrics (API-ADV-02 sub-action).
   */
  async getAdCampaignById(campaignId, userContext = {}) {
    const campaign = await this.monetizationRepo.getCampaignById(campaignId);
    if (!campaign) {
      throw new AppError(`Ad campaign ${campaignId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (userContext.vendorId && campaign.vendorId !== userContext.vendorId) {
      throw new AppError('Unauthorized: Cross-tenant campaign access prohibited', 403, ErrorCodes.FORBIDDEN);
    }

    return campaign;
  }

  /**
   * Update an ad campaign (API-ADV-03).
   */
  async updateAdCampaign(campaignId, data, userContext = {}) {
    const campaign = await this.monetizationRepo.getCampaignById(campaignId);
    if (!campaign) {
      throw new AppError(`Ad campaign ${campaignId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    const isAuthorized =
      Boolean(userContext.isCoreAdmin) ||
      userContext.vendorId === campaign.vendorId ||
      ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(userContext.role);
    if (!isAuthorized) {
      throw new AppError('Unauthorized: You do not have permission to manage this campaign', 403, ErrorCodes.FORBIDDEN);
    }

    const updated = await this.monetizationRepo.updateCampaign({
      campaignId,
      vendorId: userContext.vendorId || null,
      campaignName: data.campaignName,
      status: data.status,
      dailyBudget: data.dailyBudget,
      totalBudget: data.totalBudget,
      endDate: data.endDate,
    });

    await this.cacheService.delByPattern(`ads:vendor:${campaign.vendorId}*`);
    return updated;
  }

  /**
   * Record qualified ad spend event with MRC standard viewability validation and frequency capping (API-ADV-04).
   *
   * MRC (Media Rating Council) STANDARD:
   * - Display impressions require at least 50% pixels visible in viewport for at least 1 continuous second.
   * - Video impressions require at least 50% pixels visible for at least 2 continuous seconds.
   *
   * FREQUENCY CAPPING:
   * - Maximum 3 impressions per unique user per 24 hours per campaign.
   */
  async recordAdSpend(campaignId, eventData, userContext = {}) {
    const campaign = await this.monetizationRepo.getCampaignById(campaignId);
    if (!campaign) {
      throw new AppError(`Ad campaign ${campaignId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    if (userContext && userContext.enforceOwnership) {
      if (!userContext.userId) {
        throw new AppError('Authentication required to record ad spend', 401, ErrorCodes.AUTH_REQUIRED);
      }
      const isCoreAdmin = Boolean(
        userContext.isCoreAdmin || ['CORE_ADMIN', 'ADMIN', 'SUPER_ADMIN'].includes(userContext.role)
      );
      if (!isCoreAdmin && (!userContext.vendorId || campaign.vendorId !== userContext.vendorId)) {
        throw new AppError(
          'Unauthorized: Cannot charge advertising budget of another vendor campaign',
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      if (campaign.status !== 'ACTIVE') {
        throw new AppError(
          `Cannot record spend for campaign in status ${campaign.status}`,
          400,
          ErrorCodes.BAD_REQUEST
        );
      }
    }

    const eventType = (eventData.eventType || 'IMPRESSION').toUpperCase();
    const idempotencyKey =
      eventData.idempotencyKey ||
      userContext?.idempotencyKey ||
      (eventType !== 'CLICK' ? eventData.eventId : null) ||
      null;
    if (idempotencyKey) {
      const spendDedupKey = `ads:spend:idemp:${campaignId}:${idempotencyKey}`;
      const seen = await this.cacheService.get(spendDedupKey);
      if (seen) {
        return {
          qualified: false,
          reason: 'DUPLICATE_EVENT',
          message: 'Duplicate ad spend event ignored (idempotency guard)',
          recorded: false,
        };
      }
      await this.cacheService.set(spendDedupKey, '1', 86400);
    }

    // 1. Impression Qualification (MRC viewability standard)
    if (eventType === 'IMPRESSION') {
      const visibilityPercent = Number(eventData.visibilityPercent !== undefined ? eventData.visibilityPercent : 100);
      const durationMs = Number(eventData.durationMs !== undefined ? eventData.durationMs : 1000);
      const isVideo = eventData.isVideo || false;
      const minDurationMs = isVideo ? 2000 : 1000;

      if (visibilityPercent < 50 || durationMs < minDurationMs) {
        return {
          qualified: false,
          reason: 'VIEWABILITY_THRESHOLD_NOT_MET',
          message: `Impression failed MRC qualification: Requires >=50% pixels (got ${visibilityPercent}%) and >=${minDurationMs}ms in view (got ${durationMs}ms)`,
          recorded: false,
        };
      }

      // 2. Frequency Capping Guard (Daily max 3, Rolling 7-day max 10)
      const userId = eventData.userId || userContext.userId;
      if (userId) {
        const todayStr = new Date().toISOString().split('T')[0];
        const freqDailyKey = `ads:freq:daily:${campaignId}:${userId}:${todayStr}`;
        const freq7dKey = `ads:freq:7d:${campaignId}:${userId}`;

        const dailyCount = await this.cacheService.get(freqDailyKey) || 0;
        if (Number(dailyCount) >= 3) {
          return {
            qualified: false,
            reason: 'FREQUENCY_CAP_EXCEEDED',
            capType: 'DAILY',
            message: `Daily frequency cap exceeded: Maximum 3 impressions per user per day allowed for campaign ${campaignId}`,
            recorded: false,
          };
        }

        const rolling7dCount = await this.cacheService.get(freq7dKey) || 0;
        if (Number(rolling7dCount) >= 10) {
          return {
            qualified: false,
            reason: 'FREQUENCY_CAP_EXCEEDED',
            capType: 'ROLLING_7_DAY',
            message: `Rolling 7-day frequency cap exceeded: Maximum 10 impressions per user per 7-day window allowed for campaign ${campaignId}`,
            recorded: false,
          };
        }

        // Increment user daily impression frequency (24h TTL)
        await this.cacheService.set(freqDailyKey, Number(dailyCount) + 1, 86400);
        // Increment user rolling 7-day frequency (7 days = 604800s TTL)
        await this.cacheService.set(freq7dKey, Number(rolling7dCount) + 1, 604800);
      }
    }

    // 2b. Click Validation & Deduplication Guard
    if (eventType === 'CLICK') {
      if (eventData.isBot) {
        return {
          qualified: false,
          reason: 'BOT_TRAFFIC_REJECTED',
          message: 'Automated bot traffic rejected from billing',
          recorded: false,
        };
      }

      const clickDedupeId = eventData.eventId || eventData.clickId;
      if (clickDedupeId) {
        const clickDedupKey = `ads:click:dedup:${campaignId}:${clickDedupeId}`;
        const alreadySeen = await this.cacheService.get(clickDedupKey);
        if (alreadySeen) {
          return {
            qualified: false,
            reason: 'DUPLICATE_CLICK',
            message: 'Duplicate click event deduplicated and rejected from double-billing',
            recorded: false,
          };
        }
        await this.cacheService.set(clickDedupKey, '1', 3600); // 1h dedupe window
      }
    }

    // 3. Compute cost per event based on approved pricing tariff (or configurable defaults)
    // Authoritative tariffs: Sponsored impression = ₹0.50, Click = ₹2.00, Conversion = ₹10.00
    const defaultImpressionRate = process.env.AD_IMPRESSION_RATE || '0.50';
    const defaultClickRate = process.env.AD_CLICK_RATE || '2.00';
    const defaultConversionRate = process.env.AD_CONVERSION_RATE || '10.00';

    let costAmount = eventData.costAmount;
    if (!costAmount) {
      if (eventType === 'IMPRESSION') costAmount = defaultImpressionRate;
      else if (eventType === 'CLICK') costAmount = defaultClickRate;
      else if (eventType === 'CONVERSION') costAmount = defaultConversionRate;
      else costAmount = '0.00';
    }

    // 4. Record spend in repository with concurrency-safe budget capping and daily ledger aggregation
    const result = await this.monetizationRepo.recordAdSpend({
      campaignId,
      eventType,
      costAmount,
      currency: campaign.currency || 'INR',
      eventDate: eventData.eventDate || new Date(),
    });

    return {
      qualified: true,
      recorded: true,
      ...result,
    };
  }
}

module.exports = MonetizationService;

