// =========================================================================
// WYNKIE — Cart Repository
// Multi-vendor personal cart, guest cart with cryptographic tokens,
// multi-branch context, line snapshots, and server-side revalidation
// =========================================================================

const { Prisma } = require('@prisma/client');
const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { resolveListingThumbnail } = require('../shared/utils/mediaUrl');

const SELLABLE_LISTING_STATUSES = ['ACTIVE', 'PUBLISHED'];

const GUEST_CART_INACTIVITY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const GUEST_CART_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;  // 30 days
const CART_ACTIVITY_DEBOUNCE_MS = 5 * 60 * 1000;          // 5 minutes

function hasOptionIds(options) {
  return Boolean(options && (options.optionIds || options.selectedOptionIds || options.modifierOptionIds));
}

function optionIdsOf(options) {
  const ids = options?.optionIds || options?.selectedOptionIds || options?.modifierOptionIds;
  return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
}

class CartRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Determines whether cart activity timestamps should be flushed to DB.
   *
   * @private
   * @param {Object|null} cart
   * @returns {boolean}
   */
  _shouldTouchActivity(cart) {
    if (!cart?.lastActivityAt) return true;
    return Date.now() - new Date(cart.lastActivityAt).getTime() >= CART_ACTIVITY_DEBOUNCE_MS;
  }

  /**
   * Lightweight item include used when callers only need line variant/listing summaries.
   *
   * @private
   */
  _getLightCartInclude() {
    return {
      items: {
        include: {
          listingVariant: {
            include: {
              listing: { select: { id: true, title: true, vendorId: true, listingStatus: true } },
            },
          },
          branch: { select: { id: true, name: true, isActive: true, isTemporarilyClosed: true, vendorId: true } },
        },
      },
    };
  }

  /**
   * Full item/media/vendor/branch include used for cart UI hydration and coupon validation.
   *
   * @private
   */
  _getDetailedCartInclude() {
    return {
      items: {
        include: {
          listingVariant: {
            include: {
              listing: {
                select: {
                  id: true,
                  title: true,
                  vendorId: true,
                  categoryId: true,
                  listingStatus: true,
                  vendor: { select: { id: true, tradeName: true, legalName: true, status: true } },
                  media: {
                    orderBy: { displayOrder: 'asc' },
                    take: 3,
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
                          mediaAsset: {
                            select: { id: true, s3Key: true, mimeType: true },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
              branchCode: true,
              isActive: true,
              isTemporarilyClosed: true,
              vendorId: true,
              isDeliveryEnabled: true,
              isPickupEnabled: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      },
    };
  }

  /**
   * Generates a high-entropy 256-bit random guest cart token.
   * Transmitted securely to clients (HttpOnly cookie on Web / SecureStore on Mobile).
   * 
   * @returns {string} 64-character hex string
   */
  static generateGuestToken() {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Hashes guest cart token with SHA-256 before persisting or querying.
   * 
   * @param {string} token
   * @returns {string}
   */
  static hashGuestToken(token) {
    if (!token || typeof token !== 'string') return '';
    return crypto.createHash('sha256').update(token.trim()).digest('hex');
  }

  /**
   * Create or retrieve an active customer or guest cart.
   * Enforces 7-day inactivity expiry and 30-day absolute expiry on guest carts.
   * Debounces lastActivityAt writes across rapid reads to eliminate redundant DB writes.
   * 
   * @param {Object} params
   * @param {string} [params.userId] - Authenticated user UUID
   * @param {string} [params.guestToken] - Plaintext guest token from cookie/header
   * @param {boolean} [params.includeDetails=false] - Load full nested details for single-pass hydration
   * @param {boolean} [params.includeItems=true] - Load lightweight item summaries
   * @param {boolean} [params.touchActivity=true] - Update lastActivityAt when debounce window elapsed
   * @returns {Promise<{ cart: Object, isNewGuestToken?: boolean, rawGuestToken?: string }>}
   */
  async getOrCreateCart({
    userId = null,
    guestToken = null,
    includeDetails = false,
    includeItems = true,
    touchActivity = true,
  } = {}) {
    const queryInclude = includeDetails
      ? this._getDetailedCartInclude()
      : (includeItems ? this._getLightCartInclude() : undefined);

    // 1. Authenticated User Cart
    if (userId) {
      const existing = await this.prisma.cart.findFirst({
        where: { userId, status: 'ACTIVE' },
        ...(queryInclude ? { include: queryInclude } : {}),
      });

      if (existing) {
        if (touchActivity && this._shouldTouchActivity(existing)) {
          const nowDate = new Date();
          await this.prisma.cart.update({
            where: { id: existing.id },
            data: { lastActivityAt: nowDate },
          });
          existing.lastActivityAt = nowDate;
        }
        return { cart: existing };
      }

      const created = await this.prisma.cart.create({
        data: {
          userId,
          status: 'ACTIVE',
          lastActivityAt: new Date(),
        },
        include: { items: true },
      });
      return { cart: created };
    }

    // 2. Guest Cart
    let tokenToUse = guestToken;
    let isNewGuestToken = false;
    let tokenHash = null;

    if (tokenToUse) {
      tokenHash = CartRepository.hashGuestToken(tokenToUse);
      const existing = await this.prisma.cart.findUnique({
        where: { cartToken: tokenHash },
        ...(queryInclude ? { include: queryInclude } : {}),
      });

      if (existing && existing.status === 'ACTIVE') {
        const now = Date.now();
        const createdAtMs = new Date(existing.createdAt).getTime();
        const lastActivityMs = new Date(existing.lastActivityAt || existing.updatedAt).getTime();

        const isInactive = now - lastActivityMs > GUEST_CART_INACTIVITY_MS;
        const isAbsoluteExpired = now - createdAtMs > GUEST_CART_ABSOLUTE_MS;

        if (isInactive || isAbsoluteExpired) {
          // Expired: Mark abandoned and rotate to a new guest cart
          await this.prisma.cart.update({
            where: { id: existing.id },
            data: { status: 'ABANDONED' },
          });
          tokenToUse = null; // trigger new cart creation below
        } else {
          // Active & Valid: debounce activity & rolling expiry update
          if (touchActivity && this._shouldTouchActivity(existing)) {
            const nowDate = new Date(now);
            const nextExpiresAt = new Date(Math.min(now + GUEST_CART_INACTIVITY_MS, createdAtMs + GUEST_CART_ABSOLUTE_MS));
            await this.prisma.cart.update({
              where: { id: existing.id },
              data: {
                lastActivityAt: nowDate,
                expiresAt: nextExpiresAt,
              },
            });
            existing.lastActivityAt = nowDate;
            existing.expiresAt = nextExpiresAt;
          }
          return { cart: existing, rawGuestToken: tokenToUse, isNewGuestToken: false };
        }
      }
    }

    // Create fresh guest cart
    const rawToken = tokenToUse || CartRepository.generateGuestToken();
    tokenHash = CartRepository.hashGuestToken(rawToken);
    const now = Date.now();

    const created = await this.prisma.cart.create({
      data: {
        userId: null,
        cartToken: tokenHash,
        status: 'ACTIVE',
        lastActivityAt: new Date(),
        expiresAt: new Date(now + GUEST_CART_INACTIVITY_MS),
      },
      include: { items: true },
    });

    return {
      cart: created,
      rawGuestToken: rawToken,
      isNewGuestToken: true,
    };
  }

  /**
   * Batch-fetches live inventory balances for a list of (branchId, listingVariantId) pairs.
   * Uses a single `findMany` query in production while remaining compatible with minimal unit-test mocks.
   *
   * @private
   */
  async _fetchInventoryBalanceMap(client, pairsToCheck) {
    const balanceMap = new Map();
    if (!Array.isArray(pairsToCheck) || pairsToCheck.length === 0 || !client.inventoryBalance) {
      return balanceMap;
    }

    if (typeof client.inventoryBalance.findMany === 'function') {
      const balances = await client.inventoryBalance.findMany({
        where: {
          OR: pairsToCheck.map((p) => ({
            branchId: p.branchId,
            listingVariantId: p.listingVariantId,
          })),
        },
      });
      for (const b of balances) {
        if (b) {
          balanceMap.set(`${b.branchId}:${b.listingVariantId}`, b);
        }
      }
      return balanceMap;
    }

    const balances = await Promise.all(
      pairsToCheck.map((p) =>
        client.inventoryBalance.findUnique({
          where: {
            branchId_listingVariantId: {
              branchId: p.branchId,
              listingVariantId: p.listingVariantId,
            },
          },
        })
      )
    );
    for (const b of balances) {
      if (b) {
        balanceMap.set(`${b.branchId}:${b.listingVariantId}`, b);
      }
    }
    return balanceMap;
  }

  /** Names and prices of the menu extras chosen on these cart lines. */
  async _fetchMenuExtras(client, cartItems) {
    const ids = [...new Set(cartItems.flatMap((item) => optionIdsOf(item.selectedOptions)))];
    if (ids.length === 0 || typeof client.modifierOption?.findMany !== 'function') return new Map();
    const options = await client.modifierOption.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        optionName: true,
        priceAdjustment: true,
        modifierGroup: { select: { menuItem: { select: { listingId: true } } } },
      },
    });
    return new Map(
      options.map((o) => [
        o.id,
        {
          name: o.optionName,
          price: new Prisma.Decimal(o.priceAdjustment || 0),
          listingId: o.modifierGroup?.menuItem?.listingId,
        },
      ])
    );
  }

  /**
   * Hydrates and revalidates an already-loaded cart record (live pricing, batch stock check, grouping).
   *
   * @param {Object} cart
   * @param {Object} [options]
   * @param {boolean} [options.revalidate=true]
   * @param {import('@prisma/client').Prisma.TransactionClient|null} [options.tx=null]
   * @returns {Promise<Object>}
   */
  async hydrateCartDetails(cart, { revalidate = true, tx = null } = {}) {
    if (!cart) {
      throw new AppError('Cart not found', 404, ErrorCodes.NOT_FOUND);
    }

    const client = tx || this.prisma;
    const cartItems = Array.isArray(cart.items) ? cart.items : [];

    // Deduplicate (branchId, listingVariantId) pairs and batch load all balances in 1 query
    const pairMap = new Map();
    if (revalidate) {
      for (const item of cartItems) {
        if (item.branchId && item.listingVariant) {
          const key = `${item.branchId}:${item.listingVariantId}`;
          if (!pairMap.has(key)) {
            pairMap.set(key, {
              branchId: item.branchId,
              listingVariantId: item.listingVariantId,
            });
          }
        }
      }
    }
    const [balanceMap, extrasMap] = await Promise.all([
      this._fetchInventoryBalanceMap(client, Array.from(pairMap.values())),
      this._fetchMenuExtras(client, cartItems),
    ]);

    let subtotalAmount = new Prisma.Decimal(0);
    let hasPriceChanges = false;
    let hasAvailabilityIssues = false;
    const vendorBranchGroups = new Map();

    const lineItems = [];
    for (const item of cartItems) {
      const variant = item.listingVariant;
      const listing = variant?.listing;
      const currentPrice = variant ? variant.sellingPrice : new Prisma.Decimal(0);
      const isPriceChanged = !currentPrice.equals(item.addedPrice);
      if (isPriceChanged) hasPriceChanges = true;

      const isListingActive = variant?.isActive && SELLABLE_LISTING_STATUSES.includes(listing?.listingStatus);
      const isBranchActive = item.branch ? (item.branch.isActive && !item.branch.isTemporarilyClosed) : true;
      let isAvailable = Boolean(isListingActive && isBranchActive);
      let sellableStock = null;

      if (revalidate && item.branchId && variant) {
        const balance = balanceMap.get(`${item.branchId}:${item.listingVariantId}`) || null;

        if (balance) {
          const available = balance.onHandQty
            .sub(balance.reservedQty)
            .sub(balance.transferReservedQty)
            .sub(balance.damagedQty);
          sellableStock = Number(available.toString());
          if (available.lt(item.quantity)) {
            isAvailable = false;
            hasAvailabilityIssues = true;
          }
        } else {
          sellableStock = 0;
          isAvailable = false;
          hasAvailabilityIssues = true;
        }
      }

      if (!isAvailable) {
        hasAvailabilityIssues = true;
      }

      // Menu extras ("Extra cheese") are added to the unit price, exactly as checkout does.
      const extras = optionIdsOf(item.selectedOptions)
        .map((id) => extrasMap.get(id))
        .filter((extra) => extra && extra.listingId === listing?.id);
      const unitPrice = extras.reduce((sum, extra) => sum.add(extra.price), currentPrice);
      const itemTotal = unitPrice.mul(item.quantity);
      subtotalAmount = subtotalAmount.add(itemTotal);

      const vendorId = listing?.vendorId || item.branch?.vendorId;
      const branchId = item.branchId || null;
      const groupKey = `${vendorId}:${branchId}`;

      if (!vendorBranchGroups.has(groupKey)) {
        vendorBranchGroups.set(groupKey, {
          vendorId,
          vendorName: listing?.vendor?.tradeName || listing?.vendor?.legalName || listing?.vendor?.businessName || 'Merchant',
          branchId,
          branchName: item.branch?.name || item.branch?.branchName || 'Primary Branch',
          items: [],
          subtotal: new Prisma.Decimal(0),
        });
      }
      const group = vendorBranchGroups.get(groupKey);
      group.items.push(item.id);
      group.subtotal = group.subtotal.add(itemTotal);

      const thumbnailUrl = resolveListingThumbnail(listing);

      lineItems.push({
        id: item.id,
        listingVariantId: item.listingVariantId,
        listingId: listing?.id,
        categoryId: listing?.categoryId || null,
        listingTitle: listing?.title,
        variantTitle: variant?.variantTitle,
        vendorSku: variant?.vendorSku,
        vendorId,
        vendorName: listing?.vendor?.tradeName || listing?.vendor?.legalName || listing?.vendor?.businessName || 'Merchant',
        branchId,
        branchName: item.branch?.name || item.branch?.branchName || 'Primary Branch',
        thumbnailUrl,
        quantity: Number(item.quantity.toString()),
        unitOfMeasure: variant?.quantityUnit || 'UNIT',
        isWeighted: Boolean(variant?.isWeighted),
        addedPrice: Number(item.addedPrice.toString()),
        currentPrice: Number(unitPrice.toString()),
        extras: extras.map((extra) => ({ name: extra.name, price: Number(extra.price.toString()) })),
        mrp: variant?.mrp !== undefined && variant?.mrp !== null ? Number(variant.mrp.toString()) : null,
        currency: item.currency,
        totalPrice: Number(itemTotal.toFixed(2)),
        isPriceChanged,
        isAvailable,
        sellableStock,
        selectedOptions: item.selectedOptions || {},
        notes: item.notes,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
      });
    }

    return {
      id: cart.id,
      userId: cart.userId,
      status: cart.status,
      cartType: cart.cartType || 'PERSONAL',
      appliedCouponCode: cart.appliedCouponCode || null,
      appliedCouponCampaignId: cart.appliedCouponCampaignId || null,
      lastActivityAt: cart.lastActivityAt,
      expiresAt: cart.expiresAt,
      totalItemsCount: lineItems.reduce((acc, it) => acc + (it.isWeighted ? 1 : Math.ceil(it.quantity)), 0),
      linesCount: lineItems.length,
      subtotalAmount: Number(subtotalAmount.toFixed(2)),
      currency: 'INR',
      hasPriceChanges,
      hasAvailabilityIssues,
      vendorBranchGroups: Array.from(vendorBranchGroups.values()).map(g => ({
        ...g,
        subtotal: Number(g.subtotal.toFixed(2)),
      })),
      items: lineItems,
    };
  }

  /**
   * Retrieves cart with line item context, variant metadata, vendor/branch grouping,
   * server-calculated totals, and live price/inventory revalidation.
   *
   * @param {string} cartId
   * @param {Object} [options]
   * @param {boolean} [options.revalidate=true]
   * @returns {Promise<Object>}
   */
  async getCartWithDetails(cartId, { revalidate = true, tx = null } = {}) {
    const client = tx || this.prisma;

    const cart = await client.cart.findUnique({
      where: { id: cartId },
      include: this._getDetailedCartInclude(),
    });

    return this.hydrateCartDetails(cart, { revalidate, tx });
  }

  /**
   * Adds an item to a cart or increments quantity if already present.
   * DOES NOT reserve stock (Stock reservation happens only at checkout).
   * 
   * @param {Object} params
   * @param {string} params.cartId
   * @param {string} params.listingVariantId
   * @param {string} [params.branchId]
   * @param {number|string} params.quantity
   * @param {string} [params.notes]
   * @param {Object} [params.selectedOptions]
   */
  async addItem({
    cartId,
    listingVariantId,
    branchId = null,
    quantity,
    notes = null,
    selectedOptions = {},
  }) {
    const qtyDecimal = new Prisma.Decimal(quantity);
    if (qtyDecimal.lte(0)) {
      throw new AppError('Quantity must be greater than zero', 400, ErrorCodes.VALIDATION_ERROR);
    }

    // 1. Fetch live listing variant with vendor & branch relations
    const variant = await this.prisma.listingVariant.findUnique({
      where: { id: listingVariantId },
      include: {
        listing: {
          select: {
            id: true,
            vendorId: true,
            listingStatus: true,
            title: true,
            vendor: { select: { slug: true } },
          },
        },
      },
    });

    if (String(variant?.listing?.vendor?.slug || '').startsWith('wynkie-demo-')) {
      throw new AppError(
        'Demo Marketplace items cannot be added to cart for real checkout.',
        403,
        'DEMO_CHECKOUT_FORBIDDEN'
      );
    }

    if (!variant || !variant.isActive || !SELLABLE_LISTING_STATUSES.includes(variant.listing?.listingStatus)) {
      throw new AppError('The requested product variant is unavailable or inactive', 400, ErrorCodes.BAD_REQUEST);
    }

    // Validate restaurant menu item availability and modifier selection bounds (Part 9 / MOD-09)
    if (this.prisma.restaurantMenuItem) {
      const restaurantMenuItem = await this.prisma.restaurantMenuItem.findFirst({
        where: { listingId: variant.listing.id },
        include: {
          modifierGroups: {
            include: { options: true },
          },
        },
      });

      if (restaurantMenuItem) {
        if (restaurantMenuItem.isAvailable === false) {
          throw new AppError(
            `ITEM_UNAVAILABLE: Menu item "${variant.listing.title}" is currently out of stock (86ed)`,
            400,
            ErrorCodes.BAD_REQUEST,
            { menuItemId: restaurantMenuItem.id, reason: restaurantMenuItem.outOfStockReason }
          );
        }

        if (hasOptionIds(selectedOptions)) {
          const optIds = optionIdsOf(selectedOptions);
          for (const group of restaurantMenuItem.modifierGroups) {
            const chosen = optIds.filter((id) => group.options.some((o) => o.id === id));

            if (group.isRequired && chosen.length < group.minSelections) {
              throw new AppError(
                `Modifier group "${group.groupName}" requires at least ${group.minSelections} selection(s)`,
                400,
                ErrorCodes.VALIDATION_ERROR
              );
            }
            if (chosen.length > group.maxSelections) {
              throw new AppError(
                `Modifier group "${group.groupName}" allows at most ${group.maxSelections} selection(s)`,
                400,
                ErrorCodes.VALIDATION_ERROR
              );
            }

            for (const optId of chosen) {
              const opt = group.options.find((o) => o.id === optId);
              if (opt && opt.isAvailable === false) {
                throw new AppError(
                  `MODIFIER_UNAVAILABLE: Modifier option "${opt.optionName}" is out of stock (86ed)`,
                  400,
                  ErrorCodes.BAD_REQUEST,
                  { optionId: opt.id, optionName: opt.optionName }
                );
              }
            }
          }
        }
      }
    }

    // 2. Validate branch context if provided
    let effectiveBranchId = branchId;
    if (effectiveBranchId) {
      const branch = await this.prisma.vendorBranch.findUnique({
        where: { id: effectiveBranchId },
      });
      if (!branch || !branch.isActive || branch.isTemporarilyClosed) {
        throw new AppError('The selected branch is closed or unavailable', 400, ErrorCodes.BAD_REQUEST);
      }
      if (branch.vendorId !== variant.listing.vendorId) {
        throw new AppError('The selected branch does not belong to the listing vendor', 400, ErrorCodes.VALIDATION_ERROR);
      }
    } else {
      // Look up primary or active branch for this vendor variant
      if (this.prisma.inventoryBalance) {
        const balance = await this.prisma.inventoryBalance.findFirst({
          where: {
            listingVariantId,
            branch: { vendorId: variant.listing.vendorId, isActive: true, isTemporarilyClosed: false },
          },
          select: { branchId: true },
        });
        effectiveBranchId = balance ? balance.branchId : null;
      }
    }

    // Checkout reads `optionIds`; accept the other names older app versions send.
    const savedOptions = hasOptionIds(selectedOptions)
      ? { ...selectedOptions, optionIds: optionIdsOf(selectedOptions) }
      : selectedOptions;

    // 3. Upsert into cart_items
    const existingItem = await this.prisma.cartItem.findUnique({
      where: {
        cartId_listingVariantId: {
          cartId,
          listingVariantId,
        },
      },
    });

    let savedItem;
    if (existingItem) {
      const newQty = existingItem.quantity.add(qtyDecimal);
      savedItem = await this.prisma.cartItem.update({
        where: { id: existingItem.id },
        data: {
          quantity: newQty,
          addedPrice: variant.sellingPrice,
          branchId: effectiveBranchId || existingItem.branchId,
          selectedOptions: savedOptions || existingItem.selectedOptions,
          notes: notes !== null ? notes : existingItem.notes,
          updatedAt: new Date(),
        },
      });
    } else {
      savedItem = await this.prisma.cartItem.create({
        data: {
          cartId,
          listingVariantId,
          branchId: effectiveBranchId,
          quantity: qtyDecimal,
          addedPrice: variant.sellingPrice,
          currency: variant.currency,
          selectedOptions: savedOptions || {},
          notes,
        },
      });
    }

    // 4. Update cart activity timestamp
    await this.prisma.cart.update({
      where: { id: cartId },
      data: { lastActivityAt: new Date() },
    });

    return savedItem;
  }

  /**
   * Updates line item quantity. If quantity <= 0, deletes line item.
   * 
   * @param {Object} params
   * @param {string} params.cartId
   * @param {string} params.cartItemId
   * @param {number|string} params.quantity
   * @param {Object} [params.selectedOptions]
   */
  async updateItemQuantity({ cartId, cartItemId, itemId, quantity, selectedOptions = null }) {
    const targetItemId = cartItemId || itemId;
    const qtyDecimal = new Prisma.Decimal(quantity);

    const item = await this.prisma.cartItem.findFirst({
      where: { id: targetItemId, cartId },
    });
    if (!item) {
      throw new AppError('Cart item not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (qtyDecimal.lte(0)) {
      await this.prisma.cartItem.delete({
        where: { id: targetItemId },
      });
      await this.prisma.cart.update({
        where: { id: cartId },
        data: { lastActivityAt: new Date() },
      });
      return { deleted: true, cartItemId: targetItemId };
    }

    const updateData = {
      quantity: qtyDecimal,
      updatedAt: new Date(),
    };
    if (selectedOptions !== null) {
      updateData.selectedOptions = selectedOptions;
    }

    const updated = await this.prisma.cartItem.update({
      where: { id: targetItemId },
      data: updateData,
    });

    await this.prisma.cart.update({
      where: { id: cartId },
      data: { lastActivityAt: new Date() },
    });

    return updated;
  }

  /**
   * Removes a single line item from a cart.
   * 
   * @param {Object} params
   * @param {string} params.cartId
   * @param {string} [params.cartItemId]
   * @param {string} [params.itemId]
   */
  async removeItem({ cartId, cartItemId, itemId }) {
    const targetItemId = cartItemId || itemId;
    const item = await this.prisma.cartItem.findFirst({
      where: { id: targetItemId, cartId },
    });
    if (!item) {
      throw new AppError('Cart item not found', 404, ErrorCodes.NOT_FOUND);
    }

    await this.prisma.cartItem.delete({
      where: { id: targetItemId },
    });

    await this.prisma.cart.update({
      where: { id: cartId },
      data: { lastActivityAt: new Date() },
    });

    return { success: true, cartItemId: targetItemId };
  }

  /**
   * Clears all items in a cart.
   * 
   * @param {string} cartId
   */
  async clearCart(cartId) {
    await this.prisma.cartItem.deleteMany({
      where: { cartId },
    });

    await this.prisma.cart.update({
      where: { id: cartId },
      data: {
        appliedCouponCode: null,
        appliedCouponCampaignId: null,
        lastActivityAt: new Date(),
      },
    });

    return { success: true, cleared: true };
  }

  /**
   * Persist validated coupon selection onto an active cart.
   */
  async applyCoupon({ cartId, couponCode, campaignId = null }) {
    return this.prisma.cart.update({
      where: { id: cartId },
      data: {
        appliedCouponCode: couponCode ? String(couponCode).trim().toUpperCase() : null,
        appliedCouponCampaignId: campaignId || null,
        lastActivityAt: new Date(),
      },
    });
  }

  /**
   * Remove coupon selection from an active cart.
   */
  async clearCoupon(cartId) {
    return this.prisma.cart.update({
      where: { id: cartId },
      data: {
        appliedCouponCode: null,
        appliedCouponCampaignId: null,
        lastActivityAt: new Date(),
      },
    });
  }

  /**
   * Generates a Cart Merge Preview between a guest cart and an authenticated user cart.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.guestToken
   */
  async getMergePreview({ userId, guestToken }) {
    if (!userId) throw new AppError('User ID is required for merge preview', 400, ErrorCodes.VALIDATION_ERROR);
    if (!guestToken) throw new AppError('Guest token is required for merge preview', 400, ErrorCodes.VALIDATION_ERROR);

    const tokenHash = CartRepository.hashGuestToken(guestToken);
    const guestCart = await this.prisma.cart.findUnique({
      where: { cartToken: tokenHash },
      include: {
        items: {
          include: {
            listingVariant: {
              include: {
                listing: { select: { title: true, vendorId: true, vendor: { select: { tradeName: true } } } },
              },
            },
            branch: { select: { name: true } },
          },
        },
      },
    });

    if (!guestCart || guestCart.status !== 'ACTIVE' || guestCart.items.length === 0) {
      return { canMerge: false, reason: 'Guest cart is empty or inactive', items: [] };
    }

    const userCart = await this.prisma.cart.findFirst({
      where: { userId, status: 'ACTIVE' },
      include: {
        items: {
          include: {
            listingVariant: {
              include: {
                listing: { select: { title: true, vendorId: true, vendor: { select: { tradeName: true } } } },
              },
            },
            branch: { select: { name: true } },
          },
        },
      },
    });

    const userItemsMap = new Map();
    if (userCart) {
      for (const it of userCart.items) {
        userItemsMap.set(it.listingVariantId, it);
      }
    }

    const mergeItems = [];
    for (const gItem of guestCart.items) {
      const existing = userItemsMap.get(gItem.listingVariantId);
      const variant = gItem.listingVariant;

      if (existing) {
        // Conflict: Item exists in both carts
        mergeItems.push({
          listingVariantId: gItem.listingVariantId,
          title: variant?.variantTitle || variant?.listing?.title,
          vendorName: variant?.listing?.vendor?.tradeName || variant?.listing?.vendor?.legalName || variant?.listing?.vendor?.businessName,
          branchName: gItem.branch?.name || gItem.branch?.branchName,
          status: 'CONFLICT',
          guestQuantity: Number(gItem.quantity.toString()),
          existingUserQuantity: Number(existing.quantity.toString()),
          proposedQuantity: Number(existing.quantity.add(gItem.quantity).toString()),
          unitPrice: Number(variant.sellingPrice.toString()),
        });
      } else {
        // New item from guest cart
        mergeItems.push({
          listingVariantId: gItem.listingVariantId,
          title: variant?.variantTitle || variant?.listing?.title,
          vendorName: variant?.listing?.vendor?.tradeName || variant?.listing?.vendor?.legalName || variant?.listing?.vendor?.businessName,
          branchName: gItem.branch?.name || gItem.branch?.branchName,
          status: 'NEW_FROM_GUEST',
          guestQuantity: Number(gItem.quantity.toString()),
          existingUserQuantity: 0,
          proposedQuantity: Number(gItem.quantity.toString()),
          unitPrice: Number(variant.sellingPrice.toString()),
        });
      }
    }

    const overlappingItems = mergeItems
      .filter((i) => i.status === 'CONFLICT')
      .map((i) => ({ ...i, combinedQuantity: String(i.proposedQuantity) }));
    const guestOnlyItems = mergeItems.filter((i) => i.status === 'NEW_FROM_GUEST');

    return {
      canMerge: true,
      guestCartId: guestCart.id,
      userCartId: userCart?.id || null,
      totalMergeLines: mergeItems.length,
      items: mergeItems,
      overlappingItems,
      guestOnlyItems,
    };
  }

  /**
   * Executes customer-approved cart merge from guest cart into authenticated user cart.
   * Atomically executes in a transaction and marks guest cart as CONVERTED.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.guestToken
   * @param {string} [params.resolutionStrategy='COMBINE'] - 'COMBINE' | 'KEEP_EXISTING' | 'OVERWRITE'
   */
  async executeMerge({ userId, guestToken, resolutionStrategy = 'COMBINE', strategy = null }) {
    if (!userId) throw new AppError('User ID is required for cart merge', 400, ErrorCodes.VALIDATION_ERROR);
    if (!guestToken) throw new AppError('Guest token is required for cart merge', 400, ErrorCodes.VALIDATION_ERROR);

    const tokenHash = CartRepository.hashGuestToken(guestToken);
    const effectiveStrategy = strategy || resolutionStrategy || 'COMBINE';

    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch guest cart
      const guestCart = await tx.cart.findUnique({
        where: { cartToken: tokenHash },
        include: { items: true },
      });

      if (!guestCart || guestCart.status !== 'ACTIVE') {
        throw new AppError('Guest cart is invalid, inactive, or already merged', 400, ErrorCodes.BAD_REQUEST);
      }

      if (guestCart.items.length === 0) {
        await tx.cart.update({
          where: { id: guestCart.id },
          data: { status: 'CONVERTED' },
        });
        return { success: true, mergedCount: 0 };
      }

      // 2. Fetch or create user cart
      let userCart = await tx.cart.findFirst({
        where: { userId, status: 'ACTIVE' },
        include: { items: true },
      });

      if (!userCart) {
        userCart = await tx.cart.create({
          data: {
            userId,
            status: 'ACTIVE',
            lastActivityAt: new Date(),
          },
          include: { items: true },
        });
      }

      let mergedCount = 0;

      if (effectiveStrategy === 'OVERWRITE_WITH_GUEST' || effectiveStrategy === 'OVERWRITE') {
        // Clear all existing user cart items
        await tx.cartItem.deleteMany({
          where: { cartId: userCart.id },
        });

        // Insert all guest items into user cart
        for (const gItem of guestCart.items) {
          await tx.cartItem.create({
            data: {
              cartId: userCart.id,
              listingVariantId: gItem.listingVariantId,
              branchId: gItem.branchId,
              quantity: gItem.quantity,
              addedPrice: gItem.addedPrice,
              currency: gItem.currency,
              selectedOptions: gItem.selectedOptions || {},
              notes: gItem.notes,
            },
          });
          mergedCount++;
        }
      } else if (effectiveStrategy === 'KEEP_AUTHENTICATED' || effectiveStrategy === 'KEEP_EXISTING') {
        // User items kept intact; guest cart items are bypassed
      } else {
        // Default: MERGE_COMBINE / COMBINE
        const userItemsMap = new Map();
        for (const it of userCart.items) {
          userItemsMap.set(it.listingVariantId, it);
        }

        for (const gItem of guestCart.items) {
          const existing = userItemsMap.get(gItem.listingVariantId);

          if (existing) {
            await tx.cartItem.update({
              where: { id: existing.id },
              data: {
                quantity: existing.quantity.add(gItem.quantity),
                branchId: gItem.branchId || existing.branchId,
                updatedAt: new Date(),
              },
            });
            mergedCount++;
          } else {
            await tx.cartItem.create({
              data: {
                cartId: userCart.id,
                listingVariantId: gItem.listingVariantId,
                branchId: gItem.branchId,
                quantity: gItem.quantity,
                addedPrice: gItem.addedPrice,
                currency: gItem.currency,
                selectedOptions: gItem.selectedOptions || {},
                notes: gItem.notes,
              },
            });
            mergedCount++;
          }
        }
      }

      // 3. Mark guest cart as CONVERTED (cannot be reused)
      await tx.cart.update({
        where: { id: guestCart.id },
        data: {
          status: 'CONVERTED',
          updatedAt: new Date(),
        },
      });

      // 4. Update user cart activity
      await tx.cart.update({
        where: { id: userCart.id },
        data: { lastActivityAt: new Date() },
      });

      return {
        success: true,
        userCartId: userCart.id,
        cartId: userCart.id,
        mergedCount,
        strategy: effectiveStrategy,
        guestCartStatus: 'CONVERTED',
      };
    });
  }
}

module.exports = CartRepository;
