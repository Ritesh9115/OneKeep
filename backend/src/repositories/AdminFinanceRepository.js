// =========================================================================
// WYNKIE Admin Phase 3 — Finance, Commission Policies & Settlements Repository
// =========================================================================

const crypto = require('crypto');
const AppError = require('../shared/errors/AppError');
const { ErrorCodes } = require('../shared/errors/constants');
const { EMPLOYEE_ROLES } = require('../modules/admin-workforce/workforce.constants');

const NON_DEMO_VENDOR_FILTER = {
  NOT: {
    OR: [
      { verificationStatus: 'DEMO_ONLY' },
      { slug: { startsWith: 'wynkie-demo-' } },
    ],
  },
};

class AdminFinanceRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  _assertFinanceReadAccess(actorContext) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN, EMPLOYEE_ROLES.DISTRICT_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Unauthorized to access Finance & Settlements.', 403, ErrorCodes.FORBIDDEN);
    }
  }

  _buildVendorGeoFilter(actorContext, { regionId = null, districtId = null, vendorId = null } = {}) {
    const filter = { ...NON_DEMO_VENDOR_FILTER };
    if (vendorId) filter.id = vendorId;
    if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId) return { id: '00000000-0000-0000-0000-000000000000' };
      filter.branches = { some: { district: { id: actorContext.districtId } } };
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId) return { id: '00000000-0000-0000-0000-000000000000' };
      filter.branches = {
        some: {
          district: {
            regionId: actorContext.regionId,
            ...(districtId ? { id: districtId } : {}),
          },
        },
      };
    } else if (districtId) {
      filter.branches = { some: { district: { id: districtId } } };
    } else if (regionId) {
      filter.branches = { some: { district: { regionId } } };
    }
    return filter;
  }

  async getFinanceDashboard({ actorContext, regionId = null, districtId = null, vendorId = null, startDate = null, endDate = null }) {
    this._assertFinanceReadAccess(actorContext);
    const vendorWhere = this._buildVendorGeoFilter(actorContext, { regionId, districtId, vendorId });

    const createdAtFilter = {};
    if (startDate) createdAtFilter.gte = new Date(startDate);
    if (endDate) createdAtFilter.lte = new Date(endDate);
    const hasDate = Object.keys(createdAtFilter).length > 0;

    const [ledgerEntries, pendingPayouts, completedPayouts, failedPayouts, openBatches] = await Promise.all([
      this.prisma.vendorLedgerEntry?.findMany
        ? this.prisma.vendorLedgerEntry.findMany({
            where: {
              vendor: vendorWhere,
              ...(hasDate ? { createdAt: createdAtFilter } : {}),
            },
            select: { entryType: true, accountType: true, amount: true, referenceType: true },
          }).catch(() => [])
        : [],
      this.prisma.payoutRequest?.count
        ? this.prisma.payoutRequest.count({ where: { status: { in: ['REQUESTED', 'PENDING', 'PROCESSING'] }, vendor: vendorWhere } }).catch(() => 0)
        : 0,
      this.prisma.payoutRequest?.count
        ? this.prisma.payoutRequest.count({ where: { status: { in: ['COMPLETED', 'PAID', 'SETTLED'] }, vendor: vendorWhere } }).catch(() => 0)
        : 0,
      this.prisma.payoutRequest?.count
        ? this.prisma.payoutRequest.count({ where: { status: 'FAILED', vendor: vendorWhere } }).catch(() => 0)
        : 0,
      this.prisma.settlementBatch?.count
        ? this.prisma.settlementBatch.count({ where: { status: { in: ['OPEN', 'PROCESSING'] } } }).catch(() => 0)
        : 0,
    ]);

    let grossSales = 0;
    let platformCommission = 0;
    let vendorPayable = 0;
    let refunds = 0;
    let adjustments = 0;
    let platformFundedDiscounts = 0;
    let vendorFundedDiscounts = 0;

    for (const row of ledgerEntries || []) {
      const type = String(row.entryType || '').toUpperCase();
      const acct = String(row.accountType || '').toUpperCase();
      const amt = Number(row.amount || 0);
      if (type === 'ORDER_CREDIT' || type === 'SALE' || acct.includes('COMMISSION') || acct.includes('PAYABLE')) {
        grossSales += amt;
        platformCommission += Number(row.commissionAmount ?? (acct.includes('COMMISSION') ? Math.abs(amt) : 0));
        vendorPayable += Number(row.netPayableAmount ?? (acct.includes('PAYABLE') ? amt : 0));
      } else if (type === 'REFUND' || type === 'REFUND_DEBIT') {
        refunds += Math.abs(amt);
      } else if (type === 'ADJUSTMENT') {
        adjustments += amt;
      }
      if (row.metadata?.platformFundedDiscount) platformFundedDiscounts += Number(row.metadata.platformFundedDiscount || 0);
      if (row.metadata?.vendorFundedDiscount) vendorFundedDiscounts += Number(row.metadata.vendorFundedDiscount || 0);
    }

    return {
      summary: {
        grossSales: Number(grossSales.toFixed(2)),
        platformCommission: Number(platformCommission.toFixed(2)),
        vendorPayable: Number(vendorPayable.toFixed(2)),
        platformFundedDiscounts: Number(platformFundedDiscounts.toFixed(2)),
        vendorFundedDiscounts: Number(vendorFundedDiscounts.toFixed(2)),
        refunds: Number(refunds.toFixed(2)),
        financialAdjustments: Number(adjustments.toFixed(2)),
        pendingPayouts,
        completedPayouts,
        failedPayouts,
        openSettlementBatches: openBatches,
      },
    };
  }

  async listLedgerTransactions({ actorContext, regionId = null, districtId = null, vendorId = null, entryType = null, limit = 25, offset = 0 }) {
    this._assertFinanceReadAccess(actorContext);
    const vendorWhere = this._buildVendorGeoFilter(actorContext, { regionId, districtId, vendorId });
    const where = {
      vendor: vendorWhere,
      ...(entryType ? { entryType: String(entryType).toUpperCase() } : {}),
    };
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [entries, total] = await Promise.all([
      this.prisma.vendorLedgerEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        skip: safeOffset,
        include: {
          vendor: { select: { id: true, tradeName: true, slug: true } },
        },
      }),
      this.prisma.vendorLedgerEntry.count({ where }),
    ]);

    return { entries: entries || [], total };
  }

  async listCommissionPolicies({ actorContext, status = null, verticalType = null }) {
    this._assertFinanceReadAccess(actorContext);
    const where = {};
    if (status) where.status = String(status).toUpperCase();
    if (verticalType) where.verticalType = String(verticalType).toUpperCase();

    if (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN && actorContext.regionId) {
      where.OR = [{ regionId: actorContext.regionId }, { scopeType: 'GLOBAL' }];
    } else if (actorContext.activeRole === EMPLOYEE_ROLES.DISTRICT_ADMIN && actorContext.districtId) {
      where.OR = [{ districtId: actorContext.districtId }, { scopeType: 'GLOBAL' }];
    }

    return this.prisma.commissionPolicy.findMany({
      where,
      orderBy: [{ policyCode: 'asc' }, { version: 'desc' }],
      include: {
        vendor: { select: { id: true, tradeName: true } },
        region: { select: { id: true, name: true } },
        district: { select: { id: true, name: true } },
      },
    });
  }

  async createCommissionPolicy({
    actorContext,
    policyCode,
    scopeType = 'GLOBAL',
    verticalType = null,
    orderType = null,
    vendorId = null,
    regionId = null,
    districtId = null,
    commissionRate,
    minFeeAmount = null,
    maxFeeAmount = null,
    effectiveFrom = null,
    effectiveTo = null,
    notes = null,
  }) {
    if (![EMPLOYEE_ROLES.CORE_ADMIN, EMPLOYEE_ROLES.REGIONAL_ADMIN].includes(actorContext.activeRole)) {
      throw new AppError('Only CORE_ADMIN or REGIONAL_ADMIN may propose/create commission policies.', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanScope = String(scopeType || 'GLOBAL').toUpperCase();
    if (cleanScope === 'GLOBAL' && actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may create GLOBAL commission policies.', 403, ErrorCodes.FORBIDDEN);
    }
    const rate = Number(commissionRate);
    if (!policyCode || Number.isNaN(rate) || rate < 0 || rate > 50) {
      throw new AppError('Valid policyCode and commissionRate (0-50%) are required.', 400, ErrorCodes.VALIDATION_ERROR);
    }

    const cleanCode = String(policyCode).trim().toUpperCase();
    return this.prisma.$transaction(async (tx) => {
      const latest = await tx.commissionPolicy.findFirst({
        where: { policyCode: cleanCode },
        orderBy: { version: 'desc' },
      });
      const nextVersion = (latest?.version || 0) + 1;
      const initialStatus = cleanScope === 'GLOBAL' ? 'PENDING_APPROVAL' : 'ACTIVE';

      const created = await tx.commissionPolicy.create({
        data: {
          policyCode: cleanCode,
          version: nextVersion,
          scopeType: cleanScope,
          verticalType: verticalType ? String(verticalType).toUpperCase() : null,
          orderType: orderType ? String(orderType).toUpperCase() : null,
          vendorId: vendorId || null,
          regionId: regionId || (actorContext.activeRole === EMPLOYEE_ROLES.REGIONAL_ADMIN ? actorContext.regionId : null),
          districtId: districtId || null,
          commissionRate: rate,
          minFeeAmount: minFeeAmount != null ? Number(minFeeAmount) : null,
          maxFeeAmount: maxFeeAmount != null ? Number(maxFeeAmount) : null,
          status: initialStatus,
          effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : new Date(),
          effectiveTo: effectiveTo ? new Date(effectiveTo) : null,
          notes: notes ? String(notes).trim() : null,
          createdByUserId: actorContext.userId,
          ...(initialStatus === 'ACTIVE' ? { approvedByUserId: actorContext.userId, approvedAt: new Date() } : {}),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'COMMISSION_POLICY_VERSION_CREATED',
          targetEntityType: 'COMMISSION_POLICY',
          targetEntityId: created.id,
          changes: { policyCode: cleanCode, version: nextVersion, scopeType: cleanScope, commissionRate: rate, status: initialStatus },
        },
      });

      return created;
    });
  }

  async approveCommissionPolicy(policyId, { actorContext }) {
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN may approve versioned commission policies.', 403, ErrorCodes.FORBIDDEN);
    }

    return this.prisma.$transaction(async (tx) => {
      const policy = await tx.commissionPolicy.findUnique({ where: { id: policyId } });
      if (!policy) throw new AppError('Commission policy not found', 404, ErrorCodes.NOT_FOUND);
      if (policy.status === 'ACTIVE') return policy;

      // Supersede older active versions of the same policyCode without rewriting historical transactions
      await tx.commissionPolicy.updateMany({
        where: { policyCode: policy.policyCode, status: 'ACTIVE', id: { not: policyId } },
        data: { status: 'SUPERSEDED', effectiveTo: new Date() },
      });

      const approved = await tx.commissionPolicy.update({
        where: { id: policyId },
        data: {
          status: 'ACTIVE',
          approvedByUserId: actorContext.userId,
          approvedAt: new Date(),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: 'COMMISSION_POLICY_APPROVED',
          targetEntityType: 'COMMISSION_POLICY',
          targetEntityId: policyId,
          changes: { policyCode: policy.policyCode, version: policy.version },
        },
      });

      return approved;
    });
  }

  async listPayoutRequests({ actorContext, status = null, regionId = null, districtId = null, limit = 25, offset = 0 }) {
    this._assertFinanceReadAccess(actorContext);
    const vendorWhere = this._buildVendorGeoFilter(actorContext, { regionId, districtId });
    const where = {
      vendor: vendorWhere,
      ...(status ? { status: String(status).toUpperCase() } : {}),
    };
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));
    const safeOffset = Math.max(0, Number(offset) || 0);

    const [payouts, total] = await Promise.all([
      this.prisma.payoutRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: safeLimit,
        skip: safeOffset,
        include: {
          vendor: { select: { id: true, tradeName: true, slug: true } },
          settlementBatch: { select: { id: true, batchNumber: true, status: true } },
          // Mask bank account details — never expose full account numbers
          payoutAccount: {
            select: { id: true, bankName: true, accountHolderName: true, accountNumberMasked: true, verificationStatus: true },
          },
        },
      }),
      this.prisma.payoutRequest.count({ where }),
    ]);

    return {
      payouts: (payouts || []).map((p) => ({
        ...p,
        payoutAccount: p.payoutAccount
          ? {
              ...p.payoutAccount,
              accountLast4: p.payoutAccount.accountLast4 || String(p.payoutAccount.accountNumberMasked || '').slice(-4),
              isVerified:
                p.payoutAccount.isVerified ?? p.payoutAccount.verificationStatus === 'VERIFIED',
            }
          : null,
      })),
      total,
    };
  }

  async processPayoutAction(payoutId, { actorContext, action, idempotencyKey = null, reason = null }) {
    if (actorContext.activeRole !== EMPLOYEE_ROLES.CORE_ADMIN) {
      throw new AppError('Only CORE_ADMIN with AAL2 may approve, execute, or reject vendor payouts.', 403, ErrorCodes.FORBIDDEN);
    }
    const cleanAction = String(action || '').toUpperCase();
    if (!['APPROVE', 'REJECT'].includes(cleanAction)) {
      throw new AppError('Action must be APPROVE or REJECT.', 400, ErrorCodes.VALIDATION_ERROR);
    }
    const opKey = idempotencyKey || `payout:${payoutId}:${cleanAction}`;

    return this.prisma.$transaction(async (tx) => {
      const payout = await tx.payoutRequest.findUnique({
        where: { id: payoutId },
        include: { vendor: { select: { id: true, slug: true, verificationStatus: true } } },
      });
      if (!payout) throw new AppError('Payout request not found', 404, ErrorCodes.NOT_FOUND);
      if (payout.vendor?.verificationStatus === 'DEMO_ONLY' || String(payout.vendor?.slug || '').startsWith('wynkie-demo-')) {
        throw new AppError('Demo vendors cannot trigger real payout settlements.', 403, 'DEMO_CHECKOUT_FORBIDDEN');
      }

      // Idempotent guard: if already processed with same key or terminal state, return safely
      if (payout.idempotencyKey === opKey || ['COMPLETED', 'PAID', 'REJECTED'].includes(payout.status)) {
        return { payout, idempotentReplay: true };
      }

      const nextStatus = cleanAction === 'APPROVE' ? 'APPROVED_FOR_SETTLEMENT' : 'REJECTED';
      const updated = await tx.payoutRequest.update({
        where: { id: payoutId },
        data: {
          status: nextStatus,
          idempotencyKey: opKey,
          ...(cleanAction === 'REJECT' ? { failureReason: String(reason || 'Rejected by Core Admin').trim() } : {}),
          processedAt: new Date(),
        },
      });

      await tx.securityAuditLog.create({
        data: {
          actorUserId: actorContext.userId,
          actorRole: actorContext.activeRole,
          action: cleanAction === 'APPROVE' ? 'PAYOUT_APPROVED_BY_ADMIN' : 'PAYOUT_REJECTED_BY_ADMIN',
          targetEntityType: 'PAYOUT_REQUEST',
          targetEntityId: payoutId,
          changes: { fromStatus: payout.status, toStatus: nextStatus, reason: reason || null, idempotencyKey: opKey },
        },
      });

      return { payout: updated, idempotentReplay: false };
    });
  }
}

module.exports = AdminFinanceRepository;
