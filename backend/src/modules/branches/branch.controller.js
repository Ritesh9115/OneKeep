// =========================================================================
// ONE KEEP — Branch Controller (Part 3)
// HTTP request handling for vendor branches, operating hours, closures & staff scopes
// =========================================================================

const BranchService = require('./branch.service');

class BranchController {
  /**
   * @param {BranchService} [branchService]
   */
  constructor(branchService = null) {
    this.service = branchService || new BranchService();
    this.createBranch = this.createBranch.bind(this);
    this.getBranch = this.getBranch.bind(this);
    this.listVendorBranches = this.listVendorBranches.bind(this);
    this.updateBranch = this.updateBranch.bind(this);
    this.setOperatingHours = this.setOperatingHours.bind(this);
    this.addClosure = this.addClosure.bind(this);
    this.assignBranchScope = this.assignBranchScope.bind(this);
    this.revokeBranchScope = this.revokeBranchScope.bind(this);
  }

  async createBranch(req, res, next) {
    try {
      const vendorId = req.body.vendorId;
      const branch = await this.service.createBranch(vendorId, req.body);
      return res.status(201).json({ status: 'success', data: branch });
    } catch (err) {
      return next(err);
    }
  }

  async getBranch(req, res, next) {
    try {
      const rawBranch = await this.service.getBranch(req.params.branchId, { isPublic: false });
      const scopes = Array.isArray(req.auth?.vendorScopes) ? req.auth.vendorScopes : [];
      const hasPrivateAccess = Boolean(
        req.auth?.isCoreAdmin ||
        (rawBranch && scopes.some((vs) => vs.vendorId === rawBranch.vendorId))
      );
      const isPublic = req.query.public === 'true' || !req.auth || !hasPrivateAccess;
      const branch = isPublic
        ? await this.service.getBranch(req.params.branchId, { isPublic: true })
        : rawBranch;
      return res.status(200).json({ status: 'success', data: branch });
    } catch (err) {
      return next(err);
    }
  }

  async listVendorBranches(req, res, next) {
    try {
      const branches = await this.service.listVendorBranches(req.params.vendorId);
      return res.status(200).json({ status: 'success', data: branches });
    } catch (err) {
      return next(err);
    }
  }

  async updateBranch(req, res, next) {
    try {
      const updated = await this.service.updateBranch(req.params.branchId, req.body);
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async setOperatingHours(req, res, next) {
    try {
      const intervals = req.body.intervals || req.body;
      const hours = await this.service.setOperatingHours(req.params.branchId, intervals);
      return res.status(200).json({ status: 'success', data: hours });
    } catch (err) {
      return next(err);
    }
  }

  async addClosure(req, res, next) {
    try {
      const closure = await this.service.addClosure(req.params.branchId, {
        ...req.body,
        createdByUserId: req.auth ? req.auth.userId : null,
      });
      return res.status(201).json({ status: 'success', data: closure });
    } catch (err) {
      return next(err);
    }
  }

  async assignBranchScope(req, res, next) {
    try {
      const { membershipId } = req.body;
      const result = await this.service.assignBranchScope({
        membershipId,
        branchId: req.params.branchId,
      });
      return res.status(201).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async revokeBranchScope(req, res, next) {
    try {
      const result = await this.service.revokeBranchScope({
        membershipId: req.params.membershipId,
        branchId: req.params.branchId,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = BranchController;

