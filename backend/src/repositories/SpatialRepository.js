// =========================================================================
// ONE KEEP — Spatial Repository Adapter (PostGIS Geospatial Queries)
// Encapsulates all PostGIS spatial calculations, ST_DWithin, and ST_Distance
// =========================================================================

const { Prisma } = require('@prisma/client');
const { getPrismaClient } = require('../infrastructure/prisma/client');

class SpatialRepository {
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
   * Discover vendor branches near a customer's coordinates within a maximum radius.
   * Validates spatial coordinate inputs and filters out active temporary closures.
   * Uses PostGIS geography ST_DWithin and ST_Distance on WGS 84 ellipsoidal geometry.
   * 
   * @param {Object} params
   * @param {number} params.latitude - Customer latitude (-90 to 90)
   * @param {number} params.longitude - Customer longitude (-180 to 180)
   * @param {number} [params.radiusKm=10] - Search radius in kilometers (0.1 to 100)
   * @param {number} [params.limit=50] - Result limit (1 to 100)
   * @param {number} [params.offset=0] - Pagination offset (>= 0)
   * @param {boolean} [params.activeOnly=true] - Only return active, open, and non-temporarily closed branches
   * @returns {Promise<Array>} Nearby branches ordered by distance ascending
   */
  async findNearbyBranches({
    latitude,
    longitude,
    radiusKm = 10.0,
    limit = 50,
    offset = 0,
    activeOnly = true,
  }) {
    // 1. Strict geospatial and pagination input validation
    if (typeof latitude !== 'number' || Number.isNaN(latitude) || latitude < -90 || latitude > 90) {
      throw new Error('Invalid latitude: must be a number between -90 and 90');
    }
    if (typeof longitude !== 'number' || Number.isNaN(longitude) || longitude < -180 || longitude > 180) {
      throw new Error('Invalid longitude: must be a number between -180 and 180');
    }

    const numRadius = Number(radiusKm);
    if (Number.isNaN(numRadius) || numRadius <= 0) {
      throw new Error('Invalid radiusKm: must be a positive number');
    }
    const safeRadiusKm = Math.min(Math.max(numRadius, 0.1), 100.0);

    const intLimit = parseInt(limit, 10);
    if (Number.isNaN(intLimit) || intLimit < 1) {
      throw new Error('Invalid limit: must be a positive integer');
    }
    const safeLimit = Math.min(intLimit, 100);

    const intOffset = parseInt(offset, 10);
    if (Number.isNaN(intOffset) || intOffset < 0) {
      throw new Error('Invalid offset: must be a non-negative integer');
    }
    const safeOffset = intOffset;

    const radiusMeters = safeRadiusKm * 1000.0;

    // 2. Build parameterized PostGIS search query
    const conditions = [
      Prisma.sql`ST_DWithin(
        b.location_geog,
        ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
        ${radiusMeters}
      )`,
    ];

    if (activeOnly) {
      // Exclude inactive vendors, inactive branches, static temporary closed flag,
      // and active scheduled temporary closure windows
      conditions.push(Prisma.sql`
        b.is_active = true 
        AND v.status = 'ACTIVE' 
        AND b.is_temporarily_closed = false
        AND NOT EXISTS (
          SELECT 1 FROM branch_temporary_closures btc
          WHERE btc.branch_id = b.id
            AND CURRENT_TIMESTAMP BETWEEN btc.start_time AND btc.end_time
        )
      `);
    }

    const whereClause = Prisma.join(conditions, ' AND ');

    // PostGIS ST_MakePoint requires (longitude, latitude) coordinate order
    // Address Privacy: Exact street address and high-precision GPS are exposed ONLY when is_pickup_enabled = true
    return this.prisma.$queryRaw`
      SELECT 
        b.id,
        b.vendor_id AS "vendorId",
        v.trade_name AS "vendorTradeName",
        v.slug AS "vendorSlug",
        b.branch_code AS "branchCode",
        b.name AS "branchName",
        b.slug AS "branchSlug",
        b.phone_number AS "phoneNumber",
        CASE WHEN b.is_pickup_enabled = true THEN b.address_line1 ELSE NULL END AS "addressLine1",
        b.city,
        b.postal_code AS "postalCode",
        CASE WHEN b.is_pickup_enabled = true THEN b.latitude::float ELSE ROUND(b.latitude::numeric, 2)::float END AS "latitude",
        CASE WHEN b.is_pickup_enabled = true THEN b.longitude::float ELSE ROUND(b.longitude::numeric, 2)::float END AS "longitude",
        b.delivery_radius_km::float AS "deliveryRadiusKm",
        b.is_pickup_enabled AS "isPickupEnabled",
        b.is_delivery_enabled AS "isDeliveryEnabled",
        b.is_temporarily_closed AS "isTemporarilyClosed",
        ROUND(ST_Distance(
          b.location_geog,
          ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
        )::numeric, 1) AS "distanceMeters"
      FROM vendor_branches b
      JOIN vendors v ON v.id = b.vendor_id
      WHERE ${whereClause}
      ORDER BY "distanceMeters" ASC
      LIMIT ${safeLimit}
      OFFSET ${safeOffset};
    `;
  }

  /**
   * Verify if a customer location is within a specific branch's direct delivery radius.
   * 
   * @param {Object} params
   * @param {string} params.branchId - Vendor branch UUID
   * @param {number} params.latitude - Customer latitude (-90 to 90)
   * @param {number} params.longitude - Customer longitude (-180 to 180)
   * @returns {Promise<{isWithinDelivery: boolean, distanceMeters: number, maxRadiusMeters: number}|null>}
   */
  async verifyDeliveryCoverage({ branchId, latitude, longitude }) {
    if (!branchId || typeof branchId !== 'string') {
      throw new Error('Invalid branchId: must be a non-empty string');
    }
    if (typeof latitude !== 'number' || Number.isNaN(latitude) || latitude < -90 || latitude > 90) {
      throw new Error('Invalid latitude: must be a number between -90 and 90');
    }
    if (typeof longitude !== 'number' || Number.isNaN(longitude) || longitude < -180 || longitude > 180) {
      throw new Error('Invalid longitude: must be a number between -180 and 180');
    }

    const rows = await this.prisma.$queryRaw`
      SELECT 
        b.id,
        (b.delivery_radius_km * 1000.0)::numeric AS "maxRadiusMeters",
        ST_Distance(
          b.location_geog,
          ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
        )::numeric AS "distanceMeters"
      FROM vendor_branches b
      WHERE b.id = ${branchId}::uuid
      LIMIT 1;
    `;

    if (!rows || rows.length === 0) return null;
    const { maxRadiusMeters, distanceMeters } = rows[0];
    const isWithinDelivery = Number(distanceMeters) <= Number(maxRadiusMeters);

    return {
      isWithinDelivery,
      distanceMeters: Math.round(Number(distanceMeters)),
      maxRadiusMeters: Number(maxRadiusMeters),
    };
  }

  /**
   * Calculate real-time delivery fee quote using PostGIS distance between branch and drop coordinates.
   * Matches delivery fee rules hierarchically and calculates surge pricing.
   * 
   * @param {Object} params
   * @param {string} params.branchId - Vendor branch UUID
   * @param {number} params.dropLatitude - Customer delivery latitude (-90 to 90)
   * @param {number} params.dropLongitude - Customer delivery longitude (-180 to 180)
   * @param {string} [params.deliveryType='STANDARD'] - 'STANDARD' | 'EXPRESS'
   * @param {number} [params.orderAmount=0] - Cart/suborder amount for free delivery threshold
   * @param {Object} [params.feeRuleRepo] - Optional injected DeliveryFeeRuleRepository
   * @returns {Promise<Object>} Delivery quote result
   */
  async calculateDeliveryQuote({
    branchId,
    dropLatitude,
    dropLongitude,
    deliveryType = 'STANDARD',
    orderAmount = 0,
    feeRuleRepo = null,
  }) {
    if (!branchId || typeof branchId !== 'string') {
      throw new Error('Invalid branchId: must be a non-empty string');
    }
    if (typeof dropLatitude !== 'number' || Number.isNaN(dropLatitude) || dropLatitude < -90 || dropLatitude > 90) {
      throw new Error('Invalid dropLatitude: must be a number between -90 and 90');
    }
    if (typeof dropLongitude !== 'number' || Number.isNaN(dropLongitude) || dropLongitude < -180 || dropLongitude > 180) {
      throw new Error('Invalid dropLongitude: must be a number between -180 and 180');
    }

    const normalizedDeliveryType = (deliveryType || 'STANDARD').toUpperCase();

    // Query branch and calculate PostGIS geodesic distance
    const rows = await this.prisma.$queryRaw`
      SELECT 
        b.id,
        b.vendor_id AS "vendorId",
        b.name AS "branchName",
        b.is_delivery_enabled AS "isDeliveryEnabled",
        b.delivery_radius_km::float AS "deliveryRadiusKm",
        (b.delivery_radius_km * 1000.0)::numeric AS "maxRadiusMeters",
        ST_Distance(
          b.location_geog,
          ST_SetSRID(ST_MakePoint(${dropLongitude}, ${dropLatitude}), 4326)::geography
        )::numeric AS "distanceMeters"
      FROM vendor_branches b
      WHERE b.id = ${branchId}::uuid
      LIMIT 1;
    `;

    if (!rows || rows.length === 0) {
      return { serviceable: false, reason: `Branch ${branchId} not found` };
    }

    const branch = rows[0];
    if (!branch.isDeliveryEnabled) {
      return { serviceable: false, reason: 'Delivery is not enabled for this branch' };
    }

    const distanceMeters = Math.round(Number(branch.distanceMeters));
    const distanceKm = Number((distanceMeters / 1000.0).toFixed(2));
    const maxRadiusKm = Number(branch.deliveryRadiusKm);

    if (distanceMeters > Number(branch.maxRadiusMeters)) {
      return {
        serviceable: false,
        distanceMeters,
        distanceKm,
        maxRadiusKm,
        reason: `Delivery location (${distanceKm} km) exceeds maximum delivery radius (${maxRadiusKm} km)`,
      };
    }

    // Lookup matching fee rule
    const DeliveryFeeRuleRepository = require('./DeliveryFeeRuleRepository');
    const ruleRepo = feeRuleRepo || new DeliveryFeeRuleRepository(this.prisma);

    const matchedRule = await ruleRepo.findMatchingRule({
      vendorId: branch.vendorId,
      branchId: branch.id,
      deliveryType: normalizedDeliveryType,
      distanceKm,
    });

    const feeCalculation = DeliveryFeeRuleRepository.computeFee({
      rule: matchedRule,
      distanceKm,
      orderAmount,
    });

    const transitMinutes = normalizedDeliveryType === 'EXPRESS'
      ? Math.max(15, Math.round(distanceKm * 5 + 10))
      : Math.max(30, Math.round(distanceKm * 7 + 20));

    return {
      serviceable: true,
      branchId: branch.id,
      vendorId: branch.vendorId,
      deliveryType: normalizedDeliveryType,
      distanceMeters,
      distanceKm,
      estimatedTransitMinutes: transitMinutes,
      ...feeCalculation,
    };
  }

  /**
   * Project a branch record into a privacy-preserving public customer DTO.
   * If isPickupEnabled is false, exact street address is omitted and coordinates are rounded.
   * 
   * @param {Object} branch
   * @returns {Object} Publicly safe branch DTO
   */
  static toPublicBranchDto(branch) {
    if (!branch) return null;
    const isPickup = Boolean(branch.isPickupEnabled);
    return {
      id: branch.id,
      vendorId: branch.vendorId,
      vendorTradeName: branch.vendorTradeName,
      vendorSlug: branch.vendorSlug,
      branchCode: branch.branchCode,
      branchName: branch.branchName,
      branchSlug: branch.branchSlug,
      phoneNumber: branch.phoneNumber,
      addressLine1: isPickup ? branch.addressLine1 : null,
      city: branch.city,
      postalCode: branch.postalCode,
      latitude: isPickup
        ? (branch.latitude != null ? Number(branch.latitude) : null)
        : (branch.latitude != null ? Number(Number(branch.latitude).toFixed(2)) : null),
      longitude: isPickup
        ? (branch.longitude != null ? Number(branch.longitude) : null)
        : (branch.longitude != null ? Number(Number(branch.longitude).toFixed(2)) : null),
      deliveryRadiusKm: branch.deliveryRadiusKm != null ? Number(branch.deliveryRadiusKm) : null,
      isPickupEnabled: isPickup,
      isDeliveryEnabled: Boolean(branch.isDeliveryEnabled),
      isTemporarilyClosed: Boolean(branch.isTemporarilyClosed),
      distanceMeters: branch.distanceMeters != null ? Number(branch.distanceMeters) : null,
    };
  }
}

module.exports = SpatialRepository;
