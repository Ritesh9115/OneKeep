// =========================================================================
// ONE KEEP — Spatial Repository Validation & Closure Query Test Suite
// Validates:
// 1. Boundary checking for latitude (-90 to 90) and longitude (-180 to 180)
// 2. Pagination parameter sanitation
// 3. Temporary closure SQL inclusion
// 4. Delivery coverage verification
// =========================================================================

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const SpatialRepository = require('../src/repositories/SpatialRepository');

describe('ONE KEEP — Spatial Repository Validation', () => {
  it('rejects out-of-bounds or non-numeric latitude', async () => {
    const repo = new SpatialRepository({});

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 91, longitude: 77.5 }),
      /Invalid latitude: must be a number between -90 and 90/
    );

    await assert.rejects(
      repo.findNearbyBranches({ latitude: -95, longitude: 77.5 }),
      /Invalid latitude: must be a number between -90 and 90/
    );

    await assert.rejects(
      repo.findNearbyBranches({ latitude: NaN, longitude: 77.5 }),
      /Invalid latitude: must be a number between -90 and 90/
    );

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 'invalid', longitude: 77.5 }),
      /Invalid latitude: must be a number between -90 and 90/
    );
  });

  it('rejects out-of-bounds or non-numeric longitude', async () => {
    const repo = new SpatialRepository({});

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 12.97, longitude: 185 }),
      /Invalid longitude: must be a number between -180 and 180/
    );

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 12.97, longitude: -190 }),
      /Invalid longitude: must be a number between -180 and 180/
    );

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 12.97, longitude: null }),
      /Invalid longitude: must be a number between -180 and 180/
    );
  });

  it('rejects non-positive radius, non-positive limit, or negative offset', async () => {
    const repo = new SpatialRepository({});

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 12.97, longitude: 77.59, radiusKm: 0 }),
      /Invalid radiusKm/
    );

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 12.97, longitude: 77.59, limit: 0 }),
      /Invalid limit/
    );

    await assert.rejects(
      repo.findNearbyBranches({ latitude: 12.97, longitude: 77.59, offset: -1 }),
      /Invalid offset/
    );
  });

  it('includes active temporary closure subquery when activeOnly is true', async () => {
    const { Prisma } = require('@prisma/client');
    let capturedSql = '';
    const mockPrisma = {
      $queryRaw: async (strings, ...values) => {
        const sqlObj = Prisma.sql(strings, ...values);
        capturedSql = sqlObj.sql;
        return [];
      },
    };

    const repo = new SpatialRepository(mockPrisma);
    await repo.findNearbyBranches({
      latitude: 12.9716,
      longitude: 77.5946,
      activeOnly: true,
    });

    assert.ok(capturedSql, 'Query must be executed');
    assert.match(capturedSql, /branch_temporary_closures btc/);
    assert.match(capturedSql, /CURRENT_TIMESTAMP BETWEEN btc\.start_time AND btc\.end_time/);
    assert.match(capturedSql, /b\.is_temporarily_closed = false/);
  });

  it('validates inputs in verifyDeliveryCoverage', async () => {
    const repo = new SpatialRepository({});

    await assert.rejects(
      repo.verifyDeliveryCoverage({ branchId: '', latitude: 12.97, longitude: 77.59 }),
      /Invalid branchId/
    );

    await assert.rejects(
      repo.verifyDeliveryCoverage({ branchId: 'uuid', latitude: 100, longitude: 77.59 }),
      /Invalid latitude/
    );

    await assert.rejects(
      repo.verifyDeliveryCoverage({ branchId: 'uuid', latitude: 12.97, longitude: 200 }),
      /Invalid longitude/
    );
  });
});
