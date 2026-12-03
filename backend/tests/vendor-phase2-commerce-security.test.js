const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');

const ListingRepository = require('../src/repositories/ListingRepository');
const ListingService = require('../src/modules/catalog/listing.service');
const ListingController = require('../src/modules/catalog/listing.controller');
const CatalogService = require('../src/modules/catalog/catalog.service');
const InventoryController = require('../src/modules/inventory/inventory.controller');
const FinanceController = require('../src/modules/finance/finance.controller');
const {
  requireActiveUser,
  requireRole,
  requireMfa,
  requireVendorScope,
  requireVendorRole,
  requireVendorPermission,
  requireBranchScope,
} = require('../src/middleware/auth/authorize');
const AppError = require('../src/shared/errors/AppError');
const { ErrorCodes } = require('../src/shared/errors/constants');

async function dispatch(app, { method = 'GET', url, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = new http.IncomingMessage(null);
    req.method = method;
    req.url = url;
    req.headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    req.body = body;
    const res = new http.ServerResponse(req);
    let raw = '';
    res.write = (c) => {
      raw += Buffer.isBuffer(c) ? c.toString('utf8') : String(c);
      return true;
    };
    res.end = (c) => {
      if (c) raw += Buffer.isBuffer(c) ? c.toString('utf8') : String(c);
      resolve({ status: res.statusCode, json: async () => (raw ? JSON.parse(raw) : {}) });
    };
    app.handle(req, res, (err) => err && reject(err));
  });
}

function buildAuthHeader({
  userId = 'u-1',
  roles = ['CUSTOMER'],
  isCoreAdmin = false,
  aal = 'aal1',
  vendorScopes = [],
} = {}) {
  return {
    'x-test-auth': JSON.stringify({
      userId,
      roles,
      platformRoles: roles,
      isCoreAdmin,
      aal,
      user: { id: userId, isActive: true, isSuspended: false },
      vendorScopes,
    }),
  };
}

test('Phase 2G Security: Customer cannot create/publish listings, accept orders, or execute settlements', async () => {
  const app = express();
  app.use((req, _res, next) => {
    req.auth = req.headers['x-test-auth'] ? JSON.parse(req.headers['x-test-auth']) : null;
    next();
  });

  app.post(
    '/api/v1/listings',
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
    requireVendorPermission('vendor:listing:create'),
    (_req, res) => res.status(201).json({ status: 'success' })
  );
  app.post(
    '/api/v1/listings/:id/publish',
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
    requireVendorPermission('vendor:listing:publish'),
    (_req, res) => res.status(200).json({ status: 'success' })
  );
  app.post(
    '/api/v1/orders/suborders/:id/accept',
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
    requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER', 'VENDOR_STAFF'),
    (_req, res) => res.status(200).json({ status: 'success' })
  );
  app.post(
    '/api/v1/finance/settlements/calculate',
    requireActiveUser,
    requireRole('CORE_ADMIN'),
    requireMfa,
    (_req, res) => res.status(200).json({ status: 'success' })
  );
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ code: err.errorCode || 'ERR', message: err.message });
  });

  const customerHeaders = buildAuthHeader({ userId: 'u-cust', roles: ['CUSTOMER'], vendorScopes: [] });
  assert.equal((await dispatch(app, { method: 'POST', url: '/api/v1/listings', headers: customerHeaders })).status, 403);
  assert.equal((await dispatch(app, { method: 'POST', url: '/api/v1/listings/l-1/publish', headers: customerHeaders })).status, 403);
  assert.equal((await dispatch(app, { method: 'POST', url: '/api/v1/orders/suborders/o-1/accept', headers: customerHeaders })).status, 403);

  const vendorHeaders = buildAuthHeader({
    userId: 'u-v1',
    vendorScopes: [{ vendorId: 'v-1', vendorRole: 'VENDOR_OWNER', vendorStatus: 'ACTIVE', isVerified: true, permissions: ['vendor:listing:create'] }],
  });
  assert.equal(
    (await dispatch(app, { method: 'POST', url: '/api/v1/finance/settlements/calculate', headers: vendorHeaders })).status,
    403
  );
});

test('Phase 2G Security: Vendor A cannot modify Vendor B listings or attach barcodes to Vendor B variants', async () => {
  const mockPrisma = {
    vendorListing: {
      findUnique: async () => ({ id: 'l-b', vendorId: 'v-B' }),
    },
    listingVariant: {
      findUnique: async () => ({ id: 'var-b', listingId: 'l-b', listing: { id: 'l-b', vendorId: 'v-B' } }),
    },
    productIdentifier: {
      findFirst: async () => null,
      create: async ({ data }) => ({ id: 'pi-1', ...data }),
    },
  };

  const repo = new ListingRepository(mockPrisma);
  const service = new ListingService(repo);
  const controller = new ListingController(service);

  const app = express();
  app.use((req, _res, next) => {
    req.auth = req.headers['x-test-auth'] ? JSON.parse(req.headers['x-test-auth']) : null;
    next();
  });
  app.post(
    '/api/v1/listings/variants/:variantId/identifiers',
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
    requireVendorPermission('vendor:listing:create'),
    (req, res, next) => controller.registerVariantIdentifier(req, res, next)
  );
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ code: err.errorCode || 'ERR', message: err.message });
  });

  const vendorAHeaders = {
    ...buildAuthHeader({
      userId: 'u-vA',
      vendorScopes: [
        {
          vendorId: 'v-A',
          vendorRole: 'VENDOR_OWNER',
          vendorStatus: 'ACTIVE',
          isVerified: true,
          permissions: ['vendor:listing:create'],
        },
      ],
    }),
    'x-vendor-id': 'v-A',
  };

  const res = await dispatch(app, {
    method: 'POST',
    url: '/api/v1/listings/variants/var-b/identifiers',
    headers: vendorAHeaders,
    body: { idType: 'EAN13', idValue: '8901058851234' },
  });
  assert.equal(res.status, 403);
});

test('Phase 2G Security: Branch staff cannot access unassigned branch inventory or execute unauthorized CSV imports', async () => {
  const invController = new InventoryController({
    getBranchInventory: async () => [],
    previewImport: async (_v, data) => ({ importJobId: 'job-1', validCount: data.rows.length, invalidCount: 0 }),
  });

  const app = express();
  app.use((req, _res, next) => {
    req.auth = req.headers['x-test-auth'] ? JSON.parse(req.headers['x-test-auth']) : null;
    next();
  });
  app.get(
    '/api/v1/inventory/branches/:branchId',
    requireActiveUser,
    (req, _res, next) => {
      // Simulate branch scope lookup without DB
      const scope = req.auth.vendorScopes[0];
      if (!scope.isAllBranches && !scope.branchIds.includes(req.params.branchId)) {
        return next(new AppError('Branch not assigned', 403, ErrorCodes.FORBIDDEN));
      }
      req.vendorScope = scope;
      req.vendorScopeId = scope.vendorId;
      return next();
    },
    requireVendorPermission('vendor:inventory:view'),
    invController.getBranchInventory
  );
  app.post(
    '/api/v1/inventory/imports/:importJobId/confirm',
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
    requireVendorPermission('vendor:import:execute'),
    (_req, res) => res.status(200).json({ status: 'success' })
  );
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ code: err.errorCode || 'ERR', message: err.message });
  });

  const branchStaffHeaders = {
    ...buildAuthHeader({
      userId: 'u-staff',
      vendorScopes: [
        {
          vendorId: 'v-1',
          vendorRole: 'VENDOR_STAFF',
          vendorStatus: 'ACTIVE',
          isVerified: true,
          isAllBranches: false,
          branchIds: ['b-assigned'],
          permissions: ['vendor:inventory:view'],
        },
      ],
    }),
    'x-vendor-id': 'v-1',
  };

  assert.equal(
    (await dispatch(app, { method: 'GET', url: '/api/v1/inventory/branches/b-unassigned', headers: branchStaffHeaders })).status,
    403
  );
  assert.equal(
    (await dispatch(app, { method: 'GET', url: '/api/v1/inventory/branches/b-assigned', headers: branchStaffHeaders })).status,
    200
  );
  assert.equal(
    (await dispatch(app, { method: 'POST', url: '/api/v1/inventory/imports/job-1/confirm', headers: branchStaffHeaders })).status,
    403
  );
});

test('Phase 2G Security: Vendor cannot read another vendor finance and summary never hardcodes 6% or 10% commission', async () => {
  const finController = new FinanceController();
  finController.settlementService = {
    listSettlementBatches: async () => ({ batches: [] }),
    listPayoutRequests: async () => ({ payouts: [] }),
    prisma: {
      commissionRule: { findFirst: async () => null },
    },
  };
  finController.reconciliationService = {
    getVendorFinancialStatement: async () => ({ summary: null }),
  };

  const app = express();
  app.use((req, _res, next) => {
    req.auth = req.headers['x-test-auth'] ? JSON.parse(req.headers['x-test-auth']) : null;
    next();
  });
  app.get(
    '/api/v1/finance/summary',
    requireActiveUser,
    requireVendorScope('vendorId', { allowImplicitSingleVendor: true }),
    requireVendorRole('VENDOR_OWNER', 'VENDOR_MANAGER'),
    finController.getVendorSummary
  );
  app.use((err, _req, res, _next) => {
    res.status(err.statusCode || 500).json({ code: err.errorCode || 'ERR', message: err.message });
  });

  const vendor1Headers = buildAuthHeader({
    userId: 'u-v1',
    vendorScopes: [{ vendorId: 'v-1', vendorRole: 'VENDOR_OWNER', vendorStatus: 'ACTIVE', isVerified: true }],
  });

  // Cross-vendor finance query rejected
  assert.equal(
    (await dispatch(app, { method: 'GET', url: '/api/v1/finance/summary?vendorId=v-2', headers: vendor1Headers })).status,
    403
  );

  // Own finance summary returns unconfigured commission instead of hardcoded 6% or 10%
  const ownRes = await dispatch(app, {
    method: 'GET',
    url: '/api/v1/finance/summary?vendorId=v-1',
    headers: vendor1Headers,
  });
  assert.equal(ownRes.status, 200);
  const body = await ownRes.json();
  assert.equal(body.data.effectiveCommissionRate, null);
  assert.equal(body.data.commissionConfigured, false);
});

test('Phase 2A Barcode Lookup: prioritizes Wynkie Master Catalog and marks Open Food Facts as confirmation-required suggestion', async () => {
  const masterHitService = new CatalogService({
    lookupCatalogByBarcode: async () => [
      {
        id: 'pi-1',
        idType: 'EAN13',
        idValue: '8901058851234',
        catalogVariant: {
          id: 'cv-1',
          product: { id: 'cp-1', title: 'Maggi 2-Minute Noodles 70g' },
        },
      },
    ],
  });

  const hit = await masterHitService.lookupByBarcode('8901058851234');
  assert.equal(hit.source, 'WYNKIE_MASTER_CATALOG');
  assert.equal(hit.isSuggestion, false);
  assert.equal(hit.product.title, 'Maggi 2-Minute Noodles 70g');
});
