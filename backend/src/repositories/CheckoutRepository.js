// =========================================================================
// ONE KEEP — Checkout & Cart Repository
// Multi-vendor cart management, server-side price locks, and checkout sessions
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');

class CheckoutRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Create or retrieve an active customer cart.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.cartToken]
   * @returns {Promise<Object>}
   */
  async getOrCreateCart({ userId = null, cartToken = null }) {
    if (userId) {
      const existing = await this.prisma.cart.findFirst({
        where: { userId, status: 'ACTIVE' },
        include: { items: { include: { listingVariant: true } } },
      });
      if (existing) return existing;
    }

    if (cartToken) {
      const existing = await this.prisma.cart.findUnique({
        where: { cartToken },
        include: { items: { include: { listingVariant: true } } },
      });
      if (existing && existing.status === 'ACTIVE') return existing;
    }

    const token = cartToken || `cart_${crypto.randomBytes(16).toString('hex')}`;
    return this.prisma.cart.create({
      data: {
        userId,
        cartToken: token,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30-day cart expiration
      },
      include: { items: true },
    });
  }

  /**
   * Add or update an item in a customer cart.
   * Enforces server-side price snapshot from current listing variant.
   * 
   * @param {Object} params
   * @param {string} params.cartId
   * @param {string} params.listingVariantId
   * @param {number|string} params.quantity
   * @param {string} [params.notes]
   */
  async addItemToCart({ cartId, listingVariantId, quantity, notes = null }) {
    const qtyDecimal = new Prisma.Decimal(quantity);
    if (qtyDecimal.lte(0)) {
      throw new Error('Cart item quantity must be positive');
    }

    const variant = await this.prisma.listingVariant.findUnique({
      where: { id: listingVariantId },
      select: { id: true, sellingPrice: true, currency: true, isActive: true },
    });

    if (!variant || !variant.isActive) {
      throw new Error('Listing variant is inactive or not found');
    }

    return this.prisma.cartItem.upsert({
      where: {
        cartId_listingVariantId: {
          cartId,
          listingVariantId,
        },
      },
      create: {
        cartId,
        listingVariantId,
        quantity: qtyDecimal,
        addedPrice: variant.sellingPrice,
        currency: variant.currency,
        notes,
      },
      update: {
        quantity: qtyDecimal,
        addedPrice: variant.sellingPrice,
        notes,
        updatedAt: new Date(),
      },
    });
  }

  /**
   * Create an immutable checkout session with server-calculated price totals and line snapshots.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.cartId]
   * @param {string} [params.shippingAddressId]
   * @param {string} [params.billingAddressId]
   * @param {Array<Object>} params.items - Items to lock [{ listingVariantId, quantity, vendorId, branchId }]
   * @param {number|string} [params.deliveryFeeAmount=0]
   * @param {number|string} [params.discountAmount=0]
   * @param {number} [params.ttlMinutes=15] - Checkout session TTL
   * @param {import('@prisma/client').Prisma.TransactionClient} [params.tx]
   */
  async createCheckoutSession({
    userId,
    cartId = null,
    shippingAddressId = null,
    billingAddressId = null,
    items,
    deliveryFeeAmount = 0,
    packagingFeeAmount = 0,
    platformFeeAmount = 0,
    vendorDiscountAmount = 0,
    platformCouponDiscount = 0,
    discountAmount = 0,
    appliedCouponCampaignId = null,
    appliedCouponGrantId = null,
    appliedCouponCode = null,
    pricingBreakdownJson = null,
    ttlMinutes = 15,
    tx = null,
  }) {
    if (!items || items.length === 0) {
      throw new Error('Checkout session requires at least one item');
    }

    const client = tx || this.prisma;
    const sessionToken = `sess_${crypto.randomBytes(24).toString('hex')}`;

    // Enforce server-controlled reservation TTL cap of max 15 minutes (Audit Priority 2.9)
    const MAX_TTL_MINUTES = 15;
    const effectiveTtl = Math.min(Math.max(1, ttlMinutes || 15), MAX_TTL_MINUTES);
    const expiresAt = new Date(Date.now() + effectiveTtl * 60 * 1000);

    const deliveryFeeDecimal = new Prisma.Decimal(deliveryFeeAmount || 0);
    const packagingFeeDecimal = new Prisma.Decimal(packagingFeeAmount || 0);
    const platformFeeDecimal = new Prisma.Decimal(platformFeeAmount || 0);
    const vendorDiscountDecimal = new Prisma.Decimal(vendorDiscountAmount || 0);
    const platformCouponDecimal = new Prisma.Decimal(platformCouponDiscount || 0);
    const discountDecimal = new Prisma.Decimal(discountAmount || 0);

    if (
      deliveryFeeDecimal.lt(0) ||
      packagingFeeDecimal.lt(0) ||
      platformFeeDecimal.lt(0) ||
      vendorDiscountDecimal.lt(0) ||
      platformCouponDecimal.lt(0) ||
      discountDecimal.lt(0)
    ) {
      throw new Error('Delivery fee and discount amounts cannot be negative');
    }

    const approvedCouponSum = vendorDiscountDecimal.add(platformCouponDecimal);

    // Do not accept arbitrary client discounts without an approved promotion/coupon (Audit Priority 2.9)
    if (discountDecimal.gt(0) && !appliedCouponCampaignId && approvedCouponSum.eq(0)) {
      throw new Error(
        'Unsupported discount: arbitrary client-provided discounts are not permitted without an approved promotion code'
      );
    }

    const effectiveDiscountDecimal = approvedCouponSum.gt(0) ? approvedCouponSum : discountDecimal;

    // 1. Fetch live listing variants from database to guarantee server-side pricing
    let subtotalDecimal = new Prisma.Decimal(0);
    let taxDecimal = new Prisma.Decimal(0);
    const checkoutItemData = [];

    for (const item of items) {
      const qty = new Prisma.Decimal(item.quantity);
      if (qty.lte(0)) {
        throw new Error('All checkout item quantities must be positive');
      }

      const variant = await client.listingVariant.findUnique({
        where: { id: item.listingVariantId },
        include: {
          listing: {
            select: {
              id: true,
              title: true,
              vendorId: true,
              listingStatus: true,
              vendor: { select: { slug: true } },
            },
          },
        },
      });

      if (String(variant?.listing?.vendor?.slug || '').startsWith('wynkie-demo-')) {
        throw new AppError(
          'Demo Marketplace items cannot be used for real checkout or payment.',
          403,
          'DEMO_CHECKOUT_FORBIDDEN'
        );
      }

      if (!variant || !variant.isActive) {
        throw new Error(`Variant ${item.listingVariantId} is inactive or not found`);
      }

      if (variant.listing?.listingStatus && !['ACTIVE', 'PUBLISHED'].includes(variant.listing.listingStatus)) {
        throw new Error(`Listing for variant ${item.listingVariantId} is not currently sellable`);
      }

      let unitPrice = variant.sellingPrice;
      const selectedOptionsSnapshot = item.selectedOptions || null;

      // Check restaurant menu item availability & modifier additions (Part 9 / MOD-09)
      if (client.restaurantMenuItem && variant.listing?.id) {
        const restaurantMenuItem = await client.restaurantMenuItem.findFirst({
          where: { listingId: variant.listing.id },
          include: {
            modifierGroups: {
              include: { options: true },
            },
          },
        });

        if (restaurantMenuItem) {
          if (restaurantMenuItem.isAvailable === false) {
            throw new Error(
              `ITEM_UNAVAILABLE: Menu item "${variant.listing.title}" is currently out of stock (86ed)`
            );
          }

          if (item.selectedOptions && (item.selectedOptions.optionIds || item.selectedOptions.modifierGroups)) {
            const optIds = item.selectedOptions.optionIds || [];
            let modifierSum = new Prisma.Decimal('0.00');

            for (const group of restaurantMenuItem.modifierGroups) {
              const chosen = optIds.filter((id) => group.options.some((o) => o.id === id));

              if (group.isRequired && chosen.length < group.minSelections) {
                throw new Error(
                  `Modifier group "${group.groupName}" requires at least ${group.minSelections} selection(s)`
                );
              }
              if (chosen.length > group.maxSelections) {
                throw new Error(
                  `Modifier group "${group.groupName}" allows at most ${group.maxSelections} selection(s)`
                );
              }

              for (const optId of chosen) {
                const opt = group.options.find((o) => o.id === optId);
                if (opt && opt.isAvailable === false) {
                  throw new Error(
                    `MODIFIER_UNAVAILABLE: Modifier option "${opt.optionName}" is out of stock (86ed)`
                  );
                }
                if (opt) {
                  modifierSum = modifierSum.add(opt.priceAdjustment || '0.00');
                }
              }
            }

            unitPrice = unitPrice.add(modifierSum);
          }
        }
      }

      const itemSubtotal = unitPrice.mul(qty);
      // For Part 1/2 standard items without custom tax rules, tax is inclusive or modeled line-by-line
      const itemTax = new Prisma.Decimal(0);
      const itemTotal = itemSubtotal.add(itemTax);

      subtotalDecimal = subtotalDecimal.add(itemSubtotal);
      taxDecimal = taxDecimal.add(itemTax);

      checkoutItemData.push({
        listingVariantId: variant.id,
        vendorId: item.vendorId || variant.listing.vendorId,
        branchId: item.branchId,
        quantity: qty,
        unitPrice,
        subtotalAmount: itemSubtotal,
        taxAmount: itemTax,
        totalAmount: itemTotal,
        currency: variant.currency,
        itemTitleSnapshot: variant.variantTitle || variant.listing.title,
        vendorSkuSnapshot: variant.vendorSku,
        selectedOptions: selectedOptionsSnapshot,
      });
    }

    // Mathematical invariant: total = subtotal + delivery + packaging + platform + tax - discount
    let totalDecimal = subtotalDecimal
      .add(deliveryFeeDecimal)
      .add(packagingFeeDecimal)
      .add(platformFeeDecimal)
      .add(taxDecimal)
      .sub(effectiveDiscountDecimal);
    if (totalDecimal.lt(0)) totalDecimal = new Prisma.Decimal(0);

    // 2. Create the checkout session and child items
    return client.checkoutSession.create({
      data: {
        sessionToken,
        userId,
        cartId,
        shippingAddressId,
        billingAddressId,
        fulfillmentType: 'DELIVERY',
        subtotalAmount: subtotalDecimal,
        deliveryFeeAmount: deliveryFeeDecimal,
        packagingFeeAmount: packagingFeeDecimal,
        platformFeeAmount: platformFeeDecimal,
        taxAmount: taxDecimal,
        vendorDiscountAmount: vendorDiscountDecimal,
        platformCouponDiscount: platformCouponDecimal,
        discountAmount: effectiveDiscountDecimal,
        totalAmount: totalDecimal,
        currency: 'INR',
        appliedCouponCampaignId,
        appliedCouponGrantId,
        appliedCouponCode,
        pricingBreakdownJson,
        status: 'PENDING',
        expiresAt,
        items: {
          create: checkoutItemData,
        },
      },
      include: {
        items: true,
      },
    });
  }

  /**
   * Retrieve a checkout session by session token.
   * 
   * @param {string} sessionToken
   */
  async getCheckoutSessionByToken(sessionToken) {
    return this.prisma.checkoutSession.findUnique({
      where: { sessionToken },
      include: {
        items: {
          include: {
            listingVariant: true,
            vendor: true,
            branch: true,
          },
        },
        shippingAddress: true,
        billingAddress: true,
      },
    });
  }
}

module.exports = CheckoutRepository;
