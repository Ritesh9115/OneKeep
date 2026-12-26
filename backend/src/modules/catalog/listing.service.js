// =========================================================================
// ONE KEEP — Vendor Listing Service
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

// Status, approval and ownership fields are changed only by their own actions
// (publish, pause, archive), which run the shop checks. Never accept them here.
const EDITABLE_FIELDS = ['title', 'description', 'categoryId', 'isAvailableOnline', 'isAvailablePos'];

function pickEditable(data) {
  const picked = {};
  for (const field of EDITABLE_FIELDS) {
    if (data?.[field] !== undefined) picked[field] = data[field];
  }
  if (typeof picked.title === 'string') picked.title = picked.title.trim();
  if ('title' in picked && (typeof picked.title !== 'string' || !picked.title || picked.title.length > 255)) {
    throw new AppError('Product name must be between 1 and 255 characters', 400, ErrorCodes.VALIDATION_ERROR);
  }
  if (Object.keys(picked).length === 0) {
    throw new AppError('Nothing to update', 400, ErrorCodes.VALIDATION_ERROR);
  }
  return picked;
}

class ListingService {
  /**
   * @param {import('../../repositories/ListingRepository')} listingRepo
   */
  constructor(listingRepo) {
    this.listingRepo = listingRepo;
  }

  async createListing(data) {
    // New products always start as drafts; publishing runs the shop checks.
    return this.listingRepo.createListing({ ...data, listingStatus: 'DRAFT' });
  }

  async getListings(options = {}) {
    return this.listingRepo.getListings(options);
  }

  async getListingById(id) {
    return this.listingRepo.getListingById(id);
  }

  async updateListing(id, data, actorVendorId = null) {
    return this.listingRepo.updateListing(id, pickEditable(data), actorVendorId);
  }

  async createVariant(listingId, data, actorVendorId = null) {
    return this.listingRepo.createListingVariant(listingId, data, actorVendorId);
  }

  async updatePricing(variantId, data, actorVendorId = null) {
    return this.listingRepo.updateVariantPricing(variantId, data, actorVendorId);
  }

  async setAttributeValues(listingId, values, actorVendorId = null) {
    return this.listingRepo.setListingAttributeValues(listingId, values, actorVendorId);
  }

  async validateEligibility(listingId, actorVendorId = null) {
    return this.listingRepo.validatePublicationEligibility(listingId, actorVendorId);
  }

  async publishListing(listingId, actorUserId = null, actorVendorId = null) {
    return this.listingRepo.publishListing(listingId, actorUserId, actorVendorId);
  }

  async saveDraft(data, actorVendorId = null) {
    return this.listingRepo.saveDraftListing({
      ...data,
      ...(actorVendorId ? { actorVendorId } : {}),
    });
  }

  async associateBranches(listingId, branchIds, options = {}) {
    return this.listingRepo.associateListingBranches(listingId, branchIds, options);
  }

  async setBranchPricing(variantId, branchId, pricing, actorVendorId = null) {
    return this.listingRepo.setBranchPricing(variantId, branchId, pricing, actorVendorId);
  }

  async updateWithVersioning(listingId, updates, actorUserId, actorVendorId = null) {
    return this.listingRepo.updateListingWithVersioning(listingId, pickEditable(updates), actorUserId, actorVendorId);
  }

  async pauseListing(listingId, actorUserId, reason, actorVendorId = null) {
    return this.listingRepo.pauseListing(listingId, actorUserId, reason, actorVendorId);
  }

  async resumeListing(listingId, actorUserId, actorVendorId = null) {
    return this.listingRepo.resumeListing(listingId, actorUserId, actorVendorId);
  }

  async archiveListing(listingId, actorUserId, actorVendorId = null) {
    return this.listingRepo.archiveListing(listingId, actorUserId, actorVendorId);
  }

  async reactivateListing(listingId, actorUserId, actorVendorId = null) {
    return this.listingRepo.reactivateListing(listingId, actorUserId, actorVendorId);
  }

  async deleteListing(listingId, actorUserId, actorVendorId = null) {
    return this.listingRepo.deleteListing(listingId, actorUserId, actorVendorId);
  }

  async registerVariantIdentifier(variantId, data, actorVendorId = null, actorUserId = null) {
    return this.listingRepo.registerVariantIdentifier(variantId, data, actorVendorId, actorUserId);
  }
}

module.exports = ListingService;

