// =========================================================================
// ONE KEEP — Geospatial Discovery Controller
// =========================================================================

class DiscoveryController {
  /**
   * @param {import('./discovery.service')} discoveryService
   */
  constructor(discoveryService) {
    this.discoveryService = discoveryService;
  }

  async getNearbyBranches(req, res, next) {
    try {
      const { latitude, longitude, radiusKm, limit, offset } = req.query;
      const branches = await this.discoveryService.findNearbyBranches({
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        radiusKm: radiusKm ? parseFloat(radiusKm) : 10,
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({
        status: 'success',
        data: branches,
      });
    } catch (err) {
      next(err);
    }
  }

  async getNearbyListings(req, res, next) {
    try {
      const { latitude, longitude, radiusKm, categoryId, search, limit, offset } = req.query;
      const result = await this.discoveryService.findNearbyListings({
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        radiusKm: radiusKm ? parseFloat(radiusKm) : 10,
        categoryId,
        search,
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.status(200).json({
        status: 'success',
        data: result.listings,
        meta: {
          total: result.total,
          serviceableBranchesCount: result.serviceableBranchesCount,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  async checkCoverage(req, res, next) {
    try {
      const { branchId, latitude, longitude } = req.query;
      const coverage = await this.discoveryService.verifyDeliveryCoverage({
        branchId,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
      });

      return res.status(200).json({
        status: 'success',
        data: coverage,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = DiscoveryController;

