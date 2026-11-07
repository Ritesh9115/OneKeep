// =========================================================================
// ONE KEEP — RBAC Controller (Part 3)
// HTTP endpoints for platform role assignments and permission introspection
// =========================================================================

const RbacService = require('./rbac.service');

class RbacController {
  /**
   * @param {RbacService} [rbacService]
   */
  constructor(rbacService = null) {
    this.service = rbacService || new RbacService();
    this.listRoles = this.listRoles.bind(this);
    this.listPermissions = this.listPermissions.bind(this);
    this.assignRole = this.assignRole.bind(this);
    this.revokeRole = this.revokeRole.bind(this);
  }

  async listRoles(req, res, next) {
    try {
      const roles = await this.service.listRoles();
      return res.status(200).json({ status: 'success', data: roles });
    } catch (err) {
      return next(err);
    }
  }

  async listPermissions(req, res, next) {
    try {
      const permissions = await this.service.listPermissions();
      return res.status(200).json({ status: 'success', data: permissions });
    } catch (err) {
      return next(err);
    }
  }

  async assignRole(req, res, next) {
    try {
      const { userId, roleCode, districtJurisdictionCode } = req.body;
      const assignment = await this.service.assignRole({
        userId,
        roleCode,
        districtJurisdictionCode,
        grantedByUserId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: assignment });
    } catch (err) {
      return next(err);
    }
  }

  async revokeRole(req, res, next) {
    try {
      const { userId, roleCode } = req.body;
      const result = await this.service.revokeRole({
        userId,
        roleCode,
        revokedByUserId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = RbacController;

