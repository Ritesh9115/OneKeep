// =========================================================================
// ONE KEEP — Vendor Listing Controller
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

class ListingController {
  /**
   * @param {import('./listing.service')} listingService
   */
  constructor(listingService) {
    this.listingService = listingService;
  }

  _resolveActorVendorId(req) {
    if (req.auth?.isCoreAdmin) return null;
    if (req.vendorScopeId) return req.vendorScopeId;
    const scopes = Array.isArray(req.auth?.vendorScopes) ? req.auth.vendorScopes : [];
    if (scopes.length === 1) return scopes[0].vendorId;
    return req.user?.vendorId || null;
  }

  _isAuthorizedForVendor(req, targetVendorId) {
    if (!req.auth?.userId) return false;
    if (req.auth.isCoreAdmin) return true;
    const scopes = Array.isArray(req.auth.vendorScopes) ? req.auth.vendorScopes : [];
    return Boolean(targetVendorId && scopes.some((vs) => vs.vendorId === targetVendorId));
  }

  async create(req, res, next) {
    try {
      const actorVendorId = this._resolveActorVendorId(req);
      const targetVendorId = req.body.vendorId || actorVendorId;
      if (!req.auth?.isCoreAdmin && (!actorVendorId || targetVendorId !== actorVendorId)) {
        throw new AppError('Unauthorized: cannot create listing for another vendor', 403, ErrorCodes.FORBIDDEN);
      }

      const listing = await this.listingService.createListing({
        ...req.body,
        vendorId: targetVendorId,
      });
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

      const requestedStatus = status ? String(status).toUpperCase() : 'PUBLISHED';
      const effectiveStatus =
        requestedStatus !== 'PUBLISHED' && !this._isAuthorizedForVendor(req, vendorId)
          ? 'PUBLISHED'
          : requestedStatus;

      const result = await this.listingService.getListings({
        vendorId,
        categoryId,
        status: effectiveStatus,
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
      if (
        listing &&
        listing.listingStatus &&
        listing.listingStatus !== 'PUBLISHED' &&
        !this._isAuthorizedForVendor(req, listing.vendorId)
      ) {
        throw new AppError(`Listing not found: ${listingId}`, 404, ErrorCodes.NOT_FOUND);
      }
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
      const actorVendorId = this._resolveActorVendorId(req);
      const { vendorId: _ignoreVendor, id: _ignoreId, ...safeData } = req.body || {};
      const listing = await this.listingService.updateListing(listingId, safeData, actorVendorId);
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
      const actorVendorId = this._resolveActorVendorId(req);
      const variant = await this.listingService.createVariant(listingId, req.body, actorVendorId);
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
      const actorVendorId = this._resolveActorVendorId(req);
      const variant = await this.listingService.updatePricing(variantId, req.body, actorVendorId);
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
      const actorVendorId = this._resolveActorVendorId(req);
      const attributes = await this.listingService.setAttributeValues(
        listingId,
        req.body.values || [],
        actorVendorId
      );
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
      const actorVendorId = this._resolveActorVendorId(req);
      const eligibility = await this.listingService.validateEligibility(listingId, actorVendorId);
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
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const actorVendorId = this._resolveActorVendorId(req);
      const published = await this.listingService.publishListing(listingId, actorUserId, actorVendorId);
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
      const actorVendorId = this._resolveActorVendorId(req);
      const vendorId = actorVendorId || req.body.vendorId;
      if (!req.auth?.isCoreAdmin && req.body.vendorId && req.body.vendorId !== actorVendorId) {
        throw new AppError('Unauthorized: cannot save draft for another vendor', 403, ErrorCodes.FORBIDDEN);
      }
      const draft = await this.listingService.saveDraft(
        {
          ...req.body,
          vendorId,
        },
        actorVendorId
      );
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
      const actorVendorId = this._resolveActorVendorId(req);
      const result = await this.listingService.associateBranches(
        listingId,
        branchIds,
        { initialOnHandQty, actorVendorId }
      );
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
      const actorVendorId = this._resolveActorVendorId(req);
      const result = await this.listingService.setBranchPricing(
        variantId,
        branchId,
        { sellingPrice, mrp },
        actorVendorId
      );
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
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const actorVendorId = this._resolveActorVendorId(req);
      const { vendorId: _ignoreVendor, id: _ignoreId, ...safeBody } = req.body || {};
      const result = await this.listingService.updateWithVersioning(
        listingId,
        safeBody,
        actorUserId,
        actorVendorId
      );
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
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const actorVendorId = this._resolveActorVendorId(req);
      const { reason } = req.body || {};
      const result = await this.listingService.pauseListing(listingId, actorUserId, reason, actorVendorId);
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
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const actorVendorId = this._resolveActorVendorId(req);
      const result = await this.listingService.resumeListing(listingId, actorUserId, actorVendorId);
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
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const actorVendorId = this._resolveActorVendorId(req);
      const result = await this.listingService.archiveListing(listingId, actorUserId, actorVendorId);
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
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const actorVendorId = this._resolveActorVendorId(req);
      const result = await this.listingService.reactivateListing(listingId, actorUserId, actorVendorId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async remove(req, res, next) {
    try {
      const { listingId } = req.params;
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const actorVendorId = this._resolveActorVendorId(req);
      const result = await this.listingService.deleteListing(listingId, actorUserId, actorVendorId);
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async registerVariantIdentifier(req, res, next) {
    try {
      const { variantId } = req.params;
      const actorVendorId = this._resolveActorVendorId(req);
      const actorUserId = req.user?.id || req.auth?.userId || null;
      const created = await this.listingService.registerVariantIdentifier(
        variantId,
        req.body || {},
        actorVendorId,
        actorUserId
      );
      return res.status(created?.isDuplicate ? 200 : 201).json({
        status: 'success',
        data: created,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = ListingController;

