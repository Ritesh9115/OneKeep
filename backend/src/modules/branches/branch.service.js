// =========================================================================
// ONE KEEP — Branch Service (Part 3)
// Physical branch operations, operating hours, closures & branch scoping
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

class BranchService {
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
   * Create a new vendor branch with IANA timezone validation
   */
  async createBranch(vendorId, data) {
    return this.vendorRepo.createBranch(vendorId, data);
  }

  /**
   * Get branch by ID with operating hours and closures
   * Applies privacy masking if requested for public customer view
   */
  async getBranch(branchId, { isPublic = false } = {}) {
    const branch = await this.vendorRepo.getBranchById(branchId);
    if (!branch) {
      throw new AppError('Branch not found', 404, ErrorCodes.NOT_FOUND);
    }

    if (isPublic && !branch.isPickupEnabled) {
      // Mask exact street address when pickup is disabled
      return {
        ...branch,
        addressLine1: '*** Pickup not available at this location ***',
        addressLine2: null,
        landmark: null,
      };
    }

    return branch;
  }

  /**
   * List all branches for a vendor
   */
  async listVendorBranches(vendorId) {
    return this.vendorRepo.listVendorBranches(vendorId);
  }

  /**
   * Update an existing branch
   */
  async updateBranch(branchId, data) {
    return this.vendorRepo.updateBranch(branchId, data);
  }

  /**
   * Configure branch operating hours with overlap prevention
   */
  async setOperatingHours(branchId, intervals) {
    return this.vendorRepo.setBranchOperatingHours(branchId, intervals);
  }

  /**
   * Schedule a temporary branch closure
   */
  async addClosure(branchId, data) {
    return this.vendorRepo.addBranchTemporaryClosure(branchId, data);
  }

  /**
   * Assign staff branch scope
   */
  async assignBranchScope({ membershipId, branchId }) {
    return this.vendorRepo.assignBranchScope({ membershipId, branchId });
  }

  /**
   * Revoke staff branch scope
   */
  async revokeBranchScope({ membershipId, branchId }) {
    return this.vendorRepo.revokeBranchScope({ membershipId, branchId });
  }
}

module.exports = BranchService;
