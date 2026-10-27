// =========================================================================
// ONE KEEP — Vendor & Multi-Tenant Access Repository
// Guarantees tenant isolation, role assignment, and branch scope boundaries
// =========================================================================

class VendorRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Assign a vendor staff member to a branch scope.
   * Strictly enforces cross-tenant parity: the membership and the branch must share the exact same vendor_id.
   * 
   * @param {Object} params
   * @param {string} params.membershipId - Vendor membership UUID
   * @param {string} params.branchId - Vendor branch UUID
   * @returns {Promise<{success: boolean, scopeId: string}>}
   */
  async assignBranchScope({ membershipId, branchId }) {
    return this.prisma.$transaction(async (tx) => {
      // 1. Fetch both records to verify tenant parity
      const membership = await tx.vendorMembership.findUnique({
        where: { id: membershipId },
        select: { id: true, vendorId: true, status: true },
      });

      if (!membership) {
        throw new Error('Vendor membership not found');
      }

      const branch = await tx.vendorBranch.findUnique({
        where: { id: branchId },
        select: { id: true, vendorId: true, isActive: true },
      });

      if (!branch) {
        throw new Error('Vendor branch not found');
      }

      // 2. Multi-tenant cross-tenant integrity check
      if (membership.vendorId !== branch.vendorId) {
        throw new Error(
          `Cross-tenant violation: Branch ${branchId} (vendor ${branch.vendorId}) does not belong to member vendor ${membership.vendorId}`
        );
      }

      // 3. Upsert the branch scope
      const scope = await tx.vendorMemberBranchScope.upsert({
        where: {
          membershipId_branchId: {
            membershipId,
            branchId,
          },
        },
        create: {
          membershipId,
          branchId,
          isActive: true,
        },
        update: {
          isActive: true,
        },
      });

      return { success: true, scopeId: scope.id };
    });
  }

  /**
   * Revoke a staff member's access to a specific branch scope.
   * 
   * @param {Object} params
   * @param {string} params.membershipId
   * @param {string} params.branchId
   */
  async revokeBranchScope({ membershipId, branchId }) {
    return this.prisma.vendorMemberBranchScope.updateMany({
      where: {
        membershipId,
        branchId,
      },
      data: {
        isActive: false,
      },
    });
  }
}

module.exports = VendorRepository;
