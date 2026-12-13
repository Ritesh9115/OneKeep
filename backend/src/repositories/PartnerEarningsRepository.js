// =========================================================================
// WYNKIE Smart Delivery — Partner Earnings & Financial Ledger Repository
// Strictly isolated from VendorLedgerEntry. Immutable append-only ledger
// with policy-driven calculations and payout request reconciliation.
// =========================================================================

const crypto = require('crypto');
const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../infrastructure/prisma/client');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { assertStrictPartnerKycEligibility } = require('../modules/delivery/partnerEligibility');
const { haversineDistanceKm, isValidLatLng } = require('../infrastructure/routing/routing-provider.interface');

class PartnerEarningsRepository {
  constructor(prisma = null) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  _generateRef(prefix) {
    return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  }

  async upsertEarningPolicy({
    actorContext,
    policyCode,
    districtId = null,
    deliveryType = 'STANDARD',
    basePayAmount,
    perKmRateAmount,
    minPayAmount = 0,
    maxPayAmount = null,
    distanceSource = 'BRANCH_TO_DROP_HAVERSINE',
    minPayoutThreshold = 100,
    approve = false,
  }) {
    if (actorContext?.activeRole !== 'CORE_ADMIN') {
      throw new AppError('Only CORE_ADMIN may configure delivery earning policies.', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanCode = String(policyCode || '').trim().toUpperCase();
    if (!cleanCode) {
      throw new AppError('policyCode is required', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const policy = await tx.deliveryEarningPolicy.upsert({
        where: { policyCode: cleanCode },
        update: {
          districtId,
          deliveryType: String(deliveryType || 'STANDARD').toUpperCase(),
          basePayAmount: new Prisma.Decimal(basePayAmount),
          perKmRateAmount: new Prisma.Decimal(perKmRateAmount),
          minPayAmount: new Prisma.Decimal(minPayAmount),
          maxPayAmount: maxPayAmount != null ? new Prisma.Decimal(maxPayAmount) : null,
          distanceSource,
          minPayoutThreshold: new Prisma.Decimal(minPayoutThreshold),
          isApproved: Boolean(approve),
          isActive: Boolean(approve),
          approvedByUserId: approve ? actorContext.userId : null,
          approvedAt: approve ? now : null,
        },
        create: {
          policyCode: cleanCode,
          districtId,
          deliveryType: String(deliveryType || 'STANDARD').toUpperCase(),
          basePayAmount: new Prisma.Decimal(basePayAmount),
          perKmRateAmount: new Prisma.Decimal(perKmRateAmount),
          minPayAmount: new Prisma.Decimal(minPayAmount),
          maxPayAmount: maxPayAmount != null ? new Prisma.Decimal(maxPayAmount) : null,
          distanceSource,
          minPayoutThreshold: new Prisma.Decimal(minPayoutThreshold),
          isApproved: Boolean(approve),
          isActive: Boolean(approve),
          approvedByUserId: approve ? actorContext.userId : null,
          approvedAt: approve ? now : null,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'DELIVERY_EARNING_POLICY_UPSERTED',
          targetEntityType: 'DELIVERY_EARNING_POLICY',
          targetEntityId: policy.id,
          changes: { policyCode: cleanCode, isApproved: policy.isApproved, isActive: policy.isActive },
        },
      });

      return policy;
    });
  }

  async findApplicablePolicy({ districtId = null, deliveryType = 'STANDARD', tx = null } = {}) {
    const client = tx || this.prisma;
    if (!client?.deliveryEarningPolicy || typeof client.deliveryEarningPolicy.findFirst !== 'function') {
      return null;
    }
    const cleanType = String(deliveryType || 'STANDARD').toUpperCase();
    if (districtId) {
      const districtPolicy = await client.deliveryEarningPolicy.findFirst({
        where: { districtId, deliveryType: cleanType, isApproved: true, isActive: true },
        orderBy: { updatedAt: 'desc' },
      });
      if (districtPolicy) return districtPolicy;
    }
    return client.deliveryEarningPolicy.findFirst({
      where: { districtId: null, deliveryType: cleanType, isApproved: true, isActive: true },
      orderBy: { updatedAt: 'desc' },
    });
  }

  /**
   * Idempotently record partner earning upon verified DELIVERED completion.
   * Never generates earnings for incomplete/unverified tasks or unapproved policies.
   */
  async recordTaskEarning({ deliveryTaskId, createdByUserId = null, tx = null }) {
    const run = async (db) => {
      if (!db?.deliveryPartnerLedgerEntry || typeof db.deliveryPartnerLedgerEntry.findUnique !== 'function') {
        return { skipped: true, reason: 'LEDGER_MODEL_UNAVAILABLE' };
      }

      const idempotencyKey = `TASK_EARNING:${deliveryTaskId}`;
      const existing = await db.deliveryPartnerLedgerEntry.findUnique({ where: { idempotencyKey } });
      if (existing) {
        return { entry: existing, idempotentReplay: true };
      }

      const task = await db.deliveryTask.findUnique({
        where: { id: deliveryTaskId },
        include: {
          branch: { select: { id: true, latitude: true, longitude: true, district: { select: { id: true } } } },
          vendorOrder: { select: { id: true, paymentStatus: true } },
          batchMemberships: { orderBy: { addedAt: 'desc' }, take: 1, select: { batchId: true } },
        },
      });
      if (!task) {
        throw new AppError(`Delivery task ${deliveryTaskId} not found`, 404, ErrorCodes.NOT_FOUND);
      }
      if (task.taskStatus !== 'DELIVERED' || !task.isOtpVerified || !task.assignedRiderId) {
        throw new AppError(
          'Earnings can only be generated for verified DELIVERED tasks with an assigned partner',
          409,
          ErrorCodes.CONFLICT
        );
      }
      if (task.vendorOrder && task.vendorOrder.paymentStatus !== 'PAID') {
        throw new AppError(
          'Earnings cannot be generated until order payment is PAID',
          409,
          ErrorCodes.CONFLICT
        );
      }

      const policy = await this.findApplicablePolicy({
        districtId: task.branch?.district?.id || null,
        deliveryType: task.deliveryType,
        tx: db,
      });
      if (!policy) {
        return { skipped: true, reason: 'NO_APPROVED_EARNING_POLICY' };
      }

      const pLat = task.pickupLatitude ?? task.branch?.latitude;
      const pLng = task.pickupLongitude ?? task.branch?.longitude;
      const dLat = task.deliveryLatitude;
      const dLng = task.deliveryLongitude;
      const payableDistanceKm =
        isValidLatLng(pLat, pLng) && isValidLatLng(dLat, dLng)
          ? Math.round(haversineDistanceKm(Number(pLat), Number(pLng), Number(dLat), Number(dLng)) * 1000) / 1000
          : 0;

      let rawAmount = Number(policy.basePayAmount) + payableDistanceKm * Number(policy.perKmRateAmount);
      rawAmount = Math.max(Number(policy.minPayAmount || 0), rawAmount);
      if (policy.maxPayAmount != null) {
        rawAmount = Math.min(Number(policy.maxPayAmount), rawAmount);
      }
      const finalAmount = Math.round(rawAmount * 100) / 100;

      try {
        const entry = await db.deliveryPartnerLedgerEntry.create({
          data: {
            partnerId: task.assignedRiderId,
            deliveryTaskId: task.id,
            batchId: task.batchMemberships?.[0]?.batchId || null,
            policyId: policy.id,
            entryType: 'TASK_EARNING',
            direction: 'CREDIT',
            amount: new Prisma.Decimal(finalAmount.toFixed(2)),
            currency: 'INR',
            payableDistanceKm: new Prisma.Decimal(payableDistanceKm.toFixed(3)),
            idempotencyKey,
            description: `Verified delivery earning for ${task.taskNumber} (${policy.distanceSource})`,
            metadata: {
              policyCode: policy.policyCode,
              distanceSource: policy.distanceSource,
              basePayAmount: Number(policy.basePayAmount),
              perKmRateAmount: Number(policy.perKmRateAmount),
            },
            createdByUserId,
          },
        });

        await db.securityAuditLog.create({
          data: {
            actorUserId: createdByUserId,
            actorRole: 'SYSTEM',
            action: 'DELIVERY_PARTNER_EARNING_RECORDED',
            targetEntityType: 'DELIVERY_PARTNER_LEDGER_ENTRY',
            targetEntityId: entry.id,
            changes: { partnerId: task.assignedRiderId, deliveryTaskId: task.id, amount: finalAmount, policyCode: policy.policyCode },
          },
        });

        return { entry, idempotentReplay: false };
      } catch (err) {
        if (err?.code === 'P2002') {
          const replay = await db.deliveryPartnerLedgerEntry.findUnique({ where: { idempotencyKey } });
          return { entry: replay, idempotentReplay: true };
        }
        throw err;
      }
    };

    if (tx) return run(tx);
    return this.prisma.$transaction((t) => run(t));
  }

  async recordLedgerAdjustment({
    actorContext,
    partnerId,
    entryType,
    direction,
    amount,
    deliveryTaskId = null,
    description,
    idempotencyKey,
  }) {
    if (!['CORE_ADMIN', 'REGIONAL_ADMIN'].includes(actorContext?.activeRole)) {
      throw new AppError('Only CORE_ADMIN or REGIONAL_ADMIN may record partner ledger adjustments.', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanType = String(entryType || '').toUpperCase();
    const cleanDir = String(direction || '').toUpperCase();
    if (!['INCENTIVE', 'ADJUSTMENT', 'REVERSAL'].includes(cleanType)) {
      throw new AppError('entryType must be INCENTIVE, ADJUSTMENT, or REVERSAL', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (!['CREDIT', 'DEBIT'].includes(cleanDir)) {
      throw new AppError('direction must be CREDIT or DEBIT', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      throw new AppError('Adjustment amount must be positive', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (!description || String(description).trim().length < 3) {
      throw new AppError('Adjustment description is required', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (!idempotencyKey || String(idempotencyKey).trim().length < 8) {
      throw new AppError('A valid idempotencyKey (min 8 chars) is required', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.deliveryPartnerLedgerEntry.findUnique({ where: { idempotencyKey } });
      if (existing) return { entry: existing, idempotentReplay: true };

      const entry = await tx.deliveryPartnerLedgerEntry.create({
        data: {
          partnerId,
          deliveryTaskId,
          entryType: cleanType,
          direction: cleanDir,
          amount: new Prisma.Decimal(numAmount.toFixed(2)),
          currency: 'INR',
          idempotencyKey,
          description: String(description).trim(),
          createdByUserId: actorContext.userId,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: `DELIVERY_PARTNER_LEDGER_${cleanType}`,
          targetEntityType: 'DELIVERY_PARTNER_LEDGER_ENTRY',
          targetEntityId: entry.id,
          changes: { partnerId, entryType: cleanType, direction: cleanDir, amount: numAmount },
        },
      });

      return { entry, idempotentReplay: false };
    });
  }

  async getPartnerEarningsSummary({ partnerId, limit = 30, offset = 0 }) {
    if (!partnerId) {
      throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfToday.getTime() - 6 * 86400000);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [allEntries, payouts, completedCount, profile] = await Promise.all([
      this.prisma.deliveryPartnerLedgerEntry.findMany({
        where: { partnerId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.deliveryPartnerPayoutRequest.findMany({
        where: { partnerId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      this.prisma.deliveryTask.count({
        where: { assignedRiderId: partnerId, taskStatus: 'DELIVERED' },
      }),
      this.prisma.deliveryPartnerProfile.findUnique({
        where: { userId: partnerId },
        select: { bankKycVerified: true, activationStatus: true, primaryDistrictId: true },
      }),
    ]);
    const activePolicy = await this.findApplicablePolicy({ districtId: profile?.primaryDistrictId || null });

    let totalCredits = 0;
    let totalDebits = 0;
    let todayEarnings = 0;
    let weeklyEarnings = 0;
    let monthlyEarnings = 0;

    for (const e of allEntries) {
      const amt = Number(e.amount || 0);
      if (e.direction === 'CREDIT') {
        totalCredits += amt;
        if (['TASK_EARNING', 'INCENTIVE'].includes(e.entryType)) {
          const ts = new Date(e.createdAt);
          if (ts >= startOfToday) todayEarnings += amt;
          if (ts >= startOfWeek) weeklyEarnings += amt;
          if (ts >= startOfMonth) monthlyEarnings += amt;
        }
      } else if (e.direction === 'DEBIT') {
        totalDebits += amt;
      }
    }

    const availableBalance = Math.max(0, Math.round((totalCredits - totalDebits) * 100) / 100);
    const pendingPayoutAmount = payouts
      .filter((p) => ['PENDING_APPROVAL', 'APPROVED', 'PROCESSING'].includes(p.status))
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const settledPayoutAmount = payouts
      .filter((p) => p.status === 'PAID')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);

    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 30));
    const safeOffset = Math.max(0, Number(offset) || 0);

    return {
      currency: 'INR',
      todayEarnings: Math.round(todayEarnings * 100) / 100,
      weeklyEarnings: Math.round(weeklyEarnings * 100) / 100,
      monthlyEarnings: Math.round(monthlyEarnings * 100) / 100,
      completedDeliveryCount: completedCount,
      totalCredits: Math.round(totalCredits * 100) / 100,
      totalDebits: Math.round(totalDebits * 100) / 100,
      availableBalance,
      pendingPayoutAmount: Math.round(pendingPayoutAmount * 100) / 100,
      settledPayoutAmount: Math.round(settledPayoutAmount * 100) / 100,
      minPayoutThreshold: activePolicy ? Number(activePolicy.minPayoutThreshold) : 100,
      bankKycVerified: Boolean(profile?.bankKycVerified),
      livePayoutsEnabled: process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED === 'true',
      ledgerEntries: allEntries.slice(safeOffset, safeOffset + safeLimit),
      payoutRequests: payouts,
    };
  }

  async requestPayout({ partnerId, amount, idempotencyKey }) {
    if (!idempotencyKey || String(idempotencyKey).trim().length < 8) {
      throw new AppError('A valid idempotencyKey (min 8 chars) is required', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const reqAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(reqAmount) || reqAmount <= 0) {
      throw new AppError('Payout amount must be positive', 400, ErrorCodes.VALIDATION_ERROR);
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.deliveryPartnerPayoutRequest.findUnique({ where: { idempotencyKey } });
      if (existing) {
        return { payoutRequest: existing, idempotentReplay: true };
      }

      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${partnerId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM delivery_partner_profiles WHERE user_id = ${partnerId}::uuid FOR UPDATE`;
      }

      const { profile, approvedApplication } = await assertStrictPartnerKycEligibility({
        prisma: this.prisma,
        riderId: partnerId,
        tx,
      });

      const app = await tx.deliveryPartnerApplication.findUnique({
        where: { id: profile.applicationId || approvedApplication?.id },
        select: { bankAccountLast4: true, ifscCode: true, bankVerificationStatus: true },
      });
      if (!profile.bankKycVerified || !app || app.bankVerificationStatus !== 'VERIFIED' || !app.bankAccountLast4 || !app.ifscCode) {
        throw new AppError('Verified bank KYC details are required before requesting a payout', 403, ErrorCodes.FORBIDDEN);
      }

      const policy = await this.findApplicablePolicy({ districtId: profile.primaryDistrictId, tx });
      const minThreshold = policy ? Number(policy.minPayoutThreshold) : 100;
      if (reqAmount < minThreshold) {
        throw new AppError(`Minimum payout request amount is ₹${minThreshold.toFixed(2)}`, 422, ErrorCodes.VALIDATION_ERROR);
      }

      const entries = await tx.deliveryPartnerLedgerEntry.findMany({
        where: { partnerId },
        select: { direction: true, amount: true },
      });
      const balance = entries.reduce(
        (acc, e) => acc + (e.direction === 'CREDIT' ? Number(e.amount) : -Number(e.amount)),
        0
      );
      if (balance < reqAmount) {
        throw new AppError(
          `Insufficient available balance (available ₹${balance.toFixed(2)}, requested ₹${reqAmount.toFixed(2)})`,
          422,
          ErrorCodes.VALIDATION_ERROR
        );
      }

      const payoutRequest = await tx.deliveryPartnerPayoutRequest.create({
        data: {
          requestNumber: this._generateRef('DPR'),
          partnerId,
          amount: new Prisma.Decimal(reqAmount.toFixed(2)),
          currency: 'INR',
          status: 'PENDING_APPROVAL',
          bankAccountLast4: app.bankAccountLast4,
          ifscCode: app.ifscCode,
          idempotencyKey,
        },
      });

      await tx.deliveryPartnerLedgerEntry.create({
        data: {
          partnerId,
          payoutRequestId: payoutRequest.id,
          entryType: 'PAYOUT_DEBIT',
          direction: 'DEBIT',
          amount: new Prisma.Decimal(reqAmount.toFixed(2)),
          currency: 'INR',
          idempotencyKey: `PAYOUT_DEBIT:${payoutRequest.id}`,
          description: `Payout hold for request ${payoutRequest.requestNumber}`,
          createdByUserId: partnerId,
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: partnerId,
          actorRole: 'DELIVERY_PARTNER',
          action: 'DELIVERY_PARTNER_PAYOUT_REQUESTED',
          targetEntityType: 'DELIVERY_PARTNER_PAYOUT_REQUEST',
          targetEntityId: payoutRequest.id,
          changes: { requestNumber: payoutRequest.requestNumber, amount: reqAmount },
        },
      });

      return { payoutRequest, idempotentReplay: false };
    });
  }

  async adjudicatePayoutRequest({ actorContext, requestId, action, reason = null, gatewayTransferRef = null }) {
    if (!['CORE_ADMIN', 'REGIONAL_ADMIN'].includes(actorContext?.activeRole)) {
      throw new AppError('Only CORE_ADMIN or REGIONAL_ADMIN may adjudicate partner payouts.', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanAction = String(action || '').toUpperCase();
    if (!['APPROVE', 'REJECT', 'MARK_PAID', 'MARK_FAILED'].includes(cleanAction)) {
      throw new AppError('Action must be APPROVE, REJECT, MARK_PAID, or MARK_FAILED', 400, ErrorCodes.VALIDATION_ERROR);
    }
    if (cleanAction === 'MARK_PAID' && process.env.CASHFREE_PAYOUTS_CONTRACT_ENABLED !== 'true') {
      throw new AppError(
        'Live Cashfree partner payouts are disabled until CASHFREE_PAYOUTS_CONTRACT_ENABLED=true is explicitly enabled.',
        503,
        ErrorCodes.SERVICE_UNAVAILABLE || 'SERVICE_UNAVAILABLE'
      );
    }

    return this.prisma.$transaction(async (tx) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM delivery_partner_payout_requests WHERE id = ${requestId}::uuid FOR UPDATE`;
      }
      const req = await tx.deliveryPartnerPayoutRequest.findUnique({ where: { id: requestId } });
      if (!req) {
        throw new AppError('Payout request not found', 404, ErrorCodes.NOT_FOUND);
      }
      if (actorContext.activeRole === 'REGIONAL_ADMIN') {
        const partnerProfile = await tx.deliveryPartnerProfile.findUnique({
          where: { userId: req.partnerId },
          include: { primaryDistrict: { select: { regionId: true } } },
        });
        if (!actorContext.regionId || partnerProfile?.primaryDistrict?.regionId !== actorContext.regionId) {
          throw new AppError('Forbidden: partner payout request is outside Regional Admin scope', 403, ErrorCodes.FORBIDDEN);
        }
      }
      if (['PAID', 'REJECTED', 'FAILED'].includes(req.status)) {
        throw new AppError(`Payout request is already finalized (${req.status})`, 409, ErrorCodes.CONFLICT);
      }

      const nextStatus =
        cleanAction === 'APPROVE'
          ? 'APPROVED'
          : cleanAction === 'REJECT'
            ? 'REJECTED'
            : cleanAction === 'MARK_PAID'
              ? 'PAID'
              : 'FAILED';

      const now = new Date();
      const updated = await tx.deliveryPartnerPayoutRequest.update({
        where: { id: requestId },
        data: {
          status: nextStatus,
          reviewedByUserId: actorContext.userId,
          reviewedAt: now,
          settledAt: nextStatus === 'PAID' ? now : req.settledAt,
          gatewayProvider: nextStatus === 'PAID' ? 'CASHFREE' : req.gatewayProvider,
          gatewayTransferRef: gatewayTransferRef || req.gatewayTransferRef,
          failureReason: ['REJECTED', 'FAILED'].includes(nextStatus) ? String(reason || 'Rejected/Failed').trim() : null,
        },
      });

      if (['REJECTED', 'FAILED'].includes(nextStatus)) {
        await tx.deliveryPartnerLedgerEntry.create({
          data: {
            partnerId: req.partnerId,
            payoutRequestId: req.id,
            entryType: 'PAYOUT_REVERSAL',
            direction: 'CREDIT',
            amount: req.amount,
            currency: req.currency,
            idempotencyKey: `PAYOUT_REVERSAL:${req.id}`,
            description: `Reversal for ${nextStatus} payout request ${req.requestNumber}`,
            createdByUserId: actorContext.userId,
          },
        });
      }

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: `DELIVERY_PARTNER_PAYOUT_${nextStatus}`,
          targetEntityType: 'DELIVERY_PARTNER_PAYOUT_REQUEST',
          targetEntityId: req.id,
          changes: { fromStatus: req.status, toStatus: nextStatus, amount: Number(req.amount) },
        },
      });

      return updated;
    });
  }
}

module.exports = PartnerEarningsRepository;
