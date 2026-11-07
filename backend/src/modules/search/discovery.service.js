// =========================================================================
// ONE KEEP — Geospatial Discovery Service
// Encapsulates PostGIS branch serviceability and nearby listing discovery
// =========================================================================

const SpatialRepository = require('../../repositories/SpatialRepository');

class DiscoveryService {
  /**
   * @param {import('../../repositories/SpatialRepository')} spatialRepo
   * @param {import('../../repositories/ListingRepository')} listingRepo
   */
  constructor(spatialRepo, listingRepo) {
    this.spatialRepo = spatialRepo;
    this.listingRepo = listingRepo;
  }

  async findNearbyBranches(params) {
    const branches = await this.spatialRepo.findNearbyBranches(params);
    return branches.map((b) => SpatialRepository.toPublicBranchDto(b));
  }

  async verifyDeliveryCoverage(params) {
    return this.spatialRepo.verifyDeliveryCoverage(params);
  }

  async findNearbyListings({
    latitude,
    longitude,
    radiusKm = 10,
    categoryId = null,
    search = null,
    limit = 50,
    offset = 0,
  }) {
    // 1. Discover all serviceable branches in radius
    const branches = await this.spatialRepo.findNearbyBranches({
      latitude,
      longitude,
      radiusKm,
      limit: 100,
      activeOnly: true,
    });

    if (!branches || branches.length === 0) {
      return {
        listings: [],
        total: 0,
        serviceableBranchesCount: 0,
      };
    }

    const vendorDistanceMap = new Map();
    for (const b of branches) {
      if (!vendorDistanceMap.has(b.vendorId) || b.distanceMeters < vendorDistanceMap.get(b.vendorId)) {
        vendorDistanceMap.set(b.vendorId, b.distanceMeters);
      }
    }

    const vendorIds = Array.from(vendorDistanceMap.keys());

    // 2. Query published listings for nearby active vendors
    const where = {
      listingStatus: 'PUBLISHED',
      vendorId: { in: vendorIds },
    };
    if (categoryId) where.categoryId = categoryId;
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [listings, total] = await Promise.all([
      this.listingRepo.prisma.vendorListing.findMany({
        where,
        take: parseInt(limit, 10),
        skip: parseInt(offset, 10),
        include: {
          vendor: { select: { id: true, tradeName: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          variants: { where: { isActive: true } },
          media: {
            include: { mediaAsset: true },
            orderBy: { displayOrder: 'asc' },
          },
        },
      }),
      this.listingRepo.prisma.vendorListing.count({ where }),
    ]);

    // Attach closest branch distance
    const enrichedListings = listings.map((l) => ({
      ...l,
      nearestBranchDistanceMeters: vendorDistanceMap.get(l.vendorId) || null,
    })).sort((a, b) => (a.nearestBranchDistanceMeters || 999999) - (b.nearestBranchDistanceMeters || 999999));

    return {
      listings: enrichedListings,
      total,
      serviceableBranchesCount: branches.length,
    };
  }
}

module.exports = DiscoveryService;

