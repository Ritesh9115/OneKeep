// =========================================================================
// WYNKIE — Coupon Engine Domain Service (Appendix D)
// Server-authoritative coupon validation, eligibility targeting,
// vendor vs platform discount attribution, and exact-paise largest-remainder
// allocation across eligible merchandise lines and vendor suborders.
// =========================================================================

const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { CouponRepository } = require('../../repositories');
const {
  toPaise,
  formatPaise,
  allocateProportionalPaise,
} = require('../../shared/utils/money');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const FORTY_EIGHT_HOURS_MS = 48 * 60 * 60 * 1000;

function normalizeUuidList(val) {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

/**
 * Pure Appendix D coupon evaluation against hydrated merchandise lines.
 * - Start time is inclusive (`startsAt <= now`); end time is exclusive (`now < endsAt`).
 * - Delivery fees, platform fees, and taxes on those fees are NEVER discounted.
 * - Combined minimum eligible subtotal spans all eligible lines across vendors.
 * - Vendor-funded discounts reduce vendor payout & group checkout platform-fee base;
 *   platform-funded (`ONE_KEEP`) discounts do NOT reduce vendor payout or group fee base.
 * - Deterministic largest-remainder integer paise allocation across eligible lines ONLY.
 *
 * @param {Object} params
 * @param {Object} params.campaign
 * @param {Object|null} [params.grant]
 * @param {Array<Object>} params.lineDetails
 * @param {Date} [params.now]
 * @param {number} [params.userRedemptionCount=0]
 * @param {number} [params.priorOrderCount=0]
 */
function evaluateCampaignForLines({
  campaign,
  grant = null,
  lineDetails = [],
  now = new Date(),
  userRedemptionCount = 0,
  priorOrderCount = 0,
}) {
  if (!campaign) {
    return {
      eligible: false,
      reasonCode: 'COUPON_NOT_FOUND',
      message: 'Coupon code not found.',
    };
  }

  // Merge snapshotted terms if evaluating via an already-issued active grant (Appendix D §1.4)
  const terms =
    grant && grant.campaignTermsSnapshot && typeof grant.campaignTermsSnapshot === 'object'
      ? { ...campaign, ...grant.campaignTermsSnapshot, id: campaign.id }
      : campaign;

  const grantStatus = grant?.status ? String(grant.status).toUpperCase() : null;
  if (grantStatus === 'SUSPENDED') {
    return {
      eligible: false,
      reasonCode: 'COUPON_SUSPENDED',
      message: 'This coupon is temporarily suspended pending verification.',
    };
  }
  if (grantStatus === 'REDEEMED') {
    return {
      eligible: false,
      reasonCode: 'COUPON_ALREADY_REDEEMED',
      message: 'You have already redeemed this coupon benefit.',
    };
  }
  if (grantStatus === 'REVOKED' || grantStatus === 'SUPERSEDED') {
    return {
      eligible: false,
      reasonCode: 'COUPON_UNAVAILABLE',
      message: 'This coupon is no longer active.',
    };
  }

  const startsAt = terms.startsAt ? new Date(terms.startsAt) : null;
  const endsAt = terms.endsAt ? new Date(terms.endsAt) : null;

  // Already-issued unexpired ACTIVE grants continue under snapshotted terms unless revoked (Appendix D §1.5)
  const hasIssuedActiveGrant = Boolean(
    grant &&
      grantStatus === 'ACTIVE' &&
      (!grant.expiresAt || new Date(grant.expiresAt) > now)
  );

  if (!hasIssuedActiveGrant) {
    if (String(campaign.status || '').toUpperCase() !== 'ACTIVE') {
      return {
        eligible: false,
        reasonCode: 'COUPON_INACTIVE',
        message: 'This coupon campaign is not currently active.',
      };
    }

    if (startsAt && now < startsAt) {
      return {
        eligible: false,
        reasonCode: 'COUPON_NOT_STARTED',
        message: 'This coupon is not active yet.',
      };
    }

    // End time is strictly EXCLUSIVE (`now >= endsAt` is expired per Appendix D §2.1)
    if (endsAt && now >= endsAt) {
      return {
        eligible: false,
        reasonCode: 'COUPON_EXPIRED',
        message: 'This coupon has expired.',
      };
    }

    if (
      campaign.maxRedemptions != null &&
      Number(campaign.redemptionCount || 0) >= Number(campaign.maxRedemptions)
    ) {
      return {
        eligible: false,
        reasonCode: 'COUPON_MAX_REDEMPTIONS_REACHED',
        message: 'This promotion has reached its maximum redemption limit.',
      };
    }
  } else if (grant.expiresAt && now >= new Date(grant.expiresAt)) {
    return {
      eligible: false,
      reasonCode: 'COUPON_EXPIRED',
      message: 'This coupon has expired.',
    };
  }

  const perCustomerLimit = Number(campaign.perCustomerLimit ?? 1);
  if (perCustomerLimit > 0 && userRedemptionCount >= perCustomerLimit) {
    return {
      eligible: false,
      reasonCode: 'COUPON_USAGE_LIMIT_REACHED',
      message: 'You have reached the usage limit for this coupon.',
    };
  }

  const cohort = String(terms.customerCohort || 'ALL').toUpperCase();
  if (cohort === 'NEW_CUSTOMERS' && Number(priorOrderCount || 0) > 0) {
    return {
      eligible: false,
      reasonCode: 'COUPON_COHORT_INELIGIBLE',
      message: 'This offer is only valid on your first order.',
    };
  }
  if (cohort === 'NEW_TO_STORE' && Number(priorOrderCount || 0) > 0) {
    return {
      eligible: false,
      reasonCode: 'COUPON_COHORT_INELIGIBLE',
      message: 'This offer is only valid on your first order at this store.',
    };
  }

  // Scope constraints: explicit vendor / category / listing targeting (Appendix D §2.4)
  const scopedVendorId = terms.vendorId || null;
  const eligibleVendorIds = normalizeUuidList(terms.eligibleVendorIds);
  const eligibleCategoryIds = normalizeUuidList(terms.eligibleCategoryIds);
  const eligibleListingIds = normalizeUuidList(terms.eligibleListingIds);
  const scopeType = String(terms.eligibilityScopeType || 'EXPLICIT').toUpperCase();

  const hasExplicitTargetList =
    Boolean(scopedVendorId) ||
    eligibleVendorIds.length > 0 ||
    eligibleCategoryIds.length > 0 ||
    eligibleListingIds.length > 0;

  if (scopeType === 'EXPLICIT' && !hasExplicitTargetList) {
    return {
      eligible: false,
      reasonCode: 'COUPON_NO_EXPLICIT_SCOPE',
      message: 'This campaign has no eligible items configured.',
    };
  }

  // Check stackWithVendorDiscount constraint
  const stackWithVendorDiscount = terms.stackWithVendorDiscount !== false;
  const existingPreCouponVendorDiscountPaise = lineDetails.reduce(
    (sum, line) => sum + Math.max(0, Number(line.preCouponVendorDiscountPaise || 0)),
    0
  );
  if (!stackWithVendorDiscount && existingPreCouponVendorDiscountPaise > 0) {
    return {
      eligible: false,
      reasonCode: 'CANNOT_STACK_WITH_VENDOR_DISCOUNT',
      message: 'This coupon cannot be combined with existing store item discounts.',
    };
  }

  // Identify strictly eligible merchandise lines
  const eligibleLines = [];
  let eligibleSubtotalPaise = 0;

  for (let i = 0; i < lineDetails.length; i++) {
    const line = lineDetails[i];
    const lineSubtotalPaise =
      line.subtotalPaise != null ? Math.round(Number(line.subtotalPaise)) : toPaise(line.subtotalAmount || 0);
    const linePreVendorDiscPaise = Math.max(0, Math.round(Number(line.preCouponVendorDiscountPaise || 0)));
    const effectiveLinePaise = Math.max(0, lineSubtotalPaise - linePreVendorDiscPaise);

    if (effectiveLinePaise <= 0) continue;

    if (scopedVendorId && line.vendorId !== scopedVendorId) continue;
    if (eligibleVendorIds.length > 0 && !eligibleVendorIds.includes(line.vendorId)) continue;
    if (eligibleCategoryIds.length > 0 && (!line.categoryId || !eligibleCategoryIds.includes(line.categoryId))) {
      continue;
    }
    if (eligibleListingIds.length > 0 && (!line.listingId || !eligibleListingIds.includes(line.listingId))) {
      continue;
    }

    eligibleSubtotalPaise += effectiveLinePaise;
    eligibleLines.push({
      lineIndex: i,
      listingId: line.listingId,
      listingVariantId: line.listingVariantId,
      vendorId: line.vendorId,
      branchId: line.branchId || null,
      eligiblePaise: effectiveLinePaise,
    });
  }

  if (eligibleLines.length === 0) {
    return {
      eligible: false,
      reasonCode: 'COUPON_NO_ELIGIBLE_ITEMS',
      message: 'This coupon does not apply to the items currently in your cart.',
    };
  }

  const minEligibleSubtotalPaise = Math.max(0, Math.round(Number(terms.minEligibleSubtotalPaise || 0)));
  if (eligibleSubtotalPaise < minEligibleSubtotalPaise) {
    const deficitPaise = minEligibleSubtotalPaise - eligibleSubtotalPaise;
    return {
      eligible: false,
      reasonCode: 'MIN_SUBTOTAL_NOT_MET',
      message: `Add ₹${formatPaise(deficitPaise)} more in eligible items (minimum ₹${formatPaise(
        minEligibleSubtotalPaise
      )}) to apply this coupon.`,
      minEligibleSubtotalAmount: formatPaise(minEligibleSubtotalPaise),
      eligibleSubtotalAmount: formatPaise(eligibleSubtotalPaise),
    };
  }

  // Discount computation in integer paise
  const discountType = String(terms.discountType || '').toUpperCase();
  const maxDiscountPaise = Math.max(0, Math.round(Number(terms.maxDiscountPaise || 0)));
  let rawDiscountPaise = 0;

  if (discountType === 'FIXED_AMOUNT') {
    rawDiscountPaise = Math.max(0, Math.round(Number(terms.fixedAmountPaise || 0)));
  } else if (discountType === 'PERCENTAGE') {
    const bps = Math.max(0, Math.round(Number(terms.percentageBasisPoints || 0)));
    rawDiscountPaise = Math.round((eligibleSubtotalPaise * bps) / 10000);
  } else {
    return {
      eligible: false,
      reasonCode: 'UNSUPPORTED_DISCOUNT_TYPE',
      message: 'Unsupported coupon discount type.',
    };
  }

  const cappedByCampaignPaise =
    maxDiscountPaise > 0 ? Math.min(rawDiscountPaise, maxDiscountPaise) : rawDiscountPaise;
  const discountPaise = Math.max(0, Math.min(cappedByCampaignPaise, eligibleSubtotalPaise));

  if (discountPaise <= 0) {
    return {
      eligible: false,
      reasonCode: 'ZERO_DISCOUNT',
      message: 'This coupon yields no additional savings on the current cart.',
    };
  }

  // Funding source attribution (Appendix D §1.8 & §6.3)
  const fundingSource = String(terms.fundingSource || 'ONE_KEEP').toUpperCase();
  let vendorDiscountPaise = 0;
  let platformCouponDiscountPaise = 0;

  if (fundingSource === 'VENDOR') {
    vendorDiscountPaise = discountPaise;
  } else if (fundingSource === 'MIXED') {
    vendorDiscountPaise = Math.floor(discountPaise / 2);
    platformCouponDiscountPaise = discountPaise - vendorDiscountPaise;
  } else {
    // ONE_KEEP (platform funded)
    platformCouponDiscountPaise = discountPaise;
  }

  // Budget capacity check for platform-funded portion
  if (!hasIssuedActiveGrant && campaign.totalBudgetPaise != null && platformCouponDiscountPaise > 0) {
    const committedPaise =
      Number(campaign.reservedBudgetPaise || 0) + Number(campaign.spentBudgetPaise || 0);
    if (committedPaise + platformCouponDiscountPaise > Number(campaign.totalBudgetPaise)) {
      return {
        eligible: false,
        reasonCode: 'COUPON_BUDGET_EXHAUSTED',
        message: 'This promotional budget has been fully claimed.',
      };
    }
  }

  // Deterministic largest-remainder integer paise allocation across eligible lines ONLY
  const weights = eligibleLines.map((el) => el.eligiblePaise);
  const vendorAllocPaiseList = allocateProportionalPaise(vendorDiscountPaise, weights);
  const platformAllocPaiseList = allocateProportionalPaise(platformCouponDiscountPaise, weights);

  const lineAllocations = lineDetails.map((_, idx) => ({
    lineIndex: idx,
    eligible: false,
    vendorDiscountPaise: 0,
    platformCouponDiscountPaise: 0,
    totalDiscountPaise: 0,
  }));

  const vendorBranchAllocations = new Map();

  for (let i = 0; i < eligibleLines.length; i++) {
    const el = eligibleLines[i];
    const vPaise = vendorAllocPaiseList[i] || 0;
    const pPaise = platformAllocPaiseList[i] || 0;

    lineAllocations[el.lineIndex] = {
      lineIndex: el.lineIndex,
      listingVariantId: el.listingVariantId,
      listingId: el.listingId,
      vendorId: el.vendorId,
      branchId: el.branchId,
      eligible: true,
      vendorDiscountPaise: vPaise,
      platformCouponDiscountPaise: pPaise,
      totalDiscountPaise: vPaise + pPaise,
    };

    const vbKey = `${el.vendorId}:${el.branchId || 'default'}`;
    if (!vendorBranchAllocations.has(vbKey)) {
      vendorBranchAllocations.set(vbKey, {
        vendorId: el.vendorId,
        branchId: el.branchId,
        vendorDiscountPaise: 0,
        platformCouponDiscountPaise: 0,
      });
    }
    const vb = vendorBranchAllocations.get(vbKey);
    vb.vendorDiscountPaise += vPaise;
    vb.platformCouponDiscountPaise += pPaise;
  }

  // Budget amount to lock on reservation (Appendix D §6.2: cap for percentage, fixed for fixed; ONE_KEEP share only)
  const maxPlatformReservePaise =
    fundingSource === 'VENDOR'
      ? 0
      : discountType === 'PERCENTAGE' && maxDiscountPaise > 0
      ? fundingSource === 'MIXED'
        ? Math.ceil(maxDiscountPaise / 2)
        : maxDiscountPaise
      : platformCouponDiscountPaise;

  return {
    eligible: true,
    reasonCode: 'APPLIED',
    message: `${terms.code || terms.name} applied: you save ₹${formatPaise(discountPaise)}`,
    campaignId: campaign.id,
    grantId: grant?.id || null,
    code: terms.code || campaign.code || null,
    campaignName: terms.name,
    fundingSource,
    termsVersion: terms.termsVersion || campaign.termsVersion || 1,
    validatedAt: now.toISOString(),
    eligibleSubtotalPaise,
    eligibleSubtotalAmount: formatPaise(eligibleSubtotalPaise),
    discountPaise,
    discountAmount: formatPaise(discountPaise),
    vendorDiscountPaise,
    vendorDiscountAmount: formatPaise(vendorDiscountPaise),
    platformCouponDiscountPaise,
    platformCouponDiscount: formatPaise(platformCouponDiscountPaise),
    reserveBudgetPaise: Math.max(platformCouponDiscountPaise, maxPlatformReservePaise),
    lineAllocations,
    vendorBranchAllocations,
  };
}

class CouponService {
  /**
   * @param {Object} [deps]
   * @param {CouponRepository} [deps.couponRepo]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.couponRepo = deps.couponRepo || new CouponRepository(prisma);
  }

  /**
   * Sanitize campaign for public/customer discovery. NEVER expose internal budget or reserve counters.
   *
   * @private
   */
  static _serializePublicCampaign(campaign, evaluation = null) {
    const discountLabel =
      campaign.discountType === 'PERCENTAGE'
        ? `${Number(campaign.percentageBasisPoints || 0) / 100}% OFF${
            campaign.maxDiscountPaise > 0 ? ` (up to ₹${formatPaise(campaign.maxDiscountPaise)})` : ''
          }`
        : `₹${formatPaise(campaign.fixedAmountPaise || 0)} OFF`;

    return {
      id: campaign.id,
      code: campaign.code,
      name: campaign.name,
      description: campaign.description || null,
      discountType: campaign.discountType,
      fundingSource: campaign.fundingSource,
      distributionMode: campaign.distributionMode,
      discountLabel,
      maxDiscountAmount: formatPaise(campaign.maxDiscountPaise || 0),
      minEligibleSubtotalAmount: formatPaise(campaign.minEligibleSubtotalPaise || 0),
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      vendorName: campaign.vendor?.tradeName || null,
      eligibleNow: evaluation ? Boolean(evaluation.eligible) : undefined,
      estimatedSavingsAmount: evaluation?.eligible ? evaluation.discountAmount : null,
      ineligibilityMessage: evaluation && !evaluation.eligible ? evaluation.message : null,
    };
  }

  /**
   * Hydrate line details directly from current user's cart when no explicit lines were provided.
   *
   * @private
   */
  async _loadLineDetailsForUser({ userId, cartId = null, items = null }) {
    const variantList = [];

    if (Array.isArray(items) && items.length > 0) {
      for (const it of items) {
        variantList.push({
          listingVariantId: it.listingVariantId,
          branchId: it.branchId || null,
          quantity: Number(it.quantity || 1),
        });
      }
    } else if (cartId || userId) {
      const cart = cartId
        ? await this.prisma.cart?.findUnique?.({
            where: { id: cartId },
            include: { items: true },
          })
        : await this.prisma.cart?.findFirst?.({
            where: { userId, status: 'ACTIVE' },
            include: { items: true },
          });

      if (cart?.items?.length) {
        for (const it of cart.items) {
          variantList.push({
            listingVariantId: it.listingVariantId,
            branchId: it.branchId || null,
            quantity: Number(it.quantity || 1),
          });
        }
      }
    }

    const lineDetails = [];
    const variants = await Promise.all(
      variantList.map((row) => this.prisma.listingVariant?.findUnique?.({
        where: { id: row.listingVariantId },
        include: {
          listing: {
            select: {
              id: true,
              vendorId: true,
              categoryId: true,
              title: true,
            },
          },
        },
      }))
    );
    for (const [rowIndex, row] of variantList.entries()) {
      const variant = variants[rowIndex];
      if (!variant || !variant.listing) continue;
      const subtotalPaise = Math.round(toPaise(variant.sellingPrice) * Number(row.quantity || 1));
      lineDetails.push({
        listingId: variant.listing.id,
        listingVariantId: variant.id,
        vendorId: variant.listing.vendorId,
        categoryId: variant.listing.categoryId || null,
        branchId: row.branchId,
        subtotalPaise,
        subtotalAmount: formatPaise(subtotalPaise),
      });
    }

    return lineDetails;
  }

  /**
   * Evaluate a promo code against pre-hydrated checkout/cart line items.
   */
  async evaluateCouponForLines({
    userId = null,
    couponCode,
    lineDetails = [],
    throwOnInvalid = false,
    tx = null,
  }) {
    const normalized = typeof couponCode === 'string' ? couponCode.trim().toUpperCase() : '';
    if (!normalized) {
      if (throwOnInvalid) {
        throw new AppError('Coupon code is required', 400, ErrorCodes.VALIDATION_ERROR);
      }
      return { eligible: false, reasonCode: 'COUPON_REQUIRED', message: 'Coupon code is required.' };
    }

    const now = new Date();
    const campaign = await this.couponRepo.findCampaignByCode(normalized, tx);
    if (!campaign) {
      if (throwOnInvalid) {
        throw new AppError(`Coupon code "${normalized}" is invalid or unavailable`, 400, ErrorCodes.BAD_REQUEST);
      }
      return {
        eligible: false,
        reasonCode: 'COUPON_NOT_FOUND',
        message: `Coupon code "${normalized}" was not found.`,
      };
    }

    const [grant, userRedemptionCount, priorOrderCount] = await Promise.all([
      userId
        ? this.couponRepo.findActiveGrantForCampaign({
            campaignId: campaign.id,
            userId,
            now,
            tx,
          })
        : Promise.resolve(null),
      userId
        ? this.couponRepo.countUserRedemptions({
            campaignId: campaign.id,
            userId,
            tx,
          })
        : Promise.resolve(0),
      ['NEW_CUSTOMERS', 'NEW_TO_STORE'].includes(String(campaign.customerCohort || 'ALL').toUpperCase()) && userId
        ? this.couponRepo.countUserPriorOrders({
            userId,
            vendorId:
              String(campaign.customerCohort || '').toUpperCase() === 'NEW_TO_STORE'
                ? campaign.vendorId || null
                : null,
            tx,
          })
        : Promise.resolve(0),
    ]);

    const evaluation = evaluateCampaignForLines({
      campaign,
      grant,
      lineDetails,
      now,
      userRedemptionCount,
      priorOrderCount,
    });

    if (!evaluation.eligible && throwOnInvalid) {
      throw new AppError(evaluation.message, 400, ErrorCodes.BAD_REQUEST, [
        { code: evaluation.reasonCode, message: evaluation.message },
      ]);
    }

    return {
      ...evaluation,
      campaign,
      grant,
    };
  }

  /**
   * List active customer-visible coupons with optional live cart eligibility preview.
   */
  async listAvailableCoupons({ userId = null, cartId = null } = {}) {
    const now = new Date();
    const [campaigns, lineDetails] = await Promise.all([
      this.couponRepo.findActiveCampaigns({ now }),
      userId ? this._loadLineDetailsForUser({ userId, cartId }) : Promise.resolve([]),
    ]);

    const publicCoupons = [];
    for (const campaign of campaigns) {
      if (!campaign.code && campaign.distributionMode !== 'AUTO_APPLY') continue;
      let evaluation = null;
      if (lineDetails.length > 0) {
        const [grant, redemptions, orders] = await Promise.all([
          userId
            ? this.couponRepo.findActiveGrantForCampaign({
                campaignId: campaign.id,
                userId,
                now,
              })
            : Promise.resolve(null),
          userId
            ? this.couponRepo.countUserRedemptions({ campaignId: campaign.id, userId })
            : Promise.resolve(0),
          userId && ['NEW_CUSTOMERS', 'NEW_TO_STORE'].includes(String(campaign.customerCohort || 'ALL').toUpperCase())
            ? this.couponRepo.countUserPriorOrders({
                userId,
                vendorId:
                  String(campaign.customerCohort || '').toUpperCase() === 'NEW_TO_STORE'
                    ? campaign.vendorId || null
                    : null,
              })
            : Promise.resolve(0),
        ]);
        evaluation = evaluateCampaignForLines({
          campaign,
          grant,
          lineDetails,
          now,
          userRedemptionCount: redemptions,
          priorOrderCount: orders,
        });
      }
      publicCoupons.push(CouponService._serializePublicCampaign(campaign, evaluation));
    }

    return { coupons: publicCoupons };
  }

  /**
   * List customer wallet grants sorted newest-first by issued_at (Appendix D §8.2–8.3).
   * Applies exact 48h pre-expiry reminder label ONLY on wallet cards and hides expired grants >30 days old.
   */
  async listCustomerWallet({ userId }) {
    if (!userId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const grants = await this.couponRepo.findUserGrants({ userId });

    const wallet = [];
    const history = [];

    for (const grant of grants) {
      const expiresAt = new Date(grant.expiresAt);
      const rawStatus = String(grant.status || 'ACTIVE').toUpperCase();
      let displayStatus = 'Active';
      let notice = null;

      if (rawStatus === 'REDEEMED') {
        displayStatus = 'Redeemed';
      } else if (rawStatus === 'EXPIRED' || (rawStatus === 'ACTIVE' && now >= expiresAt)) {
        displayStatus = 'Expired';
      } else if (rawStatus === 'SUSPENDED') {
        displayStatus = 'Unavailable';
        notice = 'Temporarily unavailable pending account/refund verification.';
      } else if (rawStatus === 'REVOKED' || rawStatus === 'SUPERSEDED') {
        displayStatus = 'Expired';
      }

      const msUntilExpiry = expiresAt.getTime() - now.getTime();
      const expiresSoon =
        displayStatus === 'Active' && msUntilExpiry > 0 && msUntilExpiry <= FORTY_EIGHT_HOURS_MS;

      const snap = grant.campaignTermsSnapshot || {};
      const item = {
        id: grant.id,
        campaignId: grant.campaignId,
        code: snap.code || grant.campaign?.code || null,
        name: snap.name || grant.campaign?.name || 'Promotional Benefit',
        discountType: snap.discountType || grant.campaign?.discountType,
        fundingSource: snap.fundingSource || grant.campaign?.fundingSource,
        maxDiscountAmount: formatPaise(snap.maxDiscountPaise || 0),
        minEligibleSubtotalAmount: formatPaise(snap.minEligibleSubtotalPaise || 0),
        status: displayStatus,
        expiresSoon,
        expiryWarning: expiresSoon ? 'Expires soon' : null,
        unavailableNotice: notice,
        issuedAt: grant.issuedAt,
        expiresAt: grant.expiresAt,
      };

      history.push(item);
      if (displayStatus === 'Active' || (displayStatus === 'Expired' && expiresAt >= thirtyDaysAgo)) {
        wallet.push(item);
      }
    }

    return { wallet, history };
  }

  /**
   * Claim a CLAIM_TO_WALLET or PROMO_CODE campaign to the authenticated customer's wallet.
   */
  async claimCouponToWallet({ userId, couponCode }) {
    if (!userId) {
      throw new AppError('Authentication required to claim a coupon', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const now = new Date();
    const campaign = await this.couponRepo.findCampaignByCode(couponCode);
    if (!campaign || campaign.status !== 'ACTIVE' || now < new Date(campaign.startsAt) || now >= new Date(campaign.endsAt)) {
      throw new AppError('This coupon is unavailable or has expired', 400, ErrorCodes.BAD_REQUEST);
    }

    const priorRedemptions = await this.couponRepo.countUserRedemptions({
      campaignId: campaign.id,
      userId,
    });
    if ((campaign.perCustomerLimit ?? 1) > 0 && priorRedemptions >= (campaign.perCustomerLimit ?? 1)) {
      throw new AppError('You have already used your limit for this coupon', 400, ErrorCodes.BAD_REQUEST);
    }

    const grant = await this.couponRepo.findOrCreateActiveGrant({
      campaign,
      userId,
      now,
    });

    return {
      grant,
      coupon: CouponService._serializePublicCampaign(campaign),
    };
  }

  /**
   * Validate a coupon code against user's active cart or explicit checkout items.
   */
  async validateCouponForUser({ userId, couponCode, cartId = null, items = null }) {
    const lineDetails = await this._loadLineDetailsForUser({ userId, cartId, items });
    if (lineDetails.length === 0) {
      return {
        eligible: false,
        reasonCode: 'EMPTY_CART',
        message: 'Add items to your cart before applying a coupon.',
      };
    }

    const result = await this.evaluateCouponForLines({
      userId,
      couponCode,
      lineDetails,
      throwOnInvalid: false,
    });

    return {
      eligible: Boolean(result.eligible),
      reasonCode: result.reasonCode,
      message: result.message,
      code: result.code || couponCode.trim().toUpperCase(),
      campaignId: result.campaignId || null,
      grantId: result.grantId || null,
      campaignName: result.campaignName || null,
      fundingSource: result.fundingSource || null,
      validatedAt: result.validatedAt || new Date().toISOString(),
      eligibleSubtotalAmount: result.eligibleSubtotalAmount || '0.00',
      discountAmount: result.discountAmount || '0.00',
      vendorDiscountAmount: result.vendorDiscountAmount || '0.00',
      platformCouponDiscount: result.platformCouponDiscount || '0.00',
      minEligibleSubtotalAmount: result.minEligibleSubtotalAmount || null,
    };
  }

  // =========================================================================
  // VENDOR COUPON MANAGEMENT (Phase 3A — Strict VENDOR Funding Isolation)
  // =========================================================================

  async listVendorCoupons(vendorId, { status = null, limit = 50, offset = 0 } = {}) {
    const where = { vendorId, fundingSource: 'VENDOR' };
    if (status) where.status = String(status).toUpperCase();

    const [items, total] = await Promise.all([
      this.prisma.couponCampaign.findMany({
        where,
        take: Number(limit) || 50,
        skip: Number(offset) || 0,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.couponCampaign.count({ where }),
    ]);

    return { items, total };
  }

  async createVendorCoupon(vendorId, data, actorUserId) {
    if (data.fundingSource && String(data.fundingSource).toUpperCase() !== 'VENDOR') {
      throw new AppError(
        'Vendors cannot create platform-funded coupons; fundingSource must be VENDOR.',
        403,
        ErrorCodes.FORBIDDEN
      );
    }

    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    if (endsAt <= startsAt) {
      throw new AppError('Coupon endsAt must be after startsAt', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const normalizedCode = String(data.code).trim().toUpperCase();
    const existing = await this.prisma.couponCampaign.findUnique({ where: { code: normalizedCode } });
    if (existing) {
      throw new AppError(`Coupon code ${normalizedCode} already exists`, 409, ErrorCodes.CONFLICT);
    }

    const campaign = await this.prisma.couponCampaign.create({
      data: {
        code: normalizedCode,
        name: data.name,
        description: data.description || null,
        status: data.status || 'ACTIVE',
        fundingSource: 'VENDOR',
        distributionMode: 'PROMO_CODE',
        discountType: data.discountType,
        fixedAmountPaise: data.discountType === 'FIXED_AMOUNT' ? data.fixedAmountPaise : null,
        percentageBasisPoints: data.discountType === 'PERCENTAGE' ? data.percentageBasisPoints : null,
        maxDiscountPaise: data.maxDiscountPaise,
        minEligibleSubtotalPaise: data.minEligibleSubtotalPaise ?? 0,
        maxRedemptions: data.maxRedemptions ?? null,
        perCustomerLimit: data.perCustomerLimit ?? 1,
        customerCohort: data.customerCohort || 'ALL',
        stackWithVendorDiscount: false,
        eligibilityScopeType: 'EXPLICIT',
        vendorId,
        eligibleVendorIds: [vendorId],
        eligibleCategoryIds: data.eligibleCategoryIds || [],
        eligibleListingIds: data.eligibleListingIds || [],
        startsAt,
        endsAt,
        createdByUserId: actorUserId || null,
      },
    });

    return campaign;
  }

  async updateVendorCouponStatus(vendorId, campaignId, { status }, actorUserId = null) {
    const campaign = await this.prisma.couponCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) {
      throw new AppError(`Coupon campaign ${campaignId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    if (campaign.vendorId !== vendorId || campaign.fundingSource !== 'VENDOR') {
      throw new AppError('Unauthorized: coupon does not belong to this vendor', 403, ErrorCodes.FORBIDDEN);
    }
    if (status === 'SUSPENDED') {
      throw new AppError('Only platform administrators can suspend a coupon', 403, ErrorCodes.FORBIDDEN);
    }

    return this.prisma.couponCampaign.update({
      where: { id: campaignId },
      data: { status },
    });
  }

  async getVendorCouponRedemptions(vendorId, campaignId, { limit = 50, offset = 0 } = {}) {
    const campaign = await this.prisma.couponCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) {
      throw new AppError(`Coupon campaign ${campaignId} not found`, 404, ErrorCodes.NOT_FOUND);
    }
    if (campaign.vendorId !== vendorId) {
      throw new AppError('Unauthorized: coupon does not belong to this vendor', 403, ErrorCodes.FORBIDDEN);
    }

    const [items, total] = await Promise.all([
      this.prisma.couponRedemption.findMany({
        where: { campaignId },
        take: Number(limit) || 50,
        skip: Number(offset) || 0,
        orderBy: { redeemedAt: 'desc' },
      }),
      this.prisma.couponRedemption.count({ where: { campaignId } }),
    ]);

    return {
      campaign: {
        id: campaign.id,
        code: campaign.code,
        name: campaign.name,
        status: campaign.status,
        redemptionCount: campaign.redemptionCount,
        maxRedemptions: campaign.maxRedemptions,
      },
      items,
      total,
    };
  }

  // =========================================================================
  // ADMIN PLATFORM COUPON & GOVERNANCE (CORE_ADMIN + MFA)
  // =========================================================================

  async listAdminCoupons({ status = null, fundingSource = null, limit = 50, offset = 0 } = {}) {
    const where = {};
    if (status) where.status = String(status).toUpperCase();
    if (fundingSource) where.fundingSource = String(fundingSource).toUpperCase();

    const [campaigns, total] = await Promise.all([
      this.prisma.couponCampaign.findMany({
        where,
        take: Number(limit) || 50,
        skip: Number(offset) || 0,
        orderBy: { createdAt: 'desc' },
        include: {
          vendor: { select: { id: true, tradeName: true } },
        },
      }),
      this.prisma.couponCampaign.count({ where }),
    ]);

    const items = campaigns.map((c) => {
      const ratio = c.maxRedemptions ? c.redemptionCount / c.maxRedemptions : 0;
      return {
        ...c,
        abuseSignals: {
          highVelocity: c.redemptionCount >= 50,
          nearExhaustion: Boolean(c.maxRedemptions && ratio >= 0.8),
          utilizationPercent: c.maxRedemptions ? Math.round(ratio * 100) : null,
        },
      };
    });

    return { items, total };
  }

  async createAdminPlatformCoupon(data, adminUserId) {
    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    if (endsAt <= startsAt) {
      throw new AppError('Coupon endsAt must be after startsAt', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const normalizedCode = String(data.code).trim().toUpperCase();
    const existing = await this.prisma.couponCampaign.findUnique({ where: { code: normalizedCode } });
    if (existing) {
      throw new AppError(`Coupon code ${normalizedCode} already exists`, 409, ErrorCodes.CONFLICT);
    }

    return this.prisma.couponCampaign.create({
      data: {
        code: normalizedCode,
        name: data.name,
        description: data.description || null,
        status: data.status || 'ACTIVE',
        fundingSource: 'ONE_KEEP',
        distributionMode: 'PROMO_CODE',
        discountType: data.discountType,
        fixedAmountPaise: data.discountType === 'FIXED_AMOUNT' ? data.fixedAmountPaise : null,
        percentageBasisPoints: data.discountType === 'PERCENTAGE' ? data.percentageBasisPoints : null,
        maxDiscountPaise: data.maxDiscountPaise,
        minEligibleSubtotalPaise: data.minEligibleSubtotalPaise ?? 0,
        totalBudgetPaise: data.totalBudgetPaise ?? null,
        maxRedemptions: data.maxRedemptions ?? null,
        perCustomerLimit: data.perCustomerLimit ?? 1,
        customerCohort: data.customerCohort || 'ALL',
        stackWithVendorDiscount: false,
        eligibilityScopeType: 'EXPLICIT',
        vendorId: null,
        eligibleVendorIds: data.eligibleVendorIds || [],
        eligibleCategoryIds: data.eligibleCategoryIds || [],
        eligibleListingIds: data.eligibleListingIds || [],
        startsAt,
        endsAt,
        createdByUserId: adminUserId,
        approvedByUserId: adminUserId,
        approvedAt: new Date(),
      },
    });
  }

  async updateAdminCouponStatus(campaignId, { status }) {
    const campaign = await this.prisma.couponCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) {
      throw new AppError(`Coupon campaign ${campaignId} not found`, 404, ErrorCodes.NOT_FOUND);
    }

    return this.prisma.couponCampaign.update({
      where: { id: campaignId },
      data: { status },
    });
  }
}

module.exports = {
  CouponService,
  evaluateCampaignForLines,
};
