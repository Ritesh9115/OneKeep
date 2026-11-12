// =========================================================================
// ONE KEEP — Vendor Listing Controller
// =========================================================================

class ListingController {
  /**
   * @param {import('./listing.service')} listingService
   */
  constructor(listingService) {
    this.listingService = listingService;
  }

  async create(req, res, next) {
    try {
      const listing = await this.listingService.createListing(req.body);
      return res.status(201).json({
        status: 'success',
        data: listing,
      });
    } catch (err) {
      next(err);
    }
  }

  async getListings(req, res, next) {
    try {
      const {
        vendorId,
        categoryId,
        status,
        search,
        minPrice,
        maxPrice,
        minRating,
        inStockOnly,
        sortBy,
        limit,
        offset,
      } = req.query;
      const result = await this.listingService.getListings({
        vendorId,
        categoryId,
        status: status || 'PUBLISHED',
        search,
        minPrice,
        maxPrice,
        minRating,
        inStockOnly,
        sortBy,
        limit,
        offset,
      });
      return res.status(200).json({
        status: 'success',
        data: result.listings,
        meta: { total: result.total },
      });
    } catch (err) {
      next(err);
    }
  }

  async getById(req, res, next) {
    try {
      const { listingId } = req.params;
      const listing = await this.listingService.getListingById(listingId);
      return res.status(200).json({
        status: 'success',
        data: listing,
      });
    } catch (err) {
      next(err);
    }
  }

  async update(req, res, next) {
    try {
      const { listingId } = req.params;
      const listing = await this.listingService.updateListing(listingId, req.body);
      return res.status(200).json({
        status: 'success',
        data: listing,
      });
    } catch (err) {
      next(err);
    }
  }

  async createVariant(req, res, next) {
    try {
      const { listingId } = req.params;
      const variant = await this.listingService.createVariant(listingId, req.body);
      return res.status(201).json({
        status: 'success',
        data: variant,
      });
    } catch (err) {
      next(err);
    }
  }

  async updatePricing(req, res, next) {
    try {
      const { variantId } = req.params;
      const variant = await this.listingService.updatePricing(variantId, req.body);
      return res.status(200).json({
        status: 'success',
        data: variant,
      });
    } catch (err) {
      next(err);
    }
  }

  async setAttributes(req, res, next) {
    try {
      const { listingId } = req.params;
      const attributes = await this.listingService.setAttributeValues(listingId, req.body.values || []);
      return res.status(200).json({
        status: 'success',
        data: attributes,
      });
    } catch (err) {
      next(err);
    }
  }

  async checkEligibility(req, res, next) {
    try {
      const { listingId } = req.params;
      const eligibility = await this.listingService.validateEligibility(listingId);
      return res.status(200).json({
        status: 'success',
        data: eligibility,
      });
    } catch (err) {
      next(err);
    }
  }

  async publish(req, res, next) {
    try {
      const { listingId } = req.params;
      const actorUserId = req.user?.id || null;
      const published = await this.listingService.publishListing(listingId, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: published,
        meta: { message: 'Listing published successfully' },
      });
    } catch (err) {
      next(err);
    }
  }

  async saveDraft(req, res, next) {
    try {
      const vendorId = req.vendorId || req.body.vendorId;
      const draft = await this.listingService.saveDraft({
        ...req.body,
        vendorId,
      });
      return res.status(req.body.id ? 200 : 201).json({
        status: 'success',
        data: draft,
      });
    } catch (err) {
      next(err);
    }
  }

  async associateBranches(req, res, next) {
    try {
      const { listingId } = req.params;
      const { branchIds, initialOnHandQty } = req.body;
      const result = await this.listingService.associateBranches(listingId, branchIds, { initialOnHandQty });
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async setBranchPricing(req, res, next) {
    try {
      const { variantId, branchId } = req.params;
      const { sellingPrice, mrp } = req.body;
      const result = await this.listingService.setBranchPricing(variantId, branchId, { sellingPrice, mrp });
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async updateWithVersioning(req, res, next) {
    try {
      const { listingId } = req.params;
      const actorUserId = req.user?.id || null;
      const result = await this.listingService.updateWithVersioning(listingId, req.body, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async pause(req, res, next) {
    try {
      const { listingId } = req.params;
      const actorUserId = req.user?.id || null;
      const { reason } = req.body;
      const result = await this.listingService.pauseListing(listingId, actorUserId, reason);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async resume(req, res, next) {
    try {
      const { listingId } = req.params;
      const actorUserId = req.user?.id || null;
      const result = await this.listingService.resumeListing(listingId, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async archive(req, res, next) {
    try {
      const { listingId } = req.params;
      const actorUserId = req.user?.id || null;
      const result = await this.listingService.archiveListing(listingId, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async reactivate(req, res, next) {
    try {
      const { listingId } = req.params;
      const actorUserId = req.user?.id || null;
      const result = await this.listingService.reactivateListing(listingId, actorUserId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ListingController;

