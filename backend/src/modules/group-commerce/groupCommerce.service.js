// =========================================================================
// WYNKIE — Phase 5: Group Commerce & Collaborative Shopping Service
// Implements shared Group Cart, secure hashed invites, collaborative items
// with optimistic versioning, connected Group DM (via VendorConversation),
// split-payment checkout with 5-min StockReservation vs 15-min payment window,
// max 2 revision rounds, late UPI durable refund recovery, vendor fulfilment
// commitment, vendor/platform discount fee-base separation, fraud controls,
// and CORE_ADMIN + AAL2 operations overview.
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const { assertNotDemoVendorIds } = require('../../shared/utils/demoGuard');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const InventoryRepository = require('../../repositories/InventoryRepository');
const LedgerRepository = require('../../repositories/LedgerRepository');
const CashfreeAdapter = require('../../infrastructure/payments/cashfree.adapter');
const CorePaymentService = require('../../services/PaymentService');
const { publishOutboxEvent } = require('../../shared/outbox/outboxPublisher');
const { toPaise, formatPaise } = require('../../shared/utils/money');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const {
  GROUP_COMMERCE_CONFIG,
  GROUP_CART_TRANSITIONS,
  CHECKOUT_ATTEMPT_TRANSITIONS,
} = require('./groupCommerce.config');

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

class GroupCommerceService {
  constructor({
    prisma = null,
    inventoryRepo = null,
    ledgerRepo = null,
    cashfreeAdapter = null,
    corePaymentService = null,
    couponService = null,
  } = {}) {
    this.prisma = prisma || getPrismaClient();
    this.inventoryRepo = inventoryRepo || new InventoryRepository(this.prisma);
    this.ledgerRepo = ledgerRepo || new LedgerRepository(this.prisma);
    this.cashfreeAdapter = cashfreeAdapter || new CashfreeAdapter();
    this.corePaymentService = corePaymentService || new CorePaymentService({ prisma: this.prisma });
    this.couponService = couponService || null;
  }

  async _requireActiveMember(groupCartId, userId, tx = null) {
    const client = tx || this.prisma;
    const member = await client.groupCartMember.findUnique({
      where: { groupCartId_userId: { groupCartId, userId } },
    });
    if (!member || member.status !== 'ACTIVE') {
      throw new AppError('Unauthorized: active group cart membership required', 403, ErrorCodes.FORBIDDEN);
    }
    return member;
  }

  async _requireOwner(groupCartId, userId, tx = null) {
    const member = await this._requireActiveMember(groupCartId, userId, tx);
    if (member.role !== 'GROUP_OWNER') {
      throw new AppError('Only the Group Cart owner can perform this action', 403, ErrorCodes.FORBIDDEN);
    }
    return member;
  }

  async _recordAudit(tx, { groupCartId, actorUserId, eventType, metadata = {} }) {
    if (tx.groupCartAuditEvent && typeof tx.groupCartAuditEvent.create === 'function') {
      await tx.groupCartAuditEvent.create({
        data: { groupCartId, actorUserId, eventType, metadata },
      });
    }
  }

  async _postSystemMessage(tx, groupCartId, actorUserId, messageText) {
    if (!tx.vendorConversation || !tx.conversationMessage) return;
    const conv = await tx.vendorConversation.findUnique({ where: { groupCartId } });
    if (!conv) return;
    await tx.conversationMessage.create({
      data: {
        conversationId: conv.id,
        senderUserId: actorUserId,
        senderType: 'SYSTEM',
        messageText,
      },
    });
    await tx.vendorConversation.update({
      where: { id: conv.id },
      data: { lastMessageAt: new Date() },
    });
  }

  async _notifyGroupMembers(tx, { groupCartId, userIds, eventType, title, body, referenceId }) {
    if (!tx.transactionalOutboxEvent || typeof tx.transactionalOutboxEvent.findUnique !== 'function') return;
    for (const uid of userIds || []) {
      await publishOutboxEvent(tx, {
        aggregateType: 'GROUP_CART',
        aggregateId: groupCartId,
        eventType,
        idempotencyKey: `grp_notif:${eventType}:${referenceId}:${uid}`,
        payload: { recipientUserId: uid, groupCartId, title, body, referenceType: 'GROUP_CART', referenceId },
      });
    }
  }

  // =========================================================================
  // 5A. GROUP CART CREATION, INVITES & MEMBERSHIP
  // =========================================================================

  async createGroupCart({ title, appliedCouponCode = null }, actorUserId) {
    const groupCode = `GRP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(Date.now() + GROUP_COMMERCE_CONFIG.CART_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$executeRaw === 'function') {
        const lockKey = `grp_owner_quota_${actorUserId}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      }
      const activeOwnedCount = await tx.groupCart.count({
        where: { ownerUserId: actorUserId, status: { in: ['ACTIVE', 'CHECKOUT_IN_PROGRESS', 'REVISION_REQUIRED'] } },
      });
      if (activeOwnedCount >= GROUP_COMMERCE_CONFIG.MAX_ACTIVE_GROUPS_PER_OWNER) {
        throw new AppError(
          `Group creation limit reached (max ${GROUP_COMMERCE_CONFIG.MAX_ACTIVE_GROUPS_PER_OWNER} active groups)`,
          429,
          ErrorCodes.RATE_LIMITED || 'RATE_LIMITED'
        );
      }

      const cart = await tx.groupCart.create({
        data: {
          groupCode,
          title: title.trim(),
          ownerUserId: actorUserId,
          status: 'ACTIVE',
          version: 1,
          appliedCouponCode: appliedCouponCode || null,
          expiresAt,
          members: {
            create: {
              userId: actorUserId,
              role: 'GROUP_OWNER',
              status: 'ACTIVE',
            },
          },
        },
        include: { members: true },
      });

      // Exactly one connected Group DM via existing VendorConversation
      let conversation = null;
      if (tx.vendorConversation && typeof tx.vendorConversation.create === 'function') {
        conversation = await tx.vendorConversation.create({
          data: {
            conversationNumber: `GDM-${groupCode}`,
            customerUserId: actorUserId,
            groupCartId: cart.id,
            contextType: 'GROUP_CART',
            status: 'ACTIVE',
            participants: {
              create: {
                userId: actorUserId,
                role: 'GROUP_OWNER',
                isActive: true,
              },
            },
          },
        });
      }

      await this._recordAudit(tx, {
        groupCartId: cart.id,
        actorUserId,
        eventType: 'GROUP_CART_CREATED',
        metadata: { title: cart.title, groupCode },
      });

      return { groupCart: cart, conversation };
    });
  }

  async listMyGroupCarts(userId) {
    const memberships = await this.prisma.groupCartMember.findMany({
      where: { userId, status: 'ACTIVE' },
      include: {
        groupCart: {
          include: {
            members: { where: { status: 'ACTIVE' } },
            items: { where: { status: 'ACTIVE' } },
            checkoutAttempts: { orderBy: { attemptNumber: 'desc' }, take: 1 },
            conversation: { select: { id: true, conversationNumber: true, lastMessageAt: true } },
          },
        },
      },
      orderBy: { joinedAt: 'desc' },
    });
    return memberships.map((m) => m.groupCart).filter(Boolean);
  }

  async getGroupCartDetails(groupCartId, userId) {
    await this._requireActiveMember(groupCartId, userId);
    const cart = await this.prisma.groupCart.findUnique({
      where: { id: groupCartId },
      include: {
        members: true,
        items: { where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } },
        checkoutAttempts: {
          orderBy: { attemptNumber: 'desc' },
          take: 5,
          include: { contributions: true },
        },
        conversation: { select: { id: true, conversationNumber: true, status: true, lastMessageAt: true } },
      },
    });
    if (!cart) {
      throw new AppError('Group Cart not found', 404, ErrorCodes.NOT_FOUND);
    }

    const breakdown = this._computeCartSummary(cart.items);
    await this._addDisplayNames(cart);
    return { groupCart: cart, summary: breakdown };
  }

  /** Adds people's names and product titles, so the shop never has to show ids. */
  async _addDisplayNames(cart) {
    const userIds = [...new Set((cart.members || []).map((m) => m.userId))];
    const variantIds = [...new Set((cart.items || []).map((i) => i.listingVariantId))];
    const [users, variants] = await Promise.all([
      userIds.length > 0 && typeof this.prisma.user?.findMany === 'function'
        ? this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } })
        : [],
      variantIds.length > 0 && typeof this.prisma.listingVariant?.findMany === 'function'
        ? this.prisma.listingVariant.findMany({
            where: { id: { in: variantIds } },
            select: {
              id: true,
              variantTitle: true,
              listing: { select: { title: true, vendor: { select: { tradeName: true } } } },
            },
          })
        : [],
    ]);
    const names = new Map((users || []).map((u) => [u.id, u.displayName]));
    const products = new Map((variants || []).map((v) => [v.id, v]));
    for (const member of cart.members || []) member.displayName = names.get(member.userId) || null;
    for (const item of cart.items || []) {
      const product = products.get(item.listingVariantId);
      item.title = product?.listing?.title || null;
      item.variantTitle = product?.variantTitle || null;
      item.shopName = product?.listing?.vendor?.tradeName || null;
    }
  }

  /** The saved address must belong to the person starting the payment. */
  async _resolveShippingSnapshot(tx, payload, actorUserId) {
    if (!payload.shippingAddressId || typeof tx.userAddress?.findFirst !== 'function') {
      return payload.shippingAddressSnapshot || { recipientName: 'Group Order' };
    }
    const address = await tx.userAddress.findFirst({
      where: { id: payload.shippingAddressId, userId: actorUserId, isActive: true },
    });
    if (!address) {
      throw new AppError('Please choose one of your saved addresses', 422, ErrorCodes.VALIDATION_ERROR);
    }
    return {
      recipientName: address.recipientName,
      recipientPhone: address.recipientPhone,
      phone: address.recipientPhone,
      addressLine1: address.addressLine1,
      line1: address.addressLine1,
      addressLine2: address.addressLine2,
      landmark: address.landmark,
      city: address.city,
      state: address.state,
      postalCode: address.postalCode,
      latitude: address.latitude == null ? null : Number(address.latitude),
      longitude: address.longitude == null ? null : Number(address.longitude),
    };
  }

  _computeCartSummary(items = []) {
    let subtotalPaise = 0;
    const byVendor = new Map();
    const byMember = new Map();

    for (const it of items) {
      if (it.status !== 'ACTIVE') continue;
      const linePaise = Math.round(toPaise(it.unitPriceSnapshot) * Number(it.quantity));
      subtotalPaise += linePaise;

      const vEntry = byVendor.get(it.vendorId) || { vendorId: it.vendorId, branchId: it.branchId, subtotalPaise: 0, itemCount: 0 };
      vEntry.subtotalPaise += linePaise;
      vEntry.itemCount += 1;
      byVendor.set(it.vendorId, vEntry);

      const mEntry = byMember.get(it.addedByUserId) || { userId: it.addedByUserId, subtotalPaise: 0, itemCount: 0 };
      mEntry.subtotalPaise += linePaise;
      mEntry.itemCount += 1;
      byMember.set(it.addedByUserId, mEntry);
    }

    return {
      subtotalAmount: formatPaise(subtotalPaise),
      vendorBreakdown: Array.from(byVendor.values()).map((v) => ({
        vendorId: v.vendorId,
        branchId: v.branchId,
        subtotalAmount: formatPaise(v.subtotalPaise),
        itemCount: v.itemCount,
      })),
      memberAttribution: Array.from(byMember.values()).map((m) => ({
        userId: m.userId,
        subtotalAmount: formatPaise(m.subtotalPaise),
        itemCount: m.itemCount,
      })),
    };
  }

  async createInvite(groupCartId, { invitedUserId = null, invitedEmail = null }, actorUserId) {
    return this.prisma.$transaction(async (tx) => {
      await this._requireActiveMember(groupCartId, actorUserId, tx);
      if (typeof tx.$executeRaw === 'function') {
        const lockKey = `grp_invite_quota_${groupCartId}`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      }

      // Rate-limit invite creation per group/hour atomically inside transaction
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const recentInvites = await tx.groupCartInvite.count({
        where: { groupCartId, createdAt: { gte: oneHourAgo } },
      });
      if (recentInvites >= GROUP_COMMERCE_CONFIG.MAX_INVITES_PER_GROUP_HOUR) {
        throw new AppError('Invite rate limit exceeded for this group', 429, ErrorCodes.RATE_LIMITED || 'RATE_LIMITED');
      }

      const rawToken = crypto.randomBytes(32).toString('base64url');
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + GROUP_COMMERCE_CONFIG.INVITE_EXPIRY_HOURS * 60 * 60 * 1000);

      const invite = await tx.groupCartInvite.create({
        data: {
          groupCartId,
          invitedByUserId: actorUserId,
          invitedUserId,
          invitedEmail: invitedEmail ? invitedEmail.toLowerCase() : null,
          tokenHash,
          status: 'PENDING',
          expiresAt,
        },
      });

      await this._recordAudit(tx, {
        groupCartId,
        actorUserId,
        eventType: 'INVITE_CREATED',
        metadata: { inviteId: invite.id, invitedUserId, expiresAt },
      });

      return { inviteId: invite.id, token: rawToken, expiresAt };
    });
  }

  async respondToInvite({ token, action }, actorUserId) {
    const tokenHash = hashToken(token);

    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.groupCartInvite.findUnique({ where: { tokenHash } });
      if (!invite) {
        throw new AppError('Invalid or unknown group invite token', 404, ErrorCodes.NOT_FOUND);
      }
      if (invite.status !== 'PENDING') {
        throw new AppError(`Invite already ${invite.status.toLowerCase()} (replay rejected)`, 409, ErrorCodes.CONFLICT);
      }
      if (new Date(invite.expiresAt).getTime() < Date.now()) {
        await tx.groupCartInvite.update({ where: { id: invite.id }, data: { status: 'EXPIRED' } });
        throw new AppError('Group invite token has expired', 410, ErrorCodes.VALIDATION_ERROR);
      }
      if (invite.invitedUserId && invite.invitedUserId !== actorUserId) {
        throw new AppError('This invitation is bound to a different user', 403, ErrorCodes.FORBIDDEN);
      }

      // Single-use atomic claim
      if (typeof tx.groupCartInvite.updateMany === 'function') {
        const claimed = await tx.groupCartInvite.updateMany({
          where: { id: invite.id, status: 'PENDING' },
          data: {
            status: action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED',
            redeemedByUserId: actorUserId,
            redeemedAt: new Date(),
          },
        });
        if (claimed && claimed.count === 0) {
          throw new AppError('Invite already redeemed concurrently', 409, ErrorCodes.CONFLICT);
        }
      } else {
        await tx.groupCartInvite.update({
          where: { id: invite.id },
          data: {
            status: action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED',
            redeemedByUserId: actorUserId,
            redeemedAt: new Date(),
          },
        });
      }

      if (action === 'DECLINE') {
        await this._recordAudit(tx, {
          groupCartId: invite.groupCartId,
          actorUserId,
          eventType: 'INVITE_DECLINED',
          metadata: { inviteId: invite.id },
        });
        return { status: 'DECLINED', groupCartId: invite.groupCartId };
      }

      // Check banned/churn protection
      const existingMember = await tx.groupCartMember.findUnique({
        where: { groupCartId_userId: { groupCartId: invite.groupCartId, userId: actorUserId } },
      });
      if (existingMember?.status === 'BANNED') {
        throw new AppError('User is banned from this Group Cart', 403, ErrorCodes.FORBIDDEN);
      }

      if (existingMember) {
        await tx.groupCartMember.update({
          where: { id: existingMember.id },
          data: { status: 'ACTIVE', joinedAt: new Date(), leftAt: null },
        });
      } else {
        await tx.groupCartMember.create({
          data: {
            groupCartId: invite.groupCartId,
            userId: actorUserId,
            role: 'GROUP_MEMBER',
            status: 'ACTIVE',
          },
        });
      }

      // Sync Group DM participant access
      if (tx.vendorConversation && tx.conversationParticipant) {
        const conv = await tx.vendorConversation.findUnique({ where: { groupCartId: invite.groupCartId } });
        if (conv) {
          const existingPart = await tx.conversationParticipant.findUnique({
            where: { conversationId_userId: { conversationId: conv.id, userId: actorUserId } },
          });
          if (existingPart) {
            await tx.conversationParticipant.update({
              where: { id: existingPart.id },
              data: { isActive: true },
            });
          } else {
            await tx.conversationParticipant.create({
              data: { conversationId: conv.id, userId: actorUserId, role: 'GROUP_MEMBER', isActive: true },
            });
          }
        }
      }

      await this._postSystemMessage(tx, invite.groupCartId, actorUserId, 'A new member joined the Group Cart.');
      await this._recordAudit(tx, {
        groupCartId: invite.groupCartId,
        actorUserId,
        eventType: 'MEMBER_JOINED',
        metadata: { inviteId: invite.id },
      });

      return { status: 'ACCEPTED', groupCartId: invite.groupCartId };
    });
  }

  async leaveGroup(groupCartId, actorUserId) {
    return this.prisma.$transaction(async (tx) => {
      const member = await this._requireActiveMember(groupCartId, actorUserId, tx);
      if (member.role === 'GROUP_OWNER') {
        throw new AppError('Group owner cannot leave without cancelling the Group Cart', 422, ErrorCodes.VALIDATION_ERROR);
      }
      await tx.groupCartMember.update({
        where: { id: member.id },
        data: { status: 'LEFT', leftAt: new Date() },
      });
      await this._revokeDmParticipant(tx, groupCartId, actorUserId);
      await this._postSystemMessage(tx, groupCartId, actorUserId, 'A member left the Group Cart.');
      await this._recordAudit(tx, { groupCartId, actorUserId, eventType: 'MEMBER_LEFT' });
      return { status: 'LEFT', groupCartId };
    });
  }

  async removeMember(groupCartId, targetUserId, { reason = 'Removed by group owner' }, actorUserId) {
    return this.prisma.$transaction(async (tx) => {
      await this._requireOwner(groupCartId, actorUserId, tx);
      if (targetUserId === actorUserId) {
        throw new AppError('Owner cannot remove themselves', 422, ErrorCodes.VALIDATION_ERROR);
      }
      const target = await tx.groupCartMember.findUnique({
        where: { groupCartId_userId: { groupCartId, userId: targetUserId } },
      });
      if (!target || target.status !== 'ACTIVE') {
        throw new AppError('Active target member not found', 404, ErrorCodes.NOT_FOUND);
      }
      await tx.groupCartMember.update({
        where: { id: target.id },
        data: { status: 'REMOVED', leftAt: new Date(), removedByUserId: actorUserId, removalReason: reason },
      });
      await this._revokeDmParticipant(tx, groupCartId, targetUserId);
      await this._postSystemMessage(tx, groupCartId, actorUserId, 'A member was removed from the Group Cart.');
      await this._recordAudit(tx, {
        groupCartId,
        actorUserId,
        eventType: 'MEMBER_REMOVED',
        metadata: { targetUserId, reason },
      });
      return { status: 'REMOVED', targetUserId };
    });
  }

  async _revokeDmParticipant(tx, groupCartId, userId) {
    if (!tx.vendorConversation || !tx.conversationParticipant) return;
    const conv = await tx.vendorConversation.findUnique({ where: { groupCartId } });
    if (!conv) return;
    await tx.conversationParticipant.updateMany({
      where: { conversationId: conv.id, userId },
      data: { isActive: false },
    });
  }

  // =========================================================================
  // 5B. COLLABORATIVE CART ITEMS (OPTIMISTIC VERSIONING)
  // =========================================================================

  async addCartItem(groupCartId, { listingVariantId, branchId, quantity, expectedVersion = null, idempotencyKey = null }, actorUserId) {
    if (idempotencyKey && typeof this.prisma.groupCartItem.findUnique === 'function') {
      const existingByIdem = await this.prisma.groupCartItem.findUnique({ where: { idempotencyKey } });
      if (existingByIdem) return existingByIdem;
    }
    return this.prisma.$transaction(async (tx) => {
      await this._requireActiveMember(groupCartId, actorUserId, tx);
      const cart = await tx.groupCart.findUnique({ where: { id: groupCartId } });
      if (!cart || !['ACTIVE', 'REVISION_REQUIRED'].includes(cart.status)) {
        throw new AppError(`Cannot modify items when Group Cart is ${cart?.status || 'missing'}`, 409, ErrorCodes.CONFLICT);
      }
      if (expectedVersion !== null && expectedVersion !== undefined && cart.version !== expectedVersion) {
        throw new AppError('Concurrent Group Cart modification detected; refresh and retry', 409, ErrorCodes.CONFLICT);
      }

      const variant = await tx.listingVariant.findUnique({
        where: { id: listingVariantId },
        include: {
          listing: { select: { id: true, vendorId: true, listingStatus: true, title: true } },
          inventoryBalances: { where: { branchId } },
        },
      });
      if (!variant || !variant.isActive || !['PUBLISHED', 'ACTIVE'].includes(variant.listing?.listingStatus)) {
        throw new AppError('Listing variant is unavailable or inactive', 404, ErrorCodes.NOT_FOUND);
      }
      const bal = variant.inventoryBalances?.[0];
      const sellable = bal
        ? Number(bal.onHandQty || 0) - Number(bal.reservedQty || 0) - Number(bal.transferReservedQty || 0) - Number(bal.damagedQty || 0)
        : 0;
      if (sellable < Number(quantity)) {
        throw new AppError(`Insufficient sellable stock (available: ${sellable})`, 422, ErrorCodes.VALIDATION_ERROR);
      }

      // Bump cart version atomically (optimistic concurrency guard)
      if (typeof tx.groupCart.updateMany === 'function') {
        const bumped = await tx.groupCart.updateMany({
          where: { id: groupCartId, version: cart.version },
          data: { version: cart.version + 1 },
        });
        if (bumped && bumped.count === 0) {
          throw new AppError('Concurrent Group Cart update conflict', 409, ErrorCodes.CONFLICT);
        }
      }

      const existingItem = await tx.groupCartItem.findUnique({
        where: { groupCartId_listingVariantId_addedByUserId: { groupCartId, listingVariantId, addedByUserId: actorUserId } },
      });

      let item;
      if (existingItem) {
        const nextQty = existingItem.status === 'ACTIVE' ? Number(existingItem.quantity) + Number(quantity) : Number(quantity);
        if (sellable < nextQty) {
          throw new AppError(`Insufficient sellable stock for combined quantity (${nextQty})`, 422, ErrorCodes.VALIDATION_ERROR);
        }
        item = await tx.groupCartItem.update({
          where: { id: existingItem.id },
          data: {
            quantity: new Prisma.Decimal(nextQty),
            unitPriceSnapshot: variant.sellingPrice,
            branchId,
            status: 'ACTIVE',
            version: existingItem.version + 1,
          },
        });
      } else {
        item = await tx.groupCartItem.create({
          data: {
            groupCartId,
            listingVariantId,
            vendorId: variant.listing.vendorId,
            branchId,
            addedByUserId: actorUserId,
            quantity: new Prisma.Decimal(quantity),
            unitPriceSnapshot: variant.sellingPrice,
            status: 'ACTIVE',
            version: 1,
            ...(idempotencyKey ? { idempotencyKey } : {}),
          },
        });
      }

      await this._recordAudit(tx, {
        groupCartId,
        actorUserId,
        eventType: 'CART_ITEM_ADDED',
        metadata: { itemId: item.id, listingVariantId, quantity },
      });
      return item;
    });
  }

  async updateCartItem(groupCartId, itemId, { quantity, expectedVersion }, actorUserId) {
    return this.prisma.$transaction(async (tx) => {
      const member = await this._requireActiveMember(groupCartId, actorUserId, tx);
      const item = await tx.groupCartItem.findUnique({ where: { id: itemId } });
      if (!item || item.groupCartId !== groupCartId || item.status !== 'ACTIVE') {
        throw new AppError('Group cart item not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (item.addedByUserId !== actorUserId && member.role !== 'GROUP_OWNER') {
        throw new AppError('Only the item contributor or Group Owner can update this item', 403, ErrorCodes.FORBIDDEN);
      }
      if (item.version !== expectedVersion) {
        throw new AppError('Optimistic version conflict on cart item; refresh and retry', 409, ErrorCodes.CONFLICT);
      }

      if (typeof tx.groupCartItem.updateMany === 'function') {
        const res = await tx.groupCartItem.updateMany({
          where: { id: itemId, version: expectedVersion, status: 'ACTIVE' },
          data: { quantity: new Prisma.Decimal(quantity), version: expectedVersion + 1 },
        });
        if (res && res.count === 0) {
          throw new AppError('Concurrent item update conflict', 409, ErrorCodes.CONFLICT);
        }
        return tx.groupCartItem.findUnique({ where: { id: itemId } });
      }
      return tx.groupCartItem.update({
        where: { id: itemId },
        data: { quantity: new Prisma.Decimal(quantity), version: expectedVersion + 1 },
      });
    });
  }

  async removeCartItem(groupCartId, itemId, { expectedVersion }, actorUserId) {
    return this.prisma.$transaction(async (tx) => {
      const member = await this._requireActiveMember(groupCartId, actorUserId, tx);
      const item = await tx.groupCartItem.findUnique({ where: { id: itemId } });
      if (!item || item.groupCartId !== groupCartId || item.status !== 'ACTIVE') {
        throw new AppError('Group cart item not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (item.addedByUserId !== actorUserId && member.role !== 'GROUP_OWNER') {
        throw new AppError('Only the item contributor or Group Owner can remove this item', 403, ErrorCodes.FORBIDDEN);
      }
      if (item.version !== expectedVersion) {
        throw new AppError('Optimistic version conflict on cart item; refresh and retry', 409, ErrorCodes.CONFLICT);
      }

      let updated;
      if (typeof tx.groupCartItem.updateMany === 'function') {
        const res = await tx.groupCartItem.updateMany({
          where: { id: itemId, version: expectedVersion, status: 'ACTIVE' },
          data: { status: 'REMOVED', version: expectedVersion + 1 },
        });
        if (res && res.count === 0) {
          throw new AppError('Concurrent item removal conflict', 409, ErrorCodes.CONFLICT);
        }
        updated = await tx.groupCartItem.findUnique({ where: { id: itemId } });
      } else {
        updated = await tx.groupCartItem.update({
          where: { id: itemId },
          data: { status: 'REMOVED', version: expectedVersion + 1 },
        });
      }
      await this._recordAudit(tx, { groupCartId, actorUserId, eventType: 'CART_ITEM_REMOVED', metadata: { itemId, expectedVersion } });
      return updated;
    });
  }

  // =========================================================================
  // 5C. GROUP DM & MODERATION (REUSES VendorConversation / ConversationMessage)
  // =========================================================================

  async getGroupMessages(groupCartId, actorUserId, { limit = 50, cursor = null } = {}) {
    await this._requireActiveMember(groupCartId, actorUserId);
    const conv = await this.prisma.vendorConversation.findUnique({ where: { groupCartId } });
    if (!conv) {
      throw new AppError('Group conversation not found', 404, ErrorCodes.NOT_FOUND);
    }
    const part = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: conv.id, userId: actorUserId } },
    });
    if (!part || !part.isActive) {
      throw new AppError('Conversation access revoked', 403, ErrorCodes.FORBIDDEN);
    }

    const messages = await this.prisma.conversationMessage.findMany({
      where: { conversationId: conv.id, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: Math.min(100, Number(limit) || 50),
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    return { conversation: conv, messages };
  }

  async sendGroupMessage(groupCartId, { messageText, clientMessageId = null }, actorUserId) {
    await this._requireActiveMember(groupCartId, actorUserId);
    const conv = await this.prisma.vendorConversation.findUnique({ where: { groupCartId } });
    if (!conv) {
      throw new AppError('Group conversation not found', 404, ErrorCodes.NOT_FOUND);
    }
    const part = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: conv.id, userId: actorUserId } },
    });
    if (!part || !part.isActive) {
      throw new AppError('Conversation access revoked for removed/inactive member', 403, ErrorCodes.FORBIDDEN);
    }

    // Message flooding protection
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    const recentMsgCount = await this.prisma.conversationMessage.count({
      where: { conversationId: conv.id, senderUserId: actorUserId, createdAt: { gte: oneMinuteAgo } },
    });
    if (recentMsgCount >= GROUP_COMMERCE_CONFIG.MAX_MESSAGES_PER_MINUTE) {
      throw new AppError('Message rate limit exceeded; please slow down', 429, ErrorCodes.RATE_LIMITED || 'RATE_LIMITED');
    }

    const msg = await this.prisma.conversationMessage.create({
      data: {
        conversationId: conv.id,
        senderUserId: actorUserId,
        senderType: 'CUSTOMER',
        messageText: messageText.trim(),
        clientMessageId,
      },
    });
    await this.prisma.vendorConversation.update({
      where: { id: conv.id },
      data: { lastMessageAt: new Date() },
    });
    return msg;
  }

  async reportGroupContent(groupCartId, { targetUserId = null, messageId = null, reason }, actorUserId) {
    await this._requireActiveMember(groupCartId, actorUserId);
    const report = await this.prisma.groupModerationReport.create({
      data: {
        groupCartId,
        reporterUserId: actorUserId,
        targetUserId,
        messageId,
        reason,
        status: 'OPEN',
      },
    });
    await this._recordAudit(this.prisma, {
      groupCartId,
      actorUserId,
      eventType: 'MODERATION_REPORT_CREATED',
      metadata: { reportId: report.id, targetUserId, messageId },
    });
    return report;
  }

  // =========================================================================
  // 5D & 7. SPLIT-PAYMENT CHECKOUT, 5-MIN RESERVATION vs 15-MIN PAYMENT WINDOW
  // =========================================================================

  /**
   * Resolve the authoritative effective commission rate (fraction 0..1) for a vendor.
   * Source of truth:
   *   1. Vendor.commissionRateOverride (percentage 0..100, e.g. 12.50 -> 0.1250)
   *   2. Active VendorSubscription -> SubscriptionPlan.commissionDiscountRate (fraction 0..1)
   * Throws 422 if no commission rate is configured for the vendor (never silently defaults to 10%).
   */
  async _resolveVendorCommissionRate(tx, vendorId, now = new Date()) {
    const vendorRec =
      tx.vendor && typeof tx.vendor.findUnique === 'function'
        ? await tx.vendor.findUnique({
            where: { id: vendorId },
            select: { id: true, commissionRateOverride: true },
          })
        : null;

    if (!vendorRec || vendorRec.commissionRateOverride === null || vendorRec.commissionRateOverride === undefined) {
      throw new AppError(
        `Commission rate is not configured for vendor ${vendorId}`,
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    const baseRate = new Prisma.Decimal(vendorRec.commissionRateOverride).div(100);
    if (baseRate.lt(0) || baseRate.gt(1)) {
      throw new AppError(
        `Invalid commission rate configured for vendor ${vendorId}`,
        422,
        ErrorCodes.VALIDATION_ERROR
      );
    }

    let discountRate = new Prisma.Decimal('0.0000');
    if (tx.vendorSubscription && typeof tx.vendorSubscription.findFirst === 'function') {
      const activeSub = await tx.vendorSubscription.findFirst({
        where: {
          vendorId,
          status: 'ACTIVE',
          currentPeriodStart: { lte: now },
          currentPeriodEnd: { gte: now },
          plan: { isActive: true },
        },
        orderBy: { createdAt: 'desc' },
        select: { plan: { select: { commissionDiscountRate: true } } },
      });
      if (activeSub?.plan?.commissionDiscountRate != null) {
        discountRate = new Prisma.Decimal(activeSub.plan.commissionDiscountRate);
      }
    }

    const effective = baseRate.sub(discountRate);
    const clamped = effective.lt(0) ? new Prisma.Decimal('0.0000') : effective;
    return new Prisma.Decimal(clamped.toFixed(4));
  }

  async _authoritativelyPriceItems(tx, items, couponCode = null) {
    const variantIds = items.map((i) => i.listingVariantId);
    const variants = await tx.listingVariant.findMany({
      where: { id: { in: variantIds }, isActive: true },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            vendorId: true,
            listingStatus: true,
          },
        },
      },
    });
    const varMap = new Map(variants.map((v) => [v.id, v]));

    let subtotalPaise = 0;
    let taxPaise = 0;
    const pricedLines = [];
    const vendorSubtotals = new Map();

    for (const item of items) {
      const v = varMap.get(item.listingVariantId);
      if (!v || !['PUBLISHED', 'ACTIVE'].includes(v.listing?.listingStatus)) {
        throw new AppError(`Variant ${item.listingVariantId} is no longer available`, 422, ErrorCodes.VALIDATION_ERROR);
      }
      const qty = Number(item.quantity);
      const unitPaise = toPaise(v.sellingPrice);
      const lineSubPaise = Math.round(unitPaise * qty);
      const taxRate = Number(v.attributesJson?.taxRate ?? v.listing?.catalogProduct?.taxRate ?? 0);
      const lineTaxPaise = Math.round(lineSubPaise * taxRate);

      subtotalPaise += lineSubPaise;
      taxPaise += lineTaxPaise;
      pricedLines.push({
        item,
        variant: v,
        qty,
        unitPaise,
        lineSubPaise,
        taxRate,
        lineTaxPaise,
      });

      const prevV = vendorSubtotals.get(v.listing.vendorId) || 0;
      vendorSubtotals.set(v.listing.vendorId, prevV + lineSubPaise);
    }

    // Coupon discount separation: vendor-funded reduces fee base; platform-funded does NOT
    let vendorDiscountPaise = 0;
    let platformCouponDiscountPaise = 0;
    if (couponCode && tx.couponCampaign && typeof tx.couponCampaign.findFirst === 'function') {
      const campaign = await tx.couponCampaign.findFirst({
        where: { code: couponCode.trim().toUpperCase(), status: 'ACTIVE' },
      });
      if (campaign) {
        const rawDisc =
          campaign.discountType === 'PERCENTAGE'
            ? Math.round((subtotalPaise * Number(campaign.discountValue || 0)) / 100)
            : toPaise(campaign.discountValue || 0);
        const capped = Math.min(subtotalPaise, rawDisc);
        if (campaign.fundingSource === 'VENDOR') vendorDiscountPaise = capped;
        else platformCouponDiscountPaise = capped;
      }
    }

    const totalDiscountPaise = vendorDiscountPaise + platformCouponDiscountPaise;

    // Authoritative Group Cart Platform Fee:
    // Fee rate comes strictly from central/env config (0 BPS if unconfigured; never invent a commercial rate).
    // Vendor-funded discounts reduce the fee base; platform-funded coupons do NOT.
    const platformFeeBasePaise = Math.max(0, subtotalPaise - vendorDiscountPaise);
    const rawFeeBps = process.env.GROUP_CART_PLATFORM_FEE_BPS ?? 0;
    const groupPlatformFeeBps = Number(rawFeeBps);
    if (!Number.isFinite(groupPlatformFeeBps) || groupPlatformFeeBps < 0 || groupPlatformFeeBps > 10000) {
      throw new AppError('Invalid GROUP_CART_PLATFORM_FEE_BPS configuration', 500, ErrorCodes.INTERNAL_ERROR);
    }
    const platformFeePaise =
      platformFeeBasePaise > 0 && groupPlatformFeeBps > 0
        ? Math.round((platformFeeBasePaise * groupPlatformFeeBps) / 10000)
        : 0;

    const totalPaise = Math.max(0, subtotalPaise - totalDiscountPaise + taxPaise + platformFeePaise);

    return {
      pricedLines,
      subtotalPaise,
      vendorDiscountPaise,
      platformCouponDiscountPaise,
      totalDiscountPaise,
      taxPaise,
      platformFeePaise,
      totalPaise,
      platformFeeBasePaise,
    };
  }

  async initiateGroupCheckout(groupCartId, payload, actorUserId) {
    const existing = await this.prisma.groupCheckoutAttempt.findUnique({
      where: { idempotencyKey: payload.idempotencyKey },
      include: { contributions: true },
    });
    if (existing) return { isDuplicate: true, attempt: existing };

    return this.prisma.$transaction(async (tx) => {
      await this._requireOwner(groupCartId, actorUserId, tx);
      const cart = await tx.groupCart.findUnique({
        where: { id: groupCartId },
        include: {
          members: { where: { status: 'ACTIVE' } },
          items: { where: { status: 'ACTIVE' } },
          checkoutAttempts: { orderBy: { attemptNumber: 'desc' }, take: 1 },
        },
      });
      if (!cart || !GROUP_CART_TRANSITIONS[cart.status]?.has('CHECKOUT_IN_PROGRESS')) {
        throw new AppError(`Cannot start checkout when Group Cart is ${cart?.status || 'missing'}`, 409, ErrorCodes.CONFLICT);
      }
      if (!cart.items || cart.items.length === 0) {
        throw new AppError('Cannot checkout an empty Group Cart', 422, ErrorCodes.VALIDATION_ERROR);
      }

      await assertNotDemoVendorIds(
        tx,
        [cart.vendorId, ...(cart.items || []).map((i) => i.vendorId)],
        'group checkout'
      );

      const shippingAddressSnapshot = await this._resolveShippingSnapshot(tx, payload, actorUserId);
      const priced = await this._authoritativelyPriceItems(tx, cart.items, payload.couponCode || cart.appliedCouponCode);

      // Compute participant allocations (integer paise exact sum === totalPaise)
      let contributionSpecs = [];
      if (Array.isArray(payload.allocations) && payload.allocations.length > 0) {
        const activeUserIds = new Set(cart.members.map((m) => m.userId));
        let allocSum = 0;
        for (const a of payload.allocations) {
          if (!activeUserIds.has(a.userId)) {
            throw new AppError(`User ${a.userId} is not an active member of this Group Cart`, 422, ErrorCodes.VALIDATION_ERROR);
          }
          const p = toPaise(a.allocatedAmount);
          allocSum += p;
          contributionSpecs.push({ userId: a.userId, amountPaise: p });
        }
        if (allocSum !== priced.totalPaise) {
          throw new AppError(
            `Contribution allocations (${formatPaise(allocSum)}) must equal exact Group Checkout total (${formatPaise(priced.totalPaise)})`,
            422,
            ErrorCodes.VALIDATION_ERROR
          );
        }
      } else {
        // Equal split across active members with remainder paise assigned to owner
        const members = cart.members;
        const count = members.length;
        const baseShare = Math.floor(priced.totalPaise / count);
        let remainder = priced.totalPaise - baseShare * count;
        contributionSpecs = members.map((m) => {
          const extra = m.userId === actorUserId ? remainder : 0;
          if (m.userId === actorUserId) remainder = 0;
          return { userId: m.userId, amountPaise: baseShare + extra };
        });
      }

      const attemptNumber = (cart.checkoutAttempts?.[0]?.attemptNumber || 0) + 1;
      const now = Date.now();
      const reservationExpiresAt = new Date(now + GROUP_COMMERCE_CONFIG.INVENTORY_RESERVATION_TTL_MINUTES * 60 * 1000);
      const paymentDeadlineAt = new Date(now + GROUP_COMMERCE_CONFIG.SPLIT_PAYMENT_DEADLINE_MINUTES * 60 * 1000);
      const escalationAt = new Date(now + GROUP_COMMERCE_CONFIG.RECONCILIATION_ESCALATION_MINUTES * 60 * 1000);

      const attemptId = crypto.randomUUID();
      const attempt = await tx.groupCheckoutAttempt.create({
        data: {
          id: attemptId,
          groupCartId,
          attemptNumber,
          revisionRound: 0,
          status: 'PENDING_CONTRIBUTIONS',
          initiatedByUserId: actorUserId,
          shippingAddressId: payload.shippingAddressId || null,
          shippingAddressSnapshot,
          subtotalAmount: new Prisma.Decimal(formatPaise(priced.subtotalPaise)),
          vendorDiscountAmount: new Prisma.Decimal(formatPaise(priced.vendorDiscountPaise)),
          platformCouponDiscount: new Prisma.Decimal(formatPaise(priced.platformCouponDiscountPaise)),
          discountAmount: new Prisma.Decimal(formatPaise(priced.totalDiscountPaise)),
          taxAmount: new Prisma.Decimal(formatPaise(priced.taxPaise)),
          deliveryFeeAmount: new Prisma.Decimal('0.00'),
          platformFeeAmount: new Prisma.Decimal(formatPaise(priced.platformFeePaise)),
          totalAmount: new Prisma.Decimal(formatPaise(priced.totalPaise)),
          currency: 'INR',
          reservationExpiresAt,
          paymentDeadlineAt,
          escalationAt,
          idempotencyKey: payload.idempotencyKey,
          contributions: {
            create: contributionSpecs.map((c) => ({
              groupCartId,
              userId: c.userId,
              allocatedAmount: new Prisma.Decimal(formatPaise(c.amountPaise)),
              status: c.amountPaise === 0 ? 'PAID' : 'PENDING',
              paidAmount: c.amountPaise === 0 ? new Prisma.Decimal('0.00') : new Prisma.Decimal('0.00'),
              paidAt: c.amountPaise === 0 ? new Date() : null,
              confirmedRevisionRound: 0,
              idempotencyKey: `grp_contrib:${attemptId}:${c.userId}`,
            })),
          },
        },
        include: { contributions: true },
      });

      // Strict 5-minute stock reservations bound to this checkout attempt
      for (const line of priced.pricedLines) {
        const res = await this.inventoryRepo.atomicReserveStock({
          branchId: line.item.branchId,
          listingVariantId: line.item.listingVariantId,
          requestedQty: line.qty,
          checkoutSessionId: `grp_attempt_${attempt.id}`,
          userId: actorUserId,
          ttlMinutes: GROUP_COMMERCE_CONFIG.INVENTORY_RESERVATION_TTL_MINUTES,
          tx,
        });
        if (!res?.success) {
          throw new AppError(
            `Insufficient sellable stock to reserve ${line.variant.listing?.title || line.variant.variantTitle}`,
            409,
            ErrorCodes.CONFLICT
          );
        }
      }

      await tx.groupCart.update({
        where: { id: groupCartId },
        data: { status: 'CHECKOUT_IN_PROGRESS' },
      });

      await this._notifyGroupMembers(tx, {
        groupCartId,
        userIds: contributionSpecs.map((c) => c.userId),
        eventType: 'GROUP_CHECKOUT_STARTED',
        title: 'Group Checkout Started',
        body: `Split-payment checkout started for ${cart.title}. Reservation expires in 5 min; payment window is 15 min.`,
        referenceId: attempt.id,
      });

      await this._recordAudit(tx, {
        groupCartId,
        actorUserId,
        eventType: 'CHECKOUT_INITIATED',
        metadata: { attemptId: attempt.id, totalAmount: attempt.totalAmount.toString(), reservationExpiresAt, paymentDeadlineAt },
      });

      return { isDuplicate: false, attempt };
    });
  }

  /**
   * Initiate Cashfree payment session / Dynamic QR for a participant's contribution.
   * External Cashfree call happens OUTSIDE any DB transaction.
   */
  async initiateContributionPayment(contributionId, { paymentMethod = 'UPI', idempotencyKey }, actorUserId) {
    // Priority 6: Idempotency key deduplication & conflict check
    if (idempotencyKey && typeof this.prisma.groupContribution.findUnique === 'function') {
      const existingByKey = await this.prisma.groupContribution.findUnique({
        where: { paymentIdempotencyKey: idempotencyKey },
        include: { checkoutAttempt: true },
      });
      if (existingByKey) {
        if (existingByKey.id !== contributionId || existingByKey.userId !== actorUserId) {
          throw new AppError('Idempotency key already used for a different contribution', 409, ErrorCodes.CONFLICT);
        }
        return {
          isDuplicate: true,
          contribution: existingByKey,
          qr: existingByKey.qrPayload ? { orderId: existingByKey.gatewayOrderId, qrPayload: existingByKey.qrPayload } : null,
        };
      }
    }

    const contrib = await this.prisma.groupContribution.findUnique({
      where: { id: contributionId },
      include: {
        checkoutAttempt: {
          include: { groupCart: { select: { items: { where: { status: 'ACTIVE' }, select: { vendorId: true } } } } },
        },
      },
    });
    if (!contrib) {
      throw new AppError('Contribution not found', 404, ErrorCodes.NOT_FOUND);
    }
    const vendorIds = [...new Set((contrib.checkoutAttempt?.groupCart?.items || []).map((item) => item.vendorId))];
    if (vendorIds.length > 0) {
      await assertNotDemoVendorIds(this.prisma, vendorIds, 'group contribution payment');
    }
    if (contrib.userId !== actorUserId) {
      throw new AppError('Unauthorized: cannot pay another member contribution', 403, ErrorCodes.FORBIDDEN);
    }
    if (contrib.status === 'PAID') {
      return { isDuplicate: true, contribution: contrib };
    }
    if (!['PENDING', 'FAILED'].includes(contrib.status)) {
      throw new AppError(`Contribution cannot be paid in status ${contrib.status}`, 409, ErrorCodes.CONFLICT);
    }
    if (contrib.paymentAttemptCount >= GROUP_COMMERCE_CONFIG.MAX_FAILED_PAYMENTS_PER_CONTRIBUTION) {
      throw new AppError('Maximum failed payment attempts reached for this contribution; Ops review required', 429, ErrorCodes.RATE_LIMITED || 'RATE_LIMITED');
    }

    const attempt = contrib.checkoutAttempt;
    if (!attempt || attempt.status !== 'PENDING_CONTRIBUTIONS') {
      throw new AppError(`Checkout attempt is not payable (${attempt?.status || 'missing'})`, 409, ErrorCodes.CONFLICT);
    }
    if (new Date(attempt.reservationExpiresAt).getTime() < Date.now()) {
      throw new AppError('5-minute inventory reservation has expired; owner must start a revised checkout', 409, ErrorCodes.CONFLICT);
    }
    if (contrib.confirmedRevisionRound < attempt.revisionRound) {
      throw new AppError('Please confirm your revised contribution amount before paying', 409, ErrorCodes.CONFLICT);
    }

    // Call Cashfree OUTSIDE DB transaction
    const gatewayOrderId = `GRP_${attempt.id.slice(0, 8)}_R${attempt.revisionRound}_${contrib.id.slice(0, 8)}_${Date.now()}`;
    const amountPaise = toPaise(contrib.allocatedAmount);
    const cfQr = await this.cashfreeAdapter.createDynamicQr({
      orderId: gatewayOrderId,
      amountPaise,
      currency: attempt.currency || 'INR',
      customer: { id: actorUserId, name: 'Wynkie Group Member', phone: '9999999999' },
      expiryMinutes: GROUP_COMMERCE_CONFIG.INVENTORY_RESERVATION_TTL_MINUTES,
    });

    const updated = await this.prisma.groupContribution.update({
      where: { id: contrib.id },
      data: {
        paymentMethod,
        gatewayProvider: 'CASHFREE',
        gatewayOrderId: cfQr.orderId || gatewayOrderId,
        qrPayload: cfQr.qrPayload,
        status: 'PENDING',
        paymentIdempotencyKey: idempotencyKey || null,
        paymentAttemptCount: Number(contrib.paymentAttemptCount || 0) + 1,
      },
    });
    return { isDuplicate: false, contribution: updated, qr: cfQr };
  }

  /**
   * Fail-closed Cashfree webhook handler for Group Contributions.
   * Handles SUCCESS, UPI_PENDING (5-min grace), FAILED, and Late UPI after reservation expiry.
   */
  async verifyContributionWebhook({
    gatewayOrderId,
    gatewayPaymentId = null,
    amount = null,
    currency = 'INR',
    status = 'SUCCESS',
    rawBody,
    signature,
    timestamp,
    headers = {},
  }) {
    if (!signature || !timestamp || !rawBody) {
      throw new AppError('Missing Cashfree webhook signature, timestamp, or raw body', 401, ErrorCodes.UNAUTHORIZED);
    }
    const secret = process.env.CASHFREE_SECRET_KEY || process.env.CASHFREE_WEBHOOK_SECRET;
    if (!secret) {
      throw new AppError('Cashfree webhook secret is not configured', 401, ErrorCodes.UNAUTHORIZED);
    }
    const isValid = this.corePaymentService.verifyWebhookSignature({
      gatewayProvider: 'CASHFREE',
      rawBody,
      signature,
      timestamp,
      headers,
    });
    if (!isValid) {
      throw new AppError('Invalid Cashfree webhook signature', 401, ErrorCodes.UNAUTHORIZED);
    }

    return this.prisma.$transaction(async (tx) => {
      const contrib = await tx.groupContribution.findUnique({
        where: { gatewayOrderId },
        include: { checkoutAttempt: { include: { contributions: true } } },
      });
      if (!contrib) {
        throw new AppError(`Group contribution not found for ${gatewayOrderId}`, 404, ErrorCodes.NOT_FOUND);
      }
      if (['PAID', 'LATE_REFUND_PENDING', 'REFUNDED'].includes(contrib.status)) {
        return { isDuplicate: true, contributionId: contrib.id, status: contrib.status };
      }
      if (contrib.status === 'INVALIDATED') {
        // Old invalidated payment link received a late payment -> queue refund, never apply!
        return this._handleLateOrInvalidatedCapture(tx, contrib, gatewayOrderId, gatewayPaymentId, 'Payment captured on invalidated revision link');
      }

      if (String(currency || 'INR').toUpperCase() !== 'INR') {
        throw new AppError('Webhook currency mismatch', 422, ErrorCodes.VALIDATION_ERROR);
      }
      if (amount !== null && amount !== undefined && toPaise(amount) !== toPaise(contrib.allocatedAmount)) {
        throw new AppError('Webhook amount does not match allocated contribution amount', 422, ErrorCodes.VALIDATION_ERROR);
      }

      const normalized = String(status).toUpperCase();
      if (normalized === 'PENDING') {
        await tx.groupContribution.update({
          where: { id: contrib.id },
          data: { status: 'UPI_PENDING', gatewayPaymentId },
        });
        if (tx.transactionalOutboxEvent && typeof tx.transactionalOutboxEvent.findUnique === 'function') {
          await publishOutboxEvent(tx, {
            aggregateType: 'GROUP_CONTRIBUTION',
            aggregateId: contrib.id,
            eventType: 'GROUP_CONTRIBUTION_RECONCILE',
            idempotencyKey: `grp_reconcile:${contrib.id}:${gatewayOrderId}`,
            payload: { contributionId: contrib.id, gatewayOrderId },
          });
        }
        return { isDuplicate: false, contributionId: contrib.id, status: 'UPI_PENDING' };
      }

      if (normalized !== 'SUCCESS') {
        await tx.groupContribution.update({
          where: { id: contrib.id },
          data: { status: 'FAILED', failureReason: `Gateway status: ${normalized}` },
        });
        return { isDuplicate: false, contributionId: contrib.id, status: 'FAILED' };
      }

      const attempt = contrib.checkoutAttempt;
      // Check reservation expiry & validity (never fulfill expired reservation!)
      let reservationExpired =
        attempt.status !== 'PENDING_CONTRIBUTIONS' ||
        new Date(attempt.reservationExpiresAt).getTime() < Date.now();

      let reservations = [];
      if (tx.stockReservation && typeof tx.stockReservation.findMany === 'function') {
        reservations = await tx.stockReservation.findMany({
          where: { checkoutSessionId: `grp_attempt_${attempt.id}` },
        });
        if (reservations.length === 0) {
          reservationExpired = true;
        } else {
          for (const r of reservations) {
            const validStatus = r.reservationStatus === 'PENDING' || r.reservationStatus === 'ACTIVE';
            const expired = r.expiresAt && new Date(r.expiresAt).getTime() < Date.now();
            if (!validStatus || expired) reservationExpired = true;
          }
        }
      }

      if (reservationExpired) {
        // Cancel any active holds and mark attempt RESERVATION_EXPIRED; queue durable refund!
        for (const r of reservations) {
          if (r.reservationStatus === 'PENDING' || r.reservationStatus === 'ACTIVE') {
            await this.inventoryRepo.cancelReservation({
              reservationId: r.id,
              reason: 'Group reservation expired on late UPI payment',
              tx,
            });
          }
        }
        if (attempt.status === 'PENDING_CONTRIBUTIONS') {
          await tx.groupCheckoutAttempt.update({
            where: { id: attempt.id },
            data: { status: 'RESERVATION_EXPIRED' },
          });
          await tx.groupCart.update({
            where: { id: attempt.groupCartId },
            data: { status: 'REVISION_REQUIRED' },
          });
        }
        return this._handleLateOrInvalidatedCapture(
          tx,
          contrib,
          gatewayOrderId,
          gatewayPaymentId,
          'Late contribution captured after 5-minute reservation expiry'
        );
      }

      // Valid reservation -> mark this contribution PAID
      await tx.groupContribution.update({
        where: { id: contrib.id },
        data: {
          status: 'PAID',
          paidAmount: contrib.allocatedAmount,
          gatewayPaymentId,
          paidAt: new Date(),
        },
      });

      const allContribs =
        typeof tx.groupContribution.findMany === 'function'
          ? await tx.groupContribution.findMany({ where: { checkoutAttemptId: attempt.id } })
          : attempt.contributions.map((c) => (c.id === contrib.id ? { ...c, status: 'PAID' } : c));

      const allPaid = allContribs.every(
        (c) => c.status === 'PAID' && Number(c.confirmedRevisionRound || 0) >= Number(attempt.revisionRound || 0)
      );
      if (!allPaid) {
        return { isDuplicate: false, contributionId: contrib.id, status: 'PAID', attemptStatus: 'PENDING_CONTRIBUTIONS' };
      }

      // All contributions settled -> finalize consolidated CustomerOrder + VendorOrders!
      return this._finalizeGroupOrder(tx, attempt, allContribs, reservations);
    });
  }

  async _handleLateOrInvalidatedCapture(tx, contrib, gatewayOrderId, gatewayPaymentId, reason) {
    const refundId = `GRPREF_${contrib.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 18)}`;
    await tx.groupContribution.update({
      where: { id: contrib.id },
      data: {
        status: 'LATE_REFUND_PENDING',
        paidAmount: contrib.allocatedAmount,
        gatewayPaymentId,
        refundId,
        refundStatus: 'PENDING',
        failureReason: reason,
      },
    });

    // Preserve captured unfulfilled payment as clearing liability (never revenue)
    if (tx.vendorLedgerEntry && typeof tx.vendorLedgerEntry.createMany === 'function') {
      const attempt = contrib.checkoutAttempt || (await tx.groupCheckoutAttempt.findUnique({ where: { id: contrib.checkoutAttemptId } }));
      const cart = attempt ? await tx.groupCart.findUnique({ where: { id: attempt.groupCartId }, include: { items: { where: { status: 'ACTIVE' }, take: 1 } } }) : null;
      const vendorIdForLedger = cart?.items?.[0]?.vendorId || null;
      if (vendorIdForLedger) {
        await this.ledgerRepo.postBalancedJournalBatch({
          vendorId: vendorIdForLedger,
          referenceType: 'GROUP_LATE_PAYMENT_CAPTURE',
          referenceId: contrib.id,
          entries: [
            {
              accountType: 'ASSET_GATEWAY_CLEARING',
              entryType: 'DEBIT',
              amount: formatPaise(toPaise(contrib.allocatedAmount)),
              currency: 'INR',
              description: `Late Group UPI captured (${gatewayOrderId})`,
            },
            {
              accountType: 'LIABILITY_CUSTOMER_REFUND_PAYABLE',
              entryType: 'CREDIT',
              amount: formatPaise(toPaise(contrib.allocatedAmount)),
              currency: 'INR',
              description: `Customer refund liability for late contribution ${contrib.id}`,
            },
          ],
          tx,
        });
      }
    }

    if (tx.transactionalOutboxEvent && typeof tx.transactionalOutboxEvent.findUnique === 'function') {
      await publishOutboxEvent(tx, {
        aggregateType: 'GROUP_CONTRIBUTION',
        aggregateId: contrib.id,
        eventType: 'GROUP_CONTRIBUTION_REFUND',
        idempotencyKey: `grp_refund:${contrib.id}:${gatewayOrderId}`,
        payload: {
          contributionId: contrib.id,
          groupCartId: contrib.groupCartId,
          gatewayOrderId,
          amountPaise: toPaise(contrib.allocatedAmount),
          refundId,
          reason,
        },
      });
    }

    return {
      isDuplicate: false,
      contributionId: contrib.id,
      status: 'LATE_REFUND_PENDING',
      refundId,
    };
  }

  async _finalizeGroupOrder(tx, attempt, allContribs, reservations) {
    if (typeof tx.groupCheckoutAttempt.updateMany === 'function') {
      const claimed = await tx.groupCheckoutAttempt.updateMany({
        where: { id: attempt.id, status: 'PENDING_CONTRIBUTIONS' },
        data: { status: 'COMPLETED' },
      });
      if (claimed && claimed.count === 0) {
        return { isDuplicate: true, attemptStatus: 'COMPLETED' };
      }
    }

    // Consume all 5-minute stock reservations
    for (const r of reservations) {
      await this.inventoryRepo.consumeReservation({
        reservationId: r.id,
        referenceOrderId: attempt.id,
        performedByUserId: attempt.initiatedByUserId,
        tx,
      });
    }

    const cart = await tx.groupCart.findUnique({
      where: { id: attempt.groupCartId },
      include: { items: { where: { status: 'ACTIVE' } } },
    });

    const activeItems = cart?.items || [];
    const variantIds = activeItems.map((i) => i.listingVariantId);
    const variants =
      variantIds.length > 0 && tx.listingVariant && typeof tx.listingVariant.findMany === 'function'
        ? await tx.listingVariant.findMany({
            where: { id: { in: variantIds } },
            include: {
              listing: {
                select: {
                  id: true,
                  title: true,
                  vendorId: true,
                },
              },
            },
          })
        : [];
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    // Group items by vendor -> VendorOrder + OrderItem[]
    const orderNumber = `GORD-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, '0')}`;
    let customerOrder = null;

    if (tx.customerOrder && typeof tx.customerOrder.create === 'function') {
      customerOrder = await tx.customerOrder.create({
        data: {
          orderNumber,
          userId: attempt.initiatedByUserId,
          shippingAddressId: attempt.shippingAddressId,
          shippingAddressSnapshot: attempt.shippingAddressSnapshot || { recipientName: 'Group Order' },
          subtotalAmount: attempt.subtotalAmount,
          deliveryFeeAmount: attempt.deliveryFeeAmount,
          platformFeeAmount: attempt.platformFeeAmount,
          taxAmount: attempt.taxAmount,
          vendorDiscountAmount: attempt.vendorDiscountAmount,
          platformCouponDiscount: attempt.platformCouponDiscount,
          discountAmount: attempt.discountAmount,
          totalAmount: attempt.totalAmount,
          currency: attempt.currency || 'INR',
          paymentStatus: 'PAID',
          orderStatus: 'PLACED',
        },
      });

      const itemsByVendor = new Map();
      for (const it of activeItems) {
        const key = `${it.vendorId}:${it.branchId}`;
        const arr = itemsByVendor.get(key) || [];
        arr.push(it);
        itemsByVendor.set(key, arr);
      }

      const totalSubPaise = Math.max(1, toPaise(attempt.subtotalAmount));
      const totalVendorDiscPaise = toPaise(attempt.vendorDiscountAmount || 0);
      const totalPlatformDiscPaise = toPaise(attempt.platformCouponDiscount || 0);
      let remVendorDisc = totalVendorDiscPaise;
      let remPlatformDisc = totalPlatformDiscPaise;

      const vendorGroups = Array.from(itemsByVendor.entries());
      let vIdx = 1;
      for (let gIdx = 0; gIdx < vendorGroups.length; gIdx += 1) {
        const [, vendorItems] = vendorGroups[gIdx];
        const first = vendorItems[0];
        const isLastGroup = gIdx === vendorGroups.length - 1;

        let vSubPaise = 0;
        let vTaxPaise = 0;
        const orderItemsData = vendorItems.map((it) => {
          const variant = variantMap.get(it.listingVariantId);
          const qty = Number(it.quantity);
          const unitPaise = toPaise(variant?.sellingPrice ?? it.unitPriceSnapshot);
          const lineSubPaise = Math.round(unitPaise * qty);
          const taxRate = Number(variant?.attributesJson?.taxRate ?? variant?.listing?.catalogProduct?.taxRate ?? 0);
          const lineTaxPaise = Math.round(lineSubPaise * taxRate);

          vSubPaise += lineSubPaise;
          vTaxPaise += lineTaxPaise;

          return {
            listingVariantId: it.listingVariantId,
            quantity: new Prisma.Decimal(qty),
            unitPrice: new Prisma.Decimal(formatPaise(unitPaise)),
            taxRate: new Prisma.Decimal(taxRate.toFixed(4)),
            taxAmount: new Prisma.Decimal(formatPaise(lineTaxPaise)),
            discountAmount: new Prisma.Decimal('0.00'),
            totalAmount: new Prisma.Decimal(formatPaise(lineSubPaise + lineTaxPaise)),
            currency: attempt.currency || 'INR',
            itemTitleSnapshot: variant?.listing?.title || variant?.variantTitle || 'Group Cart Item',
            vendorSkuSnapshot: variant?.vendorSku || `SKU-${String(it.listingVariantId).slice(0, 8)}`,
            itemStatus: 'PENDING',
            itemOptionsSnapshot: {
              addedByUserId: it.addedByUserId,
              groupCartItemId: it.id,
            },
          };
        });

        const vVendorDiscPaise = isLastGroup
          ? remVendorDisc
          : Math.round((totalVendorDiscPaise * vSubPaise) / totalSubPaise);
        remVendorDisc -= vVendorDiscPaise;

        const vPlatformDiscPaise = isLastGroup
          ? remPlatformDisc
          : Math.round((totalPlatformDiscPaise * vSubPaise) / totalSubPaise);
        remPlatformDisc -= vPlatformDiscPaise;

        const vTotalDiscPaise = vVendorDiscPaise + vPlatformDiscPaise;

        // Authoritative vendor commission rate resolution:
        // Never silently default an unconfigured vendor to 10%.
        // Uses Vendor.commissionRateOverride (percentage 0..100) minus active VendorSubscription plan discount.
        const commissionRate = await this._resolveVendorCommissionRate(tx, first.vendorId);
        const commissionRateBps = Math.round(Number(commissionRate) * 10000);
        const commissionBasePaise = Math.max(0, vSubPaise - vVendorDiscPaise);
        const commissionAmountPaise = Math.round((commissionBasePaise * commissionRateBps) / 10000);
        const vendorPayoutPaise = Math.max(0, commissionBasePaise - commissionAmountPaise + vTaxPaise);
        const vendorTotalPaise = Math.max(0, vSubPaise + vTaxPaise - vTotalDiscPaise);

        const vendorOrder = await tx.vendorOrder.create({
          data: {
            vendorOrderNumber: `${orderNumber}-V${vIdx++}`,
            customerOrderId: customerOrder.id,
            vendorId: first.vendorId,
            branchId: first.branchId,
            subtotalAmount: new Prisma.Decimal(formatPaise(vSubPaise)),
            deliveryFeeAmount: new Prisma.Decimal('0.00'),
            taxAmount: new Prisma.Decimal(formatPaise(vTaxPaise)),
            vendorDiscountAmount: new Prisma.Decimal(formatPaise(vVendorDiscPaise)),
            platformCouponDiscount: new Prisma.Decimal(formatPaise(vPlatformDiscPaise)),
            discountAmount: new Prisma.Decimal(formatPaise(vTotalDiscPaise)),
            totalAmount: new Prisma.Decimal(formatPaise(vendorTotalPaise)),
            commissionRate,
            commissionAmount: new Prisma.Decimal(formatPaise(commissionAmountPaise)),
            vendorPayoutAmount: new Prisma.Decimal(formatPaise(vendorPayoutPaise)),
            currency: attempt.currency || 'INR',
            fulfillmentStatus: 'PENDING_ACCEPTANCE',
            paymentStatus: 'PAID',
            items: {
              create: orderItemsData,
            },
            ...(tx.orderStatusHistory
              ? {
                  statusHistory: {
                    create: {
                      previousStatus: null,
                      newStatus: 'PENDING_ACCEPTANCE',
                      reason: 'Order placed by group checkout',
                    },
                  },
                }
              : {}),
          },
          include: { items: true },
        });

        if (tx.vendorLedgerEntry && typeof tx.vendorLedgerEntry.createMany === 'function') {
          await this.ledgerRepo.postOrderPaymentLedger({ vendorOrder, tx });
        }
      }
    }

    await tx.groupCheckoutAttempt.update({
      where: { id: attempt.id },
      data: {
        status: 'COMPLETED',
        ...(customerOrder ? { customerOrderId: customerOrder.id } : {}),
      },
    });
    await tx.groupCart.update({
      where: { id: attempt.groupCartId },
      data: { status: 'COMPLETED' },
    });

    await this._notifyGroupMembers(tx, {
      groupCartId: attempt.groupCartId,
      userIds: allContribs.map((c) => c.userId),
      eventType: 'GROUP_ORDER_CONFIRMED',
      title: 'Group Order Confirmed',
      body: `All contributions received! Order ${orderNumber} is placed.`,
      referenceId: attempt.id,
    });

    return {
      isDuplicate: false,
      attemptStatus: 'COMPLETED',
      customerOrderId: customerOrder?.id || null,
      orderNumber,
    };
  }

  // =========================================================================
  // 5E. REVISED CHECKOUT (MAX 2 ROUNDS, INVALIDATE OLD LINKS, RECONFIRM)
  // =========================================================================

  async reviseGroupCheckout(groupCartId, { reason, allocations = [], idempotencyKey }, actorUserId) {
    const existing = await this.prisma.groupCheckoutAttempt.findUnique({
      where: { idempotencyKey },
      include: { contributions: true },
    });
    if (existing) return { isDuplicate: true, attempt: existing };

    return this.prisma.$transaction(async (tx) => {
      await this._requireOwner(groupCartId, actorUserId, tx);
      const cart = await tx.groupCart.findUnique({
        where: { id: groupCartId },
        include: {
          members: { where: { status: 'ACTIVE' } },
          items: { where: { status: 'ACTIVE' } },
          checkoutAttempts: { orderBy: { attemptNumber: 'desc' }, take: 1, include: { contributions: true } },
        },
      });
      const prevAttempt = cart?.checkoutAttempts?.[0];
      if (!prevAttempt) {
        throw new AppError('No existing checkout attempt to revise', 404, ErrorCodes.NOT_FOUND);
      }
      if (prevAttempt.status === 'COMPLETED') {
        throw new AppError('Cannot revise an already COMPLETED checkout', 409, ErrorCodes.CONFLICT);
      }
      if (prevAttempt.revisionRound >= GROUP_COMMERCE_CONFIG.MAX_CHECKOUT_REVISIONS) {
        throw new AppError(
          `Maximum checkout revision rounds (${GROUP_COMMERCE_CONFIG.MAX_CHECKOUT_REVISIONS}) reached; cancel and start a fresh checkout`,
          422,
          ErrorCodes.VALIDATION_ERROR
        );
      }

      // Release any previous reservations & invalidate old unpaid payment links
      if (tx.stockReservation && typeof tx.stockReservation.findMany === 'function') {
        const oldRes = await tx.stockReservation.findMany({
          where: { checkoutSessionId: `grp_attempt_${prevAttempt.id}`, reservationStatus: { in: ['PENDING', 'ACTIVE'] } },
        });
        for (const r of oldRes) {
          await this.inventoryRepo.cancelReservation({ reservationId: r.id, reason: `Checkout revised: ${reason}`, tx });
        }
      }
      await tx.groupContribution.updateMany({
        where: { checkoutAttemptId: prevAttempt.id, status: { in: ['PENDING', 'UPI_PENDING', 'FAILED'] } },
        data: { status: 'INVALIDATED' },
      });
      await tx.groupCheckoutAttempt.update({
        where: { id: prevAttempt.id },
        data: { status: 'REVISION_REQUIRED' },
      });

      const priced = await this._authoritativelyPriceItems(tx, cart.items, cart.appliedCouponCode);
      const nextRound = prevAttempt.revisionRound + 1;
      const nextAttemptNumber = prevAttempt.attemptNumber + 1;

      const prevPaidByUser = new Map();
      for (const c of prevAttempt.contributions || []) {
        if (c.status === 'PAID') prevPaidByUser.set(c.userId, toPaise(c.paidAmount));
      }

      let contributionSpecs = [];
      if (allocations.length > 0) {
        let sum = 0;
        for (const a of allocations) {
          const p = toPaise(a.allocatedAmount);
          sum += p;
          contributionSpecs.push({ userId: a.userId, amountPaise: p });
        }
        if (sum !== priced.totalPaise) {
          throw new AppError('Revised allocations must equal exact new total', 422, ErrorCodes.VALIDATION_ERROR);
        }
      } else {
        const count = cart.members.length;
        const baseShare = Math.floor(priced.totalPaise / count);
        let rem = priced.totalPaise - baseShare * count;
        contributionSpecs = cart.members.map((m) => {
          const extra = m.userId === actorUserId ? rem : 0;
          if (m.userId === actorUserId) rem = 0;
          return { userId: m.userId, amountPaise: baseShare + extra };
        });
      }

      const now = Date.now();
      const newAttemptId = crypto.randomUUID();
      const newAttempt = await tx.groupCheckoutAttempt.create({
        data: {
          id: newAttemptId,
          groupCartId,
          attemptNumber: nextAttemptNumber,
          revisionRound: nextRound,
          parentAttemptId: prevAttempt.id,
          status: 'PENDING_CONTRIBUTIONS',
          initiatedByUserId: actorUserId,
          shippingAddressId: prevAttempt.shippingAddressId,
          shippingAddressSnapshot: prevAttempt.shippingAddressSnapshot,
          subtotalAmount: new Prisma.Decimal(formatPaise(priced.subtotalPaise)),
          vendorDiscountAmount: new Prisma.Decimal(formatPaise(priced.vendorDiscountPaise)),
          platformCouponDiscount: new Prisma.Decimal(formatPaise(priced.platformCouponDiscountPaise)),
          discountAmount: new Prisma.Decimal(formatPaise(priced.totalDiscountPaise)),
          taxAmount: new Prisma.Decimal(formatPaise(priced.taxPaise)),
          deliveryFeeAmount: new Prisma.Decimal('0.00'),
          platformFeeAmount: new Prisma.Decimal(formatPaise(priced.platformFeePaise)),
          totalAmount: new Prisma.Decimal(formatPaise(priced.totalPaise)),
          currency: 'INR',
          reservationExpiresAt: new Date(now + GROUP_COMMERCE_CONFIG.INVENTORY_RESERVATION_TTL_MINUTES * 60 * 1000),
          paymentDeadlineAt: new Date(now + GROUP_COMMERCE_CONFIG.REVISION_WINDOW_MINUTES * 60 * 1000),
          escalationAt: new Date(now + GROUP_COMMERCE_CONFIG.RECONCILIATION_ESCALATION_MINUTES * 60 * 1000),
          revisionSummaryJson: {
            reason,
            previousTotal: prevAttempt.totalAmount.toString(),
            newTotal: formatPaise(priced.totalPaise),
            revisionRound: nextRound,
          },
          idempotencyKey,
          contributions: {
            create: contributionSpecs.map((c) => {
              const alreadyPaid = prevPaidByUser.get(c.userId) || 0;
              const unchangedAndPaid = alreadyPaid > 0 && alreadyPaid === c.amountPaise;
              return {
                groupCartId,
                userId: c.userId,
                allocatedAmount: new Prisma.Decimal(formatPaise(c.amountPaise)),
                paidAmount: new Prisma.Decimal(formatPaise(Math.min(alreadyPaid, c.amountPaise))),
                status: unchangedAndPaid ? 'PAID' : 'REQUIRES_RECONFIRMATION',
                confirmedRevisionRound: unchangedAndPaid ? nextRound : 0,
                paidAt: unchangedAndPaid ? new Date() : null,
                idempotencyKey: `grp_contrib:${newAttemptId}:${c.userId}`,
              };
            }),
          },
        },
        include: { contributions: true },
      });

      // Fresh 5-minute reservation for revised attempt
      for (const line of priced.pricedLines) {
        const res = await this.inventoryRepo.atomicReserveStock({
          branchId: line.item.branchId,
          listingVariantId: line.item.listingVariantId,
          requestedQty: line.qty,
          checkoutSessionId: `grp_attempt_${newAttempt.id}`,
          userId: actorUserId,
          ttlMinutes: GROUP_COMMERCE_CONFIG.INVENTORY_RESERVATION_TTL_MINUTES,
          tx,
        });
        if (!res?.success) {
          throw new AppError(`Insufficient stock during revision for ${line.variant.variantTitle}`, 409, ErrorCodes.CONFLICT);
        }
      }

      await tx.groupCart.update({
        where: { id: groupCartId },
        data: { status: 'CHECKOUT_IN_PROGRESS' },
      });

      await this._recordAudit(tx, {
        groupCartId,
        actorUserId,
        eventType: 'CHECKOUT_REVISED',
        metadata: { prevAttemptId: prevAttempt.id, newAttemptId: newAttempt.id, revisionRound: nextRound, reason },
      });

      return { isDuplicate: false, attempt: newAttempt };
    });
  }

  async confirmRevisedContribution(contributionId, { revisionRound }, actorUserId) {
    const contrib = await this.prisma.groupContribution.findUnique({
      where: { id: contributionId },
      include: { checkoutAttempt: true },
    });
    if (!contrib || contrib.userId !== actorUserId) {
      throw new AppError('Contribution not found or unauthorized', 403, ErrorCodes.FORBIDDEN);
    }
    if (contrib.checkoutAttempt.revisionRound !== revisionRound) {
      throw new AppError('Stale revision round; please refresh', 409, ErrorCodes.CONFLICT);
    }
    const nextStatus = toPaise(contrib.paidAmount) >= toPaise(contrib.allocatedAmount) ? 'PAID' : 'PENDING';
    return this.prisma.groupContribution.update({
      where: { id: contrib.id },
      data: { status: nextStatus, confirmedRevisionRound: revisionRound },
    });
  }

  // =========================================================================
  // 5F & 14. VENDOR COMMITMENT, REFUND OUTBOX & CORE_ADMIN+AAL2 OPERATIONS
  // =========================================================================

  async updateVendorGroupOrderCommitment(vendorOrderId, { action, reason = null }, { vendorId, userId }) {
    return this.prisma.$transaction(async (tx) => {
      const vo = await tx.vendorOrder.findUnique({ where: { id: vendorOrderId } });
      if (!vo || vo.vendorId !== vendorId) {
        throw new AppError('VendorOrder not found for authorized vendor', 403, ErrorCodes.FORBIDDEN);
      }

      const targetStatus = action === 'ACCEPT' ? 'ACCEPTED' : 'CANCELLED';
      if (vo.fulfillmentStatus === targetStatus) {
        return { isDuplicate: true, vendorOrder: vo, rejectionRefunds: [] };
      }
      if (vo.fulfillmentStatus !== 'PENDING_ACCEPTANCE') {
        throw new AppError(`Cannot ${action.toLowerCase()} suborder in status ${vo.fulfillmentStatus}`, 409, ErrorCodes.CONFLICT);
      }

      if (typeof tx.vendorOrder.updateMany === 'function') {
        const claimed = await tx.vendorOrder.updateMany({
          where: { id: vendorOrderId, vendorId, fulfillmentStatus: 'PENDING_ACCEPTANCE' },
          data: {
            fulfillmentStatus: targetStatus,
            ...(action === 'ACCEPT'
              ? { acceptedAt: new Date() }
              : { cancelledAt: new Date(), cancellationReason: reason || 'Vendor rejected group suborder' }),
          },
        });
        if (claimed && claimed.count === 0) {
          const current = await tx.vendorOrder.findUnique({ where: { id: vendorOrderId } });
          return { isDuplicate: true, vendorOrder: current, rejectionRefunds: [] };
        }
      }

      const updated = await tx.vendorOrder.update({
        where: { id: vendorOrderId },
        data: {
          fulfillmentStatus: targetStatus,
          ...(action === 'ACCEPT'
            ? { acceptedAt: new Date() }
            : { cancelledAt: new Date(), cancellationReason: reason || 'Vendor rejected group suborder' }),
        },
      });

      if (action === 'ACCEPT') {
        return { isDuplicate: false, vendorOrder: updated, rejectionRefunds: [] };
      }

      // Priority 2: Partial Vendor Rejection -> Deterministic Proportional Pro-Rata Refund Allocation
      // Each PAID contribution receives floor(rejectedTotalPaise * contribPaidPaise / totalPaidPaise),
      // with rounding remainder assigned to the first paid contributor.
      const attempt = await tx.groupCheckoutAttempt.findUnique({
        where: { customerOrderId: vo.customerOrderId },
        include: { contributions: true },
      });
      if (!attempt) {
        return { isDuplicate: false, vendorOrder: updated, rejectionRefunds: [] };
      }

      const paidContribs = (attempt.contributions || [])
        .filter((c) => c.status === 'PAID' && toPaise(c.paidAmount) > 0 && c.gatewayOrderId)
        .slice()
        .sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const rejectedPaise = toPaise(vo.totalAmount);
      const rejectionRefunds = [];

      // Account for any prior vendor rejection refunds on this attempt so no contributor is refunded > paidAmount
      const priorRefunds =
        tx.groupVendorRejectionRefund && typeof tx.groupVendorRejectionRefund.findMany === 'function'
          ? await tx.groupVendorRejectionRefund.findMany({
              where: { checkoutAttemptId: attempt.id, status: { not: 'CANCELLED' } },
            })
          : [];
      const alreadyRefundedByContrib = new Map();
      for (const pr of priorRefunds) {
        alreadyRefundedByContrib.set(
          pr.groupContributionId,
          (alreadyRefundedByContrib.get(pr.groupContributionId) || 0) + toPaise(pr.amount)
        );
      }

      const eligible = paidContribs
        .map((c, idx) => {
          const paidPaise = toPaise(c.paidAmount);
          const remainingPaise = Math.max(0, paidPaise - (alreadyRefundedByContrib.get(c.id) || 0));
          return { c, idx, weightPaise: paidPaise, remainingPaise, allocPaise: 0, remainder: 0 };
        })
        .filter((e) => e.remainingPaise > 0);
      const totalWeightPaise = eligible.reduce((s, e) => s + e.weightPaise, 0);

      if (rejectedPaise > 0 && totalWeightPaise > 0) {
        let allocatedSoFar = 0;
        for (const e of eligible) {
          const numerator = rejectedPaise * e.weightPaise;
          e.allocPaise = Math.min(e.remainingPaise, Math.floor(numerator / totalWeightPaise));
          e.remainder = numerator % totalWeightPaise;
          allocatedSoFar += e.allocPaise;
        }
        let leftPaise = rejectedPaise - allocatedSoFar;
        if (leftPaise > 0) {
          const byRemainder = eligible
            .slice()
            .sort((a, b) => (b.remainder !== a.remainder ? b.remainder - a.remainder : a.idx - b.idx));
          for (const e of byRemainder) {
            if (leftPaise <= 0) break;
            if (e.allocPaise < e.remainingPaise) {
              e.allocPaise += 1;
              leftPaise -= 1;
            }
          }
        }

        for (const e of eligible) {
          const c = e.c;
          const sharePaise = e.allocPaise;
          if (sharePaise <= 0) continue;

          const refundId = `GVREJ_${vo.id.slice(0, 8)}_${c.id.slice(0, 8)}`;
          const idemKey = `grp_vrej_ref:${vo.id}:${c.id}`;
          const rejRec = await tx.groupVendorRejectionRefund.create({
            data: {
              vendorOrderId: vo.id,
              checkoutAttemptId: attempt.id,
              groupContributionId: c.id,
              userId: c.userId,
              amount: new Prisma.Decimal(formatPaise(sharePaise)),
              currency: vo.currency || 'INR',
              refundId,
              gatewayOrderId: c.gatewayOrderId,
              status: 'PENDING_GATEWAY_REFUND',
              idempotencyKey: idemKey,
            },
          });
          rejectionRefunds.push(rejRec);

          if (tx.transactionalOutboxEvent && typeof tx.transactionalOutboxEvent.findUnique === 'function') {
            await publishOutboxEvent(tx, {
              aggregateType: 'GROUP_VENDOR_REJECTION_REFUND',
              aggregateId: rejRec.id,
              eventType: 'GROUP_VENDOR_REJECTION_REFUND',
              idempotencyKey: idemKey,
              payload: {
                rejectionRefundId: rejRec.id,
                vendorOrderId: vo.id,
                vendorId: vo.vendorId,
                contributionId: c.id,
                gatewayOrderId: c.gatewayOrderId,
                amountPaise: sharePaise,
                refundId,
                reason: reason || 'Vendor rejected group suborder',
              },
            });
          }
        }
      }

      await this._recordAudit(tx, {
        groupCartId: attempt.groupCartId,
        actorUserId: userId,
        eventType: 'VENDOR_SUBORDER_REJECTED',
        metadata: { vendorOrderId: vo.id, vendorId, rejectedAmount: vo.totalAmount.toString(), refundCount: rejectionRefunds.length },
      });

      return { isDuplicate: false, vendorOrder: updated, rejectionRefunds };
    });
  }

  async processVendorRejectionRefundOutbox({
    rejectionRefundId,
    vendorOrderId,
    vendorId,
    gatewayOrderId,
    amountPaise,
    refundId,
    reason,
  }) {
    const rejRec = await this.prisma.groupVendorRejectionRefund.findUnique({ where: { id: rejectionRefundId } });
    if (!rejRec) throw new AppError('Vendor rejection refund intent not found', 404, ErrorCodes.NOT_FOUND);
    if (rejRec.status === 'COMPLETED') return { isDuplicate: true, status: 'COMPLETED' };

    let cfRefund;
    try {
      cfRefund = await this.cashfreeAdapter.createRefund({
        refundId,
        orderId: gatewayOrderId,
        amountPaise,
        reason,
      });
    } catch (err) {
      cfRefund = await this.cashfreeAdapter.getRefundStatus({ orderId: gatewayOrderId, refundId });
    }

    const cfStatus = String(cfRefund?.refundStatus || 'PENDING').toUpperCase();
    if (cfStatus === 'PENDING') {
      throw new Error(`Cashfree vendor-rejection refund ${refundId} still PENDING`);
    }
    if (cfStatus === 'FAILED' || cfStatus === 'CANCELLED') {
      return this.prisma.groupVendorRejectionRefund.update({
        where: { id: rejectionRefundId },
        data: { status: 'FAILED', failureReason: `Cashfree refund ${cfStatus}` },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupVendorRejectionRefund.update({
        where: { id: rejectionRefundId },
        data: {
          status: 'COMPLETED',
          gatewayRefundId: cfRefund?.cfRefundId || refundId,
          refundedAt: new Date(),
        },
      });
      if (tx.vendorLedgerEntry && typeof tx.vendorLedgerEntry.createMany === 'function') {
        const vendorOrder =
          tx.vendorOrder && typeof tx.vendorOrder.findUnique === 'function'
            ? await tx.vendorOrder.findUnique({ where: { id: vendorOrderId }, select: { id: true, commissionRate: true } })
            : null;
        await this.ledgerRepo.postRefundLedger({
          vendorId,
          vendorOrderId,
          refundId: rejectionRefundId,
          refundAmount: formatPaise(amountPaise),
          ...(vendorOrder?.commissionRate !== undefined && vendorOrder?.commissionRate !== null
            ? { commissionRate: vendorOrder.commissionRate }
            : {}),
          tx,
        });
      }
      return updated;
    });
  }

  async processContributionRefundOutbox({ contributionId, gatewayOrderId, amountPaise, refundId, reason }) {
    const contrib = await this.prisma.groupContribution.findUnique({ where: { id: contributionId } });
    if (!contrib) throw new AppError('Group contribution not found', 404, ErrorCodes.NOT_FOUND);
    if (contrib.status === 'REFUNDED') return { isDuplicate: true, status: 'REFUNDED' };

    let cfRefund;
    try {
      cfRefund = await this.cashfreeAdapter.createRefund({
        refundId,
        orderId: gatewayOrderId,
        amountPaise,
        reason,
      });
    } catch (err) {
      cfRefund = await this.cashfreeAdapter.getRefundStatus({ orderId: gatewayOrderId, refundId });
    }

    const cfStatus = String(cfRefund?.refundStatus || 'PENDING').toUpperCase();
    if (cfStatus === 'PENDING') {
      throw new Error(`Cashfree group refund ${refundId} still PENDING`);
    }
    if (cfStatus === 'FAILED' || cfStatus === 'CANCELLED') {
      return this.prisma.groupContribution.update({
        where: { id: contributionId },
        data: {
          status: 'LATE_REFUND_FAILED',
          refundStatus: cfStatus,
          failureReason: `Cashfree refund ${cfStatus}; requires Ops recovery`,
        },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupContribution.update({
        where: { id: contributionId },
        data: {
          status: 'REFUNDED',
          refundStatus: cfStatus,
          refundedAt: new Date(),
        },
      });

      if (tx.vendorLedgerEntry && typeof tx.vendorLedgerEntry.createMany === 'function') {
        const cart = await tx.groupCart.findUnique({
          where: { id: contrib.groupCartId },
          include: { items: { where: { status: 'ACTIVE' }, take: 1 } },
        });
        const vendorIdForLedger = cart?.items?.[0]?.vendorId || null;
        if (vendorIdForLedger) {
          await this.ledgerRepo.postBalancedJournalBatch({
            vendorId: vendorIdForLedger,
            referenceType: 'GROUP_CONTRIBUTION_REFUND',
            referenceId: contrib.id,
            entries: [
              {
                accountType: 'LIABILITY_CUSTOMER_REFUND_PAYABLE',
                entryType: 'DEBIT',
                amount: formatPaise(amountPaise),
                currency: 'INR',
                description: `Late Group UPI refund settled (${refundId})`,
              },
              {
                accountType: 'ASSET_GATEWAY_CLEARING',
                entryType: 'CREDIT',
                amount: formatPaise(amountPaise),
                currency: 'INR',
                description: `Cashfree refund disbursed for ${gatewayOrderId}`,
              },
            ],
            tx,
          });
        }
      }
      return updated;
    });
  }

  /**
   * Priority 5: Outbox worker handler for GROUP_CONTRIBUTION_RECONCILE.
   * Polls Cashfree getOrderStatus outside DB transaction and maps PAID/FAILED/EXPIRED/PENDING.
   */
  async reconcileContributionStatus({ contributionId, gatewayOrderId }) {
    const contrib = await this.prisma.groupContribution.findUnique({
      where: { id: contributionId },
      include: { checkoutAttempt: { include: { contributions: true } } },
    });
    if (!contrib) throw new AppError('Group contribution not found', 404, ErrorCodes.NOT_FOUND);
    if (['PAID', 'LATE_REFUND_PENDING', 'REFUNDED'].includes(contrib.status)) {
      return { isDuplicate: true, status: contrib.status };
    }

    const orderId = gatewayOrderId || contrib.gatewayOrderId;
    const cfOrder = await this.cashfreeAdapter.getOrderStatus({ orderId });
    if (String(cfOrder.currency || 'INR').toUpperCase() !== 'INR') {
      throw new AppError('Reconcile currency mismatch', 422, ErrorCodes.VALIDATION_ERROR);
    }
    if (cfOrder.orderAmount !== undefined && toPaise(cfOrder.orderAmount) !== toPaise(contrib.allocatedAmount)) {
      throw new AppError('Reconcile amount mismatch', 422, ErrorCodes.VALIDATION_ERROR);
    }

    const cfStatus = String(cfOrder.orderStatus || 'ACTIVE').toUpperCase();
    if (cfStatus === 'EXPIRED' || cfStatus === 'TERMINATED') {
      return this.prisma.groupContribution.update({
        where: { id: contrib.id },
        data: { status: 'FAILED', failureReason: `Cashfree order ${cfStatus}` },
      });
    }

    if (cfStatus !== 'PAID') {
      const attempt = contrib.checkoutAttempt;
      if (attempt && new Date(attempt.escalationAt).getTime() <= Date.now() && !attempt.escalatedToOpsAt) {
        await this.prisma.groupCheckoutAttempt.update({
          where: { id: attempt.id },
          data: { escalatedToOpsAt: new Date() },
        });
      }
      throw new Error(`Cashfree order ${orderId} still ${cfStatus}; scheduling reconciliation retry`);
    }

    // PAID -> apply same reservation expiry & finalization logic inside TX
    return this.prisma.$transaction(async (tx) => {
      const fresh = await tx.groupContribution.findUnique({
        where: { id: contributionId },
        include: { checkoutAttempt: { include: { contributions: true } } },
      });
      if (!fresh || ['PAID', 'LATE_REFUND_PENDING', 'REFUNDED'].includes(fresh.status)) {
        return { isDuplicate: true, status: fresh?.status };
      }

      const attempt = fresh.checkoutAttempt;
      let reservationExpired =
        attempt.status !== 'PENDING_CONTRIBUTIONS' ||
        new Date(attempt.reservationExpiresAt).getTime() < Date.now();
      let reservations = [];
      if (tx.stockReservation && typeof tx.stockReservation.findMany === 'function') {
        reservations = await tx.stockReservation.findMany({
          where: { checkoutSessionId: `grp_attempt_${attempt.id}` },
        });
        if (reservations.length === 0) reservationExpired = true;
        else {
          for (const r of reservations) {
            if (!['PENDING', 'ACTIVE'].includes(r.reservationStatus) || (r.expiresAt && new Date(r.expiresAt).getTime() < Date.now())) {
              reservationExpired = true;
            }
          }
        }
      }

      if (reservationExpired || fresh.status === 'INVALIDATED') {
        for (const r of reservations) {
          if (['PENDING', 'ACTIVE'].includes(r.reservationStatus)) {
            await this.inventoryRepo.cancelReservation({ reservationId: r.id, reason: 'Late UPI reconciled after expiry', tx });
          }
        }
        if (attempt.status === 'PENDING_CONTRIBUTIONS') {
          await tx.groupCheckoutAttempt.update({ where: { id: attempt.id }, data: { status: 'RESERVATION_EXPIRED' } });
          await tx.groupCart.update({ where: { id: attempt.groupCartId }, data: { status: 'REVISION_REQUIRED' } });
        }
        return this._handleLateOrInvalidatedCapture(tx, fresh, orderId, cfOrder.cfOrderId || orderId, 'Late UPI reconciled after reservation expiry');
      }

      await tx.groupContribution.update({
        where: { id: fresh.id },
        data: { status: 'PAID', paidAmount: fresh.allocatedAmount, gatewayPaymentId: String(cfOrder.cfOrderId || orderId), paidAt: new Date() },
      });

      const allContribs =
        typeof tx.groupContribution.findMany === 'function'
          ? await tx.groupContribution.findMany({ where: { checkoutAttemptId: attempt.id } })
          : attempt.contributions.map((c) => (c.id === fresh.id ? { ...c, status: 'PAID' } : c));
      const allPaid = allContribs.every((c) => c.status === 'PAID' && Number(c.confirmedRevisionRound || 0) >= Number(attempt.revisionRound || 0));
      if (!allPaid) return { isDuplicate: false, status: 'PAID', attemptStatus: 'PENDING_CONTRIBUTIONS' };
      return this._finalizeGroupOrder(tx, attempt, allContribs, reservations);
    });
  }

  async getAdminGroupOverview() {
    const now = new Date();
    const [activeCarts, pendingAttempts, expiredReservations, lateRefunds, escalations, moderationReports] =
      await Promise.all([
        this.prisma.groupCart.findMany({
          where: { status: { in: ['ACTIVE', 'CHECKOUT_IN_PROGRESS', 'REVISION_REQUIRED'] } },
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { members: { where: { status: 'ACTIVE' } } },
        }),
        this.prisma.groupCheckoutAttempt.findMany({
          where: { status: 'PENDING_CONTRIBUTIONS' },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        this.prisma.groupCheckoutAttempt.findMany({
          where: { status: 'RESERVATION_EXPIRED' },
          orderBy: { updatedAt: 'desc' },
          take: 50,
        }),
        this.prisma.groupContribution.findMany({
          where: { status: { in: ['LATE_REFUND_PENDING', 'UPI_PENDING'] } },
          orderBy: { updatedAt: 'desc' },
          take: 50,
        }),
        this.prisma.groupCheckoutAttempt.findMany({
          where: {
            status: { in: ['PENDING_CONTRIBUTIONS', 'RESERVATION_EXPIRED', 'REVISION_REQUIRED'] },
            escalationAt: { lte: now },
          },
          orderBy: { escalationAt: 'asc' },
          take: 50,
        }),
        this.prisma.groupModerationReport.findMany({
          where: { status: 'OPEN' },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
      ]);

    return {
      activeCarts,
      pendingAttempts,
      expiredReservations,
      lateRefunds,
      escalationsOver30Min: escalations,
      moderationReports,
    };
  }

  async moderateGroupReport(reportId, { status, resolutionNotes, removeTargetMember = false }, actorUserId) {
    return this.prisma.$transaction(async (tx) => {
      const report = await tx.groupModerationReport.findUnique({ where: { id: reportId } });
      if (!report) throw new AppError('Moderation report not found', 404, ErrorCodes.NOT_FOUND);

      const updated = await tx.groupModerationReport.update({
        where: { id: reportId },
        data: { status, resolutionNotes, reviewedByUserId: actorUserId, reviewedAt: new Date() },
      });

      if (removeTargetMember && report.targetUserId) {
        await tx.groupCartMember.updateMany({
          where: { groupCartId: report.groupCartId, userId: report.targetUserId, status: 'ACTIVE' },
          data: { status: 'REMOVED', leftAt: new Date(), removedByUserId: actorUserId, removalReason: resolutionNotes },
        });
        await this._revokeDmParticipant(tx, report.groupCartId, report.targetUserId);
      }

      await this._recordAudit(tx, {
        groupCartId: report.groupCartId,
        actorUserId,
        eventType: 'ADMIN_MODERATION_ACTION',
        metadata: { reportId, status, removeTargetMember },
      });
      return updated;
    });
  }
}

module.exports = GroupCommerceService;
