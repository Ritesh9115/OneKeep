// =========================================================================
// WYNKIE — Delivery Fee Rule Repository (MOD-08)
// Encapsulates distance band delivery fee rules, surge pricing, and quote lookups
// =========================================================================

const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../infrastructure/prisma/client');

class DeliveryFeeRuleRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} [prisma]
   */
  constructor(prisma) {
    this._prisma = prisma;
  }

  get prisma() {
    return this._prisma || getPrismaClient();
  }

  /**
   * Create a new delivery fee rule.
   */
  async createRule({
    vendorId = null,
    branchId = null,
    deliveryType = 'STANDARD',
    minDistanceKm = 0.0,
    maxDistanceKm,
    baseFeeAmount,
    perKmFeeAmount = 0.0,
    freeDeliveryThresholdAmount = null,
    surgeMultiplier = 1.0,
    effectiveFrom = null,
    effectiveUntil = null,
    createdByUserId = null,
    isActive = true,
    tx = null,
  }) {
    const client = tx || this.prisma;

    return client.deliveryFeeRule.create({
      data: {
        vendorId,
        branchId,
        deliveryType,
        minDistanceKm: new Prisma.Decimal(minDistanceKm),
        maxDistanceKm: new Prisma.Decimal(maxDistanceKm),
        baseFeeAmount: new Prisma.Decimal(baseFeeAmount),
        perKmFeeAmount: new Prisma.Decimal(perKmFeeAmount),
        freeDeliveryThresholdAmount:
          freeDeliveryThresholdAmount != null ? new Prisma.Decimal(freeDeliveryThresholdAmount) : null,
        surgeMultiplier: new Prisma.Decimal(surgeMultiplier),
        effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : null,
        effectiveUntil: effectiveUntil ? new Date(effectiveUntil) : null,
        createdByUserId,
        isActive,
      },
    });
  }

  /**
   * List delivery fee rules with optional filters.
   */
  async listRules({
    vendorId = null,
    branchId = null,
    deliveryType = null,
    activeOnly = true,
    tx = null,
  } = {}) {
    const client = tx || this.prisma;
    const where = {};

    if (activeOnly) {
      where.isActive = true;
    }
    if (vendorId !== undefined && vendorId !== null) {
      where.vendorId = vendorId;
    }
    if (branchId !== undefined && branchId !== null) {
      where.branchId = branchId;
    }
    if (deliveryType) {
      where.deliveryType = deliveryType;
    }

    return client.deliveryFeeRule.findMany({
      where,
      orderBy: [
        { minDistanceKm: 'asc' },
        { createdAt: 'desc' },
      ],
    });
  }

  /**
   * Find matching delivery fee rule following hierarchical priority:
   * 1. Branch-specific rule
   * 2. Vendor-specific rule
   * 3. Platform default rule (vendorId: null, branchId: null)
   */
  async findMatchingRule({
    vendorId = null,
    branchId = null,
    deliveryType = 'STANDARD',
    distanceKm,
    tx = null,
  }) {
    const client = tx || this.prisma;
    const now = new Date();
    const distDecimal = new Prisma.Decimal(distanceKm);

    // Fetch all active rules for this delivery type matching distance band
    const candidateRules = await client.deliveryFeeRule.findMany({
      where: {
        isActive: true,
        deliveryType,
        minDistanceKm: { lte: distDecimal },
        maxDistanceKm: { gte: distDecimal },
        OR: [
          { effectiveFrom: null, effectiveUntil: null },
          { effectiveFrom: { lte: now }, effectiveUntil: null },
          { effectiveFrom: null, effectiveUntil: { gte: now } },
          { effectiveFrom: { lte: now }, effectiveUntil: { gte: now } },
        ],
      },
    });

    if (!candidateRules || candidateRules.length === 0) {
      return null;
    }

    // 1. Check branch-specific match
    if (branchId) {
      const branchMatch = candidateRules.find((r) => r.branchId === branchId);
      if (branchMatch) return branchMatch;
    }

    // 2. Check vendor-specific match
    if (vendorId) {
      const vendorMatch = candidateRules.find((r) => r.vendorId === vendorId && !r.branchId);
      if (vendorMatch) return vendorMatch;
    }

    // 3. Fallback to platform-wide default
    const platformMatch = candidateRules.find((r) => !r.vendorId && !r.branchId);
    if (platformMatch) return platformMatch;

    return candidateRules[0];
  }

  /**
   * Calculate computed fee details from a matched rule.
   */
  static computeFee({ rule, distanceKm, orderAmount = 0 }) {
    if (!rule) {
      // Default baseline fallback if no rule configured: 30 base + 10/km
      const base = 30.0;
      const perKm = 10.0;
      const total = base + (distanceKm > 3 ? (distanceKm - 3) * perKm : 0);
      return {
        baseFee: base,
        distanceFee: Number((total - base).toFixed(2)),
        surgeMultiplier: 1.0,
        subtotal: Number(total.toFixed(2)),
        totalFee: Number(total.toFixed(2)),
        isFreeDelivery: false,
        ruleApplied: 'DEFAULT_FALLBACK',
      };
    }

    const baseFee = Number(rule.baseFeeAmount);
    const perKm = Number(rule.perKmFeeAmount || 0);
    const surge = Number(rule.surgeMultiplier || 1.0);

    // Distance beyond minDistance charged at perKm rate
    const billableDistanceKm = Math.max(0, distanceKm - Number(rule.minDistanceKm));
    const distanceFee = Number((billableDistanceKm * perKm).toFixed(2));
    const subtotal = Number((baseFee + distanceFee).toFixed(2));

    // Check free delivery threshold
    if (rule.freeDeliveryThresholdAmount != null) {
      const threshold = Number(rule.freeDeliveryThresholdAmount);
      if (Number(orderAmount) >= threshold) {
        return {
          baseFee,
          distanceFee,
          surgeMultiplier: surge,
          subtotal,
          totalFee: 0.0,
          isFreeDelivery: true,
          freeDeliveryThreshold: threshold,
          ruleApplied: rule.id,
        };
      }
    }

    // Apply surge multiplier and round to integer paise
    const totalWithSurge = Number((subtotal * surge).toFixed(2));

    return {
      baseFee,
      distanceFee,
      surgeMultiplier: surge,
      subtotal,
      totalFee: totalWithSurge,
      isFreeDelivery: false,
      freeDeliveryThreshold: rule.freeDeliveryThresholdAmount ? Number(rule.freeDeliveryThresholdAmount) : null,
      ruleApplied: rule.id,
    };
  }
}

module.exports = DeliveryFeeRuleRepository;

