// =========================================================================
// WYNKIE — Checkout Domain Service (Part 6)
// Server-authoritative quotes, multi-vendor/branch grouping,
// PostGIS delivery validation, and atomic stock reservations
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const {
  CheckoutRepository,
  InventoryRepository,
  SpatialRepository,
  OrderRepository,
  CouponRepository,
} = require('../../repositories');
const { CouponService } = require('../coupons/coupon.service');
const DeliveryFeeRuleRepository = require('../../repositories/DeliveryFeeRuleRepository');
const { toPaise, formatPaise } = require('../../shared/utils/money');
const { resolveListingThumbnail } = require('../../shared/utils/mediaUrl');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const SELLABLE_LISTING_STATUSES = ['ACTIVE', 'PUBLISHED'];

class CheckoutService {
  /**
   * @param {Object} [deps]
   * @param {CheckoutRepository} [deps.checkoutRepo]
   * @param {InventoryRepository} [deps.inventoryRepo]
   * @param {SpatialRepository} [deps.spatialRepo]
   * @param {OrderRepository} [deps.orderRepo]
   * @param {DeliveryFeeRuleRepository} [deps.deliveryFeeRuleRepo]
   * @param {CouponRepository} [deps.couponRepo]
   * @param {Object} [deps.couponService]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.checkoutRepo = deps.checkoutRepo || new CheckoutRepository(prisma);
    this.inventoryRepo = deps.inventoryRepo || new InventoryRepository(prisma);
    this.spatialRepo = deps.spatialRepo || new SpatialRepository(prisma);
    this.orderRepo = deps.orderRepo || new OrderRepository(prisma);
    this.deliveryFeeRuleRepo = deps.deliveryFeeRuleRepo || new DeliveryFeeRuleRepository(prisma);
    this.couponRepo = deps.couponRepo || new CouponRepository(prisma);
    this.couponService =
      deps.couponService || new CouponService({ prisma, couponRepo: this.couponRepo });
  }

  /**
   * Resolves checkout items and source cart metadata from explicit list or active cart.
   *
   * @private
   */
  async _resolveCheckoutContext({ userId, cartId, items }) {
    if (items && Array.isArray(items) && items.length > 0) {
      return {
        items,
        resolvedCartId: cartId || null,
        appliedCouponCode: null,
        appliedCouponCampaignId: null,
        cartType: 'DIRECT',
      };
    }

    const cartInclude = {
      items: {
        include: {
          listingVariant: {
            include: { listing: { select: { vendorId: true, title: true } } },
          },
        },
      },
    };

    if (cartId) {
      const cart = await this.prisma.cart.findUnique({
        where: { id: cartId },
        include: cartInclude,
      });

      if (!cart) {
        throw new AppError('Cart not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (cart.userId && userId && cart.userId !== userId) {
        throw new AppError('Access denied to cart', 403, ErrorCodes.FORBIDDEN);
      }
      if (cart.items.length === 0) {
        throw new AppError('Cart is empty', 400, ErrorCodes.BAD_REQUEST);
      }

      return {
        items: cart.items.map((ci) => ({
          listingVariantId: ci.listingVariantId,
          branchId: ci.branchId,
          vendorId: ci.listingVariant?.listing?.vendorId,
          quantity: ci.quantity,
          selectedOptions: ci.selectedOptions || null,
        })),
        resolvedCartId: cart.id,
        appliedCouponCode: cart.appliedCouponCode || null,
        appliedCouponCampaignId: cart.appliedCouponCampaignId || null,
        cartType: cart.cartType || 'PERSONAL',
      };
    }

    // Default: find user's active cart
    if (userId) {
      const cart = await this.prisma.cart.findFirst({
        where: { userId, status: 'ACTIVE' },
        include: cartInclude,
      });

      if (!cart || cart.items.length === 0) {
        throw new AppError('No items in cart for checkout', 400, ErrorCodes.BAD_REQUEST);
      }

      return {
        items: cart.items.map((ci) => ({
          listingVariantId: ci.listingVariantId,
          branchId: ci.branchId,
          vendorId: ci.listingVariant?.listing?.vendorId,
          quantity: ci.quantity,
          selectedOptions: ci.selectedOptions || null,
        })),
        resolvedCartId: cart.id,
        appliedCouponCode: cart.appliedCouponCode || null,
        appliedCouponCampaignId: cart.appliedCouponCampaignId || null,
        cartType: cart.cartType || 'PERSONAL',
      };
    }

    throw new AppError('No items provided for checkout', 400, ErrorCodes.BAD_REQUEST);
  }

  /**
   * Resolves checkout items from explicit list or active cart.
   *
   * @private
   */
  async _resolveCheckoutItems({ userId, cartId, items }) {
    const context = await this._resolveCheckoutContext({ userId, cartId, items });
    return context.items;
  }

  /**
   * Calculates a server-authoritative checkout quote.
   * Groups items by (vendorId, branchId) and computes delivery coverage, packaging, and fees.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.cartId]
   * @param {Array<Object>} [params.items]
   * @param {string} [params.shippingAddressId]
   * @param {number} [params.destinationLatitude]
   * @param {number} [params.destinationLongitude]
   * @param {string} [params.couponCode]
   */
  async getQuote({
    userId,
    cartId = null,
    items = null,
    shippingAddressId = null,
    destinationLatitude = null,
    destinationLongitude = null,
    couponCode = null,
    includeCouponMeta = false,
  }) {
    const context = await this._resolveCheckoutContext({ userId, cartId, items });
    const resolvedItems = context.items;

    // 1. Resolve delivery location coordinates
    let targetLat = destinationLatitude;
    let targetLng = destinationLongitude;
    let shippingAddress = null;

    if (shippingAddressId) {
      shippingAddress = await this.prisma.userAddress.findFirst({
        where: { id: shippingAddressId, userId },
      });
      if (!shippingAddress) {
        throw new AppError('Shipping address not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (shippingAddress.latitude != null && shippingAddress.longitude != null) {
        targetLat = Number(shippingAddress.latitude);
        targetLng = Number(shippingAddress.longitude);
      }
    }

    // 2. Hydrate variants and validate active status
    const lineDetails = [];
    let subtotalPaise = 0;
    let totalPackagingPaise = 0;

    // Issued together so Prisma can batch them, instead of one round trip per cart line
    const variants = await Promise.all(
      resolvedItems.map((item) => this.prisma.listingVariant.findUnique({
        where: { id: item.listingVariantId },
        include: {
          listing: {
            select: {
              id: true,
              vendorId: true,
              categoryId: true,
              title: true,
              listingStatus: true,
              vendor: {
                select: {
                  id: true,
                  tradeName: true,
                  legalName: true,
                },
              },
              media: {
                orderBy: { displayOrder: 'asc' },
                take: 2,
                include: {
                  mediaAsset: {
                    select: {
                      id: true,
                      s3Key: true,
                      mimeType: true,
                      derivatives: { select: { variantType: true, s3Key: true, mimeType: true } },
                    },
                  },
                },
              },
              catalogProduct: {
                select: {
                  id: true,
                  primaryMedia: {
                    select: {
                      id: true,
                      s3Key: true,
                      mimeType: true,
                      derivatives: { select: { variantType: true, s3Key: true, mimeType: true } },
                    },
                  },
                  productMedia: {
                    orderBy: { displayOrder: 'asc' },
                    take: 1,
                    include: {
                      mediaAsset: { select: { id: true, s3Key: true, mimeType: true } },
                    },
                  },
                },
              },
            },
          },
          inventoryBalances: item.branchId ? { where: { branchId: item.branchId } } : true,
        },
      }))
    );
    const menuItems = await Promise.all(
      variants.map((variant) => (this.prisma.restaurantMenuItem?.findFirst && variant?.isActive && variant.listing?.id
        ? this.prisma.restaurantMenuItem.findFirst({
          where: { listingId: variant.listing.id },
          include: {
            modifierGroups: {
              include: { options: true },
            },
          },
        })
        : null))
    );

    for (const [itemIndex, item] of resolvedItems.entries()) {
      const variant = variants[itemIndex];

      if (!variant || !variant.isActive) {
        throw new AppError(
          `Product variant ${item.listingVariantId} is unavailable`,
          400,
          ErrorCodes.BAD_REQUEST
        );
      }

      if (variant.listing?.listingStatus && !SELLABLE_LISTING_STATUSES.includes(variant.listing.listingStatus)) {
        throw new AppError(
          `Product listing "${variant.listing.title || item.listingVariantId}" is unavailable`,
          400,
          ErrorCodes.BAD_REQUEST
        );
      }

      // If branchId not specified on item, pick the first branch where variant has inventory balance
      let effectiveBranchId = item.branchId;
      if (!effectiveBranchId) {
        const bal = variant.inventoryBalances && variant.inventoryBalances[0];
        if (bal) effectiveBranchId = bal.branchId;
        else {
          // Fallback to primary vendor branch
          const branch = await this.prisma.vendorBranch.findFirst({
            where: { vendorId: variant.listing.vendorId, isActive: true },
          });
          effectiveBranchId = branch?.id || null;
        }
      }

      const qtyDecimal = new Prisma.Decimal(item.quantity);
      let unitPriceDecimal = new Prisma.Decimal(variant.sellingPrice);
      let itemPackagingPaise = 0;

      // Apply restaurant modifier pricing and packaging fee when applicable
      const menuItem = menuItems[itemIndex];
      if (menuItem) {
        if (menuItem.isAvailable === false) {
          throw new AppError(
            `ITEM_UNAVAILABLE: Menu item "${variant.listing.title}" is currently out of stock (86ed)`,
            400,
            ErrorCodes.BAD_REQUEST
          );
        }

        if (menuItem.packagingFee != null) {
          itemPackagingPaise = Math.round(toPaise(menuItem.packagingFee) * Number(qtyDecimal));
        }

        const optIds = item.selectedOptions?.optionIds || item.selectedOptions?.selectedOptionIds || [];
        if (Array.isArray(optIds) && optIds.length > 0 && Array.isArray(menuItem.modifierGroups)) {
          let modifierSum = new Prisma.Decimal('0.00');
          for (const group of menuItem.modifierGroups) {
            for (const opt of group.options || []) {
              if (optIds.includes(opt.id)) {
                modifierSum = modifierSum.add(opt.priceAdjustment || '0.00');
              }
            }
          }
          unitPriceDecimal = unitPriceDecimal.add(modifierSum);
        }
      }

      const lineSubtotalDecimal = unitPriceDecimal.mul(qtyDecimal);
      const lineSubtotalPaise = toPaise(lineSubtotalDecimal);
      subtotalPaise += lineSubtotalPaise;
      totalPackagingPaise += itemPackagingPaise;

      const mrpPaise = variant.mrp != null ? toPaise(variant.mrp) : 0;
      const unitPaise = toPaise(unitPriceDecimal);
      const lineMrpSavingsPaise =
        mrpPaise > unitPaise ? Math.round((mrpPaise - unitPaise) * Number(qtyDecimal)) : 0;

      const vendorName =
        variant.listing?.vendor?.tradeName ||
        variant.listing?.vendor?.legalName ||
        'Merchant';
      const thumbnailUrl = resolveListingThumbnail(variant.listing);

      lineDetails.push({
        listingId: variant.listing?.id || null,
        listingVariantId: variant.id,
        categoryId: variant.listing?.categoryId || null,
        variantTitle: variant.variantTitle,
        itemTitle: variant.listing?.title || variant.variantTitle,
        vendorId: item.vendorId || variant.listing.vendorId,
        vendorName,
        branchId: effectiveBranchId,
        thumbnailUrl,
        quantity: qtyDecimal.toString(),
        unitPrice: unitPriceDecimal.toFixed(2),
        subtotalAmount: lineSubtotalDecimal.toFixed(2),
        packagingFeeAmount: formatPaise(itemPackagingPaise),
        packagingFeePaise: itemPackagingPaise,
        subtotalPaise: lineSubtotalPaise,
        mrpSavingsPaise: lineMrpSavingsPaise,
        currency: variant.currency || 'INR',
        selectedOptions: item.selectedOptions || null,
      });
    }

    // 3. Group by (vendorId, branchId) into vendor suborder quotes
    const vendorBranchGroups = new Map();
    for (const item of lineDetails) {
      const key = `${item.vendorId}:${item.branchId || 'default'}`;
      if (!vendorBranchGroups.has(key)) {
        vendorBranchGroups.set(key, {
          vendorId: item.vendorId,
          vendorName: item.vendorName,
          branchId: item.branchId,
          items: [],
          subtotalPaise: 0,
          packagingFeePaise: 0,
          deliveryFeePaise: 0,
          deliveryCoverage: null,
        });
      }
      const group = vendorBranchGroups.get(key);
      group.items.push(item);
      group.subtotalPaise += item.subtotalPaise;
      group.packagingFeePaise += item.packagingFeePaise;
    }

    // 4. Verify PostGIS delivery coverage and compute delivery fee per vendor/branch
    let totalDeliveryPaise = 0;
    const vendorQuotes = [];

    for (const [, group] of vendorBranchGroups) {
      let isWithinDelivery = true;
      let distanceMeters = null;

      if (group.branchId && targetLat !== null && targetLng !== null) {
        try {
          const coverage = await this.spatialRepo.verifyDeliveryCoverage({
            branchId: group.branchId,
            latitude: targetLat,
            longitude: targetLng,
          });
          if (coverage) {
            isWithinDelivery = coverage.isWithinDelivery;
            distanceMeters = coverage.distanceMeters;
            group.deliveryCoverage = coverage;
          }
        } catch (_) {
          // If PostGIS query fails or mock environment, proceed
        }
      }

      // Base delivery fee per vendor branch: ₹40 (4000 paise), free if subtotal >= ₹500
      let deliveryFeePaise = group.subtotalPaise >= 50000 ? 0 : 4000;

      // Apply DB-configured DeliveryFeeRule only if a real rule explicitly matches
      if (this.prisma.deliveryFeeRule?.findMany && distanceMeters !== null && distanceMeters !== undefined) {
        try {
          const distanceKm = Number(distanceMeters) / 1000;
          const matchedRule = await this.deliveryFeeRuleRepo.findMatchingRule({
            vendorId: group.vendorId,
            branchId: group.branchId,
            deliveryType: 'STANDARD',
            distanceKm,
          });
          if (matchedRule) {
            const ruleCalc = DeliveryFeeRuleRepository.computeFee({
              rule: matchedRule,
              distanceKm,
              orderAmount: group.subtotalPaise / 100,
            });
            deliveryFeePaise = toPaise(ruleCalc.totalFee);
          }
        } catch (_) {
          // Keep baseline delivery fee on query error
        }
      }

      totalDeliveryPaise += deliveryFeePaise;
      group.deliveryFeePaise = deliveryFeePaise;

      const groupTotalPaise = group.subtotalPaise + deliveryFeePaise + group.packagingFeePaise;

      vendorQuotes.push({
        vendorId: group.vendorId,
        vendorName: group.vendorName,
        branchId: group.branchId,
        items: group.items,
        subtotalAmount: formatPaise(group.subtotalPaise),
        deliveryFeeAmount: formatPaise(deliveryFeePaise),
        packagingFeeAmount: formatPaise(group.packagingFeePaise),
        vendorDiscountAmount: '0.00',
        platformCouponDiscount: '0.00',
        totalAmount: formatPaise(groupTotalPaise),
        isWithinDelivery,
        distanceMeters,
      });
    }

    // 5. Evaluate authoritative Appendix D coupon (if requested or persisted on cart)
    let vendorDiscountPaise = 0;
    let platformCouponDiscountPaise = 0;
    const otherDiscountPaise = 0;
    let appliedCouponCampaignId = null;
    let appliedCouponGrantId = null;
    let couponReserveBudgetPaise = 0;
    let appliedCampaignSnapshot = null;
    let couponStatus = null;

    const candidateCouponCode =
      couponCode !== null && couponCode !== undefined
        ? String(couponCode).trim().toUpperCase() || null
        : context.appliedCouponCode
        ? String(context.appliedCouponCode).trim().toUpperCase()
        : null;
    let resolvedCouponCode = candidateCouponCode;

    if (candidateCouponCode && this.couponService) {
      const evaluation = await this.couponService.evaluateCouponForLines({
        userId,
        couponCode: candidateCouponCode,
        lineDetails,
        throwOnInvalid: false,
      });

      if (evaluation.eligible) {
        vendorDiscountPaise = evaluation.vendorDiscountPaise || 0;
        platformCouponDiscountPaise = evaluation.platformCouponDiscountPaise || 0;
        appliedCouponCampaignId = evaluation.campaignId || null;
        appliedCouponGrantId = evaluation.grantId || null;
        couponReserveBudgetPaise = evaluation.reserveBudgetPaise || 0;
        appliedCampaignSnapshot = evaluation.campaign || null;
        resolvedCouponCode = evaluation.code || candidateCouponCode;
        couponStatus = {
          eligible: true,
          reasonCode: evaluation.reasonCode,
          message: evaluation.message,
          fundingSource: evaluation.fundingSource,
          code: resolvedCouponCode,
        };

        // Map exact-paise largest-remainder vendor & platform allocations onto each vendorQuote
        for (const vq of vendorQuotes) {
          const vbKey = `${vq.vendorId}:${vq.branchId || 'default'}`;
          const alloc = evaluation.vendorBranchAllocations?.get(vbKey);
          const vDisc = alloc?.vendorDiscountPaise || 0;
          const pDisc = alloc?.platformCouponDiscountPaise || 0;
          const baseTotalPaise = toPaise(vq.totalAmount);
          vq.vendorDiscountAmount = formatPaise(vDisc);
          vq.platformCouponDiscount = formatPaise(pDisc);
          vq.totalAmount = formatPaise(Math.max(0, baseTotalPaise - vDisc - pDisc));
        }
      } else {
        resolvedCouponCode = null;
        couponStatus = {
          eligible: false,
          reasonCode: evaluation.reasonCode,
          message: evaluation.message,
          attemptedCode: candidateCouponCode,
        };
      }
    }

    // 6. Group Cart Platform Fee Rule (Master Context §14.4 / Phase 6 #25):
    // Vendor-funded discounts reduce the platform-fee calculation base;
    // platform-funded coupons do NOT reduce it. Personal/direct carts keep platformFee = 0.00.
    const isGroupCart =
      context.cartType === 'GROUP_CART' || context.cartType === 'GROUP';
    const groupPlatformFeeBps = Number(process.env.GROUP_CART_PLATFORM_FEE_BPS ?? 200);
    const groupFeeBasePaise = Math.max(0, subtotalPaise - vendorDiscountPaise);
    const platformFeePaise =
      isGroupCart && groupFeeBasePaise > 0 && groupPlatformFeeBps > 0
        ? Math.round((groupFeeBasePaise * groupPlatformFeeBps) / 10000)
        : 0;

    const totalDiscountPaise = vendorDiscountPaise + platformCouponDiscountPaise + otherDiscountPaise;
    const grandTotalPaise = Math.max(
      0,
      subtotalPaise + totalDeliveryPaise + totalPackagingPaise + platformFeePaise - totalDiscountPaise
    );

    const mrpSavingsPaise = lineDetails.reduce(
      (sum, item) => sum + (item.mrpSavingsPaise || 0),
      0
    );

    const subtotalAmount = formatPaise(subtotalPaise);
    const deliveryFeeAmount = formatPaise(totalDeliveryPaise);
    const packagingFeeAmount = formatPaise(totalPackagingPaise);
    const platformFeeAmount = formatPaise(platformFeePaise);
    const taxAmount = '0.00';
    const vendorDiscountAmount = formatPaise(vendorDiscountPaise);
    const platformCouponDiscount = formatPaise(platformCouponDiscountPaise);
    const otherDiscountAmount = formatPaise(otherDiscountPaise);
    const discountAmount = formatPaise(totalDiscountPaise);
    const totalAmount = formatPaise(grandTotalPaise);

    const pricingBreakdownJson = {
      subtotalPaise,
      deliveryFeePaise: totalDeliveryPaise,
      packagingFeePaise: totalPackagingPaise,
      platformFeePaise,
      platformFeeBasePaise: isGroupCart ? groupFeeBasePaise : 0,
      vendorDiscountPaise,
      platformCouponDiscountPaise,
      otherDiscountPaise,
      mrpSavingsPaise,
      totalPaise: grandTotalPaise,
      vendorQuotes: vendorQuotes.map((vq) => ({
        vendorId: vq.vendorId,
        branchId: vq.branchId,
        subtotalAmount: vq.subtotalAmount,
        deliveryFeeAmount: vq.deliveryFeeAmount,
        packagingFee: vq.packagingFeeAmount,
        packagingFeeAmount: vq.packagingFeeAmount,
        vendorDiscountAmount: vq.vendorDiscountAmount,
        platformCouponDiscount: vq.platformCouponDiscount,
        totalAmount: vq.totalAmount,
      })),
    };

    return {
      cartId: context.resolvedCartId,
      cartType: context.cartType,
      subtotalAmount,
      deliveryFeeAmount,
      packagingFeeAmount,
      platformFeeAmount,
      taxAmount,
      vendorDiscountAmount,
      platformCouponDiscount,
      otherDiscountAmount,
      discountAmount,
      mrpSavingsAmount: formatPaise(mrpSavingsPaise),
      totalAmount,
      appliedCouponCode: resolvedCouponCode,
      appliedCouponCampaignId,
      appliedCouponGrantId,
      couponStatus,
      ...(includeCouponMeta && appliedCampaignSnapshot
        ? {
            _couponMeta: {
              campaign: appliedCampaignSnapshot,
              reserveBudgetPaise: couponReserveBudgetPaise,
            },
          }
        : {}),
      pricingBreakdownJson,
      currency: 'INR',
      itemCount: lineDetails.length,
      vendorOrderCount: vendorQuotes.length,
      vendorQuotes,
      items: lineDetails.map(
        ({ packagingFeePaise: _pf, subtotalPaise: _sp, mrpSavingsPaise: _ms, ...rest }) => rest
      ),
      shippingAddress: shippingAddress
        ? {
            id: shippingAddress.id,
            addressLabel: shippingAddress.addressLabel,
            recipientName: shippingAddress.recipientName,
            recipientPhone: shippingAddress.recipientPhone,
            addressLine1: shippingAddress.addressLine1,
            addressLine2: shippingAddress.addressLine2,
            city: shippingAddress.city,
            state: shippingAddress.state,
            postalCode: shippingAddress.postalCode,
          }
        : null,
    };
  }

  /**
   * Initializes a checkout session and locks stock with 5-minute atomic reservations.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.cartId]
   * @param {Array<Object>} [params.items]
   * @param {string} params.shippingAddressId
   * @param {string} [params.billingAddressId]
   * @param {number} [params.reservationTtlMinutes=5]
   * @param {number|string} [params.deliveryFeeAmount]
   * @param {number|string} [params.discountAmount]
   * @param {string} [params.couponCode]
   */
  async createCheckout({
    userId,
    cartId = null,
    items = null,
    shippingAddressId,
    billingAddressId = null,
    reservationTtlMinutes = 5,
    deliveryFeeAmount = 0,
    discountAmount = 0,
    couponCode = null,
  }) {
    if (!shippingAddressId) {
      throw new AppError('Shipping address is required for checkout', 400, ErrorCodes.BAD_REQUEST);
    }

    if (Number(discountAmount || 0) > 0 && !couponCode) {
      throw new AppError(
        'Unsupported discount: arbitrary client-provided discounts are not permitted without an approved promotion code',
        400,
        ErrorCodes.BAD_REQUEST
      );
    }

    // Verify shipping address exists and belongs to user
    const address = await this.prisma.userAddress.findFirst({
      where: { id: shippingAddressId, userId },
    });
    if (!address) {
      throw new AppError('Shipping address not found', 404, ErrorCodes.NOT_FOUND);
    }

    // Get calculated quote to determine authoritative prices, coupon eligibility, and delivery fee
    const quote = await this.getQuote({
      userId,
      cartId,
      items,
      shippingAddressId,
      couponCode,
      includeCouponMeta: true,
    });

    // If caller explicitly passed a couponCode that failed validation, fail closed (400)
    if (couponCode && String(couponCode).trim() && quote.couponStatus && !quote.couponStatus.eligible) {
      throw new AppError(
        quote.couponStatus.message || 'Coupon is not eligible for this checkout',
        400,
        ErrorCodes.BAD_REQUEST,
        [{ code: quote.couponStatus.reasonCode, message: quote.couponStatus.message }]
      );
    }

    const itemsToLock = quote.items.map((it) => ({
      listingVariantId: it.listingVariantId,
      branchId: it.branchId,
      vendorId: it.vendorId,
      quantity: it.quantity,
      selectedOptions: it.selectedOptions || null,
    }));

    const finalDeliveryFee = quote.deliveryFeeAmount;
    const couponMeta = quote._couponMeta || null;
    if (quote._couponMeta) {
      delete quote._couponMeta;
    }

    // Run inside interactive transaction to guarantee atomicity between checkout session, coupon grant reservation, and stock reservations
    return this.prisma.$transaction(async (tx) => {
      let boundGrantId = quote.appliedCouponGrantId || null;

      // 1. Bind & atomically reserve coupon grant budget if a coupon was approved on the quote
      if (quote.appliedCouponCampaignId && couponMeta?.campaign && tx.couponGrant?.create) {
        const grant = await this.couponRepo.findOrCreateActiveGrant({
          campaign: couponMeta.campaign,
          userId,
          tx,
        });
        if (grant) {
          boundGrantId = grant.id;
          quote.appliedCouponGrantId = grant.id;
          const reserveRes = await this.couponRepo.reserveGrantBudget({
            campaign: couponMeta.campaign,
            grant,
            reservePaise: couponMeta.reserveBudgetPaise || 0,
            idempotencyKey: `reserve_${grant.id}_${crypto.randomUUID()}`,
            reason: `Reserved for checkout session`,
            tx,
          });
          if (!reserveRes.reserved) {
            throw new AppError(
              'Selected coupon budget has just been exhausted. Please remove the coupon or try another promo code.',
              409,
              ErrorCodes.CONFLICT
            );
          }
        }
      }

      // 2. Create Checkout Session with frozen price snapshots
      const session = await this.checkoutRepo.createCheckoutSession({
        userId,
        cartId: quote.cartId || cartId,
        shippingAddressId,
        billingAddressId: billingAddressId || shippingAddressId,
        items: itemsToLock,
        deliveryFeeAmount: finalDeliveryFee,
        packagingFeeAmount: quote.packagingFeeAmount || 0,
        platformFeeAmount: quote.platformFeeAmount || 0,
        vendorDiscountAmount: quote.vendorDiscountAmount || 0,
        platformCouponDiscount: quote.platformCouponDiscount || 0,
        discountAmount: quote.discountAmount || 0,
        appliedCouponCampaignId: quote.appliedCouponCampaignId || null,
        appliedCouponGrantId: boundGrantId,
        appliedCouponCode: quote.appliedCouponCode || null,
        pricingBreakdownJson: quote.pricingBreakdownJson || null,
        ttlMinutes: reservationTtlMinutes,
        tx,
      });

      // 3. Atomically reserve inventory for each checkout item with 5-minute TTL
      const reservations = [];
      for (const item of session.items) {
        const reservation = await this.inventoryRepo.atomicReserveStock({
          branchId: item.branchId,
          listingVariantId: item.listingVariantId,
          quantity: item.quantity,
          checkoutSessionId: session.id,
          userId,
          ttlMinutes: reservationTtlMinutes,
          tx,
        });

        if (!reservation || reservation.success === false) {
          throw new AppError(
            `INSUFFICIENT_STOCK: Item ${item.itemTitleSnapshot || item.listingVariantId} is out of stock`,
            409,
            ErrorCodes.CONFLICT
          );
        }
        reservations.push(reservation);
      }

      return {
        session,
        sessionToken: session.sessionToken,
        expiresAt: session.expiresAt,
        reservations,
        quote,
      };
    });
  }

  /**
   * Retrieves checkout session by session token.
   * 
   * @param {string} sessionToken
   * @param {string} [userId]
   */
  async getSession(sessionToken, userId = null) {
    const session = await this.checkoutRepo.getCheckoutSessionByToken(sessionToken);
    if (!session) {
      throw new AppError('Checkout session not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (userId && session.userId !== userId) {
      throw new AppError('Access denied to checkout session', 403, ErrorCodes.FORBIDDEN);
    }

    return session;
  }
}

module.exports = CheckoutService;

