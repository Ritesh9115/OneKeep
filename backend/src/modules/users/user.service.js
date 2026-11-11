// =========================================================================
// ONE KEEP — User Service (Part 3)
// Business logic for profile management, sensitive identity changes,
// account deactivation, and administrative suspension
// =========================================================================

const UserRepository = require('../../repositories/UserRepository');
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

class UserService {
  /**
   * @param {Object|UserRepository} [userRepositoryOrOptions]
   */
  constructor(userRepositoryOrOptions = null) {
    if (userRepositoryOrOptions && userRepositoryOrOptions.userRepository) {
      this.userRepo = userRepositoryOrOptions.userRepository;
    } else if (userRepositoryOrOptions instanceof UserRepository) {
      this.userRepo = userRepositoryOrOptions;
    } else {
      this.userRepo = new UserRepository(dynamicPrisma);
    }
  }

  /**
   * Get user public storefront / community profile
   */
  async getPublicProfile(userId, currentUserId = null) {
    const profile = await this.userRepo.getUserPublicProfile(userId, currentUserId);
    if (!profile) {
      throw new AppError('User not found or account is inactive', 404, ErrorCodes.NOT_FOUND);
    }
    return profile;
  }

  /**
   * Update user privacy setting
   */
  async updatePrivacy(userId, { isPrivate }) {
    return this.userRepo.updateUserPrivacy(userId, { isPrivate });
  }

  /**
   * Get private user profile for authenticated caller
   */
  async getPrivateProfile(userId) {
    return this.userRepo.getUserPrivateProfile(userId);
  }

  /**
   * Update permitted personal information
   */
  async updateProfile(userId, data) {
    return this.userRepo.updateUserProfile(userId, data);
  }

  /**
   * Request email or phone change with OTP verification challenge
   */
  async requestSensitiveChange(userId, { type, newValue, ipAddress, userAgent }) {
    return this.userRepo.requestSensitiveIdentityChange({
      userId,
      type,
      newValue,
      ipAddress,
      userAgent,
    });
  }

  /**
   * Verify and commit sensitive identity change with OTP challenge
   */
  async verifySensitiveChange(userId, { type, newValue, otp }) {
    return this.userRepo.verifySensitiveIdentityChange({
      userId,
      type,
      newValue,
      otp,
    });
  }

  /**
   * Self-initiated user account deactivation
   */
  async deactivateAccount(userId, { reason } = {}) {
    return this.userRepo.deactivateOwnAccount(userId, { reason });
  }

  /**
   * Suspend a user account (Core Admin only)
   */
  async suspendUser(userId, { reason, actorUserId }) {
    return this.userRepo.suspendUser({
      userId,
      reason,
      actorUserId,
    });
  }

  /**
   * Reactivate a suspended user account (Core Admin only)
   */
  async reactivateUser(userId, { actorUserId }) {
    return this.userRepo.reactivateUser({
      userId,
      actorUserId,
    });
  }
}

module.exports = UserService;
