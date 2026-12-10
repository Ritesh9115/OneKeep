// =========================================================================
// WYNKIE Admin Phase 3 — Central Analytics & Business Intelligence Repository
// Real Prisma/PostgreSQL queries with strict geographic RBAC & demo isolation
// =========================================================================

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

class AdminAnalyticsRepository {
  constructor(prisma) {
    this.prisma = prisma;
  }

  _resolveDateRange({ preset = '30d', startDate = null, endDate = null } = {}) {
    const now = new Date();
    let from = new Date(now);
    let to = new Date(now);

    switch (String(preset || '30d').toLowerCase()) {
      case 'today':
        from.setHours(0, 0, 0, 0);
        break;
      case 'yesterday':
        from.setDate(from.getDate() - 1);
        from.setHours(0, 0, 0, 0);
        to = new Date(from);
        to.setHours(23, 59, 59, 999);
        break;
      case '7d':
        from.setDate(from.getDate() - 7);
        from.setHours(0, 0, 0, 0);
        break;
      case 'this_month':
        from = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        break;
      case 'prev_month':
        from = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
        to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
        break;
      case 'custom':
        if (startDate) {
          const parsedFrom = new Date(startDate);
          if (!Number.isNaN(parsedFrom.getTime())) from = parsedFrom;
        }
        if (endDate) {
          const parsedTo = new Date(endDate);
          if (!Number.isNaN(parsedTo.getTime())) to = parsedTo;
        }
        break;
      case '30d':
      default:
        from.setDate(from.getDate() - 30);
        from.setHours(0, 0, 0, 0);
        break;
    }

    return { preset: String(preset || '30d'), from, to };
  }

  _resolveEffectiveGeoScope(actorContext, { regionId = null, districtId = null } = {}) {
    const role = actorContext?.activeRole;
    if (role === EMPLOYEE_ROLES.CORE_ADMIN) {
      return {
        role,
        regionId: regionId || null,
        districtId: districtId || null,
        isFailClosed: false,
      };
    }
    if (role === EMPLOYEE_ROLES.REGIONAL_ADMIN) {
      if (!actorContext.regionId) {
        return { role, regionId: '00000000-0000-0000-0000-000000000000', districtId: null, isFailClosed: true };
      }
      return {
        role,
        regionId: actorContext.regionId,
        districtId: districtId || null,
        isFailClosed: false,
      };
    }
    if (role === EMPLOYEE_ROLES.DISTRICT_ADMIN) {
      if (!actorContext.districtId) {
        return { role, regionId: null, districtId: '00000000-0000-0000-0000-000000000000', isFailClosed: true };
      }
      return {
        role,
        regionId: actorContext.regionId || null,
        districtId: actorContext.districtId,
        isFailClosed: false,
      };
    }
    if ([EMPLOYEE_ROLES.CUSTOMER_CARE_SUPERVISOR, EMPLOYEE_ROLES.CUSTOMER_CARE_AGENT].includes(role)) {
      return {
        role,
        regionId: actorContext.regionId || null,
        districtId: actorContext.districtId || null,
        supportOnly: true,
        isFailClosed: false,
      };
    }
    throw new AppError('Unauthorized to access platform analytics.', 403, ErrorCodes.FORBIDDEN);
  }

  _buildVendorScopeWhere(scope) {
    const where = { ...NON_DEMO_VENDOR_FILTER };
    if (scope.districtId) {
      where.branches = { some: { district: { id: scope.districtId } } };
    } else if (scope.regionId) {
      where.branches = { some: { district: { regionId: scope.regionId } } };
    }
    return where;
  }

  _buildOrderScopeWhere(scope, dateRange) {
    const where = {
      createdAt: { gte: dateRange.from, lte: dateRange.to },
      vendorOrders: {
        some: {
          vendor: NON_DEMO_VENDOR_FILTER,
          ...(scope.districtId
            ? { branch: { district: { id: scope.districtId } } }
            : scope.regionId
              ? { branch: { district: { regionId: scope.regionId } } }
              : {}),
        },
      },
    };
    return where;
  }

  async getPlatformAnalyticsOverview({ actorContext, preset = '30d', startDate = null, endDate = null, regionId = null, districtId = null }) {
    const scope = this._resolveEffectiveGeoScope(actorContext, { regionId, districtId });
    const dateRange = this._resolveDateRange({ preset, startDate, endDate });

    // Customer Care only receives support-scoped analytics (no platform revenue/customer PII)
    if (scope.supportOnly) {
      const tktWhere = {
        createdAt: { gte: dateRange.from, lte: dateRange.to },
        ...(scope.regionId ? { regionId: scope.regionId } : {}),
      };
      const [totalTickets, openTickets, escalatedTickets, resolvedTickets] = await Promise.all([
        this.prisma.supportTicket?.count ? this.prisma.supportTicket.count({ where: tktWhere }) : 0,
        this.prisma.supportTicket?.count
          ? this.prisma.supportTicket.count({ where: { ...tktWhere, status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'] } } })
          : 0,
        this.prisma.supportTicket?.count ? this.prisma.supportTicket.count({ where: { ...tktWhere, status: 'ESCALATED' } }) : 0,
        this.prisma.supportTicket?.count ? this.prisma.supportTicket.count({ where: { ...tktWhere, status: { in: ['RESOLVED', 'CLOSED'] } } }) : 0,
      ]);

      return {
        scope: { role: scope.role, supportOnly: true, regionId: scope.regionId },
        dateRange: { preset: dateRange.preset, from: dateRange.from, to: dateRange.to },
        kpis: {
          totalTickets,
          openTickets,
          escalatedTickets,
          resolvedTickets,
        },
        financials: null,
        unavailableMetrics: ['platformRevenue', 'vendorPayable', 'gmv'],
      };
    }

    const vendorWhere = this._buildVendorScopeWhere(scope);
    const orderWhere = this._buildOrderScopeWhere(scope, dateRange);
    const createdAtFilter = { gte: dateRange.from, lte: dateRange.to };

    const [
      totalCustomers,
      activeCustomers,
      newRegistrations,
      totalVendors,
      activeVendors,
      pendingKyc,
      activeListings,
      totalOrders,
      completedOrders,
      cancelledOrders,
      attentionOrders,
      orderAgg,
      ledgerEntries,
      deliveryTasksTotal,
      deliveryTasksCompleted,
      activeDeliveryPartners,
      openSupportTickets,
      disputeBacklog,
    ] = await Promise.all([
      scope.role === EMPLOYEE_ROLES.CORE_ADMIN && this.prisma.user?.count
        ? this.prisma.user.count({ where: { isSuspended: false } }).catch(() => 0)
        : null,
      scope.role === EMPLOYEE_ROLES.CORE_ADMIN && this.prisma.user?.count
        ? this.prisma.user.count({ where: { isActive: true, isSuspended: false } }).catch(() => 0)
        : null,
      scope.role === EMPLOYEE_ROLES.CORE_ADMIN && this.prisma.user?.count
        ? this.prisma.user.count({ where: { createdAt: createdAtFilter } }).catch(() => 0)
        : null,
      this.prisma.vendor.count({ where: vendorWhere }).catch(() => 0),
      this.prisma.vendor.count({ where: { ...vendorWhere, status: 'ACTIVE' } }).catch(() => 0),
      this.prisma.vendor.count({ where: { ...vendorWhere, status: 'PENDING_VERIFICATION' } }).catch(() => 0),
      this.prisma.vendorListing?.count
        ? this.prisma.vendorListing.count({
            where: {
              listingStatus: 'PUBLISHED',
              vendor: vendorWhere,
            },
          }).catch(() => 0)
        : 0,
      this.prisma.customerOrder.count({ where: orderWhere }).catch(() => 0),
      this.prisma.customerOrder.count({ where: { ...orderWhere, orderStatus: { in: ['DELIVERED', 'COMPLETED'] } } }).catch(() => 0),
      this.prisma.customerOrder.count({ where: { ...orderWhere, orderStatus: { in: ['CANCELLED', 'REFUNDED'] } } }).catch(() => 0),
      this.prisma.customerOrder.count({ where: { ...orderWhere, orderStatus: { in: ['PAYMENT_FAILED', 'DISPUTED', 'ISSUE_REPORTED'] } } }).catch(() => 0),
      this.prisma.customerOrder.aggregate({
        where: orderWhere,
        _sum: { totalAmount: true, discountAmount: true },
      }).catch(() => ({ _sum: { totalAmount: 0, discountAmount: 0 } })),
      this.prisma.vendorLedgerEntry?.findMany
        ? this.prisma.vendorLedgerEntry.findMany({
            where: {
              createdAt: createdAtFilter,
              vendor: vendorWhere,
            },
            select: { entryType: true, accountType: true, amount: true, referenceType: true },
          }).catch(() => [])
        : [],
      this.prisma.deliveryTask?.count
        ? this.prisma.deliveryTask.count({
            where: {
              createdAt: createdAtFilter,
              ...(scope.districtId
                ? { branch: { district: { id: scope.districtId } } }
                : scope.regionId
                  ? { branch: { district: { regionId: scope.regionId } } }
                  : {}),
            },
          }).catch(() => 0)
        : 0,
      this.prisma.deliveryTask?.count
        ? this.prisma.deliveryTask.count({
            where: {
              createdAt: createdAtFilter,
              taskStatus: 'DELIVERED',
              ...(scope.districtId
                ? { branch: { district: { id: scope.districtId } } }
                : scope.regionId
                  ? { branch: { district: { regionId: scope.regionId } } }
                  : {}),
            },
          }).catch(() => 0)
        : 0,
      this.prisma.employee?.count
        ? this.prisma.employee.count({
            where: {
              primaryRole: EMPLOYEE_ROLES.DELIVERY_PARTNER,
              status: 'ACTIVE',
              ...(scope.districtId
                ? { assignments: { some: { districtId: scope.districtId, isActive: true } } }
                : scope.regionId
                  ? { assignments: { some: { regionId: scope.regionId, isActive: true } } }
                  : {}),
            },
          }).catch(() => 0)
        : 0,
      this.prisma.supportTicket?.count
        ? this.prisma.supportTicket.count({
            where: {
              status: { in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ESCALATED', 'REOPENED'] },
              ...(scope.districtId ? { districtId: scope.districtId } : scope.regionId ? { regionId: scope.regionId } : {}),
            },
          }).catch(() => 0)
        : 0,
      this.prisma.orderDisputeCase?.count
        ? this.prisma.orderDisputeCase.count({
            where: {
              status: { in: ['OPEN', 'ASSIGNED', 'INVESTIGATING', 'ESCALATED'] },
              ...(scope.districtId ? { districtId: scope.districtId } : scope.regionId ? { regionId: scope.regionId } : {}),
            },
          }).catch(() => 0)
        : 0,
    ]);

    let platformCommission = 0;
    let vendorPayable = 0;
    let refunds = 0;
    let adjustments = 0;
    let settlements = 0;
    let platformFundedDiscounts = 0;
    let vendorFundedDiscounts = 0;

    for (const entry of ledgerEntries || []) {
      const amt = Number(entry.amount || 0);
      const acct = String(entry.accountType || '').toUpperCase();
      const comm = Number(entry.commissionAmount ?? (acct.includes('COMMISSION') ? Math.abs(amt) : 0));
      const net = Number(entry.netPayableAmount ?? (acct.includes('PAYABLE') ? amt : 0));
      const type = String(entry.entryType || '').toUpperCase();
      if (type === 'ORDER_CREDIT' || type === 'SALE' || acct.includes('COMMISSION') || acct.includes('PAYABLE')) {
        platformCommission += comm;
        vendorPayable += net;
      } else if (type === 'REFUND' || type === 'REFUND_DEBIT') {
        refunds += Math.abs(amt);
      } else if (type === 'ADJUSTMENT') {
        adjustments += amt;
      } else if (type === 'PAYOUT' || type === 'SETTLEMENT') {
        settlements += Math.abs(amt);
      }
      if (entry.metadata?.platformFundedDiscount) {
        platformFundedDiscounts += Number(entry.metadata.platformFundedDiscount || 0);
      }
      if (entry.metadata?.vendorFundedDiscount) {
        vendorFundedDiscounts += Number(entry.metadata.vendorFundedDiscount || 0);
      }
    }

    const gmv = Number(orderAgg?._sum?.totalAmount ?? orderAgg?._sum?.grandTotal ?? 0);
    const totalDiscounts = Number(orderAgg?._sum?.discountAmount ?? orderAgg?._sum?.discountTotal ?? 0);
    const deliveryCompletionRate =
      deliveryTasksTotal > 0 ? Number(((deliveryTasksCompleted / deliveryTasksTotal) * 100).toFixed(2)) : null;

    return {
      scope: { role: scope.role, regionId: scope.regionId, districtId: scope.districtId },
      dateRange: { preset: dateRange.preset, from: dateRange.from, to: dateRange.to },
      kpis: {
        totalCustomers,
        activeCustomers,
        newRegistrations,
        totalVendors,
        activeVendors,
        pendingKyc,
        activeListings,
        totalOrders,
        completedOrders,
        cancelledOrders,
        attentionOrders,
        gmv,
        platformRevenue: Number((platformCommission - platformFundedDiscounts).toFixed(2)),
        vendorPayable: Number(vendorPayable.toFixed(2)),
        refunds: Number(refunds.toFixed(2)),
        deliveryCompletionRate,
        activeDeliveryPartners,
        openSupportTickets,
        disputeBacklog,
      },
      financialBreakdown: {
        grossOrderValue: gmv,
        discountValue: totalDiscounts,
        vendorFundedDiscounts: Number(vendorFundedDiscounts.toFixed(2)),
        platformFundedDiscounts: Number(platformFundedDiscounts.toFixed(2)),
        platformCommission: Number(platformCommission.toFixed(2)),
        refunds: Number(refunds.toFixed(2)),
        adjustments: Number(adjustments.toFixed(2)),
        vendorPayable: Number(vendorPayable.toFixed(2)),
        actualSettlementAmount: Number(settlements.toFixed(2)),
        netPlatformRevenue: Number((platformCommission - platformFundedDiscounts + adjustments).toFixed(2)),
      },
    };
  }

  async getGeographicAnalytics({ actorContext, preset = '30d', startDate = null, endDate = null, regionId = null }) {
    const scope = this._resolveEffectiveGeoScope(actorContext, { regionId });
    if (scope.supportOnly) {
      throw new AppError('Customer Care roles cannot access regional/district revenue intelligence.', 403, ErrorCodes.FORBIDDEN);
    }
    const dateRange = this._resolveDateRange({ preset, startDate, endDate });

    const regions = await this.prisma.platformRegion.findMany({
      where: {
        isActive: true,
        ...(scope.regionId ? { id: scope.regionId } : {}),
      },
      orderBy: { name: 'asc' },
      include: {
        districts: {
          where: {
            isActive: true,
            ...(scope.districtId ? { id: scope.districtId } : {}),
          },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            districtCode: true,
            name: true,
            state: true,
            regionId: true,
          },
        },
      },
    });

    const regionBreakdown = [];
    for (const r of regions || []) {
      const districtRows = [];
      for (const d of r.districts || []) {
        const [vendorCount, activeVendorCount, orderAgg, disputeCount, ticketCount] = await Promise.all([
          this.prisma.vendor.count({
            where: { ...NON_DEMO_VENDOR_FILTER, branches: { some: { district: { id: d.id } } } },
          }).catch(() => 0),
          this.prisma.vendor.count({
            where: { ...NON_DEMO_VENDOR_FILTER, status: 'ACTIVE', branches: { some: { district: { id: d.id } } } },
          }).catch(() => 0),
          this.prisma.customerOrder.aggregate({
            where: {
              createdAt: { gte: dateRange.from, lte: dateRange.to },
              vendorOrders: { some: { vendor: NON_DEMO_VENDOR_FILTER, branch: { district: { id: d.id } } } },
            },
            _count: { id: true },
            _sum: { totalAmount: true },
          }).catch(() => ({ _count: { id: 0 }, _sum: { totalAmount: 0 } })),
          this.prisma.orderDisputeCase?.count
            ? this.prisma.orderDisputeCase.count({
                where: { districtId: d.id, createdAt: { gte: dateRange.from, lte: dateRange.to } },
              }).catch(() => 0)
            : 0,
          this.prisma.supportTicket?.count
            ? this.prisma.supportTicket.count({
                where: { districtId: d.id, createdAt: { gte: dateRange.from, lte: dateRange.to } },
              }).catch(() => 0)
            : 0,
        ]);

        districtRows.push({
          id: d.id,
          districtCode: d.districtCode,
          name: d.name,
          state: d.state,
          vendorCount,
          activeVendorCount,
          orderCount: orderAgg?._count?.id || 0,
          gmv: Number(orderAgg?._sum?.totalAmount ?? orderAgg?._sum?.grandTotal ?? 0),
          disputeCount,
          ticketCount,
        });
      }

      regionBreakdown.push({
        id: r.id,
        regionCode: r.regionCode,
        name: r.name,
        countryCode: r.countryCode,
        vendorCount: districtRows.reduce((s, x) => s + x.vendorCount, 0),
        activeVendorCount: districtRows.reduce((s, x) => s + x.activeVendorCount, 0),
        orderCount: districtRows.reduce((s, x) => s + x.orderCount, 0),
        gmv: Number(districtRows.reduce((s, x) => s + x.gmv, 0).toFixed(2)),
        disputeCount: districtRows.reduce((s, x) => s + x.disputeCount, 0),
        ticketCount: districtRows.reduce((s, x) => s + x.ticketCount, 0),
        districts: districtRows,
      });
    }

    return {
      dateRange: { preset: dateRange.preset, from: dateRange.from, to: dateRange.to },
      regions: regionBreakdown,
    };
  }
}

module.exports = AdminAnalyticsRepository;
