// =========================================================================
// ONE KEEP — Media Asset Controller
// =========================================================================

class MediaController {
  /**
   * @param {import('./media.service')} mediaService
   */
  constructor(mediaService) {
    this.mediaService = mediaService;
  }

  async createUploadIntent(req, res, next) {
    try {
      const vendorId = req.vendorId || req.body.vendorId || null;
      const result = await this.mediaService.createUploadIntent({
        ...req.body,
        vendorId,
        uploadedByUserId: req.auth ? req.auth.userId : (req.user?.id || null),
      });
      return res.status(result.isDeduplicated ? 200 : 201).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async confirmUpload(req, res, next) {
    try {
      const { assetId } = req.params;
      const isCoreAdmin =
        Boolean(req.auth?.isCoreAdmin) ||
        (req.user?.roles || []).some((r) => r === 'CORE_ADMIN' || r?.roleCode === 'CORE_ADMIN');
      const asset = await this.mediaService.confirmUpload(assetId, {
        ...req.body,
        requestingVendorId: req.vendorId || null,
        isCoreAdmin,
      });
      return res.status(200).json({
        status: 'success',
        data: asset,
      });
    } catch (err) {
      next(err);
    }
  }

  async directUpload(req, res, next) {
    try {
      const vendorId = req.vendorId || req.body?.vendorId || null;
      const asset = await this.mediaService.directUpload({
        ...(req.body || {}),
        vendorId,
        uploadedByUserId: req.auth ? req.auth.userId : (req.user?.id || null),
      });
      return res.status(201).json({
        status: 'success',
        data: asset,
      });
    } catch (err) {
      next(err);
    }
  }

  async getAsset(req, res, next) {
    try {
      const { assetId } = req.params;
      const isCoreAdmin = Boolean(
        req.auth?.isCoreAdmin || (req.user?.roles || []).some((r) => r.roleCode === 'CORE_ADMIN')
      );
      const authorizedVendorIds = (req.auth?.vendorScopes || []).map((vs) => vs.vendorId).filter(Boolean);
      const headerVendorId = req.headers?.['x-vendor-id'] || null;
      const asset = await this.mediaService.getMediaAsset(assetId, {
        requestingVendorId: req.vendorId || headerVendorId || null,
        authorizedVendorIds,
        isAuthenticated: Boolean(req.auth?.userId || req.user?.id),
        enforceAuth: true,
        userId: req.auth?.userId || req.user?.id || null,
        aal: req.auth?.aal || 'aal1',
        isCoreAdmin,
      });
      return res.status(200).json({
        status: 'success',
        data: asset,
      });
    } catch (err) {
      next(err);
    }
  }

  async deleteAsset(req, res, next) {
    try {
      const { assetId } = req.params;
      const roles = req.auth?.roles || (req.user?.roles || []).map((r) => (typeof r === 'string' ? r : r.roleCode));
      const isCoreAdmin = roles.includes('CORE_ADMIN');
      const requestingVendorId = req.vendorId || req.auth?.vendorId || req.user?.vendorId || null;

      const result = await this.mediaService.deleteMediaAsset(assetId, {
        requestingVendorId,
        isCoreAdmin,
      });
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async cleanupExpired(req, res, next) {
    try {
      const actorUserId = req.auth ? req.auth.userId : (req.user?.id || 'system-worker');
      const result = await this.mediaService.cleanupExpiredIntents({
        ttlHours: req.body?.ttlHours || 24,
        actorUserId,
      });
      return res.status(200).json({
        status: 'success',
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async linkMedia(req, res, next) {
    try {
      const { catalogProductId, listingId, mediaAssetId, isPrimary, displayOrder } = req.body;
      let linkResult;
      if (catalogProductId) {
        linkResult = await this.mediaService.linkCatalogProductMedia(catalogProductId, mediaAssetId, {
          isPrimary,
          displayOrder,
        });
      } else if (listingId) {
        linkResult = await this.mediaService.linkListingMedia(listingId, mediaAssetId, {
          isPrimary,
          displayOrder,
        });
      } else {
        return res.status(400).json({
          status: 'error',
          message: 'Either catalogProductId or listingId must be provided',
        });
      }
      return res.status(200).json({
        status: 'success',
        data: linkResult,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = MediaController;

