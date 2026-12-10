// =========================================================================
// ONE KEEP — Vendor Controller (Part 3)
// HTTP request handling for vendor onboarding, profile, status, staff & ownership
// =========================================================================

const VendorService = require('./vendor.service');
const VendorCapabilityService = require('../../services/VendorCapabilityService');

class VendorController {
  /**
   * @param {VendorService} [vendorService]
   */
  constructor(vendorService = null, capabilityService = null) {
    this.service = vendorService || new VendorService();
    this.capabilityService = capabilityService || new VendorCapabilityService();
    this.onboard = this.onboard.bind(this);
    this.listMyApplications = this.listMyApplications.bind(this);
    this.listAdminApplications = this.listAdminApplications.bind(this);
    this.getAdminApplication = this.getAdminApplication.bind(this);
    this.submitApplication = this.submitApplication.bind(this);
    this.startAdminApplicationReview = this.startAdminApplicationReview.bind(this);
    this.approveAdminApplication = this.approveAdminApplication.bind(this);
    this.requestAdminApplicationChanges = this.requestAdminApplicationChanges.bind(this);
    this.rejectAdminApplication = this.rejectAdminApplication.bind(this);
    this.getVendor = this.getVendor.bind(this);
    this.listPublicVendors = this.listPublicVendors.bind(this);
    this.getPublicStorefront = this.getPublicStorefront.bind(this);
    this.updateProfile = this.updateProfile.bind(this);
    this.updateStatus = this.updateStatus.bind(this);
    this.transferOwnership = this.transferOwnership.bind(this);
    this.requestOwnershipTransfer = this.requestOwnershipTransfer.bind(this);
    this.acceptOwnershipTransfer = this.acceptOwnershipTransfer.bind(this);
    this.inviteStaff = this.inviteStaff.bind(this);
    this.acceptInvite = this.acceptInvite.bind(this);
    this.revokeInvite = this.revokeInvite.bind(this);
    this.removeStaff = this.removeStaff.bind(this);
    this.listStaff = this.listStaff.bind(this);
    this.listCapabilities = this.listCapabilities.bind(this);
    this.requestCapability = this.requestCapability.bind(this);
    this.listAdminCapabilities = this.listAdminCapabilities.bind(this);
    this.adjudicateCapability = this.adjudicateCapability.bind(this);
  }

  async onboard(req, res, next) {
    try {
      const vendor = await this.service.onboardVendor(req.auth.userId, req.body);
      return res.status(201).json({ status: 'success', data: vendor });
    } catch (err) {
      return next(err);
    }
  }

  async listMyApplications(req, res, next) {
    try {
      const applications = await this.service.listMyVendorApplications(req.auth.userId);
      return res.status(200).json({ status: 'success', data: applications });
    } catch (err) {
      return next(err);
    }
  }

  async listAdminApplications(req, res, next) {
    try {
      const { status, verificationStatus, search, limit, offset } = req.query;
      const result = await this.service.listAdminVendorApplications({
        status,
        verificationStatus,
        search,
        limit,
        offset,
      });
      return res.status(200).json({
        status: 'success',
        data: result.applications,
        meta: { total: result.total, summary: result.summary || null },
      });
    } catch (err) {
      return next(err);
    }
  }

  async submitApplication(req, res, next) {
    try {
      const declarationsAccepted = Boolean(req.body?.declarationsAccepted);
      const result = await this.service.submitVendorApplication(req.params.vendorId, {
        actorUserId: req.auth.userId,
        declarationsAccepted,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  _assertCoreAdminAal2(req) {
    const AppError = require('../../shared/errors/AppError');
    const { ErrorCodes } = require('../../shared/errors/constants');
    const roles = Array.isArray(req.auth?.roles) ? req.auth.roles : [];
    const hasAdminHierarchyRole =
      Boolean(req.auth?.isCoreAdmin) ||
      roles.includes('CORE_ADMIN') ||
      roles.includes('REGIONAL_ADMIN') ||
      roles.includes('DISTRICT_ADMIN');
    if (!hasAdminHierarchyRole) {
      throw new AppError('Unauthorized: Admin hierarchy role required.', 403, ErrorCodes.FORBIDDEN);
    }
    if (req.auth?.aal !== 'aal2') {
      throw new AppError(
        'Privileged operation requires multi-factor authentication (AAL2 assurance).',
        403,
        ErrorCodes.MFA_REQUIRED
      );
    }
  }

  async _assertScopedAdminApplicationAccess(req, vendorId) {
    const roles = Array.isArray(req.auth?.roles) ? req.auth.roles : [];
    const isCore = Boolean(req.auth?.isCoreAdmin) || roles.includes('CORE_ADMIN');
    if (isCore) return;
    const AdminOperationsService = require('../admin-operations/operations.service');
    const opsService = new AdminOperationsService();
    const actorContext = await opsService._actor(req.auth);
    const vendor = await opsService.opsRepo.getVendorDetail(vendorId, { actorContext });
    opsService._assertKycAuthority(actorContext, vendor);
  }

  async startAdminApplicationReview(req, res, next) {
    try {
      this._assertCoreAdminAal2(req);
      await this._assertScopedAdminApplicationAccess(req, req.params.vendorId);
      const updated = await this.service.startAdminApplicationReview(req.params.vendorId, {
        actorUserId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async approveAdminApplication(req, res, next) {
    try {
      this._assertCoreAdminAal2(req);
      await this._assertScopedAdminApplicationAccess(req, req.params.vendorId);
      const updated = await this.service.approveVendorApplication(req.params.vendorId, {
        actorUserId: req.auth.userId,
        notes: req.body?.notes || null,
      });
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async requestAdminApplicationChanges(req, res, next) {
    try {
      this._assertCoreAdminAal2(req);
      await this._assertScopedAdminApplicationAccess(req, req.params.vendorId);
      const updated = await this.service.requestVendorApplicationChanges(req.params.vendorId, {
        actorUserId: req.auth.userId,
        reason: req.body?.reason,
        requestedFields: req.body?.requestedFields,
        requestedDocumentTypes: req.body?.requestedDocumentTypes,
      });
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async rejectAdminApplication(req, res, next) {
    try {
      this._assertCoreAdminAal2(req);
      await this._assertScopedAdminApplicationAccess(req, req.params.vendorId);
      const updated = await this.service.rejectVendorApplication(req.params.vendorId, {
        actorUserId: req.auth.userId,
        reason: req.body?.reason,
      });
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async getAdminApplication(req, res, next) {
    try {
      await this._assertScopedAdminApplicationAccess(req, req.params.vendorId);
      const application = await this.service.getAdminVendorApplication(req.params.vendorId);
      return res.status(200).json({ status: 'success', data: application });
    } catch (err) {
      return next(err);
    }
  }

  async getVendor(req, res, next) {
    try {
      const vendor = await this.service.getVendor(req.params.vendorId);
      return res.status(200).json({ status: 'success', data: vendor });
    } catch (err) {
      return next(err);
    }
  }

  async listPublicVendors(req, res, next) {
    try {
      const { search, category, minRating, demo, limit, offset } = req.query;
      const result = await this.service.listPublicVendors({
        search,
        category,
        minRating: minRating !== undefined && minRating !== '' ? Number(minRating) : null,
        demoOnly: demo === 'true' || demo === '1',
        limit,
        offset,
      });
      return res.status(200).json({
        status: 'success',
        data: result.vendors,
        meta: { total: result.total },
      });
    } catch (err) {
      return next(err);
    }
  }

  async getPublicStorefront(req, res, next) {
    try {
      const currentUserId = req.user?.id || req.auth?.userId || null;
      const storefront = await this.service.getPublicStorefront(req.params.vendorId, currentUserId);
      return res.status(200).json({ status: 'success', data: storefront });
    } catch (err) {
      return next(err);
    }
  }

  async updateProfile(req, res, next) {
    try {
      const isCoreAdmin = Boolean(req.auth?.isCoreAdmin);
      const updated = await this.service.updateVendorProfile(req.params.vendorId, req.body, req.auth.userId, {
        isCoreAdmin,
      });
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async updateStatus(req, res, next) {
    try {
      const { status, reason } = req.body;
      const isCoreAdmin = Boolean(req.auth?.isCoreAdmin);
      if ((status === 'ACTIVE' || status === 'SUSPENDED') && !isCoreAdmin) {
        const AppError = require('../../shared/errors/AppError');
        const { ErrorCodes } = require('../../shared/errors/constants');
        throw new AppError(
          `Unauthorized: Only an authorized CORE_ADMIN may transition vendor status to ${status}`,
          403,
          ErrorCodes.FORBIDDEN
        );
      }
      if ((status === 'ACTIVE' || status === 'SUSPENDED') && req.auth?.aal !== 'aal2') {
        const AppError = require('../../shared/errors/AppError');
        const { ErrorCodes } = require('../../shared/errors/constants');
        throw new AppError(
          'Privileged operation requires multi-factor authentication (AAL2 assurance)',
          403,
          ErrorCodes.MFA_REQUIRED
        );
      }
      const actorRole = isCoreAdmin ? 'CORE_ADMIN' : 'VENDOR_OWNER';
      const updated = await this.service.updateVendorStatus(req.params.vendorId, {
        status,
        reason,
        actorUserId: req.auth.userId,
        actorRole,
      });
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async transferOwnership(req, res, next) {
    try {
      const { newOwnerUserId, transferToken } = req.body;
      const result = await this.service.transferOwnership({
        vendorId: req.params.vendorId,
        currentOwnerUserId: req.auth.userId,
        newOwnerUserId,
        transferToken,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async requestOwnershipTransfer(req, res, next) {
    try {
      const { targetUserId } = req.body;
      const result = await this.service.requestOwnershipTransfer({
        vendorId: req.params.vendorId,
        currentOwnerUserId: req.auth.userId,
        targetUserId,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async acceptOwnershipTransfer(req, res, next) {
    try {
      const { transferToken } = req.body;
      const result = await this.service.acceptOwnershipTransfer({
        vendorId: req.params.vendorId,
        targetUserId: req.auth.userId,
        transferToken,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async inviteStaff(req, res, next) {
    try {
      const { roleCode, email, phone, branchIds } = req.body;
      const result = await this.service.inviteStaff({
        vendorId: req.params.vendorId,
        invitedByUserId: req.auth.userId,
        roleCode,
        email,
        phone,
        branchIds: branchIds || [],
      });
      return res.status(201).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async acceptInvite(req, res, next) {
    try {
      const { token } = req.body;
      const membership = await this.service.acceptStaffInvite({
        token,
        userId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: membership });
    } catch (err) {
      return next(err);
    }
  }

  async revokeInvite(req, res, next) {
    try {
      const result = await this.service.revokeStaffInvite({
        membershipId: req.params.membershipId,
        vendorId: req.params.vendorId,
        revokedByUserId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async removeStaff(req, res, next) {
    try {
      const result = await this.service.removeStaffMember({
        membershipId: req.params.membershipId,
        vendorId: req.params.vendorId,
        removedByUserId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async listStaff(req, res, next) {
    try {
      const staff = await this.service.listStaff(req.params.vendorId);
      return res.status(200).json({ status: 'success', data: staff });
    } catch (err) {
      return next(err);
    }
  }

  async listCapabilities(req, res, next) {
    try {
      const result = await this.capabilityService.listVendorCapabilities(req.params.vendorId);
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async requestCapability(req, res, next) {
    try {
      const { vertical, branchIds } = req.body || {};
      const result = await this.capabilityService.requestVerticalCapability(
        req.params.vendorId,
        { vertical, branchIds },
        req.auth?.userId
      );
      return res.status(202).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async listAdminCapabilities(req, res, next) {
    try {
      const result = await this.capabilityService.listAdminCapabilities({
        status: req.query.status || null,
        vertical: req.query.vertical || null,
        limit: req.query.limit || 50,
        offset: req.query.offset || 0,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async adjudicateCapability(req, res, next) {
    try {
      const { status, rejectionReason } = req.body || {};
      const result = await this.capabilityService.adjudicateCapability(req.params.capabilityId, {
        status,
        rejectionReason,
        adminUserId: req.auth?.userId,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = VendorController;

