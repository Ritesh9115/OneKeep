// =========================================================================
// ONE KEEP — User Controller (Part 3)
// HTTP request handling for profile, sensitive identity changes, deactivation
// =========================================================================

const UserService = require('./user.service');

class UserController {
  /**
   * @param {UserService} [userService]
   */
  constructor(userService = null) {
    this.service = userService || new UserService();
    this.searchPublicProfiles = this.searchPublicProfiles.bind(this);
    this.getPublicProfile = this.getPublicProfile.bind(this);
    this.getPrivateProfile = this.getPrivateProfile.bind(this);
    this.updateProfile = this.updateProfile.bind(this);
    this.updatePrivacy = this.updatePrivacy.bind(this);
    this.requestSensitiveChange = this.requestSensitiveChange.bind(this);
    this.verifySensitiveChange = this.verifySensitiveChange.bind(this);
    this.deactivateAccount = this.deactivateAccount.bind(this);
    this.suspendUser = this.suspendUser.bind(this);
    this.reactivateUser = this.reactivateUser.bind(this);
    this.listAddresses = this.listAddresses.bind(this);
    this.createAddress = this.createAddress.bind(this);
    this.updateAddress = this.updateAddress.bind(this);
    this.deleteAddress = this.deleteAddress.bind(this);
    this.listBlocks = this.listBlocks.bind(this);
    this.blockTarget = this.blockTarget.bind(this);
    this.unblockTarget = this.unblockTarget.bind(this);
  }

  async searchPublicProfiles(req, res, next) {
    try {
      const currentUserId = req.user?.id || req.auth?.userId || null;
      const result = await this.service.searchPublicProfiles({
        search: req.query.search || req.query.q || '',
        currentUserId,
        limit: req.query.limit,
        offset: req.query.offset,
      });
      return res.status(200).json({
        status: 'success',
        data: result.users,
        meta: { total: result.total },
      });
    } catch (err) {
      return next(err);
    }
  }

  async getPublicProfile(req, res, next) {
    try {
      const currentUserId = req.user?.id || req.auth?.userId || null;
      const profile = await this.service.getPublicProfile(req.params.userId, currentUserId);
      return res.status(200).json({ status: 'success', data: profile });
    } catch (err) {
      return next(err);
    }
  }

  async updatePrivacy(req, res, next) {
    try {
      const isPrivate = Boolean(req.body.isPrivate);
      const updated = await this.service.updatePrivacy(req.auth.userId, { isPrivate });
      return res.status(200).json({ status: 'success', data: { isPrivate: updated.isPrivate } });
    } catch (err) {
      return next(err);
    }
  }

  async getPrivateProfile(req, res, next) {
    try {
      const profile = await this.service.getPrivateProfile(req.auth.userId);
      return res.status(200).json({ status: 'success', data: profile });
    } catch (err) {
      return next(err);
    }
  }

  async updateProfile(req, res, next) {
    try {
      const updated = await this.service.updateProfile(req.auth.userId, req.body);
      return res.status(200).json({ status: 'success', data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async requestSensitiveChange(req, res, next) {
    try {
      const { type, newValue } = req.body;
      const result = await this.service.requestSensitiveChange(req.auth.userId, {
        type,
        newValue,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async verifySensitiveChange(req, res, next) {
    try {
      const { type, newValue, otp } = req.body;
      const user = await this.service.verifySensitiveChange(req.auth.userId, {
        type,
        newValue,
        otp,
      });
      return res.status(200).json({ status: 'success', data: user });
    } catch (err) {
      return next(err);
    }
  }

  async deactivateAccount(req, res, next) {
    try {
      const { reason } = req.body;
      const result = await this.service.deactivateAccount(req.auth.userId, { reason });
      return res.status(200).json({ status: 'success', data: result });
    } catch (err) {
      return next(err);
    }
  }

  async suspendUser(req, res, next) {
    try {
      const { reason } = req.body;
      const user = await this.service.suspendUser(req.params.userId, {
        reason,
        actorUserId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: user });
    } catch (err) {
      return next(err);
    }
  }

  async reactivateUser(req, res, next) {
    try {
      const user = await this.service.reactivateUser(req.params.userId, {
        actorUserId: req.auth.userId,
      });
      return res.status(200).json({ status: 'success', data: user });
    } catch (err) {
      return next(err);
    }
  }

  async listAddresses(req, res, next) {
    try {
      const addresses = await this.service.listAddresses(req.auth.userId);
      return res.status(200).json({ status: 'success', success: true, data: addresses });
    } catch (err) {
      return next(err);
    }
  }

  async createAddress(req, res, next) {
    try {
      const created = await this.service.createAddress(req.auth.userId, req.body);
      return res.status(201).json({ status: 'success', success: true, data: created });
    } catch (err) {
      return next(err);
    }
  }

  async updateAddress(req, res, next) {
    try {
      const updated = await this.service.updateAddress(req.auth.userId, req.params.addressId, req.body);
      return res.status(200).json({ status: 'success', success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async deleteAddress(req, res, next) {
    try {
      const result = await this.service.deleteAddress(req.auth.userId, req.params.addressId);
      return res.status(200).json({ status: 'success', success: true, data: result });
    } catch (err) {
      return next(err);
    }
  }

  async listBlocks(req, res, next) {
    try {
      const userId = req.auth?.userId || req.user?.id;
      const blocks = await this.service.listBlocks(userId);
      return res.status(200).json({ status: 'success', success: true, data: blocks });
    } catch (err) {
      return next(err);
    }
  }

  async blockTarget(req, res, next) {
    try {
      const userId = req.auth?.userId || req.user?.id;
      const result = await this.service.blockTarget(userId, req.body || {});
      return res.status(200).json({ status: 'success', success: true, data: result });
    } catch (err) {
      return next(err);
    }
  }

  async unblockTarget(req, res, next) {
    try {
      const userId = req.auth?.userId || req.user?.id;
      const result = await this.service.unblockTarget(userId, req.params.targetId, {
        targetType: req.query?.targetType || req.body?.targetType || null,
      });
      return res.status(200).json({ status: 'success', success: true, data: result });
    } catch (err) {
      return next(err);
    }
  }
}

module.exports = UserController;

