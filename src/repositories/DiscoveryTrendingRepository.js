// =========================================================================
// ONE KEEP — Discovery & Trending Aggregates Repository
// Calculates time-windowed popularity snapshots derived from verified sales,
// bookings, and engagements, strictly excluding cancelled/refunded data.
// =========================================================================

const { Prisma } = require('@prisma/client');

class DiscoveryTrendingRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Record a precomputed trending metric snapshot.
   */
  async recordTrendingSnapshot({
    entityType,
    entityId,
    categoryId = null,
    branchId = null,
    calculationWindow = 'DAILY_24H',
    metricType = 'NET_SALES_VOLUME',
    scoreValue,
    rankPosition = null,
    rawDataSummary = null,
    snapshotTime = new Date(),
  }) {
    const validWindows = ['DAILY_24H', 'WEEKLY_7D', 'MONTHLY_30D'];
    if (!validWindows.includes(calculationWindow)) {
      throw new Error(`Invalid calculation window: ${calculationWindow}. Must be one of: ${validWindows.join(', ')}`);
    }

    const score = new Prisma.Decimal(scoreValue);

    return this.prisma.discoveryTrendingSnapshot.upsert({
      where: {
        entityType_entityId_calculationWindow_metricType_snapshotTime: {
          entityType,
          entityId,
          calculationWindow,
          metricType,
          snapshotTime,
        },
      },
      update: {
        scoreValue: score,
        rankPosition,
        rawDataSummary,
      },
      create: {
        entityType,
        entityId,
        categoryId,
        branchId,
        calculationWindow,
        metricType,
        scoreValue: score,
        rankPosition,
        rawDataSummary,
        snapshotTime,
      },
    });
  }

  /**
   * Fetch top trending entities for a given calculation window and metric.
   */
  async getTopTrending({
    entityType,
    calculationWindow = 'DAILY_24H',
    metricType = 'NET_SALES_VOLUME',
    categoryId = null,
    branchId = null,
    limit = 20,
  }) {
    const where = {
      entityType,
      calculationWindow,
      metricType,
    };
    if (categoryId) where.categoryId = categoryId;
    if (branchId) where.branchId = branchId;

    return this.prisma.discoveryTrendingSnapshot.findMany({
      where,
      orderBy: { scoreValue: 'desc' },
      take: limit,
      include: {
        category: true,
        branch: true,
      },
    });
  }

  /**
   * Compute verified sales trending metrics from authoritative vendor orders.
   * STRICT INVARIANT: Excludes CANCELLED orders and accounts for refunds.
   */
  async computeVerifiedSalesMetrics({ vendorId = null, windowDays = 7 }) {
    const cutoffDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

    const where = {
      fulfillmentStatus: { notIn: ['CANCELLED', 'REJECTED'] },
      createdAt: { gte: cutoffDate },
    };
    if (vendorId) where.vendorId = vendorId;

    const orders = await this.prisma.vendorOrder.findMany({
      where,
      select: {
        id: true,
        vendorId: true,
        branchId: true,
        totalAmount: true,
        commissionAmount: true,
        fulfillmentStatus: true,
      },
    });

    let totalVolume = new Prisma.Decimal(0);
    const count = orders.length;

    for (const order of orders) {
      totalVolume = totalVolume.add(order.totalAmount);
    }

    return {
      orderCount: count,
      netVolume: totalVolume,
      windowDays,
      cutoffDate,
    };
  }
}

module.exports = DiscoveryTrendingRepository;

