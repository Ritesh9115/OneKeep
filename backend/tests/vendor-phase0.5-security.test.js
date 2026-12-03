// =========================================================================
// ONE KEEP / WYNKIE — Phase 0.5 Adversarial Vendor Security Test Suite
// Verifies tenant isolation, vendor role & permission RBAC, branch scoping,
// MFA governance, compliance KYC identity lock, idempotency, and zero-mutation
// guarantees across all 15 attack vectors + authorized vendor workflows.
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PassThrough } = require('stream');
const crypto = require('crypto');

const { setPrismaClient } = require('../src/infrastructure/prisma/client');
const { createTestToken } = require('../src/infrastructure/auth/supabaseAuth');
const { normalizeBusinessType, getBusinessCapabilities } = require('../src/modules/compliance/business-types');
const { evaluateVendorCompliance } = require('../src/modules/compliance/compliance-evaluator');

// Fixed deterministic UUIDs for seeded fixtures
const IDS = {
  // Users
  adminUser: '11111111-1111-4111-8111-111111111101',
  customerUser: '11111111-1111-4111-8111-111111111102',
  vendorAOwner: '11111111-1111-4111-8111-111111111103',
  vendorAManager: '11111111-1111-4111-8111-111111111104',
  vendorAStaff: '11111111-1111-4111-8111-111111111105',
  vendorBOwner: '11111111-1111-4111-8111-111111111106',
  multiVendorUser: '11111111-1111-4111-8111-111111111107',
  riderUser: '11111111-1111-4111-8111-111111111108',
  otherRiderUser: '11111111-1111-4111-8111-111111111109',

  // Vendors
  vendorA: '22222222-2222-4222-8222-222222222201',
  vendorB: '22222222-2222-4222-8222-222222222202',
  vendorPending: '22222222-2222-4222-8222-222222222203',

  // Branches
  branchA1: '33333333-3333-4333-8333-333333333301',
  branchA2: '33333333-3333-4333-8333-333333333302',
  branchB1: '33333333-3333-4333-8333-333333333303',

  // Entities
  categoryId: '44444444-4444-4444-8444-444444444401',
  listingA: '55555555-5555-4555-8555-555555555501',
  listingB: '55555555-5555-4555-8555-555555555502',
  variantA: '55555555-5555-4555-8555-555555555511',
  variantB: '55555555-5555-4555-8555-555555555512',
  payoutA: '66666666-6666-4666-8666-666666666601',
  payoutB: '66666666-6666-4666-8666-666666666602',
  settlementB: '66666666-6666-4666-8666-666666666612',
  payoutReqB: '66666666-6666-4666-8666-666666666622',
  orderParent: '77777777-7777-4777-8777-777777777700',
  suborderA1: '77777777-7777-4777-8777-777777777701',
  suborderA2: '77777777-7777-4777-8777-777777777702',
  suborderB1: '77777777-7777-4777-8777-777777777703',
  transferB: '88888888-8888-4888-8888-888888888802',
  importB: '88888888-8888-4888-8888-888888888812',
  reconcileB: '88888888-8888-4888-8888-888888888822',
  storyA: '99999999-9999-4999-8999-999999999901',
  storyB: '99999999-9999-4999-8999-999999999902',
  campaignA: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  campaignB: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  serviceListingA: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  serviceOfferingA: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  serviceBookingB: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
  rentalListingA: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  rentalOfferingA: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
  rentalBookingB: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
  reviewA: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
  membershipAStaff: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  membershipBStaff: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
  deliveryTaskA: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
  deliveryTaskB: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
  shipmentB: 'ffffffff-ffff-4fff-8fff-fffffffffff3',
  menuA: 'ffffffff-ffff-4fff-8fff-fffffffffff4',
  kotB: 'ffffffff-ffff-4fff-8fff-fffffffffff5',
  planPro: 'ffffffff-ffff-4fff-8fff-fffffffffff6',
  leadB: 'ffffffff-ffff-4fff-8fff-fffffffffff7',
  paymentIntentA: 'ffffffff-ffff-4fff-8fff-fffffffffff8',
};

function createSharedMockPrisma() {
  const stores = {
    users: new Map(),
    authSessions: new Map(),
    platformRoles: new Map(),
    userPlatformRoles: new Map(),
    vendors: new Map(),
    vendorBranches: new Map(),
    vendorRoles: new Map(),
    vendorMemberships: new Map(),
    vendorMemberBranchScopes: new Map(),
    categories: new Map(),
    vendorListings: new Map(),
    listingVariants: new Map(),
    inventoryBalances: new Map(),
    inventoryMovements: new Map(),
    inventoryReservations: new Map(),
    stockTransfers: new Map(),
    bulkInventoryImports: new Map(),
    inventoryReconciliations: new Map(),
    orders: new Map(),
    vendorOrders: new Map(),
    returnRequests: new Map(),
    shipments: new Map(),
    deliveryTasks: new Map(),
    deliveryTrackingEvents: new Map(),
    deliveryFeeRules: new Map(),
    vendorPayoutAccounts: new Map(),
    settlementBatches: new Map(),
    payoutRequests: new Map(),
    financialLedgerEntries: new Map(),
    invoices: new Map(),
    creditNotes: new Map(),
    paymentIntents: new Map(),
    paymentDisputes: new Map(),
    restaurantMenus: new Map(),
    restaurantMenuItems: new Map(),
    kitchenOrderTickets: new Map(),
    subscriptionPlans: new Map(),
    vendorSubscriptions: new Map(),
    listingBranchPrices: new Map(),
    serviceOfferings: new Map(),
    serviceAvailabilitySlots: new Map(),
    serviceBookings: new Map(),
    serviceQuotations: new Map(),
    rentalOfferings: new Map(),
    rentalAssets: new Map(),
    rentalBookings: new Map(),
    rentalInspections: new Map(),
    stories: new Map(),
    reviews: new Map(),
    reviewResponses: new Map(),
    adCampaigns: new Map(),
    adSpendLedgers: new Map(),
    adSpendEvents: new Map(),
    verifiedLeads: new Map(),
    rentalDeposits: new Map(),
    verifiedReviews: new Map(),
    reviewResponses: new Map(),
    complianceRules: new Map(),
    vendorComplianceDocuments: new Map(),
    vendorLedgerEntries: new Map(),
    securityAuditLogs: new Map(),
    outboxEvents: new Map(),
  };

  function matchWhere(item, where = {}) {
    if (!where || typeof where !== 'object') return true;
    for (const [k, v] of Object.entries(where)) {
      if (v === undefined) continue;
      if (k === 'OR' && Array.isArray(v)) {
        if (!v.some((sub) => matchWhere(item, sub))) return false;
        continue;
      }
      if (k === 'AND' && Array.isArray(v)) {
        if (!v.every((sub) => matchWhere(item, sub))) return false;
        continue;
      }
      if (k === 'branchId_listingVariantId' && v && typeof v === 'object') {
        if (item.branchId !== v.branchId || item.listingVariantId !== v.listingVariantId) return false;
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)) {
        if ('in' in v && Array.isArray(v.in)) {
          if (!v.in.includes(item[k])) return false;
          continue;
        }
        if ('lt' in v) {
          if (!(item[k] < v.lt)) return false;
          continue;
        }
        if ('lte' in v) {
          if (!(item[k] <= v.lte)) return false;
          continue;
        }
        if ('gt' in v) {
          if (!(item[k] > v.gt)) return false;
          continue;
        }
        if ('not' in v) {
          if (item[k] === v.not) return false;
          continue;
        }
        // nested relation filter (e.g., listing: { vendorId })
        if (k === 'listing' && v.vendorId) {
          const listing = stores.vendorListings.get(item.listingId);
          if (!listing || listing.vendorId !== v.vendorId) return false;
          continue;
        }
      }
      if (item[k] !== v) return false;
    }
    return true;
  }

  function makeCrud(map, idPrefix, extra = {}) {
    return {
      findUnique: async ({ where, include } = {}) => {
        let found = null;
        if (where?.id) found = map.get(where.id) || null;
        else {
          for (const row of map.values()) {
            if (matchWhere(row, where)) { found = row; break; }
          }
        }
        if (!found) return null;
        return extra.hydrate ? extra.hydrate({ ...found }, include) : { ...found };
      },
      findFirst: async ({ where, include } = {}) => {
        for (const row of map.values()) {
          if (matchWhere(row, where)) {
            return extra.hydrate ? extra.hydrate({ ...row }, include) : { ...row };
          }
        }
        return null;
      },
      findMany: async ({ where, include, take, skip = 0 } = {}) => {
        const list = [];
        for (const row of map.values()) {
          if (matchWhere(row, where)) {
            list.push(extra.hydrate ? extra.hydrate({ ...row }, include) : { ...row });
          }
        }
        return take !== undefined ? list.slice(skip, skip + take) : list.slice(skip);
      },
      count: async ({ where } = {}) => {
        let c = 0;
        for (const row of map.values()) {
          if (matchWhere(row, where)) c++;
        }
        return c;
      },
      create: async ({ data, include } = {}) => {
        const id = data.id || `${idPrefix}-${crypto.randomUUID()}`;
        const row = { id, ...data, createdAt: data.createdAt || new Date(), updatedAt: new Date() };
        map.set(id, row);
        return extra.hydrate ? extra.hydrate({ ...row }, include) : { ...row };
      },
      update: async ({ where, data, include } = {}) => {
        let key = where?.id;
        let existing = key ? map.get(key) : null;
        if (!existing) {
          for (const [k, row] of map.entries()) {
            if (matchWhere(row, where)) { key = k; existing = row; break; }
          }
        }
        if (!existing) {
          const err = new Error('Record not found');
          err.code = 'P2025';
          throw err;
        }
        const updated = { ...existing, ...data, updatedAt: new Date() };
        map.set(key, updated);
        return extra.hydrate ? extra.hydrate({ ...updated }, include) : { ...updated };
      },
      updateMany: async ({ where, data } = {}) => {
        let count = 0;
        for (const [k, row] of map.entries()) {
          if (matchWhere(row, where)) {
            map.set(k, { ...row, ...data, updatedAt: new Date() });
            count++;
          }
        }
        return { count };
      },
      delete: async ({ where } = {}) => {
        const existing = map.get(where?.id);
        if (!existing) {
          const err = new Error('Record not found');
          err.code = 'P2025';
          throw err;
        }
        map.delete(where.id);
        return existing;
      },
    };
  }

  const client = {
    _stores: stores,
    $transaction: async (fnOrArr) => {
      if (typeof fnOrArr === 'function') return fnOrArr(client);
      return Promise.all(fnOrArr);
    },
    $executeRaw: async (query, ...params) => {
      const qStr = String(query && query.raw ? query.raw.join(' ') : query);
      if (qStr.includes('UPDATE inventory_balances')) {
        const delta = Number(params[0] ?? 0);
        const branchId = params[1];
        const variantId = params[2];
        for (const [k, bal] of stores.inventoryBalances.entries()) {
          if ((!branchId || bal.branchId === branchId) && (!variantId || bal.listingVariantId === variantId)) {
            stores.inventoryBalances.set(k, {
              ...bal,
              onHandQty: Number(bal.onHandQty || 0) + delta,
            });
            return 1;
          }
        }
        return 0;
      }
      return 0;
    },
    $queryRaw: async () => [],
    user: {
      findUnique: async ({ where }) => {
        let u = where?.id ? stores.users.get(where.id) : null;
        if (!u && where?.email) {
          for (const cand of stores.users.values()) {
            if (cand.email === where.email) { u = cand; break; }
          }
        }
        if (!u) return null;

        const platformRoles = Array.from(stores.userPlatformRoles.values())
          .filter((upr) => upr.userId === u.id && upr.isActive)
          .map((upr) => {
            const role = stores.platformRoles.get(upr.roleId);
            return { ...upr, role: role ? { ...role, permissions: role.permissions || [] } : null };
          });

        const vendorMemberships = Array.from(stores.vendorMemberships.values())
          .filter((m) => m.userId === u.id && m.status === 'ACTIVE')
          .map((m) => {
            const vendor = stores.vendors.get(m.vendorId);
            const vendorRole = stores.vendorRoles.get(m.vendorRoleId) || m.vendorRole;
            const branchScopes = Array.from(stores.vendorMemberBranchScopes.values())
              .filter((bs) => bs.membershipId === m.id && bs.isActive);
            return {
              ...m,
              vendor: vendor || null,
              vendorRole: vendorRole || null,
              branchScopes,
            };
          });

        return {
          ...u,
          userProfile: u.userProfile || null,
          platformRoles,
          vendorMemberships,
        };
      },
    },
    authSession: makeCrud(stores.authSessions, 'sess'),
    platformRole: makeCrud(stores.platformRoles, 'pr'),
    userPlatformRole: makeCrud(stores.userPlatformRoles, 'upr'),
    vendor: makeCrud(stores.vendors, 'ven', {
      hydrate: (row) => ({
        ...row,
        branches: Array.from(stores.vendorBranches.values()).filter((b) => b.vendorId === row.id),
        memberships: Array.from(stores.vendorMemberships.values())
          .filter((m) => m.vendorId === row.id)
          .map((m) => ({
            ...m,
            user: stores.users.get(m.userId) || null,
            vendorRole: stores.vendorRoles.get(m.vendorRoleId) || m.vendorRole || null,
          })),
        complianceDocuments: Array.from(stores.vendorComplianceDocuments.values()).filter((d) => d.vendorId === row.id),
      }),
    }),
    vendorBranch: makeCrud(stores.vendorBranches, 'br', {
      hydrate: (row) => ({ ...row, vendor: stores.vendors.get(row.vendorId) || null }),
    }),
    vendorRole: makeCrud(stores.vendorRoles, 'vr'),
    vendorMembership: makeCrud(stores.vendorMemberships, 'vm', {
      hydrate: (row) => ({
        ...row,
        vendor: stores.vendors.get(row.vendorId) || null,
        vendorRole: stores.vendorRoles.get(row.vendorRoleId) || row.vendorRole || null,
        branchScopes: Array.from(stores.vendorMemberBranchScopes.values()).filter((bs) => bs.membershipId === row.id),
      }),
    }),
    vendorMemberBranchScope: makeCrud(stores.vendorMemberBranchScopes, 'vmbs'),
    category: makeCrud(stores.categories, 'cat'),
    vendorListing: makeCrud(stores.vendorListings, 'lst', {
      hydrate: (row) => ({
        ...row,
        vendor: stores.vendors.get(row.vendorId) || null,
        variants: Array.from(stores.listingVariants.values()).filter((v) => v.listingId === row.id),
        media: [],
        attributeValues: [],
      }),
    }),
    listingVariant: makeCrud(stores.listingVariants, 'var', {
      hydrate: (row) => ({
        ...row,
        listing: stores.vendorListings.get(row.listingId) || null,
      }),
    }),
    inventoryBalance: makeCrud(stores.inventoryBalances, 'ib'),
    inventoryMovement: makeCrud(stores.inventoryMovements, 'im'),
    inventoryReservation: makeCrud(stores.inventoryReservations, 'res'),
    stockTransfer: makeCrud(stores.stockTransfers, 'st'),
    importJob: makeCrud(stores.bulkInventoryImports, 'imp'),
    bulkInventoryImport: makeCrud(stores.bulkInventoryImports, 'imp'),
    inventoryReconciliationRecord: makeCrud(stores.inventoryReconciliations, 'rec'),
    inventoryReconciliation: makeCrud(stores.inventoryReconciliations, 'rec'),
    order: makeCrud(stores.orders, 'ord'),
    vendorOrder: makeCrud(stores.vendorOrders, 'vo', {
      hydrate: (row) => ({
        ...row,
        order: stores.orders.get(row.orderId) || null,
        branch: stores.vendorBranches.get(row.branchId) || null,
        items: [],
      }),
    }),
    returnRequest: makeCrud(stores.returnRequests, 'ret', {
      hydrate: (row) => ({
        ...row,
        vendorOrder: stores.vendorOrders.get(row.vendorOrderId) || null,
      }),
    }),
    shipment: makeCrud(stores.shipments, 'shp'),
    vendorPayoutAccount: makeCrud(stores.vendorPayoutAccounts, 'pa'),
    settlementBatch: makeCrud(stores.settlementBatches, 'sb'),
    payoutRequest: makeCrud(stores.payoutRequests, 'po'),
    financialLedgerEntry: makeCrud(stores.financialLedgerEntries, 'le'),
    invoice: makeCrud(stores.invoices, 'inv'),
    serviceOffering: makeCrud(stores.serviceOfferings, 'so', {
      hydrate: (row) => ({
        ...row,
        listing: stores.vendorListings.get(row.listingId) || null,
      }),
    }),
    serviceAvailabilitySlot: makeCrud(stores.serviceAvailabilitySlots, 'sas'),
    serviceBooking: makeCrud(stores.serviceBookings, 'sbk'),
    serviceQuotation: makeCrud(stores.serviceQuotations, 'sq'),
    rentalOffering: makeCrud(stores.rentalOfferings, 'ro', {
      hydrate: (row) => ({
        ...row,
        listing: stores.vendorListings.get(row.listingId) || null,
      }),
    }),
    rentalAsset: makeCrud(stores.rentalAssets, 'ra'),
    rentalBooking: makeCrud(stores.rentalBookings, 'rbk'),
    rentalDeposit: makeCrud(stores.rentalDeposits, 'rdep'),
    rentalInspection: makeCrud(stores.rentalInspections, 'rin'),
    story: makeCrud(stores.stories, 'sty'),
    verifiedReview: makeCrud(stores.verifiedReviews, 'rev', {
      hydrate: (row) => ({
        ...row,
        reviewer: stores.users.get(row.reviewerUserId) || null,
        listing: stores.vendorListings.get(row.vendorListingId) || null,
        response: Array.from(stores.reviewResponses.values()).find((r) => r.reviewId === row.id) || null,
      }),
    }),
    review: makeCrud(stores.reviews, 'rev', {
      hydrate: (row) => ({
        ...row,
        responses: Array.from(stores.reviewResponses.values()).filter((r) => r.reviewId === row.id),
      }),
    }),
    reviewResponse: makeCrud(stores.reviewResponses, 'rr'),
    adCampaign: makeCrud(stores.adCampaigns, 'cmp'),
    adSpendLedger: {
      findUnique: async ({ where }) => {
        if (where?.campaignId_eventDate) {
          const k = `${where.campaignId_eventDate.campaignId}:${new Date(where.campaignId_eventDate.eventDate).toISOString().split('T')[0]}`;
          return stores.adSpendLedgers.get(k) || null;
        }
        return null;
      },
      create: async ({ data }) => {
        const dateStr = new Date(data.eventDate).toISOString().split('T')[0];
        const k = `${data.campaignId}:${dateStr}`;
        const row = { id: `asl-${crypto.randomUUID()}`, ...data, createdAt: new Date(), updatedAt: new Date() };
        stores.adSpendLedgers.set(k, row);
        return row;
      },
      update: async ({ where, data }) => {
        const k = `${where.campaignId_eventDate.campaignId}:${new Date(where.campaignId_eventDate.eventDate).toISOString().split('T')[0]}`;
        const existing = stores.adSpendLedgers.get(k) || { impressionsCount: 0, clicksCount: 0, conversionsCount: 0 };
        const updated = {
          ...existing,
          impressionsCount: existing.impressionsCount + (data.impressionsCount?.increment || 0),
          clicksCount: existing.clicksCount + (data.clicksCount?.increment || 0),
          conversionsCount: existing.conversionsCount + (data.conversionsCount?.increment || 0),
          spendAmount: data.spendAmount ?? existing.spendAmount,
          updatedAt: new Date(),
        };
        stores.adSpendLedgers.set(k, updated);
        return updated;
      },
    },
    adSpendEvent: makeCrud(stores.adSpendEvents, 'ase'),
    verifiedLead: makeCrud(stores.verifiedLeads, 'lead'),
    complianceRule: makeCrud(stores.complianceRules, 'cr'),
    vendorComplianceDocument: makeCrud(stores.vendorComplianceDocuments, 'vcd'),
    vendorLedgerEntry: makeCrud(stores.vendorLedgerEntries, 'vle'),
    securityAuditLog: makeCrud(stores.securityAuditLogs, 'sal'),
    outboxEvent: makeCrud(stores.outboxEvents, 'ob'),
    transactionalOutboxEvent: makeCrud(stores.outboxEvents, 'ob'),
    deliveryTask: makeCrud(stores.deliveryTasks, 'dt', {
      hydrate: (row) => ({
        ...row,
        shipment: row.shipment || stores.shipments.get(row.shipmentId) || null,
        branch: stores.vendorBranches.get(row.branchId) || null,
        trackingEvents: [],
      }),
    }),
    deliveryTrackingEvent: makeCrud(stores.deliveryTrackingEvents, 'dte'),
    deliveryFeeRule: makeCrud(stores.deliveryFeeRules, 'dfr'),
    creditNote: makeCrud(stores.creditNotes, 'cn'),
    paymentIntent: makeCrud(stores.paymentIntents, 'pi'),
    paymentDispute: makeCrud(stores.paymentDisputes, 'pd'),
    restaurantMenu: makeCrud(stores.restaurantMenus, 'rm'),
    restaurantMenuItem: makeCrud(stores.restaurantMenuItems, 'rmi'),
    kitchenOrderTicket: makeCrud(stores.kitchenOrderTickets, 'kot'),
    subscriptionPlan: makeCrud(stores.subscriptionPlans, 'sp'),
    vendorSubscription: makeCrud(stores.vendorSubscriptions, 'vs'),
    listingBranchPricing: makeCrud(stores.listingBranchPrices, 'lbp'),
  };

  return client;
}

const mockPrisma = createSharedMockPrisma();
// Inject mockPrisma BEFORE requiring createApp() so singletons bind cleanly to in-memory stores
setPrismaClient(mockPrisma);

const { createApp } = require('../src/app');

function dispatch(app, options = {}) {
  return new Promise((resolve) => {
    const { method = 'GET', url = '/', headers = {}, body = null } = options;
    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;

    const formattedHeaders = {
      host: 'localhost',
      'x-forwarded-for':
        options.headers?.['x-forwarded-for'] ||
        `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`,
      ...headers,
    };

    let bodyBuffer = null;
    if (body !== null && body !== undefined) {
      bodyBuffer = typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
      formattedHeaders['content-type'] = formattedHeaders['content-type'] || 'application/json';
      formattedHeaders['content-length'] = bodyBuffer.length;
    }
    req.headers = formattedHeaders;

    const resSocket = new PassThrough();
    const res = new http.ServerResponse(req);
    res.assignSocket(resSocket);

    let rawOutput = '';
    resSocket.on('data', (chunk) => {
      rawOutput += chunk.toString();
    });

    res.on('finish', () => {
      const idx = rawOutput.indexOf('\r\n\r\n');
      const resBody = idx !== -1 ? rawOutput.substring(idx + 4) : rawOutput;
      resolve({
        statusCode: res.statusCode,
        headers: res.getHeaders(),
        body: resBody,
        json: () => {
          try {
            return JSON.parse(resBody);
          } catch {
            return null;
          }
        },
      });
    });

    if (bodyBuffer) req.push(bodyBuffer);
    req.push(null);
    app.handle(req, res);
  });
}

function makePerms(keys) {
  return keys.map((k, idx) => ({
    permission: { id: `perm-${idx}-${k}`, permissionKey: k, isActive: true },
  }));
}

function seedWorld() {
  for (const m of Object.values(mockPrisma._stores)) m.clear();
  const s = mockPrisma._stores;

  // 1. Platform Roles
  s.platformRoles.set('pr-core', { id: 'pr-core', roleCode: 'CORE_ADMIN', name: 'Core Admin', isActive: true, permissions: [] });
  s.platformRoles.set('pr-cust', { id: 'pr-cust', roleCode: 'CUSTOMER', name: 'Customer', isActive: true, permissions: [] });
  s.platformRoles.set('pr-rider', { id: 'pr-rider', roleCode: 'DELIVERY_AGENT', name: 'Delivery Agent', isActive: true, permissions: [] });

  // 2. Vendor Roles (with realistic seed.js permission allowlists)
  s.vendorRoles.set('vr-owner', {
    id: 'vr-owner',
    roleCode: 'VENDOR_OWNER',
    name: 'Vendor Owner',
    isOwnerRole: true,
    isActive: true,
    permissions: makePerms([
      'vendor:store:manage', 'vendor:branch:create', 'vendor:branch:operate', 'vendor:staff:invite',
      'vendor:listing:create', 'vendor:listing:publish', 'vendor:price:update',
      'vendor:inventory:view', 'vendor:inventory:adjust', 'vendor:inventory:transfer',
      'vendor:pos:operate', 'vendor:import:execute',
    ]),
  });
  s.vendorRoles.set('vr-manager', {
    id: 'vr-manager',
    roleCode: 'VENDOR_MANAGER',
    name: 'Branch Manager',
    isOwnerRole: false,
    isActive: true,
    permissions: makePerms([
      'vendor:store:manage', 'vendor:branch:operate', 'vendor:staff:invite',
      'vendor:listing:create', 'vendor:listing:publish', 'vendor:price:update',
      'vendor:inventory:view', 'vendor:inventory:adjust', 'vendor:inventory:transfer',
      'vendor:pos:operate', 'vendor:import:execute',
    ]),
  });
  // Branch staff intentionally lacks vendor:staff:invite, vendor:store:manage, vendor:import:execute, vendor:inventory:transfer
  s.vendorRoles.set('vr-staff', {
    id: 'vr-staff',
    roleCode: 'VENDOR_STAFF',
    name: 'Branch Staff',
    isOwnerRole: false,
    isActive: true,
    permissions: makePerms(['vendor:listing:create', 'vendor:inventory:view', 'vendor:inventory:adjust']),
  });

  // 3. Users
  for (const [id, email] of [
    [IDS.adminUser, 'admin@wynkie.in'],
    [IDS.customerUser, 'customer@wynkie.in'],
    [IDS.vendorAOwner, 'owner.a@wynkie.in'],
    [IDS.vendorAManager, 'manager.a@wynkie.in'],
    [IDS.vendorAStaff, 'staff.a@wynkie.in'],
    [IDS.vendorBOwner, 'owner.b@wynkie.in'],
    [IDS.multiVendorUser, 'multi@wynkie.in'],
    [IDS.riderUser, 'rider1@wynkie.in'],
    [IDS.otherRiderUser, 'rider2@wynkie.in'],
  ]) {
    s.users.set(id, { id, email, phoneNumber: '+919800000000', isActive: true, isSuspended: false, status: 'ACTIVE' });
  }

  s.userPlatformRoles.set('upr-admin', { id: 'upr-admin', userId: IDS.adminUser, roleId: 'pr-core', isActive: true });
  s.userPlatformRoles.set('upr-cust', { id: 'upr-cust', userId: IDS.customerUser, roleId: 'pr-cust', isActive: true });
  s.userPlatformRoles.set('upr-rider1', { id: 'upr-rider1', userId: IDS.riderUser, roleId: 'pr-rider', isActive: true });
  s.userPlatformRoles.set('upr-rider2', { id: 'upr-rider2', userId: IDS.otherRiderUser, roleId: 'pr-rider', isActive: true });

  // 4. Vendors (A = VERIFIED & ACTIVE, B = VERIFIED & ACTIVE, pending = PENDING_VERIFICATION)
  s.vendors.set(IDS.vendorA, {
    id: IDS.vendorA,
    slug: 'vendor-alpha',
    tradeName: 'Alpha Fresh Mart',
    legalName: 'Alpha Retail Pvt Ltd',
    businessType: 'GROCERY',
    taxIdentifier: '29ABCDE1234F1Z5',
    status: 'ACTIVE',
    verificationStatus: 'VERIFIED',
    isVerified: true,
  });
  s.vendors.set(IDS.vendorB, {
    id: IDS.vendorB,
    slug: 'vendor-beta',
    tradeName: 'Beta Electronics',
    legalName: 'Beta Tech LLP',
    businessType: 'RETAIL',
    taxIdentifier: '29ZYXWV9876G1Z2',
    status: 'ACTIVE',
    verificationStatus: 'VERIFIED',
    isVerified: true,
  });
  s.vendors.set(IDS.vendorPending, {
    id: IDS.vendorPending,
    slug: 'vendor-gamma-pending',
    tradeName: 'Gamma Pharmacy Draft',
    legalName: 'Gamma Meds Pvt Ltd',
    businessType: 'PHARMACY',
    taxIdentifier: '29QWER1234T1Z8',
    status: 'PENDING_VERIFICATION',
    verificationStatus: 'PENDING',
    isVerified: false,
  });

  // 5. Branches
  s.vendorBranches.set(IDS.branchA1, { id: IDS.branchA1, vendorId: IDS.vendorA, branchName: 'Alpha Indiranagar', isActive: true });
  s.vendorBranches.set(IDS.branchA2, { id: IDS.branchA2, vendorId: IDS.vendorA, branchName: 'Alpha Koramangala', isActive: true });
  s.vendorBranches.set(IDS.branchB1, { id: IDS.branchB1, vendorId: IDS.vendorB, branchName: 'Beta HSR', isActive: true });

  // 6. Memberships (Vendor A Owner, Manager, Branch-restricted Staff; Vendor B Owner; Pending Owner; Multi-vendor owner)
  s.vendorMemberships.set('vm-a-owner', { id: 'vm-a-owner', userId: IDS.vendorAOwner, vendorId: IDS.vendorA, vendorRoleId: 'vr-owner', status: 'ACTIVE', isAllBranches: true });
  s.vendorMemberships.set('vm-p-owner', { id: 'vm-p-owner', userId: IDS.vendorAOwner, vendorId: IDS.vendorPending, vendorRoleId: 'vr-owner', status: 'ACTIVE', isAllBranches: true });
  s.vendorMemberships.set('vm-a-mgr', { id: 'vm-a-mgr', userId: IDS.vendorAManager, vendorId: IDS.vendorA, vendorRoleId: 'vr-manager', status: 'ACTIVE', isAllBranches: true });
  s.vendorMemberships.set(IDS.membershipAStaff, {
    id: IDS.membershipAStaff,
    userId: IDS.vendorAStaff,
    vendorId: IDS.vendorA,
    vendorRoleId: 'vr-staff',
    status: 'ACTIVE',
    isAllBranches: false,
  });
  s.vendorMemberBranchScopes.set('vmbs-a1', {
    id: 'vmbs-a1',
    membershipId: IDS.membershipAStaff,
    branchId: IDS.branchA1, // Only A1, NOT A2 or B1
    isActive: true,
  });
  s.vendorMemberships.set('vm-b-owner', { id: 'vm-b-owner', userId: IDS.vendorBOwner, vendorId: IDS.vendorB, vendorRoleId: 'vr-owner', status: 'ACTIVE', isAllBranches: true });
  s.vendorMemberships.set(IDS.membershipBStaff, {
    id: IDS.membershipBStaff,
    userId: IDS.customerUser,
    vendorId: IDS.vendorB,
    vendorRoleId: 'vr-staff',
    status: 'INVITED',
    isAllBranches: false,
  });
  s.vendorMemberships.set('vm-multi-a', { id: 'vm-multi-a', userId: IDS.multiVendorUser, vendorId: IDS.vendorA, vendorRoleId: 'vr-owner', status: 'ACTIVE', isAllBranches: true });
  s.vendorMemberships.set('vm-multi-b', { id: 'vm-multi-b', userId: IDS.multiVendorUser, vendorId: IDS.vendorB, vendorRoleId: 'vr-owner', status: 'ACTIVE', isAllBranches: true });

  // 7. Categories, Listings, Variants & Inventory
  s.categories.set(IDS.categoryId, { id: IDS.categoryId, name: 'Groceries', slug: 'groceries', verticalType: 'PRODUCT', depth: 1, isActive: true });
  s.vendorListings.set(IDS.listingA, {
    id: IDS.listingA, vendorId: IDS.vendorA, categoryId: IDS.categoryId,
    title: 'Organic Almonds 500g', slug: 'organic-almonds', listingStatus: 'PUBLISHED', isActive: true,
  });
  s.vendorListings.set(IDS.listingB, {
    id: IDS.listingB, vendorId: IDS.vendorB, categoryId: IDS.categoryId,
    title: 'USB-C Hub Pro', slug: 'usbc-hub-pro', listingStatus: 'PUBLISHED', isActive: true,
  });
  s.vendorListings.set(IDS.serviceListingA, {
    id: IDS.serviceListingA, vendorId: IDS.vendorA, categoryId: IDS.categoryId,
    title: 'AC Deep Cleaning Service', slug: 'ac-cleaning', listingStatus: 'PUBLISHED', isActive: true,
  });
  s.vendorListings.set(IDS.rentalListingA, {
    id: IDS.rentalListingA, vendorId: IDS.vendorA, categoryId: IDS.categoryId,
    title: 'DSLR Camera Kit Rental', slug: 'dslr-rental', listingStatus: 'PUBLISHED', isActive: true,
  });

  s.listingVariants.set(IDS.variantA, {
    id: IDS.variantA, listingId: IDS.listingA, vendorSku: 'ALMOND-500', variantTitle: '500g',
    mrp: '600.00', sellingPrice: '520.00', isActive: true,
  });
  s.listingVariants.set(IDS.variantB, {
    id: IDS.variantB, listingId: IDS.listingB, vendorSku: 'HUB-USB-C', variantTitle: 'Standard',
    mrp: '2500.00', sellingPrice: '1999.00', isActive: true,
  });

  s.inventoryBalances.set('ib-a1', {
    id: 'ib-a1', branchId: IDS.branchA1, listingVariantId: IDS.variantA,
    onHandQty: 25, reservedQty: 2, transferReservedQty: 0, damagedQty: 0, reorderLevel: 5,
  });
  s.inventoryBalances.set('ib-b1', {
    id: 'ib-b1', branchId: IDS.branchB1, listingVariantId: IDS.variantB,
    onHandQty: 15, reservedQty: 0, transferReservedQty: 0, damagedQty: 0, reorderLevel: 3,
  });

  s.stockTransfers.set(IDS.transferB, {
    id: IDS.transferB, vendorId: IDS.vendorB, fromBranchId: IDS.branchB1, toBranchId: IDS.branchB1,
    status: 'REQUESTED', notes: 'Vendor B internal',
  });
  s.bulkInventoryImports.set(IDS.importB, {
    id: IDS.importB, vendorId: IDS.vendorB, branchId: IDS.branchB1, status: 'PREVIEWED', totalRows: 2,
  });
  s.inventoryReconciliations.set(IDS.reconcileB, {
    id: IDS.reconcileB, vendorId: IDS.vendorB, branchId: IDS.branchB1, status: 'OPEN', discrepancyQty: -2,
  });

  // 8. Orders, Returns, Shipments & Finance
  s.orders.set(IDS.orderParent, { id: IDS.orderParent, customerId: IDS.customerUser, orderNumber: 'ORD-1001', status: 'PLACED' });
  s.vendorOrders.set(IDS.suborderA1, {
    id: IDS.suborderA1, orderId: IDS.orderParent, vendorId: IDS.vendorA, branchId: IDS.branchA1, status: 'PLACED', subtotalAmount: '520.00',
  });
  s.vendorOrders.set(IDS.suborderA2, {
    id: IDS.suborderA2, orderId: IDS.orderParent, vendorId: IDS.vendorA, branchId: IDS.branchA2, status: 'PLACED', subtotalAmount: '520.00',
  });
  s.vendorOrders.set(IDS.suborderB1, {
    id: IDS.suborderB1, orderId: IDS.orderParent, vendorId: IDS.vendorB, branchId: IDS.branchB1, status: 'PLACED', subtotalAmount: '1999.00',
  });

  s.vendorPayoutAccounts.set(IDS.payoutA, {
    id: IDS.payoutA, vendorId: IDS.vendorA, accountHolderName: 'Alpha Retail', bankName: 'HDFC',
    accountNumberMasked: 'XXXXXX1234', ifscCode: 'HDFC0000123', isPrimary: true,
  });
  s.vendorPayoutAccounts.set(IDS.payoutB, {
    id: IDS.payoutB, vendorId: IDS.vendorB, accountHolderName: 'Beta Tech', bankName: 'ICICI',
    accountNumberMasked: 'XXXXXX9999', ifscCode: 'ICIC0000999', isPrimary: false,
  });
  s.settlementBatches.set(IDS.settlementB, {
    id: IDS.settlementB, vendorId: IDS.vendorB, status: 'PENDING', netAmount: '5000.00', currency: 'INR',
  });
  s.payoutRequests.set(IDS.payoutReqB, {
    id: IDS.payoutReqB, vendorId: IDS.vendorB, payoutAccountId: IDS.payoutB, status: 'REQUESTED', amount: '5000.00',
  });

  // 9. Stories, Advertising Campaigns, Services, Rentals & Reviews
  s.stories.set(IDS.storyA, {
    id: IDS.storyA, authorUserId: IDS.vendorAOwner, authorVendorId: IDS.vendorA,
    mediaUrl: 'https://cdn.example.com/a.jpg', isActive: true, expiresAt: new Date(Date.now() + 3600_000),
  });
  s.stories.set(IDS.storyB, {
    id: IDS.storyB, authorUserId: IDS.vendorBOwner, authorVendorId: IDS.vendorB,
    mediaUrl: 'https://cdn.example.com/b.jpg', isActive: true, expiresAt: new Date(Date.now() + 3600_000),
  });

  s.adCampaigns.set(IDS.campaignA, {
    id: IDS.campaignA, vendorId: IDS.vendorA, campaignName: 'Alpha Diwali Sale',
    status: 'ACTIVE', dailyBudget: '500.00', totalBudget: '5000.00', spentAmount: '0.00',
    startDate: new Date(Date.now() - 86400_000), endDate: new Date(Date.now() + 86400_000),
  });
  s.adCampaigns.set(IDS.campaignB, {
    id: IDS.campaignB, vendorId: IDS.vendorB, campaignName: 'Beta Tech Promo',
    status: 'ACTIVE', dailyBudget: '500.00', totalBudget: '5000.00', spentAmount: '0.00',
    startDate: new Date(Date.now() - 86400_000), endDate: new Date(Date.now() + 86400_000),
  });

  s.serviceOfferings.set(IDS.serviceOfferingA, {
    id: IDS.serviceOfferingA, vendorId: IDS.vendorA, listingId: IDS.serviceListingA, pricingModel: 'FIXED', durationMinutes: 60,
  });
  s.serviceBookings.set(IDS.serviceBookingB, {
    id: IDS.serviceBookingB, serviceOfferingId: IDS.serviceOfferingA, vendorId: IDS.vendorB,
    branchId: IDS.branchB1, customerId: IDS.customerUser, status: 'PENDING',
  });

  s.vendorComplianceDocuments.set('vcd-pending-pan', {
    id: 'vcd-pending-pan',
    vendorId: IDS.vendorPending,
    documentType: 'PAN_CARD',
    status: 'VERIFIED',
  });
  s.vendorComplianceDocuments.set('vcd-pending-drug', {
    id: 'vcd-pending-drug',
    vendorId: IDS.vendorPending,
    documentType: 'DRUG_LICENSE',
    status: 'VERIFIED',
  });
  s.vendorComplianceDocuments.set('vcd-pending-gst', {
    id: 'vcd-pending-gst',
    vendorId: IDS.vendorPending,
    documentType: 'GSTIN_CERTIFICATE',
    status: 'VERIFIED',
  });
  s.vendorComplianceDocuments.set('vcd-pending-addr', {
    id: 'vcd-pending-addr',
    vendorId: IDS.vendorPending,
    documentType: 'BUSINESS_ADDRESS_PROOF',
    status: 'VERIFIED',
  });

  s.rentalOfferings.set(IDS.rentalOfferingA, {
    id: IDS.rentalOfferingA, vendorId: IDS.vendorA, listingId: IDS.rentalListingA, billingCycle: 'DAILY', ratePerCycle: '800.00',
  });
  s.rentalBookings.set(IDS.rentalBookingB, {
    id: IDS.rentalBookingB, rentalOfferingId: IDS.rentalOfferingA, vendorId: IDS.vendorB,
    branchId: IDS.branchB1, customerId: IDS.customerUser, status: 'RESERVED', securityDepositStatus: 'HELD',
  });
  s.rentalDeposits.set(IDS.rentalBookingB, {
    id: IDS.rentalBookingB,
    rentalBookingId: IDS.rentalBookingB,
    vendorId: IDS.vendorB,
    heldAmount: '2000.00',
    deductedAmount: '0.00',
    refundedAmount: '0.00',
    depositStatus: 'HELD',
    rentalBooking: s.rentalBookings.get(IDS.rentalBookingB),
  });

  s.verifiedReviews.set(IDS.reviewA, {
    id: IDS.reviewA, vendorId: IDS.vendorA, vendorListingId: IDS.listingA,
    reviewerUserId: IDS.customerUser, ratingValue: 5, reviewText: 'Great quality', status: 'PUBLISHED', deletedAt: null,
  });

  // 10. Delivery, Restaurant, Subscriptions, Leads & Payments fixtures
  const shpA = {
    id: 'ffffffff-ffff-4fff-8fff-fffffffffff0',
    vendorOrderId: IDS.suborderA1,
    carrierCode: 'WYNKIE_FLEET',
    trackingNumber: 'TRK-A-001',
    status: 'PREPARED',
    vendorOrder: { ...s.vendorOrders.get(IDS.suborderA1), fulfillmentStatus: 'READY_FOR_PICKUP' },
  };
  const shpB = {
    id: IDS.shipmentB,
    vendorOrderId: IDS.suborderB1,
    carrierCode: 'WYNKIE_FLEET',
    trackingNumber: 'TRK-B-001',
    status: 'PREPARED',
    vendorOrder: { ...s.vendorOrders.get(IDS.suborderB1), fulfillmentStatus: 'READY_FOR_PICKUP' },
  };
  s.shipments.set(shpA.id, shpA);
  s.shipments.set(shpB.id, shpB);

  s.deliveryTasks.set(IDS.deliveryTaskA, {
    id: IDS.deliveryTaskA,
    taskNumber: 'TSK-A-001',
    shipmentId: shpA.id,
    shipment: shpA,
    branchId: IDS.branchA1,
    vendorOrderId: IDS.suborderA1,
    assignedRiderId: IDS.riderUser,
    taskStatus: 'ASSIGNED',
    trackingEvents: [],
  });
  s.deliveryTasks.set(IDS.deliveryTaskB, {
    id: IDS.deliveryTaskB,
    taskNumber: 'TSK-B-001',
    shipmentId: shpB.id,
    shipment: shpB,
    branchId: IDS.branchB1,
    vendorOrderId: IDS.suborderB1,
    assignedRiderId: IDS.riderUser,
    taskStatus: 'ASSIGNED',
    trackingEvents: [],
  });

  s.restaurantMenus.set(IDS.menuA, {
    id: IDS.menuA,
    branchId: IDS.branchA1,
    name: 'Alpha Bistro Dinner',
    isActive: true,
    branch: s.vendorBranches.get(IDS.branchA1),
  });
  s.kitchenOrderTickets.set(IDS.kotB, {
    id: IDS.kotB,
    vendorId: IDS.vendorB,
    branchId: IDS.branchB1,
    vendorOrderId: IDS.suborderB1,
    status: 'PENDING',
  });

  s.subscriptionPlans.set(IDS.planPro, {
    id: IDS.planPro,
    planCode: 'PRO_MONTHLY',
    name: 'Pro Plan',
    monthlyPrice: '999.00',
    annualPrice: '9990.00',
    currency: 'INR',
    isActive: true,
  });
  s.verifiedLeads.set(IDS.leadB, {
    id: IDS.leadB,
    vendorId: IDS.vendorB,
    customerId: IDS.customerUser,
    status: 'NEW',
    isCharged: false,
  });
}

describe('WYNKIE — Phase 0.5 Backend Security & Vendor Authorization Adversarial Suite', () => {
  let app;
  let tokens;

  beforeEach(() => {
    seedWorld();
    app = createApp();
    tokens = {
      adminAal2: createTestToken({ sub: IDS.adminUser, role: 'authenticated', aal: 'aal2' }),
      adminAal1: createTestToken({ sub: IDS.adminUser, role: 'authenticated', aal: 'aal1' }),
      customer: createTestToken({ sub: IDS.customerUser, role: 'authenticated', aal: 'aal1' }),
      vendorAOwnerAal2: createTestToken({ sub: IDS.vendorAOwner, role: 'authenticated', aal: 'aal2' }),
      vendorAOwnerAal1: createTestToken({ sub: IDS.vendorAOwner, role: 'authenticated', aal: 'aal1' }),
      vendorAManager: createTestToken({ sub: IDS.vendorAManager, role: 'authenticated', aal: 'aal1' }),
      vendorAStaff: createTestToken({ sub: IDS.vendorAStaff, role: 'authenticated', aal: 'aal1' }),
      vendorBOwnerAal2: createTestToken({ sub: IDS.vendorBOwner, role: 'authenticated', aal: 'aal2' }),
      multiVendor: createTestToken({ sub: IDS.multiVendorUser, role: 'authenticated', aal: 'aal2' }),
      rider1: createTestToken({ sub: IDS.riderUser, role: 'authenticated', aal: 'aal1' }),
      rider2: createTestToken({ sub: IDS.otherRiderUser, role: 'authenticated', aal: 'aal1' }),
    };
  });

  // =========================================================================
  // ATTACK SCENARIOS 1–15 (NEGATIVE ADVERSARIAL TESTS + ZERO MUTATION PROOF)
  // =========================================================================

  test('Attack 1: Customer attempting to create or mutate a vendor listing is rejected (403) with zero DB change', async () => {
    const beforeCount = mockPrisma._stores.vendorListings.size;
    const origTitle = mockPrisma._stores.vendorListings.get(IDS.listingA).title;

    const createRes = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/listings',
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: { vendorId: IDS.vendorA, categoryId: IDS.categoryId, title: 'Injected Listing' },
    });
    assert.equal(createRes.statusCode, 403);

    const patchRes = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/listings/${IDS.listingA}`,
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: { title: 'Hijacked Title' },
    });
    assert.equal(patchRes.statusCode, 403);

    assert.equal(mockPrisma._stores.vendorListings.size, beforeCount);
    assert.equal(mockPrisma._stores.vendorListings.get(IDS.listingA).title, origTitle);
  });

  test('Attack 2: Vendor A attempting to mutate Vendor B listing/pricing/lifecycle is rejected (403) with zero DB change', async () => {
    const origListingB = { ...mockPrisma._stores.vendorListings.get(IDS.listingB) };
    const origVariantB = { ...mockPrisma._stores.listingVariants.get(IDS.variantB) };

    const attempts = [
      dispatch(app, {
        method: 'PATCH',
        url: `/api/v1/listings/${IDS.listingB}`,
        headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
        body: { title: 'Overwritten by Vendor A' },
      }),
      dispatch(app, {
        method: 'PATCH',
        url: `/api/v1/listings/variants/${IDS.variantB}/price`,
        headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
        body: { mrp: 100, sellingPrice: 1 },
      }),
      dispatch(app, {
        method: 'POST',
        url: `/api/v1/listings/${IDS.listingB}/pause`,
        headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
      }),
      dispatch(app, {
        method: 'POST',
        url: `/api/v1/listings/${IDS.listingB}/variants`,
        headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
        body: { vendorSku: 'ROGUE-SKU', variantTitle: 'Rogue', mrp: 50, sellingPrice: 40 },
      }),
    ];

    const responses = await Promise.all(attempts);
    for (const r of responses) assert.equal(r.statusCode, 403);

    assert.equal(mockPrisma._stores.vendorListings.get(IDS.listingB).title, origListingB.title);
    assert.equal(mockPrisma._stores.vendorListings.get(IDS.listingB).listingStatus, origListingB.listingStatus);
    assert.equal(mockPrisma._stores.listingVariants.get(IDS.variantB).sellingPrice, origVariantB.sellingPrice);
  });

  test('Attack 3: Vendor A attempting to read or modify Vendor B payout account, ledger, or settlements is rejected (403)', async () => {
    const payoutCountBefore = mockPrisma._stores.vendorPayoutAccounts.size;

    const getPayoutB = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/finance/payout-accounts?vendorId=${IDS.vendorB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(getPayoutB.statusCode, 403);

    const createPayoutB = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/finance/payout-accounts',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
      body: {
        vendorId: IDS.vendorB,
        accountHolderName: 'Attacker Bank',
        bankName: 'SBI',
        accountNumber: '123456789012',
        ifscCode: 'SBIN0000123',
      },
    });
    assert.equal(createPayoutB.statusCode, 403);

    const setPrimaryB = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/finance/payout-accounts/${IDS.payoutB}/primary`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.ok([403, 404].includes(setPrimaryB.statusCode), `Expected 403/404, got ${setPrimaryB.statusCode}`);

    const getLedgerB = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/finance/ledger?vendorId=${IDS.vendorB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(getLedgerB.statusCode, 403);

    const getSettlementB = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/finance/settlements/${IDS.settlementB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.ok([403, 404].includes(getSettlementB.statusCode), `Expected 403/404, got ${getSettlementB.statusCode}`);

    assert.equal(mockPrisma._stores.vendorPayoutAccounts.size, payoutCountBefore);
    assert.equal(mockPrisma._stores.vendorPayoutAccounts.get(IDS.payoutB).isPrimary, false);
  });

  test('Attack 4: Vendor owner attempting platform settlement calculation, payout execution, or reconciliation is rejected (403)', async () => {
    const settlementBatchesBefore = mockPrisma._stores.settlementBatches.size;

    const calcRes = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/finance/settlements/calculate',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
      body: {},
    });
    assert.equal(calcRes.statusCode, 403);

    const execRes = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/finance/payouts/${IDS.payoutReqB}/execute`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
      body: { externalTransferId: 'UTR-ROGUE-123' },
    });
    assert.equal(execRes.statusCode, 403);

    const recRes = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/finance/reconciliation',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(recRes.statusCode, 403);

    assert.equal(mockPrisma._stores.settlementBatches.size, settlementBatchesBefore);
    assert.equal(mockPrisma._stores.payoutRequests.get(IDS.payoutReqB).status, 'REQUESTED');
  });

  test('Attack 5: Unauthorized ?vendorId= or x-vendor-id header on order, return & shipment routes is rejected (403)', async () => {
    const querySpoof = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/orders/vendor/suborders?vendorId=${IDS.vendorB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
    });
    assert.equal(querySpoof.statusCode, 403);

    const headerSpoof = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/orders/vendor/suborders',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorB },
    });
    assert.equal(headerSpoof.statusCode, 403);

    const acceptB = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/orders/suborders/${IDS.suborderB1}/accept`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: {},
    });
    assert.ok([403, 404].includes(acceptB.statusCode), `Expected 403/404, got ${acceptB.statusCode}`);

    // Branch-scoped staff for branchA1 trying suborder at branchA2 of same Vendor A is also rejected
    const crossBranchOrder = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/orders/suborders/${IDS.suborderA2}/accept`,
      headers: { authorization: `Bearer ${tokens.vendorAStaff}`, 'x-vendor-id': IDS.vendorA },
      body: {},
    });
    assert.equal(crossBranchOrder.statusCode, 403);

    const returnsSpoof = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/returns/vendor?vendorId=${IDS.vendorB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
    });
    assert.equal(returnsSpoof.statusCode, 403);

    assert.equal(mockPrisma._stores.vendorOrders.get(IDS.suborderB1).status, 'PLACED');
    assert.equal(mockPrisma._stores.vendorOrders.get(IDS.suborderA2).status, 'PLACED');
  });

  test('Attack 6: Cross-branch & cross-vendor inventory transfer/adjustment attempts are rejected (403) with zero stock mutation', async () => {
    const transfersBefore = mockPrisma._stores.stockTransfers.size;
    const balanceB1Before = mockPrisma._stores.inventoryBalances.get('ib-b1').onHandQty;

    // Vendor A Owner (even with isAllBranches: true) cannot adjust stock on Vendor B's branchB1
    const crossVendorBranch = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/inventory/branches/${IDS.branchB1}/adjust`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
      body: { listingVariantId: IDS.variantB, quantityDelta: -10, reason: 'CORRECTION' },
    });
    assert.equal(crossVendorBranch.statusCode, 403);

    // Branch-restricted staff (only assigned branchA1) cannot adjust branchA2
    const crossBranchStaff = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/inventory/branches/${IDS.branchA2}/adjust`,
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
      body: { listingVariantId: IDS.variantA, quantityDelta: -5, reason: 'CORRECTION' },
    });
    assert.equal(crossBranchStaff.statusCode, 403);

    // Branch staff lacks vendor:inventory:transfer permission, AND Vendor A owner cannot read Vendor B transfer
    const staffTransfer = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/inventory/transfers',
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
      body: {
        vendorId: IDS.vendorA,
        fromBranchId: IDS.branchA1,
        toBranchId: IDS.branchA2,
        items: [{ listingVariantId: IDS.variantA, quantity: 2 }],
      },
    });
    assert.equal(staffTransfer.statusCode, 403);

    const crossVendorTransferRead = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/inventory/transfers/${IDS.transferB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.ok([403, 404].includes(crossVendorTransferRead.statusCode), `Expected 403/404, got ${crossVendorTransferRead.statusCode}`);

    assert.equal(mockPrisma._stores.stockTransfers.size, transfersBefore);
    assert.equal(mockPrisma._stores.inventoryBalances.get('ib-b1').onHandQty, balanceB1Before);
  });

  test('Attack 7: Unauthorized CSV inventory imports & reconciliations across permissions/vendors are rejected (403)', async () => {
    const staffImport = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/inventory/imports/preview',
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
      body: { branchId: IDS.branchA1, rows: [{ sku: 'ALMOND-500', qty: 10 }] },
    });
    assert.equal(staffImport.statusCode, 403);

    const crossVendorImportConfirm = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/inventory/imports/${IDS.importB}/confirm`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { branchId: IDS.branchA1 },
    });
    assert.ok([403, 404].includes(crossVendorImportConfirm.statusCode), `Expected 403/404, got ${crossVendorImportConfirm.statusCode}`);

    const crossVendorReconcile = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/inventory/reconciliations/${IDS.reconcileB}/resolve`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { resolutionAction: 'ADJUST_LEDGER', resolutionNotes: 'Unauthorized' },
    });
    assert.ok([400, 403, 404].includes(crossVendorReconcile.statusCode), `Expected rejection, got ${crossVendorReconcile.statusCode}`);

    assert.equal(mockPrisma._stores.bulkInventoryImports.get(IDS.importB).status, 'PREVIEWED');
    assert.equal(mockPrisma._stores.inventoryReconciliations.get(IDS.reconcileB).status, 'OPEN');
  });

  test('Attack 8: Public / customer / vendor callers attempting reservation reaper are rejected (401/403)', async () => {
    const anonRes = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/inventory/reservations/reap',
    });
    assert.equal(anonRes.statusCode, 401);

    const custRes = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/inventory/reservations/reap',
      headers: { authorization: `Bearer ${tokens.customer}` },
    });
    assert.equal(custRes.statusCode, 403);

    const vendorRes = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/inventory/reservations/reap',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(vendorRes.statusCode, 403);
  });

  test('Attack 9: Impersonating authorVendorId on POST /stories or deleting another vendor story is rejected (403)', async () => {
    const storiesBefore = mockPrisma._stores.stories.size;

    const createImpersonated = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/stories',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
      body: {
        authorVendorId: IDS.vendorB,
        mediaUrl: 'https://cdn.example.com/fake.jpg',
        caption: 'Spoofed Story',
      },
    });
    assert.equal(createImpersonated.statusCode, 403);

    const deleteB = await dispatch(app, {
      method: 'DELETE',
      url: `/api/v1/stories/${IDS.storyB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
    });
    assert.equal(deleteB.statusCode, 403);

    assert.equal(mockPrisma._stores.stories.size, storiesBefore);
    assert.equal(mockPrisma._stores.stories.get(IDS.storyB).isActive, true);
  });

  test('Attack 10: Unauthenticated (401), wrong-vendor (403), and replayed-idempotency-key ad spend attacks are blocked', async () => {
    const anonSpend = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/advertising/campaigns/${IDS.campaignB}/spend`,
      body: { eventType: 'CLICK', idempotencyKey: 'k-anon-1' },
    });
    assert.equal(anonSpend.statusCode, 401);

    const wrongVendorSpend = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/advertising/campaigns/${IDS.campaignB}/spend`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { eventType: 'CLICK', idempotencyKey: 'k-cross-1' },
    });
    assert.equal(wrongVendorSpend.statusCode, 403);

    // Valid owner first spend succeeds once; replay with identical idempotency key is suppressed
    const firstSpend = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/advertising/campaigns/${IDS.campaignA}/spend`,
      headers: {
        authorization: `Bearer ${tokens.vendorAOwnerAal1}`,
        'x-vendor-id': IDS.vendorA,
        'idempotency-key': 'replay-guard-001',
      },
      body: { eventType: 'CLICK', idempotencyKey: 'replay-guard-001' },
    });
    assert.equal(firstSpend.statusCode, 200);
    assert.equal(firstSpend.json().data.recorded, true);

    const replaySpend = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/advertising/campaigns/${IDS.campaignA}/spend`,
      headers: {
        authorization: `Bearer ${tokens.vendorAOwnerAal1}`,
        'x-vendor-id': IDS.vendorA,
        'idempotency-key': 'replay-guard-001',
      },
      body: { eventType: 'CLICK', idempotencyKey: 'replay-guard-001' },
    });
    assert.equal(replaySpend.statusCode, 200);
    assert.equal(replaySpend.json().data.recorded, false);
    assert.equal(replaySpend.json().data.reason, 'DUPLICATE_EVENT');
  });

  test('Attack 11: Service & Rental mutations reject customer/wrong-vendor (403) while real DB-membership VENDOR_OWNER succeeds without platform role', async () => {
    const custService = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/services/offerings',
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: { listingId: IDS.serviceListingA, durationMinutes: 45 },
    });
    assert.equal(custService.statusCode, 403);

    const crossServiceStatus = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/services/bookings/${IDS.serviceBookingB}/status`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { newStatus: 'CONFIRMED' },
    });
    assert.equal(crossServiceStatus.statusCode, 403);

    const custRental = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/rentals/offerings',
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: { listingId: IDS.rentalListingA, ratePerCycle: '500.00' },
    });
    assert.equal(custRental.statusCode, 403);

    const crossDeposit = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/rentals/deposits/${IDS.rentalBookingB}/settle`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { deductedAmount: '100.00', refundedAmount: '0.00' },
    });
    assert.equal(crossDeposit.statusCode, 403);

    // Real VENDOR_OWNER (who has ZERO platformRoles!) can manage Vendor A's service & rental offerings
    const validService = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/services/offerings',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { listingId: IDS.serviceListingA, durationMinutes: 45, pricingModel: 'FIXED' },
    });
    assert.equal(validService.statusCode, 201);

    const validRental = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/rentals/offerings',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { listingId: IDS.rentalListingA, billingCycle: 'DAILY', ratePerCycle: '850.00' },
    });
    assert.equal(validRental.statusCode, 201);
  });

  test('Attack 12: Unauthorized responder / Vendor B attempting review response on Vendor A review is rejected (403); Vendor A succeeds (201)', async () => {
    const custReply = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/reviews/${IDS.reviewA}/responses`,
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: { responseText: 'Fake vendor reply' },
    });
    assert.equal(custReply.statusCode, 403);

    const wrongVendorReply = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/reviews/${IDS.reviewA}/responses`,
      headers: { authorization: `Bearer ${tokens.vendorBOwnerAal2}`, 'x-vendor-id': IDS.vendorB },
      body: { responseText: 'Competitor sabotage reply' },
    });
    assert.equal(wrongVendorReply.statusCode, 403);
    assert.equal(mockPrisma._stores.reviewResponses.size, 0);

    const legitimateReply = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/reviews/${IDS.reviewA}/responses`,
      headers: { authorization: `Bearer ${tokens.vendorAManager}` },
      body: { responseText: 'Thank you for shopping with Alpha Fresh Mart!' },
    });
    assert.equal(legitimateReply.statusCode, 201);
    assert.equal(mockPrisma._stores.reviewResponses.size, 1);
  });

  test('Attack 13: Unauthorized staff & cross-vendor staff invite/revoke/delete are rejected (403) with zero membership mutation', async () => {
    const membershipsBefore = mockPrisma._stores.vendorMemberships.size;

    // Staff lacks vendor:staff:invite permission
    const staffInvite = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/vendors/${IDS.vendorA}/staff/invite`,
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
      body: { roleCode: 'VENDOR_STAFF', email: 'rogue@example.com' },
    });
    assert.equal(staffInvite.statusCode, 403);

    // Vendor A Owner tries to delete a membership belonging to Vendor B (IDOR via :membershipId)
    const crossVendorDelete = await dispatch(app, {
      method: 'DELETE',
      url: `/api/v1/vendors/${IDS.vendorA}/staff/${IDS.membershipBStaff}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(crossVendorDelete.statusCode, 403);

    const crossVendorRevoke = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/vendors/${IDS.vendorB}/staff/${IDS.membershipBStaff}/revoke`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(crossVendorRevoke.statusCode, 403);

    assert.equal(mockPrisma._stores.vendorMemberships.size, membershipsBefore);
    assert.ok(mockPrisma._stores.vendorMemberships.has(IDS.membershipBStaff));
  });

  test('Attack 14: Vendor owner self-activation (ACTIVE) and CORE_ADMIN without aal2 MFA are rejected (403); CORE_ADMIN + aal2 succeeds (200)', async () => {
    const ownerActivate = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/vendors/${IDS.vendorPending}/status`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
      body: { status: 'ACTIVE' },
    });
    assert.equal(ownerActivate.statusCode, 403);
    assert.equal(mockPrisma._stores.vendors.get(IDS.vendorPending).status, 'PENDING_VERIFICATION');

    const adminNoMfa = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/vendors/${IDS.vendorPending}/status`,
      headers: { authorization: `Bearer ${tokens.adminAal1}` },
      body: { status: 'ACTIVE' },
    });
    assert.equal(adminNoMfa.statusCode, 403);
    assert.equal(mockPrisma._stores.vendors.get(IDS.vendorPending).status, 'PENDING_VERIFICATION');

    const adminWithMfa = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/vendors/${IDS.vendorPending}/status`,
      headers: { authorization: `Bearer ${tokens.adminAal2}` },
      body: { status: 'ACTIVE', reason: 'KYC approved by admin' },
    });
    assert.equal(adminWithMfa.statusCode, 200);
    assert.equal(mockPrisma._stores.vendors.get(IDS.vendorPending).status, 'ACTIVE');
  });

  test('Attack 15: Post-KYC vendor cannot mutate legalName/businessType/taxIdentifier (403); CORE_ADMIN update resets verification', async () => {
    const beforeVendor = { ...mockPrisma._stores.vendors.get(IDS.vendorA) };

    const vendorIdentityMutate = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/vendors/${IDS.vendorA}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
      body: { legalName: 'Different Legal Entity Ltd', businessType: 'PHARMACY', taxIdentifier: '99NEWTAX0000A1Z1' },
    });
    assert.equal(vendorIdentityMutate.statusCode, 403);

    const afterAttempt = mockPrisma._stores.vendors.get(IDS.vendorA);
    assert.equal(afterAttempt.legalName, beforeVendor.legalName);
    assert.equal(afterAttempt.businessType, beforeVendor.businessType);
    assert.equal(afterAttempt.taxIdentifier, beforeVendor.taxIdentifier);

    // Non-locked marketing profile field update succeeds for verified owner
    const validTradeUpdate = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/vendors/${IDS.vendorA}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
      body: { tradeName: 'Alpha Fresh Market Express' },
    });
    assert.equal(validTradeUpdate.statusCode, 200);
    assert.equal(mockPrisma._stores.vendors.get(IDS.vendorA).tradeName, 'Alpha Fresh Market Express');

    // CORE_ADMIN changing locked legal/tax identity resets KYC verification flags
    const adminIdentityUpdate = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/vendors/${IDS.vendorA}`,
      headers: { authorization: `Bearer ${tokens.adminAal2}` },
      body: { legalName: 'Alpha Retail Holdings Pvt Ltd' },
    });
    assert.equal(adminIdentityUpdate.statusCode, 200);
    const updatedByAdmin = mockPrisma._stores.vendors.get(IDS.vendorA);
    assert.equal(updatedByAdmin.legalName, 'Alpha Retail Holdings Pvt Ltd');
    assert.equal(updatedByAdmin.isVerified, false);
    assert.equal(updatedByAdmin.verificationStatus, 'PENDING');
    assert.equal(updatedByAdmin.status, 'PENDING_VERIFICATION');
  });

  // =========================================================================
  // POSITIVE WORKFLOWS, MULTI-VENDOR SELECTION & BUSINESS TAXONOMY
  // =========================================================================

  test('Positive RBAC & Multi-Vendor Selection: Owner, Manager, Branch Staff, Multi-vendor selector & Compliance Docs', async () => {
    // 1. VENDOR_OWNER views own vendor ledger, payout accounts & compliance docs
    const ownerLedger = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/finance/ledger?vendorId=${IDS.vendorA}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
    });
    assert.equal(ownerLedger.statusCode, 200);

    const ownerCompliance = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/compliance/vendors/${IDS.vendorA}/documents`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
    });
    assert.equal(ownerCompliance.statusCode, 200);

    // Compliance docs strictly reject branch VENDOR_STAFF
    const staffCompliance = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/compliance/vendors/${IDS.vendorA}/documents`,
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
    });
    assert.equal(staffCompliance.statusCode, 403);

    // 2. Branch-restricted VENDOR_STAFF succeeds within assigned branchA1
    const staffBranchAdjust = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/inventory/branches/${IDS.branchA1}/adjust`,
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
      body: {
        listingVariantId: IDS.variantA,
        adjustmentType: 'MANUAL_ADJUSTMENT',
        quantityDelta: 5,
        reason: 'RESTOCK',
      },
    });
    assert.equal(staffBranchAdjust.statusCode, 200);
    assert.equal(Number(mockPrisma._stores.inventoryBalances.get('ib-a1').onHandQty), 30);

    // 3. Multi-vendor user must explicitly pick vendor when ambiguous (400), and conflicting selectors fail (403)
    const ambiguous = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/orders/vendor/suborders',
      headers: { authorization: `Bearer ${tokens.multiVendor}` },
    });
    assert.equal(ambiguous.statusCode, 400);

    const explicitSelect = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/orders/vendor/suborders',
      headers: { authorization: `Bearer ${tokens.multiVendor}`, 'x-vendor-id': IDS.vendorB },
    });
    assert.equal(explicitSelect.statusCode, 200);

    const conflictingSelectors = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/orders/vendor/suborders?vendorId=${IDS.vendorA}`,
      headers: { authorization: `Bearer ${tokens.multiVendor}`, 'x-vendor-id': IDS.vendorB },
    });
    assert.equal(conflictingSelectors.statusCode, 403);
  });

  test('Canonical Business Types: normalizes legacy aliases & maps module capability flags', () => {
    assert.equal(normalizeBusinessType('groceries'), 'GROCERY');
    assert.equal(normalizeBusinessType('PHARMACIES'), 'PHARMACY');
    assert.equal(normalizeBusinessType('restaurant'), 'FOOD_BEVERAGE');
    assert.equal(normalizeBusinessType('FOOD'), 'FOOD_BEVERAGE');
    assert.equal(normalizeBusinessType('SERVICES'), 'SERVICE');
    assert.equal(normalizeBusinessType('rentals'), 'RENTAL');
    assert.equal(normalizeBusinessType('retail'), 'RETAIL');

    assert.equal(normalizeBusinessType('UNKNOWN_TYPE'), 'RETAIL');

    const foodCaps = getBusinessCapabilities('RESTAURANT');
    assert.equal(foodCaps.canonicalType, 'FOOD_BEVERAGE');
    assert.equal(foodCaps.restaurantMenuKot, true);
    assert.equal(foodCaps.catalogListings, true);

    const rentalCaps = getBusinessCapabilities('RENTAL');
    assert.equal(rentalCaps.equipmentRentals, true);
    assert.equal(rentalCaps.serviceAppointments, false);
  });

  // =========================================================================
  // INDEPENDENT REVIEW ADDITIONS: PAYMENTS, INVOICES, DELIVERY, RESTAURANT,
  // BRANCH PRICING, MODERATION/OUTBOX, LEADS/SUBSCRIPTIONS, LEGACY TAXONOMY
  // =========================================================================

  test('Route Coverage 18: Payments Easy Split, Disputes & Vendor Invoices isolate tenants & enforce MFA/CORE_ADMIN', async () => {
    // Unauthenticated & Customer rejected
    const custSplit = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/payments/split/${IDS.paymentIntentA}`,
      headers: { authorization: `Bearer ${tokens.customer}` },
    });
    assert.equal(custSplit.statusCode, 403);

    // Vendor A owner without aal2 MFA rejected on Easy Split onboarding (403)
    const ownerNoMfaOnboard = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/payments/vendors/onboard-split',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { name: 'Alpha', email: 'a@wynkie.in', phone: '9800000000' },
    });
    assert.equal(ownerNoMfaOnboard.statusCode, 403);

    // Cross-vendor Easy Split status read & dispute listing rejected (403)
    const crossSplitStatus = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/payments/vendors/${IDS.vendorB}/split-status`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(crossSplitStatus.statusCode, 403);

    const crossDisputes = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/payments/disputes?vendorId=${IDS.vendorB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(crossDisputes.statusCode, 403);

    // Vendor A owner cannot trigger platform payment split (CORE_ADMIN + aal2 required)
    const vendorTriggerSplit = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/payments/split/${IDS.paymentIntentA}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(vendorTriggerSplit.statusCode, 403);

    // Vendor A reads own disputes & own invoices (positive 200); Vendor A blocked from Vendor B invoices (403)
    const ownDisputes = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/payments/disputes',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.equal(ownDisputes.statusCode, 200);

    const crossInvoices = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/invoices/vendor?vendorId=${IDS.vendorB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(crossInvoices.statusCode, 403);

    const ownInvoices = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/invoices/vendor',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.equal(ownInvoices.statusCode, 200);
  });

  test('Route Coverage 19: Delivery dispatch, task visibility, rider assignment & OTP/status block customers and cross-tenant actors', async () => {
    const taskCountBefore = mockPrisma._stores.deliveryTasks.size;

    // Customer cannot dispatch delivery task, inspect tasks, update task status, verify OTP, or create fee rule
    for (const reqOpts of [
      { method: 'POST', url: '/api/v1/delivery/tasks/dispatch', body: { vendorOrderId: IDS.suborderA1, deliveryType: 'STANDARD' } },
      { method: 'GET', url: '/api/v1/delivery/tasks' },
      { method: 'GET', url: `/api/v1/delivery/tasks/${IDS.deliveryTaskA}` },
      { method: 'PATCH', url: `/api/v1/delivery/tasks/${IDS.deliveryTaskA}/status`, body: { status: 'PICKED_UP' } },
      { method: 'POST', url: `/api/v1/delivery/tasks/${IDS.deliveryTaskA}/verify-otp`, body: { otp: '123456' } },
      { method: 'POST', url: `/api/v1/delivery/tasks/${IDS.deliveryTaskA}/pod-qr` },
      { method: 'POST', url: '/api/v1/delivery/fee-rules', body: { baseFee: 30, perKmFee: 10 } },
    ]) {
      const res = await dispatch(app, { ...reqOpts, headers: { authorization: `Bearer ${tokens.customer}` } });
      assert.equal(res.statusCode, 403, `Expected 403 for customer on ${reqOpts.method} ${reqOpts.url}, got ${res.statusCode}`);
    }

    // Vendor A Owner cannot touch Vendor B's delivery task (403)
    const crossTaskRead = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/delivery/tasks/${IDS.deliveryTaskB}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.equal(crossTaskRead.statusCode, 403);

    const crossTaskAssign = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/delivery/tasks/${IDS.deliveryTaskB}/assign`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { riderId: IDS.riderUser },
    });
    assert.equal(crossTaskAssign.statusCode, 403);

    // Unassigned rider2 cannot read or update rider1's delivery task (403); rider1 can read (200)
    const wrongRiderRead = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/delivery/tasks/${IDS.deliveryTaskA}`,
      headers: { authorization: `Bearer ${tokens.rider2}` },
    });
    assert.equal(wrongRiderRead.statusCode, 403);

    const assignedRiderRead = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/delivery/tasks/${IDS.deliveryTaskA}`,
      headers: { authorization: `Bearer ${tokens.rider1}` },
    });
    assert.equal(assignedRiderRead.statusCode, 200);

    // Vendor A Owner can read own delivery task & list scoped tasks
    const ownerTaskList = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/delivery/tasks',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.equal(ownerTaskList.statusCode, 200);
    assert.equal(ownerTaskList.json().data.length, 1);
    assert.equal(ownerTaskList.json().data[0].id, IDS.deliveryTaskA);
    assert.equal(mockPrisma._stores.deliveryTasks.size, taskCountBefore);
  });

  test('Route Coverage 20: Restaurant KOT/menus, Moderation queue & Outbox admin enforce strict role & tenant isolation', async () => {
    const custMenu = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/restaurants/menus',
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: { branchId: IDS.branchA1, name: 'Unauthorized Menu' },
    });
    assert.equal(custMenu.statusCode, 403);

    const crossVendorKotStatus = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/restaurants/kots/${IDS.kotB}/status`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { newStatus: 'IN_PREPARATION' },
    });
    assert.ok([403, 404].includes(crossVendorKotStatus.statusCode), `Expected 403/404, got ${crossVendorKotStatus.statusCode}`);
    assert.equal(mockPrisma._stores.kitchenOrderTickets.get(IDS.kotB).status, 'PENDING');

    // Cross-branch staff (branchA1 only) blocked from branchA2 KDS feed (403)
    const crossBranchKds = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/restaurants/branches/${IDS.branchA2}/kots`,
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
    });
    assert.equal(crossBranchKds.statusCode, 403);

    // Moderation & Outbox admin routes reject Vendor Owner (403)
    const vendorModAction = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/moderation/actions',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
      body: { targetType: 'VENDOR', targetId: IDS.vendorB, actionType: 'SUSPEND' },
    });
    assert.equal(vendorModAction.statusCode, 403);

    const vendorOutboxMetrics = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/outbox/metrics',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal2}` },
    });
    assert.equal(vendorOutboxMetrics.statusCode, 403);
  });

  test('Route Coverage 21: Branches & listing branch pricing block staff escalation and cross-tenant branch targets', async () => {
    // Staff lacks vendor:branch:create and vendor:price:update
    const staffBranchCreate = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/branches',
      headers: { authorization: `Bearer ${tokens.vendorAStaff}` },
      body: { vendorId: IDS.vendorA, branchName: 'Rogue Branch', branchCode: 'ROGUE-1' },
    });
    assert.equal(staffBranchCreate.statusCode, 403);

    // Vendor A Owner cannot update Vendor B's branch despite isAllBranches: true
    const crossBranchUpdate = await dispatch(app, {
      method: 'PATCH',
      url: `/api/v1/branches/${IDS.branchB1}`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
      body: { branchName: 'Hijacked Branch' },
    });
    assert.equal(crossBranchUpdate.statusCode, 403);
    assert.equal(mockPrisma._stores.vendorBranches.get(IDS.branchB1).branchName, 'Beta HSR');

    // Vendor A Owner cannot set branch pricing on Vendor B's variant/branch
    const crossBranchPrice = await dispatch(app, {
      method: 'PUT',
      url: `/api/v1/listings/variants/${IDS.variantB}/branches/${IDS.branchB1}/price`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: { sellingPrice: '10.00', mrp: '100.00' },
    });
    assert.equal(crossBranchPrice.statusCode, 403);
  });

  test('Route Coverage 22: Subscriptions, Leads & Advertising enforce vendor roles and cross-tenant isolation', async () => {
    const custSub = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/subscriptions/vendor-subscriptions',
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: { planId: IDS.planPro, billingCycle: 'MONTHLY' },
    });
    assert.equal(custSub.statusCode, 403);

    const custLeads = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/leads',
      headers: { authorization: `Bearer ${tokens.customer}` },
    });
    assert.equal(custLeads.statusCode, 403);

    const crossLeadCharge = await dispatch(app, {
      method: 'POST',
      url: `/api/v1/leads/${IDS.leadB}/charge`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
      body: {},
    });
    assert.equal(crossLeadCharge.statusCode, 403);
    assert.equal(mockPrisma._stores.verifiedLeads.get(IDS.leadB).isCharged, false);

    // Vendor A positive read on leads & advertising campaigns
    const ownerLeads = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/leads',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.equal(ownerLeads.statusCode, 200);

    const ownerCampaigns = await dispatch(app, {
      method: 'GET',
      url: '/api/v1/advertising/campaigns',
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}`, 'x-vendor-id': IDS.vendorA },
    });
    assert.equal(ownerCampaigns.statusCode, 200);
  });

  test('Route Coverage 23: Legacy business types (ELECTRONICS, FASHION) remain preserved and canonical FOOD_BEVERAGE enforces statutory FSSAI', async () => {
    // 1. Legacy shop onboarding categories normalize to RETAIL capabilities without losing raw labels
    assert.equal(normalizeBusinessType('ELECTRONICS'), 'RETAIL');
    assert.equal(normalizeBusinessType('FASHION'), 'RETAIL');
    assert.equal(getBusinessCapabilities('ELECTRONICS').canonicalType, 'RETAIL');
    assert.equal(getBusinessCapabilities('FASHION').catalogListings, true);

    const electronicsVendorRes = await dispatch(app, {
      method: 'POST',
      url: '/api/v1/vendors/onboard',
      headers: { authorization: `Bearer ${tokens.customer}` },
      body: {
        legalName: 'Volt Electronics Pvt Ltd',
        tradeName: 'Volt Care',
        slug: 'volt-care-test',
        businessType: 'ELECTRONICS',
        primaryContactName: 'Raj',
        primaryContactEmail: 'raj@volt.in',
        primaryContactPhone: '+919800000010',
      },
    });
    assert.equal(electronicsVendorRes.statusCode, 201);
    assert.equal(electronicsVendorRes.json().data.businessType, 'ELECTRONICS');

    // 2. Statutory compliance breach check triggers on canonical Shop onboarding value FOOD_BEVERAGE
    const foodVendorId = '22222222-2222-4222-8222-222222222299';
    mockPrisma._stores.vendors.set(foodVendorId, {
      id: foodVendorId,
      slug: 'food-bistro-test',
      tradeName: 'Food Bistro',
      legalName: 'Food Bistro Pvt Ltd',
      businessType: 'FOOD_BEVERAGE',
      status: 'PENDING_VERIFICATION',
      verificationStatus: 'PENDING',
      isVerified: false,
    });
    mockPrisma._stores.vendorMemberships.set('vm-food-owner', {
      id: 'vm-food-owner',
      userId: IDS.vendorAOwner,
      vendorId: foodVendorId,
      vendorRoleId: 'vr-owner',
      status: 'ACTIVE',
      isAllBranches: true,
    });
    mockPrisma._stores.vendorComplianceDocuments.set('vcd-food-pan', {
      id: 'vcd-food-pan',
      vendorId: foodVendorId,
      documentType: 'PAN_CARD',
      status: 'VERIFIED',
    });

    const foodEval = await evaluateVendorCompliance({
      vendorId: foodVendorId,
      prismaClient: mockPrisma,
    });
    assert.equal(foodEval.isEligible, false);
    assert.equal(foodEval.determination, 'ACTION_REQUIRED');
    assert.ok(foodEval.missingDocuments.some((m) => m.includes('FSSAI')));

    const httpFoodEval = await dispatch(app, {
      method: 'GET',
      url: `/api/v1/compliance/vendors/${foodVendorId}/evaluate`,
      headers: { authorization: `Bearer ${tokens.vendorAOwnerAal1}` },
    });
    assert.equal(httpFoodEval.statusCode, 200);
    assert.equal(httpFoodEval.json().data.isEligible, false);
    assert.ok(httpFoodEval.json().data.missingDocuments.some((m) => m.includes('FSSAI')));
  });
});
