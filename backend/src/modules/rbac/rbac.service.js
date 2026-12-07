// =========================================================================
// ONE KEEP — RBAC Service (Part 3)
// Platform role assignments, revocations, and system permissions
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

class RbacService {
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
   * List all platform roles
   */
  async listRoles() {
    return this.userRepo.listPlatformRoles();
  }

  /**
   * List all platform permissions
   */
  async listPermissions() {
    return this.userRepo.listPermissions();
  }

  /**
   * Assign a platform role to a user.
   * Only CORE_ADMIN with MFA is permitted.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.roleCode
   * @param {string} [params.districtJurisdictionCode]
   * @param {string} params.grantedByUserId
   */
  async assignRole({ userId, roleCode, districtJurisdictionCode, grantedByUserId }) {
    if (!userId || !roleCode) {
      throw new AppError('userId and roleCode are required', 400, ErrorCodes.BAD_REQUEST);
    }

    return this.userRepo.assignPlatformRole({
      userId,
      roleCode,
      districtJurisdictionCode: districtJurisdictionCode || null,
      grantedByUserId,
    });
  }

  /**
   * Revoke a platform role from a user.
   * Takes immediate effect on subsequent requests.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.roleCode
   * @param {string} params.revokedByUserId
   */
  async revokeRole({ userId, roleCode, revokedByUserId }) {
    if (!userId || !roleCode) {
      throw new AppError('userId and roleCode are required', 400, ErrorCodes.BAD_REQUEST);
    }

    const res = await this.userRepo.revokePlatformRole({
      userId,
      roleCode,
      revokedByUserId,
    });

    // Immediately revoke active WYNKIE sessions on privileged role removal
    if (typeof this.userRepo?.prisma?.authSession?.updateMany === 'function') {
      await this.userRepo.prisma.authSession.updateMany({
        where: { userId, isRevoked: false },
        data: {
          isRevoked: true,
          revokedAt: new Date(),
          revocationReason: `ROLE_REVOKED:${String(roleCode).toUpperCase()}`,
        },
      }).catch(() => {});
    }

    return res;
  }
}

module.exports = RbacService;
