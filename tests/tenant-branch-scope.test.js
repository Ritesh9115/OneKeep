// =========================================================================
// ONE KEEP — Cross-Tenant Branch Scope Integrity Test Suite
// Validates:
// 1. Successful scope assignment when member and branch belong to the same vendor
// 2. Cross-tenant violation rejection when member belongs to Vendor A and branch belongs to Vendor B
// 3. Entity existence verification
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const VendorRepository = require('../src/repositories/VendorRepository');

describe('ONE KEEP — Cross-Tenant Branch Scope Integrity', () => {
  const vendorA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const vendorB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

  const memberA = '11111111-1111-1111-1111-111111111111';
  const branchA = '22222222-2222-2222-2222-222222222222';
  const branchB = '33333333-3333-3333-3333-333333333333';

  function createMockPrisma() {
    const scopes = new Map();

    const client = {
      vendorMembership: {
        findUnique: async ({ where }) => {
          if (where.id === memberA) {
            return { id: memberA, vendorId: vendorA, status: 'ACTIVE' };
          }
          return null;
        },
      },
      vendorBranch: {
        findUnique: async ({ where }) => {
          if (where.id === branchA) {
            return { id: branchA, vendorId: vendorA, isActive: true };
          }
          if (where.id === branchB) {
            return { id: branchB, vendorId: vendorB, isActive: true };
          }
          return null;
        },
      },
      vendorMemberBranchScope: {
        upsert: async ({ create }) => {
          const id = `scope-${Date.now()}`;
          const record = { id, ...create };
          scopes.set(`${create.membershipId}:${create.branchId}`, record);
          return record;
        },
      },
      $transaction: async (fn) => fn(client),
    };

    return client;
  }

  it('permits branch scope assignment when member and branch share the same vendor_id', async () => {
    const mockPrisma = createMockPrisma();
    const repo = new VendorRepository(mockPrisma);

    const res = await repo.assignBranchScope({
      membershipId: memberA,
      branchId: branchA,
    });

    assert.equal(res.success, true);
    assert.ok(res.scopeId);
  });

  it('strictly blocks cross-tenant branch scope assignment across different vendors', async () => {
    const mockPrisma = createMockPrisma();
    const repo = new VendorRepository(mockPrisma);

    // Member belongs to Vendor A, Branch belongs to Vendor B
    await assert.rejects(
      repo.assignBranchScope({
        membershipId: memberA,
        branchId: branchB,
      }),
      /Cross-tenant violation: Branch .* does not belong to member vendor/
    );
  });

  it('rejects assignment if membership or branch does not exist', async () => {
    const mockPrisma = createMockPrisma();
    const repo = new VendorRepository(mockPrisma);

    await assert.rejects(
      repo.assignBranchScope({
        membershipId: 'non-existent',
        branchId: branchA,
      }),
      /Vendor membership not found/
    );

    await assert.rejects(
      repo.assignBranchScope({
        membershipId: memberA,
        branchId: 'non-existent',
      }),
      /Vendor branch not found/
    );
  });
});
