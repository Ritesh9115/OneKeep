// =========================================================================
// ONE KEEP — Vendor Listing Service
// =========================================================================

class ListingService {
  /**
   * @param {import('../../repositories/ListingRepository')} listingRepo
   */
  constructor(listingRepo) {
    this.listingRepo = listingRepo;
  }

  async createListing(data) {
    return this.listingRepo.createListing(data);
  }

  async getListings(options = {}) {
    return this.listingRepo.getListings(options);
  }

  async getListingById(id) {
    return this.listingRepo.getListingById(id);
  }

  async updateListing(id, data) {
    return this.listingRepo.updateListing(id, data);
  }

  async createVariant(listingId, data) {
    return this.listingRepo.createListingVariant(listingId, data);
  }

  async updatePricing(variantId, data) {
    return this.listingRepo.updateVariantPricing(variantId, data);
  }

  async setAttributeValues(listingId, values) {
    return this.listingRepo.setListingAttributeValues(listingId, values);
  }

  async validateEligibility(listingId) {
    return this.listingRepo.validatePublicationEligibility(listingId);
  }

  async publishListing(listingId, actorUserId = null) {
    return this.listingRepo.publishListing(listingId, actorUserId);
  }

  async saveDraft(data) {
    return this.listingRepo.saveDraftListing(data);
  }

  async associateBranches(listingId, branchIds, options) {
    return this.listingRepo.associateListingBranches(listingId, branchIds, options);
  }

  async setBranchPricing(variantId, branchId, pricing) {
    return this.listingRepo.setBranchPricing(variantId, branchId, pricing);
  }

  async updateWithVersioning(listingId, updates, actorUserId) {
    return this.listingRepo.updateListingWithVersioning(listingId, updates, actorUserId);
  }

  async pauseListing(listingId, actorUserId, reason) {
    return this.listingRepo.pauseListing(listingId, actorUserId, reason);
  }

  async resumeListing(listingId, actorUserId) {
    return this.listingRepo.resumeListing(listingId, actorUserId);
  }

  async archiveListing(listingId, actorUserId) {
    return this.listingRepo.archiveListing(listingId, actorUserId);
  }

  async reactivateListing(listingId, actorUserId) {
    return this.listingRepo.reactivateListing(listingId, actorUserId);
  }
}

module.exports = ListingService;

