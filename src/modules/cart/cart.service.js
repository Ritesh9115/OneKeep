// =========================================================================
// WYNKIE — Cart Domain Service (Part 6)
// Personal cart, guest cart with cryptographic tokens, server-side
// price/stock revalidation, and login cart-merge workflows
// =========================================================================

const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { CartRepository } = require('../../repositories');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class CartService {
  /**
   * @param {Object} [deps]
   * @param {CartRepository} [deps.cartRepo]
   * @param {import('@prisma/client').PrismaClient} [deps.prisma]
   */
  constructor(deps = {}) {
    const prisma = deps.prisma || getPrismaClient();
    this.prisma = prisma;
    this.cartRepo = deps.cartRepo || new CartRepository(prisma);
  }

  /**
   * Resolves or creates a cart based on authenticated userId or guest token.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @returns {Promise<{ cart: Object, isNewGuestToken?: boolean, rawGuestToken?: string }>}
   */
  async getOrCreateCart({ userId = null, guestToken = null }) {
    return this.cartRepo.getOrCreateCart({ userId, guestToken });
  }

  /**
   * Retrieves full cart details with live price/inventory validation and vendor/branch grouping.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   */
  async getCartDetails({ userId = null, guestToken = null }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
    });

    const detailedCart = await this.cartRepo.getCartWithDetails(cart.id);

    return {
      cart: detailedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Adds an item to the cart.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @param {string} params.listingVariantId
   * @param {string} [params.branchId]
   * @param {number|string} params.quantity
   * @param {Object} [params.selectedOptions]
   * @param {string} [params.notes]
   */
  async addItem({
    userId = null,
    guestToken = null,
    listingVariantId,
    branchId = null,
    quantity = 1,
    selectedOptions = {},
    notes = null,
  }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
    });

    const item = await this.cartRepo.addItem({
      cartId: cart.id,
      listingVariantId,
      branchId,
      quantity,
      selectedOptions,
      notes,
    });

    const updatedCart = await this.cartRepo.getCartWithDetails(cart.id);

    return {
      item,
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Updates an item's quantity in the cart.
   * If quantity is 0, removes the item.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @param {string} params.itemId
   * @param {number|string} params.quantity
   * @param {string} [params.notes]
   */
  async updateQuantity({
    userId = null,
    guestToken = null,
    itemId,
    quantity,
    notes = null,
  }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
    });

    // Verify item belongs to this cart
    const existingItem = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
    });

    if (!existingItem) {
      throw new AppError('Cart item not found in current cart', 404, ErrorCodes.NOT_FOUND);
    }

    if (Number(quantity) === 0) {
      await this.cartRepo.removeItem({ cartId: cart.id, itemId });
    } else {
      await this.cartRepo.updateItemQuantity({
        cartId: cart.id,
        itemId,
        quantity,
        notes,
      });
    }

    const updatedCart = await this.cartRepo.getCartWithDetails(cart.id);

    return {
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Removes an item from the cart.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   * @param {string} params.itemId
   */
  async removeItem({ userId = null, guestToken = null, itemId }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
    });

    const existingItem = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cartId: cart.id },
    });

    if (!existingItem) {
      throw new AppError('Cart item not found in current cart', 404, ErrorCodes.NOT_FOUND);
    }

    await this.cartRepo.removeItem({ cartId: cart.id, itemId });
    const updatedCart = await this.cartRepo.getCartWithDetails(cart.id);

    return {
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Clears all items from the cart.
   * 
   * @param {Object} params
   * @param {string} [params.userId]
   * @param {string} [params.guestToken]
   */
  async clearCart({ userId = null, guestToken = null }) {
    const { cart, isNewGuestToken, rawGuestToken } = await this.cartRepo.getOrCreateCart({
      userId,
      guestToken,
    });

    await this.cartRepo.clearCart(cart.id);
    const updatedCart = await this.cartRepo.getCartWithDetails(cart.id);

    return {
      cart: updatedCart,
      isNewGuestToken,
      rawGuestToken,
    };
  }

  /**
   * Previews a merge of guest cart into authenticated customer cart upon login.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.guestToken
   */
  async getMergePreview({ userId, guestToken }) {
    if (!userId) {
      throw new AppError('Authentication required to preview cart merge', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (!guestToken) {
      throw new AppError('Guest token is required to preview cart merge', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.cartRepo.getMergePreview({ userId, guestToken });
  }

  /**
   * Executes a merge of guest cart into authenticated customer cart upon login.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.guestToken
   * @param {'MERGE_COMBINE'|'KEEP_AUTHENTICATED'|'OVERWRITE_WITH_GUEST'} [params.strategy]
   */
  async executeMerge({ userId, guestToken, strategy = 'MERGE_COMBINE' }) {
    if (!userId) {
      throw new AppError('Authentication required to merge cart', 401, ErrorCodes.AUTH_REQUIRED);
    }
    if (!guestToken) {
      throw new AppError('Guest token is required to merge cart', 400, ErrorCodes.BAD_REQUEST);
    }

    const result = await this.cartRepo.executeMerge({ userId, guestToken, strategy });
    const targetCartId = result.userCartId || result.cartId || result.cart?.id;
    const updatedCart = await this.cartRepo.getCartWithDetails(targetCartId);

    return {
      ...result,
      cart: updatedCart,
    };
  }
}

module.exports = CartService;
