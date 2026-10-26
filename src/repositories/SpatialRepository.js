// =========================================================================
// ONE KEEP — Spatial Repository Adapter (PostGIS Geospatial Queries)
// Encapsulates all PostGIS spatial calculations, ST_DWithin, and ST_Distance
// =========================================================================

const { Prisma } = require('@prisma/client');

class SpatialRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Discover vendor branches near a customer's coordinates within a maximum radius.
   * Uses PostGIS geography ST_DWithin and ST_Distance on WGS 84 ellipsoidal geometry.
   * 
   * @param {Object} params
   * @param {number} params.latitude - Customer latitude (-90 to 90)
   * @param {number} params.longitude - Customer longitude (-180 to 180)
   * @param {number} [params.radiusKm=10] - Search radius in kilometers
   * @param {number} [params.limit=50] - Result limit
   * @param {number} [params.offset=0] - Pagination offset
   * @param {boolean} [params.activeOnly=true] - Only return active, non-temporarily closed branches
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
    const radiusMeters = radiusKm * 1000.0;

    const conditions = [
      Prisma.sql`ST_DWithin(
        b.location_geog,
        ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
        ${radiusMeters}
      )`,
    ];

    if (activeOnly) {
      conditions.push(Prisma.sql`b.is_active = true AND v.status = 'ACTIVE' AND b.is_temporarily_closed = false`);
    }

    const whereClause = Prisma.join(conditions, ' AND ');

    // PostGIS ST_MakePoint requires (longitude, latitude) coordinate order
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
        b.address_line1 AS "addressLine1",
        b.city,
        b.postal_code AS "postalCode",
        b.latitude::float AS "latitude",
        b.longitude::float AS "longitude",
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
      LIMIT ${limit}
      OFFSET ${offset};
    `;
  }

  /**
   * Verify if a customer location is within a specific branch's direct delivery radius.
   * 
   * @param {Object} params
   * @param {string} params.branchId - Vendor branch UUID
   * @param {number} params.latitude - Customer latitude
   * @param {number} params.longitude - Customer longitude
   * @returns {Promise<{isWithinDelivery: boolean, distanceMeters: number, maxRadiusMeters: number}|null>}
   */
  async verifyDeliveryCoverage({ branchId, latitude, longitude }) {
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
}

module.exports = SpatialRepository;
