// =========================================================================
// ONE KEEP — Vendor Service (Part 3)
// Progressive onboarding, vendor lifecycle, staff invitations & ownership transfer
// =========================================================================

const VendorRepository = require('../../repositories/VendorRepository');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const dynamicPrisma = new Proxy({}, {
  get(target, prop) {
    const client = getPrismaClient();
    const val = client[prop];
    if (typeof val === 'function') return val.bind(client);
    return val;
  },
});

class VendorService {
  /**
   * @param {Object|VendorRepository} [vendorRepositoryOrOptions]
   */
  constructor(vendorRepositoryOrOptions = null) {
    if (vendorRepositoryOrOptions && vendorRepositoryOrOptions.vendorRepository) {
      this.vendorRepo = vendorRepositoryOrOptions.vendorRepository;
    } else if (vendorRepositoryOrOptions instanceof VendorRepository) {
      this.vendorRepo = vendorRepositoryOrOptions;
    } else {
      this.vendorRepo = new VendorRepository(dynamicPrisma);
    }
  }

  /**
   * Progressive Onboarding: Register a draft vendor profile
   */
  async onboardVendor(ownerUserId, data) {
    return this.vendorRepo.createVendorDraft({
      ...data,
      ownerUserId,
    });
  }

  /**
   * List vendor applications & verification status belonging to caller
   */
  async listMyVendorApplications(userId) {
    return this.vendorRepo.listUserVendorApplications(userId);
  }

  /**
   * List vendor applications for CORE_ADMIN KYC queue
   */
  async listAdminVendorApplications(options = {}) {
    return this.vendorRepo.listAdminVendorApplications(options);
  }

  /**
   * Explicit vendor submission for KYC verification
   */
  async submitVendorApplication(vendorId, { actorUserId, declarationsAccepted = false }) {
    return this.vendorRepo.submitVendorApplication(vendorId, { actorUserId, declarationsAccepted });
  }

  /**
   * CORE_ADMIN: Mark application as UNDER_REVIEW
   */
  async startAdminApplicationReview(vendorId, { actorUserId }) {
    return this.vendorRepo.startAdminApplicationReview(vendorId, { actorUserId });
  }

  /**
   * CORE_ADMIN: Approve & activate vendor application
   */
  async approveVendorApplication(vendorId, { actorUserId, notes = null }) {
    return this.vendorRepo.approveVendorApplication(vendorId, { actorUserId, notes });
  }

  /**
   * CORE_ADMIN: Request specific changes on vendor application
   */
  async requestVendorApplicationChanges(vendorId, { actorUserId, reason, requestedFields, requestedDocumentTypes }) {
    return this.vendorRepo.requestVendorApplicationChanges(vendorId, {
      actorUserId,
      reason,
      requestedFields,
      requestedDocumentTypes,
    });
  }

  /**
   * CORE_ADMIN: Reject vendor application
   */
  async rejectVendorApplication(vendorId, { actorUserId, reason }) {
    return this.vendorRepo.rejectVendorApplication(vendorId, { actorUserId, reason });
  }

  /**
   * Get detailed vendor application for CORE_ADMIN KYC review
   */
  async getAdminVendorApplication(vendorId) {
    const application = await this.vendorRepo.getAdminVendorApplicationById(vendorId);
    if (!application) {
      throw new AppError('Vendor application not found', 404, ErrorCodes.NOT_FOUND);
    }
    return application;
  }

  /**
   * List active public customer-facing storefronts
   */
  async listPublicVendors(options = {}) {
    return this.vendorRepo.listPublicVendors(options);
  }

  /**
   * Get public customer-facing storefront
   */
  async getPublicStorefront(vendorIdOrSlug, currentUserId = null) {
    const storefront = await this.vendorRepo.getPublicStorefront(vendorIdOrSlug, currentUserId);
    if (!storefront) {
      throw new AppError('Vendor storefront not found', 404, ErrorCodes.NOT_FOUND);
    }
    return storefront;
  }

  /**
   * Get vendor profile by ID
   */
  async getVendor(vendorId) {
    const vendor = await this.vendorRepo.getVendorById(vendorId);
    if (!vendor) {
      throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
    }
    return vendor;
  }

  /**
   * Get vendor profile by slug
   */
  async getVendorBySlug(slug) {
    const vendor = await this.vendorRepo.getVendorBySlug(slug);
    if (!vendor) {
      throw new AppError('Vendor not found', 404, ErrorCodes.NOT_FOUND);
    }
    return vendor;
  }

  /**
   * Update vendor business profile
   */
  async updateVendorProfile(vendorId, data, actorUserId, options = {}) {
    return this.vendorRepo.updateVendorProfile(vendorId, data, actorUserId, options);
  }

  /**
   * Update vendor lifecycle status with transaction gating checks
   */
  async updateVendorStatus(vendorId, { status, reason, actorUserId, actorRole }) {
    return this.vendorRepo.updateVendorStatus(vendorId, {
      status,
      reason,
      actorUserId,
      actorRole,
    });
  }

  /**
   * Bilateral Ownership Transfer Step 1: Current owner initiates request
   */
  async requestOwnershipTransfer({ vendorId, currentOwnerUserId, targetUserId }) {
    return this.vendorRepo.initiateVendorOwnershipTransfer({
      vendorId,
      currentOwnerUserId,
      targetUserId,
    });
  }

  /**
   * Bilateral Ownership Transfer Step 2: Recipient accepts transfer with token
   */
  async acceptOwnershipTransfer({ vendorId, targetUserId, transferToken }) {
    return this.vendorRepo.acceptVendorOwnershipTransfer({
      vendorId,
      targetUserId,
      transferToken,
    });
  }

  /**
   * Transfer vendor business ownership to another user (bilateral consent protocol enforced)
   */
  async transferOwnership({ vendorId, currentOwnerUserId, newOwnerUserId, transferToken = null }) {
    return this.vendorRepo.transferVendorOwnership({
      vendorId,
      currentOwnerUserId,
      newOwnerUserId,
      transferToken,
    });
  }

  /**
   * Invite a staff member
   */
  async inviteStaff({ vendorId, invitedByUserId, roleCode, email, phone, branchIds }) {
    return this.vendorRepo.inviteStaffMember({
      vendorId,
      invitedByUserId,
      roleCode,
      email,
      phone,
      branchIds,
    });
  }

  /**
   * Accept a staff invitation
   */
  async acceptStaffInvite({ token, userId }) {
    return this.vendorRepo.acceptStaffInvite({ token, userId });
  }

  /**
   * Revoke a staff invitation
   */
  async revokeStaffInvite({ membershipId, vendorId = null, revokedByUserId }) {
    return this.vendorRepo.revokeStaffInvite({ membershipId, vendorId, revokedByUserId });
  }

  /**
   * Remove a staff member
   */
  async removeStaffMember({ membershipId, vendorId = null, removedByUserId }) {
    return this.vendorRepo.removeStaffMember({ membershipId, vendorId, removedByUserId });
  }

  /**
   * List vendor staff members
   */
  async listStaff(vendorId) {
    return this.vendorRepo.listVendorStaff(vendorId);
  }
}

module.exports = VendorService;
