// =========================================================================
// ONE KEEP — Media Asset Service
// =========================================================================

class MediaService {
  /**
   * @param {import('../../repositories/MediaRepository')} mediaRepo
   */
  constructor(mediaRepo) {
    this.mediaRepo = mediaRepo;
  }

  async createUploadIntent(data) {
    return this.mediaRepo.createUploadIntent(data);
  }

  async confirmUpload(assetId, data) {
    return this.mediaRepo.confirmUpload(assetId, data);
  }

  async directUpload(data) {
    return this.mediaRepo.directUpload(data);
  }

  async getMediaAsset(id, options = {}) {
    return this.mediaRepo.getMediaAssetById(id, options);
  }

  async cleanupExpiredIntents(options = {}) {
    return this.mediaRepo.cleanupExpiredUploadIntents(options);
  }

  async deleteMediaAsset(assetId, options = {}) {
    return this.mediaRepo.deleteMediaAsset(assetId, options);
  }

  async linkCatalogProductMedia(productId, mediaAssetId, options) {
    return this.mediaRepo.linkCatalogProductMedia(productId, mediaAssetId, options);
  }

  async linkListingMedia(listingId, mediaAssetId, options) {
    return this.mediaRepo.linkListingMedia(listingId, mediaAssetId, options);
  }
}

module.exports = MediaService;

