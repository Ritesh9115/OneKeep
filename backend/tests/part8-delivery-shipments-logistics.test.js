// =========================================================================
// WYNKIE — Part 8 Test Suite: Delivery, Shipments & 3PL Logistics (MOD-08)
// Validates:
// 1. Shipments & Label Generation (3PL & WYNKIE Fleet)
// 2. Delivery Tasks & Dispatch Lifecycle (State Machine & Valid Transitions)
// 3. Rider Assignment & Scoped Isolation (Eligibility & Workload Limits)
// 4. Cryptographic Delivery OTP & Handover Proof (HMAC-SHA256, Expire, Locked)
// 5. Delivery OTP vs Dynamic UPI QR Independence (Digital POD Dual-Condition)
// 6. PostGIS Delivery Fee Engine & Distance Bands (Hierarchical & Surge)
// 7. Carrier Tracking Webhooks & Milestone Audit (HMAC Sig & Deduplication)
// 8. Part 7 Financial Integration & Cooling-Off Preservation (returnDeadlineAt)
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const {
  getLogisticsAdapter,
  MockLogisticsAdapter,
  ShadowfaxAdapter,
  DunzoAdapter,
  ShiprocketAdapter,
} = require('../src/infrastructure/logistics');

const ShipmentRepository = require('../src/repositories/ShipmentRepository');
const DeliveryTaskRepository = require('../src/repositories/DeliveryTaskRepository');
const DeliveryFeeRuleRepository = require('../src/repositories/DeliveryFeeRuleRepository');
const SpatialRepository = require('../src/repositories/SpatialRepository');
const OrderRepository = require('../src/repositories/OrderRepository');
const DeliveryService = require('../src/services/DeliveryService');

/**
 * In-memory test harness providing high-fidelity Prisma-like state
 */
function createDeliveryHarness() {
  const state = {
    users: new Map(),
    vendors: new Map(),
    branches: new Map(),
    customerOrders: new Map(),
    vendorOrders: new Map(),
    orderPolicySnapshots: new Map(),
    orderStatusHistory: [],
    shipments: new Map(),
    deliveryTasks: new Map(),
    deliveryTrackingEvents: [],
    deliveryFeeRules: new Map(),
    employees: new Map(),
    deliveryPartnerApplications: new Map(),
    deliveryPartnerProfiles: new Map(),
    deliveryPartnerDocuments: new Map(),
    securityAuditLogs: [],
  };

  function seedVerifiedPartner(userId, extra = {}) {
    state.employees.set(userId, { id: `emp-${userId}`, userId, status: 'ACTIVE', primaryRole: 'DELIVERY_PARTNER' });
    state.deliveryPartnerApplications.set(userId, { id: `dapp-${userId}`, userId, status: 'APPROVED' });
    state.deliveryPartnerProfiles.set(userId, {
      id: `dprof-${userId}`,
      userId,
      activationStatus: 'ACTIVE',
      identityKycVerified: true,
      vehicleKycVerified: true,
      bankKycVerified: true,
      documentsVerified: true,
      backgroundVerified: true,
      trainingCompleted: true,
      agreementSigned: true,
      activatedByUserId: 'admin-core-1',
      ...extra,
    });
    state.deliveryPartnerDocuments.set(userId, [
      { id: `doc-${userId}-1`, partnerProfileId: `dprof-${userId}`, documentType: 'DRIVING_LICENSE', status: 'VERIFIED', expiresAt: new Date(Date.now() + 86400000) },
    ]);
  }

  const client = {
    seedVerifiedPartner,
    employee: {
      findFirst: async ({ where }) => {
        for (const emp of state.employees.values()) {
          if (where?.userId && emp.userId !== where.userId) continue;
          return { ...emp };
        }
        return null;
      },
    },
    deliveryPartnerApplication: {
      findUnique: async ({ where }) => {
        for (const app of state.deliveryPartnerApplications.values()) {
          if (app.id === where.id) return { ...app };
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const app of state.deliveryPartnerApplications.values()) {
          if (where?.userId && app.userId !== where.userId) continue;
          if (where?.status && app.status !== where.status) continue;
          return { ...app };
        }
        return null;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [k, app] of state.deliveryPartnerApplications.entries()) {
          if (where?.id && app.id !== where.id) continue;
          if (where?.status?.in && !where.status.in.includes(app.status)) continue;
          state.deliveryPartnerApplications.set(k, { ...app, ...data });
          count += 1;
        }
        return { count };
      },
    },
    deliveryPartnerProfile: {
      findUnique: async ({ where }) => {
        for (const prof of state.deliveryPartnerProfiles.values()) {
          if (where?.userId && prof.userId === where.userId) return { ...prof };
          if (where?.id && prof.id === where.id) return { ...prof };
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const prof of state.deliveryPartnerProfiles.values()) {
          if (where?.userId && prof.userId === where.userId) return { ...prof };
        }
        return null;
      },
    },
    deliveryPartnerDocument: {
      findMany: async ({ where }) => {
        for (const docs of state.deliveryPartnerDocuments.values()) {
          const matching = docs.filter((d) => !where?.partnerProfileId || d.partnerProfileId === where.partnerProfileId);
          if (matching.length > 0) return matching.map((d) => ({ ...d }));
        }
        return [];
      },
    },
    securityAuditLog: {
      create: async ({ data }) => {
        const rec = { id: `audit-${state.securityAuditLogs.length + 1}`, ...data, createdAt: new Date() };
        state.securityAuditLogs.push(rec);
        return rec;
      },
    },
    user: {
      findUnique: async ({ where }) => state.users.get(where.id) || null,
      create: async ({ data }) => {
        const id = data.id || `usr-${crypto.randomUUID()}`;
        const record = { id, ...data };
        state.users.set(id, record);
        return record;
      },
      count: async () => state.users.size,
    },
    vendorOrder: {
      findUnique: async ({ where, include }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) return null;
        const res = { ...vo };
        if (include?.vendor) res.vendor = state.vendors.get(vo.vendorId) || null;
        if (include?.branch) res.branch = state.branches.get(vo.branchId) || null;
        if (include?.customerOrder) {
          const co = state.customerOrders.get(vo.customerOrderId);
          res.customerOrder = co || null;
        }
        return res;
      },
      update: async ({ where, data }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) throw new Error('VendorOrder not found');
        Object.assign(vo, data);
        return vo;
      },
    },
    customerOrder: {
      findUnique: async ({ where }) => state.customerOrders.get(where.id) || null,
    },
    orderStatusHistory: {
      create: async ({ data }) => {
        const rec = { id: `osh-${state.orderStatusHistory.length + 1}`, ...data, createdAt: new Date() };
        state.orderStatusHistory.push(rec);
        return rec;
      },
    },
    orderPolicySnapshot: {
      findUnique: async ({ where }) => state.orderPolicySnapshots.get(where.vendorOrderId) || null,
      update: async ({ where, data }) => {
        const snap = state.orderPolicySnapshots.get(where.vendorOrderId);
        if (!snap) throw new Error('Policy snapshot not found');
        Object.assign(snap, data);
        return snap;
      },
    },
    shipment: {
      create: async ({ data, include }) => {
        const id = data.id || `shp-${crypto.randomUUID()}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.shipments.set(id, record);
        const res = { ...record };
        if (include?.vendorOrder) {
          res.vendorOrder = state.vendorOrders.get(data.vendorOrderId) || null;
        }
        return res;
      },
      findUnique: async ({ where, include }) => {
        let found = null;
        if (where.id) found = state.shipments.get(where.id);
        if (where.trackingNumber) {
          for (const s of state.shipments.values()) {
            if (s.trackingNumber === where.trackingNumber) {
              found = s;
              break;
            }
          }
        }
        if (!found) return null;
        const res = { ...found };
        if (include?.vendorOrder) {
          const vo = state.vendorOrders.get(found.vendorOrderId);
          res.vendorOrder = vo ? { ...vo } : null;
        }
        if (include?.deliveryTasks) {
          const tasks = [];
          for (const t of state.deliveryTasks.values()) {
            if (t.shipmentId === found.id) {
              const events = state.deliveryTrackingEvents.filter((e) => e.deliveryTaskId === t.id);
              tasks.push({ ...t, trackingEvents: events });
            }
          }
          res.deliveryTasks = tasks;
        }
        return res;
      },
      findMany: async ({ where }) => {
        const results = [];
        for (const s of state.shipments.values()) {
          if (where?.vendorOrderId && s.vendorOrderId !== where.vendorOrderId) continue;
          results.push({ ...s });
        }
        return results;
      },
      update: async ({ where, data }) => {
        const s = state.shipments.get(where.id);
        if (!s) throw new Error('Shipment not found');
        Object.assign(s, data);
        return s;
      },
    },
    deliveryTask: {
      create: async ({ data, include }) => {
        const id = data.id || `dt-${crypto.randomUUID()}`;
        const record = {
          id,
          ...data,
          reassignmentCount: 0,
          otpAttempts: 0,
          isOtpVerified: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        state.deliveryTasks.set(id, record);
        const res = { ...record };
        if (include?.shipment) res.shipment = state.shipments.get(data.shipmentId) || null;
        if (include?.branch) res.branch = state.branches.get(data.branchId) || null;
        if (include?.assignedRider && data.assignedRiderId) {
          res.assignedRider = state.users.get(data.assignedRiderId) || null;
        }
        return res;
      },
      findUnique: async ({ where, include }) => {
        let found = null;
        if (where.id) found = state.deliveryTasks.get(where.id);
        if (where.taskNumber) {
          for (const t of state.deliveryTasks.values()) {
            if (t.taskNumber === where.taskNumber) {
              found = t;
              break;
            }
          }
        }
        if (!found) return null;
        const res = { ...found };
        if (include?.shipment) {
          const s = state.shipments.get(found.shipmentId);
          if (s) {
            const vo = state.vendorOrders.get(s.vendorOrderId);
            res.shipment = { ...s, vendorOrder: vo || null };
          }
        }
        if (include?.branch) res.branch = state.branches.get(found.branchId) || null;
        if (include?.assignedRider && found.assignedRiderId) {
          res.assignedRider = state.users.get(found.assignedRiderId) || null;
        }
        if (include?.trackingEvents) {
          res.trackingEvents = state.deliveryTrackingEvents.filter((e) => e.deliveryTaskId === found.id);
        }
        return res;
      },
      findMany: async ({ where }) => {
        const results = [];
        for (const t of state.deliveryTasks.values()) {
          if (where?.vendorOrderId && t.vendorOrderId !== where.vendorOrderId) continue;
          if (where?.assignedRiderId && t.assignedRiderId !== where.assignedRiderId) continue;
          results.push({ ...t });
        }
        return results;
      },
      count: async ({ where }) => {
        let count = 0;
        for (const t of state.deliveryTasks.values()) {
          if (where?.assignedRiderId && t.assignedRiderId !== where.assignedRiderId) continue;
          if (where?.taskStatus?.notIn && where.taskStatus.notIn.includes(t.taskStatus)) continue;
          if (where?.id?.not && t.id === where.id.not) continue;
          count++;
        }
        return count;
      },
      update: async ({ where, data, include }) => {
        const t = state.deliveryTasks.get(where.id);
        if (!t) throw new Error('DeliveryTask not found');
        Object.assign(t, data);
        const res = { ...t };
        if (include?.assignedRider && t.assignedRiderId) {
          res.assignedRider = state.users.get(t.assignedRiderId) || null;
        }
        return res;
      },
    },
    deliveryTrackingEvent: {
      findFirst: async ({ where }) => {
        return (
          state.deliveryTrackingEvents.find((e) => {
            if (where.deliveryTaskId && e.deliveryTaskId !== where.deliveryTaskId) return false;
            if (where.providerEventId && e.providerEventId !== where.providerEventId) return false;
            return true;
          }) || null
        );
      },
      create: async ({ data }) => {
        const id = `dte-${state.deliveryTrackingEvents.length + 1}`;
        const record = { id, ...data, eventTimestamp: new Date(), createdAt: new Date() };
        state.deliveryTrackingEvents.push(record);
        return record;
      },
    },
    deliveryFeeRule: {
      create: async ({ data }) => {
        const id = `dfr-${state.deliveryFeeRules.size + 1}`;
        const record = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
        state.deliveryFeeRules.set(id, record);
        return record;
      },
      findMany: async ({ where }) => {
        const results = [];
        for (const r of state.deliveryFeeRules.values()) {
          if (where?.isActive !== undefined && r.isActive !== where.isActive) continue;
          if (where?.deliveryType && r.deliveryType !== where.deliveryType) continue;
          if (where?.vendorId !== undefined && r.vendorId !== where.vendorId) continue;
          if (where?.branchId !== undefined && r.branchId !== where.branchId) continue;
          if (where?.minDistanceKm?.lte && Number(r.minDistanceKm) > Number(where.minDistanceKm.lte)) continue;
          if (where?.maxDistanceKm?.gte && Number(r.maxDistanceKm) < Number(where.maxDistanceKm.gte)) continue;
          results.push({ ...r });
        }
        return results;
      },
    },
    $queryRaw: async (query, ...params) => {
      // Mock spatial distance return for branch queries
      return [
        {
          id: 'branch-1',
          vendorId: 'vendor-1',
          branchName: 'Indiranagar Hub',
          isDeliveryEnabled: true,
          deliveryRadiusKm: 10.0,
          maxRadiusMeters: 10000,
          distanceMeters: 4500, // 4.5km
        },
      ];
    },
    $transaction: async (fn) => fn(client),
  };

  return { state, client };
}

describe('WYNKIE — Part 8: Delivery, Shipments & 3PL Logistics Test Suite', () => {
  let harness;
  let shipmentRepo;
  let deliveryTaskRepo;
  let deliveryFeeRuleRepo;
  let spatialRepo;
  let orderRepo;
  let deliveryService;

  // Mock Redis
  let mockRedisStore;
  let mockRedis;

  beforeEach(() => {
    harness = createDeliveryHarness();
    shipmentRepo = new ShipmentRepository(harness.client);
    deliveryTaskRepo = new DeliveryTaskRepository(harness.client);
    deliveryFeeRuleRepo = new DeliveryFeeRuleRepository(harness.client);
    spatialRepo = new SpatialRepository(harness.client);
    orderRepo = new OrderRepository(harness.client);

    mockRedisStore = new Map();
    mockRedis = {
      isAvailable: () => true,
      isReady: () => true,
      get: async (key) => (mockRedisStore.has(key) ? mockRedisStore.get(key) : null),
      set: async (key, val) => {
        mockRedisStore.set(key, val);
        return 'OK';
      },
      getClient: () => ({
        incr: async (key) => {
          const val = (mockRedisStore.get(key) || 0) + 1;
          mockRedisStore.set(key, val);
          return val;
        },
        expire: async () => 1,
        get: async (key) => mockRedisStore.get(key) || null,
        set: async (key, val, ...args) => {
          if (args.includes('NX') && mockRedisStore.has(key)) {
            return null;
          }
          mockRedisStore.set(key, val);
          return 'OK';
        },
        del: async (key) => {
          mockRedisStore.delete(key);
          return 1;
        },
      }),
    };

    deliveryService = new DeliveryService({
      prisma: harness.client,
      shipmentRepo,
      deliveryTaskRepo,
      deliveryFeeRuleRepo,
      spatialRepo,
      orderRepo,
      redis: mockRedis,
      otpSecret: 'test_delivery_otp_secret_min_32_characters_ok',
    });

    // Seed baseline entities
    const vendorId = 'vendor-1';
    const branchId = 'branch-1';
    const customerOrderId = 'co-1';
    const vendorOrderId = 'vo-1';

    harness.state.vendors.set(vendorId, { id: vendorId, tradeName: 'Fresh Mart' });
    harness.state.branches.set(branchId, {
      id: branchId,
      vendorId,
      name: 'Indiranagar Hub',
      addressLine1: '100ft Road',
      city: 'Bangalore',
      postalCode: '560038',
      latitude: new Prisma.Decimal(12.9716),
      longitude: new Prisma.Decimal(77.6412),
      isDeliveryEnabled: true,
      deliveryRadiusKm: 10.0,
    });

    harness.state.customerOrders.set(customerOrderId, {
      id: customerOrderId,
      orderNumber: 'ORD-1001',
      shippingAddressSnapshot: {
        addressLine1: '42 MG Road',
        city: 'Bangalore',
        postalCode: '560001',
        latitude: 12.975,
        longitude: 77.61,
      },
      checkoutSession: { paymentMethod: 'ONLINE' },
    });

    harness.state.vendorOrders.set(vendorOrderId, {
      id: vendorOrderId,
      vendorOrderNumber: 'VO-1001-A',
      customerOrderId,
      vendorId,
      branchId,
      totalAmount: new Prisma.Decimal(450.0),
      deliveryFeeAmount: new Prisma.Decimal(35.0),
      fulfillmentStatus: 'ACCEPTED',
      paymentStatus: 'PAID',
    });

    harness.state.orderPolicySnapshots.set(vendorOrderId, {
      id: 'ops-1',
      vendorOrderId,
      returnWindowMinutes: 2880, // 48 hours
      returnDeadlineAt: null,
    });

    // Seed test users & verified Phase 2-compatible KYC profiles for operational test riders
    harness.state.users.set('rider-1', {
      id: 'rider-1',
      fullName: 'Ramesh Rider',
      phoneNumber: '+919876543210',
      role: 'DELIVERY_AGENT',
      isActive: true,
    });
    harness.client.seedVerifiedPartner('rider-1');

    harness.state.users.set('rider-2', {
      id: 'rider-2',
      fullName: 'Suresh Express',
      phoneNumber: '+919876543211',
      role: 'RIDER',
      isActive: true,
    });
    harness.client.seedVerifiedPartner('rider-2');

    harness.state.users.set('non-rider-user', {
      id: 'non-rider-user',
      fullName: 'Customer Anil',
      phoneNumber: '+919876543299',
      role: 'CUSTOMER',
      isActive: true,
    });
  });

  // =========================================================================
  // Section 1: Shipments & Label Generation
  // =========================================================================
  describe('Section 1: Shipments & Label Generation', () => {
    it('creates a shipment for an accepted vendor order and generates tracking number', async () => {
      const shipment = await deliveryService.createShipment({
        vendorOrderId: 'vo-1',
        carrierCode: 'WYNKIE_FLEET',
        dimensionsLengthCm: 25.0,
        dimensionsWidthCm: 15.0,
        dimensionsHeightCm: 10.0,
        packageWeightKg: 1.5,
      });

      assert.ok(shipment.id);
      assert.ok(shipment.shipmentNumber.startsWith('SHP-'));
      assert.ok(shipment.trackingNumber.startsWith('TRK-WYNK-'));
      assert.strictEqual(shipment.status, 'PREPARED');
      assert.strictEqual(shipment.carrierCode, 'WYNKIE_FLEET');
    });

    it('retrieves carrier shipping label URL via adapter', async () => {
      const shipment = await deliveryService.createShipment({
        vendorOrderId: 'vo-1',
        carrierCode: 'MOCK_3PL',
      });

      const label = await deliveryService.generateShipmentLabel({
        shipmentId: shipment.id,
      });

      assert.strictEqual(label.shipmentId, shipment.id);
      assert.ok(label.labelUrl.includes('https://cdn.wynkie.in/labels/shipment-'));
      assert.strictEqual(label.labelFormat, 'PDF');
    });

    it('rejects cross-vendor unauthorized shipment creation', async () => {
      await assert.rejects(
        async () => {
          await deliveryService.createShipment({
            vendorOrderId: 'vo-1',
            vendorId: 'unauthorized-vendor-uuid',
          });
        },
        /Forbidden: Vendor order does not belong to authorized vendor/
      );
    });

    it('verifies 3PL adapters implement ILogisticsProvider contract', async () => {
      const shadowfax = getLogisticsAdapter('SHADOWFAX');
      const dunzo = getLogisticsAdapter('DUNZO');
      const shiprocket = getLogisticsAdapter('SHIPROCKET');
      const mock = getLogisticsAdapter('MOCK_3PL');

      assert.strictEqual(shadowfax.carrierCode, 'SHADOWFAX');
      assert.strictEqual(dunzo.carrierCode, 'DUNZO');
      assert.strictEqual(shiprocket.carrierCode, 'SHIPROCKET');
      assert.strictEqual(mock.carrierCode, 'MOCK_3PL');

      const sfxServ = await shadowfax.checkServiceability({
        pickupLocation: { postalCode: '560038' },
        dropLocation: { postalCode: '560001' },
      });
      assert.strictEqual(sfxServ.serviceable, true);
    });
  });

  // =========================================================================
  // Section 2: Delivery Tasks & Dispatch Lifecycle
  // =========================================================================
  describe('Section 2: Delivery Tasks & Dispatch Lifecycle', () => {
    it('dispatches delivery task without prematurely forcing vendor suborder to READY_FOR_PICKUP', async () => {
      const result = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        deliveryType: 'STANDARD',
        providerName: 'WYNKIE_FLEET',
        assignedRiderId: 'rider-1',
      });

      assert.ok(result.deliveryTask);
      assert.ok(result.deliveryTask.taskNumber.startsWith('TSK-'));
      assert.strictEqual(result.deliveryTask.taskStatus, 'ASSIGNED');
      assert.ok(result.customerDeliveryOtp); // Plaintext returned to dispatcher for customer
      assert.strictEqual(result.customerDeliveryOtp.length, 6);

      // Verify vendor order is NOT falsely forced to READY_FOR_PICKUP by dispatch
      const vo = harness.state.vendorOrders.get('vo-1');
      assert.strictEqual(vo.fulfillmentStatus, 'ACCEPTED');

      // Verify pickup instructions are locked/withheld until vendor marks ready
      const taskDetail = await deliveryService.getDeliveryTaskById({
        taskId: result.deliveryTask.id,
      });
      assert.strictEqual(taskDetail.isReadyForPickup, false);
      assert.ok(taskDetail.pickupInstructions.includes('Awaiting vendor packaging'));
    });

    it('prohibits rider pickup until authorized vendor marks order READY_FOR_PICKUP', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
      });

      // Vendor order is still ACCEPTED (merchant packing)
      await assert.rejects(
        async () => {
          await deliveryService.updateDeliveryTaskStatus({
            taskId: deliveryTask.id,
            newStatus: 'PICKED_UP',
          });
        },
        /Vendor has not marked the order as READY_FOR_PICKUP/
      );

      // Now vendor marks suborder READY_FOR_PICKUP
      const vo = harness.state.vendorOrders.get('vo-1');
      vo.fulfillmentStatus = 'READY_FOR_PICKUP';

      // Pickup instructions now unlocked
      const taskDetail = await deliveryService.getDeliveryTaskById({
        taskId: deliveryTask.id,
      });
      assert.strictEqual(taskDetail.isReadyForPickup, true);

      // Rider pickup now succeeds
      const pickupResult = await deliveryService.updateDeliveryTaskStatus({
        taskId: deliveryTask.id,
        newStatus: 'PICKED_UP',
      });
      assert.strictEqual(pickupResult.newStatus, 'PICKED_UP');
      assert.strictEqual(vo.fulfillmentStatus, 'IN_TRANSIT');
    });

    it('prohibits direct status skipping (e.g. ASSIGNED to DELIVERED or IN_TRANSIT without pickup)', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
      });

      await assert.rejects(
        async () => {
          await deliveryService.updateDeliveryTaskStatus({
            taskId: deliveryTask.id,
            newStatus: 'IN_TRANSIT',
          });
        },
        /Invalid status transition from ASSIGNED to IN_TRANSIT/
      );

      await assert.rejects(
        async () => {
          await deliveryService.updateDeliveryTaskStatus({
            taskId: deliveryTask.id,
            newStatus: 'DELIVERED',
          });
        },
        /Direct transition to DELIVERED is forbidden/
      );
    });

    it('prevents duplicate active delivery tasks for the same vendor order', async () => {
      await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        deliveryType: 'STANDARD',
      });

      await assert.rejects(
        async () => {
          await deliveryService.dispatchDeliveryTask({
            vendorOrderId: 'vo-1',
            deliveryType: 'STANDARD',
          });
        },
        /already in progress for this order/
      );
    });

    it('enforces valid task state transition sequence through to DELIVERED', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      // Vendor completes packaging
      const vo = harness.state.vendorOrders.get('vo-1');
      vo.fulfillmentStatus = 'READY_FOR_PICKUP';

      // 1. Move to PICKED_UP
      const step1 = await deliveryService.updateDeliveryTaskStatus({
        taskId: deliveryTask.id,
        newStatus: 'PICKED_UP',
        description: 'Picked up from branch counter',
      });
      assert.strictEqual(step1.newStatus, 'PICKED_UP');

      // 2. Move to OUT_FOR_DELIVERY
      const step2 = await deliveryService.updateDeliveryTaskStatus({
        taskId: deliveryTask.id,
        newStatus: 'OUT_FOR_DELIVERY',
        latitude: 12.973,
        longitude: 77.625,
      });
      assert.strictEqual(step2.newStatus, 'OUT_FOR_DELIVERY');

      // 3. Direct DELIVERED transition without OTP verification is strictly forbidden
      await assert.rejects(
        () => deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'DELIVERED' }),
        /Direct transition to DELIVERED is forbidden/
      );

      // 4. Verified OTP completes delivery for prepaid order
      const otpRes = await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });
      assert.strictEqual(otpRes.isDelivered, true);
      assert.strictEqual(harness.state.deliveryTasks.get(deliveryTask.id).taskStatus, 'DELIVERED');
    });

    it('enforces terminal state protection (DELIVERED cannot regress)', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      const vo = harness.state.vendorOrders.get('vo-1');
      vo.fulfillmentStatus = 'READY_FOR_PICKUP';

      await deliveryService.updateDeliveryTaskStatus({
        taskId: deliveryTask.id,
        newStatus: 'PICKED_UP',
      });
      await deliveryService.updateDeliveryTaskStatus({
        taskId: deliveryTask.id,
        newStatus: 'OUT_FOR_DELIVERY',
      });
      await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });

      await assert.rejects(
        async () => {
          await deliveryService.updateDeliveryTaskStatus({
            taskId: deliveryTask.id,
            newStatus: 'IN_TRANSIT',
          });
        },
        /is in terminal state DELIVERED/
      );
    });
  });

  // =========================================================================
  // Section 3: Rider Assignment & Scoped Isolation
  // =========================================================================
  describe('Section 3: Rider Assignment & Scoped Isolation', () => {
    it('validates rider role and rejects assignment to non-rider users', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
      });

      await assert.rejects(
        async () => {
          await deliveryService.assignRiderToTask({
            taskId: deliveryTask.id,
            riderId: 'non-rider-user',
          });
        },
        /does not have rider role/
      );
    });

    it('tracks reassignment count when reassigning task to a new rider', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      assert.strictEqual(deliveryTask.reassignmentCount, 0);

      const reassigned = await deliveryService.assignRiderToTask({
        taskId: deliveryTask.id,
        riderId: 'rider-2',
      });

      assert.strictEqual(reassigned.reassignmentCount, 1);
      assert.strictEqual(reassigned.assignedRiderId, 'rider-2');
    });

    it('enforces rider workload capacity limit (max 5 active tasks)', async () => {
      // Create 5 active tasks for rider-1
      for (let i = 1; i <= 5; i++) {
        const voId = `vo-cap-${i}`;
        harness.state.vendorOrders.set(voId, {
          id: voId,
          customerOrderId: 'co-1',
          vendorId: 'vendor-1',
          branchId: 'branch-1',
          fulfillmentStatus: 'ACCEPTED',
        });
        await deliveryService.dispatchDeliveryTask({
          vendorOrderId: voId,
          assignedRiderId: 'rider-1',
        });
      }

      // Try assigning 6th task to rider-1
      const vo6 = 'vo-cap-6';
      harness.state.vendorOrders.set(vo6, {
        id: vo6,
        customerOrderId: 'co-1',
        vendorId: 'vendor-1',
        branchId: 'branch-1',
        fulfillmentStatus: 'ACCEPTED',
      });
      const { deliveryTask: task6 } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: vo6,
      });

      await assert.rejects(
        async () => {
          await deliveryService.assignRiderToTask({
            taskId: task6.id,
            riderId: 'rider-1',
          });
        },
        /has reached max active capacity/
      );
    });

    it('concurrency test: simultaneous assignment attempts do not violate 5-task capacity limit', async () => {
      // Assign rider-1 to 4 active tasks (1 capacity slot remaining)
      for (let i = 1; i <= 4; i++) {
        const voId = `vo-slot-${i}`;
        harness.state.vendorOrders.set(voId, {
          id: voId,
          customerOrderId: 'co-1',
          vendorId: 'vendor-1',
          branchId: 'branch-1',
          fulfillmentStatus: 'ACCEPTED',
        });
        await deliveryService.dispatchDeliveryTask({
          vendorOrderId: voId,
          assignedRiderId: 'rider-1',
        });
      }

      // Create 10 concurrent unassigned tasks competing for rider-1's 5th slot
      const candidateTaskIds = [];
      for (let i = 1; i <= 10; i++) {
        const voId = `vo-race-${i}`;
        harness.state.vendorOrders.set(voId, {
          id: voId,
          customerOrderId: 'co-1',
          vendorId: 'vendor-1',
          branchId: 'branch-1',
          fulfillmentStatus: 'ACCEPTED',
        });
        const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
          vendorOrderId: voId,
        });
        candidateTaskIds.push(deliveryTask.id);
      }

      // Execute 10 simultaneous assignment attempts
      const results = await Promise.allSettled(
        candidateTaskIds.map((taskId) =>
          deliveryService.assignRiderToTask({
            taskId,
            riderId: 'rider-1',
          })
        )
      );

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      // Exactly 1 must succeed and fill the 5th slot; the remaining 9 must be rejected
      assert.strictEqual(fulfilled.length, 1);
      assert.strictEqual(rejected.length, 9);

      // Verify total active tasks assigned to rider-1 is exactly 5
      const totalRider1Tasks = Array.from(harness.state.deliveryTasks.values()).filter(
        (t) => t.assignedRiderId === 'rider-1' && !['DELIVERED', 'CANCELLED', 'FAILED'].includes(t.taskStatus)
      );
      assert.strictEqual(totalRider1Tasks.length, 5);
    });

    it('enforces rider-scoped task visibility', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      // Rider-1 can view
      const allowed = await deliveryService.getDeliveryTaskById({
        taskId: deliveryTask.id,
        riderId: 'rider-1',
      });
      assert.strictEqual(allowed.id, deliveryTask.id);

      // Rider-2 blocked
      await assert.rejects(
        async () => {
          await deliveryService.getDeliveryTaskById({
            taskId: deliveryTask.id,
            riderId: 'rider-2',
          });
        },
        /Forbidden: Delivery task is not assigned to this rider/
      );
    });
  });

  // =========================================================================
  // Section 4: Cryptographic Delivery OTP & Handover Proof
  // =========================================================================
  describe('Section 4: Cryptographic Delivery OTP & Handover Proof', () => {
    it('prohibits OTP verification before package is OUT_FOR_DELIVERY', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      // Attempting OTP verification while task is still ASSIGNED is blocked
      await assert.rejects(
        async () => {
          await deliveryService.verifyDeliveryOtp({
            taskId: deliveryTask.id,
            otp: customerDeliveryOtp,
            riderId: 'rider-1',
          });
        },
        /Package must be OUT_FOR_DELIVERY before completing doorstep handover/
      );
    });

    it('generates cryptographic 6-digit OTP, stores HMAC-SHA256 hash, and verifies successfully', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      // Confirm DB record contains hash only, not plaintext OTP
      const storedTask = harness.state.deliveryTasks.get(deliveryTask.id);
      assert.ok(storedTask.otpHash);
      assert.notStrictEqual(storedTask.otpHash, customerDeliveryOtp);
      assert.strictEqual(storedTask.otpHash.length, 64); // 256-bit hex

      // Advance task properly through pickup and out for delivery
      const vo = harness.state.vendorOrders.get('vo-1');
      vo.fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      // Verify correct OTP
      const verifyResult = await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });

      assert.strictEqual(verifyResult.success, true);
      assert.strictEqual(verifyResult.isDelivered, true);

      // Verify task and vendor order transitioned to DELIVERED
      assert.strictEqual(storedTask.isOtpVerified, true);
      assert.strictEqual(storedTask.taskStatus, 'DELIVERED');
      assert.strictEqual(vo.fulfillmentStatus, 'DELIVERED');
    });

    it('rejects incorrect OTP, increments attempt count, and locks after 5 attempts', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      // Advance task to OUT_FOR_DELIVERY
      const vo = harness.state.vendorOrders.get('vo-1');
      vo.fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      // 4 wrong attempts
      for (let attempt = 1; attempt <= 4; attempt++) {
        const res = await deliveryService.verifyDeliveryOtp({
          taskId: deliveryTask.id,
          otp: '000000',
          riderId: 'rider-1',
        });
        assert.strictEqual(res.success, false);
        assert.strictEqual(res.attemptsRemaining, 5 - attempt);
      }

      // 5th wrong attempt
      const res5 = await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: '000000',
        riderId: 'rider-1',
      });
      assert.strictEqual(res5.success, false);
      assert.strictEqual(res5.attemptsRemaining, 0);

      // 6th attempt locks out
      await assert.rejects(
        async () => {
          await deliveryService.verifyDeliveryOtp({
            taskId: deliveryTask.id,
            otp: '000000',
            riderId: 'rider-1',
          });
        },
        /Max OTP verification attempts \(5\) exceeded/
      );
    });

    it('rejects expired OTP', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      // Advance to OUT_FOR_DELIVERY
      const vo = harness.state.vendorOrders.get('vo-1');
      vo.fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      // Manually backdate expiry to the past
      const storedTask = harness.state.deliveryTasks.get(deliveryTask.id);
      storedTask.otpExpiresAt = new Date(Date.now() - 60000);

      await assert.rejects(
        async () => {
          await deliveryService.verifyDeliveryOtp({
            taskId: deliveryTask.id,
            otp: customerDeliveryOtp,
            riderId: 'rider-1',
          });
        },
        /has expired/
      );
    });
  });

  // =========================================================================
  // Section 5: Delivery OTP vs Dynamic UPI QR Independence
  // =========================================================================
  describe('Section 5: Delivery OTP vs Dynamic UPI QR Independence', () => {
    it('for Digital POD: verifying OTP without payment holds order in HANDOVER_VERIFIED_PAYMENT_PENDING', async () => {
      // Setup vendor order as Digital POD (unpaid)
      const podVendorOrder = {
        id: 'vo-pod',
        customerOrderId: 'co-pod',
        vendorId: 'vendor-1',
        branchId: 'branch-1',
        fulfillmentStatus: 'READY_FOR_PICKUP',
        paymentStatus: 'PENDING', // Unpaid
      };
      harness.state.vendorOrders.set('vo-pod', podVendorOrder);

      harness.state.customerOrders.set('co-pod', {
        id: 'co-pod',
        shippingAddressSnapshot: { city: 'Bangalore' },
        checkoutSession: { paymentMethod: 'DIGITAL_POD' },
      });

      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-pod',
        assignedRiderId: 'rider-1',
      });

      // Advance task to OUT_FOR_DELIVERY
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      // Verify delivery OTP first
      const otpRes = await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });

      assert.strictEqual(otpRes.success, true);
      assert.strictEqual(otpRes.isDelivered, false);
      assert.strictEqual(otpRes.pendingPayment, true);

      // Order must NOT be marked DELIVERED yet!
      const vo = harness.state.vendorOrders.get('vo-pod');
      assert.notStrictEqual(vo.fulfillmentStatus, 'DELIVERED');

      // Task status must be HANDOVER_VERIFIED_PAYMENT_PENDING
      const task = harness.state.deliveryTasks.get(deliveryTask.id);
      assert.strictEqual(task.taskStatus, 'HANDOVER_VERIFIED_PAYMENT_PENDING');
    });

    it('for Digital POD: transitions to DELIVERED only when both OTP is verified and payment is settled', async () => {
      const podVendorOrder = {
        id: 'vo-pod-paid',
        customerOrderId: 'co-pod-paid',
        vendorId: 'vendor-1',
        branchId: 'branch-1',
        fulfillmentStatus: 'READY_FOR_PICKUP',
        paymentStatus: 'PAID', // Payment settled via dynamic QR webhook
      };
      harness.state.vendorOrders.set('vo-pod-paid', podVendorOrder);
      harness.state.orderPolicySnapshots.set('vo-pod-paid', {
        id: 'ops-pod',
        vendorOrderId: 'vo-pod-paid',
        returnWindowMinutes: 2880,
      });

      harness.state.customerOrders.set('co-pod-paid', {
        id: 'co-pod-paid',
        shippingAddressSnapshot: { city: 'Bangalore' },
        checkoutSession: { paymentMethod: 'DIGITAL_POD' },
      });

      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-pod-paid',
        assignedRiderId: 'rider-1',
      });

      // Advance to OUT_FOR_DELIVERY
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      // Now verify OTP when payment is already captured
      const otpRes = await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });

      assert.strictEqual(otpRes.success, true);
      assert.strictEqual(otpRes.isDelivered, true);
      assert.strictEqual(otpRes.pendingPayment, false);

      const vo = harness.state.vendorOrders.get('vo-pod-paid');
      assert.strictEqual(vo.fulfillmentStatus, 'DELIVERED');
    });
  });

  // =========================================================================
  // Section 6: PostGIS Delivery Fee Engine & Distance Bands
  // =========================================================================
  describe('Section 6: PostGIS Delivery Fee Engine & Distance Bands', () => {
    beforeEach(async () => {
      // Seed hierarchical delivery fee rules
      // 1. Platform standard: 0-3km base 30, per-km 0
      await deliveryFeeRuleRepo.createRule({
        minDistanceKm: 0.0,
        maxDistanceKm: 3.0,
        baseFeeAmount: 30.0,
        perKmFeeAmount: 0.0,
        deliveryType: 'STANDARD',
      });

      // 2. Platform standard: 3-7km base 30, per-km 10
      await deliveryFeeRuleRepo.createRule({
        minDistanceKm: 3.0,
        maxDistanceKm: 7.0,
        baseFeeAmount: 30.0,
        perKmFeeAmount: 10.0,
        deliveryType: 'STANDARD',
        freeDeliveryThresholdAmount: 500.0,
      });

      // 3. Platform express: 0-10km base 60, per-km 15, surge 1.2
      await deliveryFeeRuleRepo.createRule({
        minDistanceKm: 0.0,
        maxDistanceKm: 10.0,
        baseFeeAmount: 60.0,
        perKmFeeAmount: 15.0,
        surgeMultiplier: 1.2,
        deliveryType: 'EXPRESS',
      });
    });

    it('calculates quote matching 3-7km distance band with per-km billable distance', async () => {
      const quote = await deliveryService.calculateDeliveryQuote({
        branchId: 'branch-1',
        dropLatitude: 12.935,
        dropLongitude: 77.61,
        deliveryType: 'STANDARD',
        orderAmount: 350.0,
      });

      assert.strictEqual(quote.serviceable, true);
      assert.strictEqual(quote.distanceKm, 4.5);
      // Distance is 4.5km: minDistance is 3.0km, billable distance is 1.5km * 10 = 15. Base is 30. Total = 45.
      assert.strictEqual(quote.baseFee, 30.0);
      assert.strictEqual(quote.distanceFee, 15.0);
      assert.strictEqual(quote.totalFee, 45.0);
      assert.strictEqual(quote.isFreeDelivery, false);
    });

    it('applies free delivery when order amount meets free delivery threshold', async () => {
      const quote = await deliveryService.calculateDeliveryQuote({
        branchId: 'branch-1',
        dropLatitude: 12.935,
        dropLongitude: 77.61,
        deliveryType: 'STANDARD',
        orderAmount: 600.0, // Exceeds 500 threshold
      });

      assert.strictEqual(quote.serviceable, true);
      assert.strictEqual(quote.isFreeDelivery, true);
      assert.strictEqual(quote.totalFee, 0.0);
    });

    it('applies surge multiplier on express delivery quote', async () => {
      const quote = await deliveryService.calculateDeliveryQuote({
        branchId: 'branch-1',
        dropLatitude: 12.935,
        dropLongitude: 77.61,
        deliveryType: 'EXPRESS',
        orderAmount: 300.0,
      });

      assert.strictEqual(quote.serviceable, true);
      assert.strictEqual(quote.deliveryType, 'EXPRESS');
      assert.strictEqual(quote.surgeMultiplier, 1.2);
      // Distance 4.5km, base 60, perKm 15 => 4.5 * 15 = 67.5. Subtotal = 127.5. Surge 1.2 => 153.0
      assert.strictEqual(quote.totalFee, 153.0);
    });
  });

  // =========================================================================
  // Section 7: Carrier Tracking Webhooks & Milestone Audit
  // =========================================================================
  describe('Section 7: Carrier Tracking Webhooks & Milestone Audit', () => {
    let mockAdapter;

    beforeEach(() => {
      mockAdapter = new MockLogisticsAdapter({ webhookSecret: 'test_webhook_secret' });
    });

    it('verifies valid HMAC webhook signature and ingests milestone event', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
      });
      const shipment = harness.state.shipments.get(deliveryTask.shipmentId);

      const payload = {
        event_id: 'evt_carrier_101',
        tracking_number: shipment.trackingNumber,
        status: 'IN_TRANSIT',
        description: 'Package arrived at regional hub',
        latitude: 12.98,
        longitude: 77.63,
      };

      const rawBody = JSON.stringify(payload);
      const signature = crypto
        .createHmac('sha256', process.env.MOCK_LOGISTICS_WEBHOOK_SECRET || 'mock_logistics_secret_key_3pl')
        .update(rawBody)
        .digest('hex');

      const webhookRes = await deliveryService.handleCarrierWebhook({
        carrier: 'MOCK_3PL',
        headers: { 'x-carrier-signature': signature },
        rawBody,
        payload,
      });

      assert.strictEqual(webhookRes.success, true);
      assert.strictEqual(webhookRes.status, 'IN_TRANSIT');

      // Verify tracking event recorded
      const events = harness.state.deliveryTrackingEvents.filter(
        (e) => e.deliveryTaskId === deliveryTask.id
      );
      assert.ok(events.some((e) => e.providerEventId === 'evt_carrier_101'));
    });

    it('rejects carrier webhook with invalid signature', async () => {
      const payload = { event_id: 'evt_invalid', tracking_number: 'TRK-UNKNOWN' };
      await assert.rejects(
        async () => {
          await deliveryService.handleCarrierWebhook({
            carrier: 'MOCK_3PL',
            headers: { 'x-carrier-signature': 'bad_hex_signature' },
            rawBody: JSON.stringify(payload),
            payload,
          });
        },
        /Invalid carrier webhook signature/
      );
    });

    it('idempotently ignores duplicate webhook events with same providerEventId', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
      });
      const shipment = harness.state.shipments.get(deliveryTask.shipmentId);

      const payload = {
        event_id: 'evt_carrier_dup',
        tracking_number: shipment.trackingNumber,
        status: 'IN_TRANSIT',
      };
      const rawBody = JSON.stringify(payload);
      const signature = crypto
        .createHmac('sha256', process.env.MOCK_LOGISTICS_WEBHOOK_SECRET || 'mock_logistics_secret_key_3pl')
        .update(rawBody)
        .digest('hex');

      // First webhook
      const firstRes = await deliveryService.handleCarrierWebhook({
        carrier: 'MOCK_3PL',
        headers: { 'x-carrier-signature': signature },
        rawBody,
        payload,
      });
      assert.strictEqual(firstRes.success, true);

      // Duplicate webhook
      const dupRes = await deliveryService.handleCarrierWebhook({
        carrier: 'MOCK_3PL',
        headers: { 'x-carrier-signature': signature },
        rawBody,
        payload,
      });
      assert.strictEqual(dupRes.success, true);
      assert.strictEqual(dupRes.isDuplicate, true);
    });
  });

  // =========================================================================
  // Section 8: Part 7 Financial Integration & Cooling-Off Preservation
  // =========================================================================
  describe('Section 8: Part 7 Financial Integration & Cooling-Off Preservation', () => {
    it('stamps immutable returnDeadlineAt in UTC on policy snapshot upon delivery', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      const snapBefore = harness.state.orderPolicySnapshots.get('vo-1');
      assert.strictEqual(snapBefore.returnDeadlineAt, null);

      // Advance task properly: vendor marks ready, rider picks up, moves out for delivery
      const vo = harness.state.vendorOrders.get('vo-1');
      vo.fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      // Verify delivery OTP
      await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });

      const snapAfter = harness.state.orderPolicySnapshots.get('vo-1');
      assert.ok(snapAfter.returnDeadlineAt);
      const initialDeadline = snapAfter.returnDeadlineAt.getTime();

      // Repeated delivery events or status updates do NOT alter the return deadline
      await deliveryTaskRepo.updateDeliveryTaskStatus({
        taskId: deliveryTask.id,
        newStatus: 'DELIVERED',
        allowVerifiedDelivered: true,
      });

      const snapFinal = harness.state.orderPolicySnapshots.get('vo-1');
      assert.strictEqual(snapFinal.returnDeadlineAt.getTime(), initialDeadline);
    });

    it('returns privacy-safe public tracking DTO omitting full customer street address and rider phone', async () => {
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });
      const shipment = harness.state.shipments.get(deliveryTask.shipmentId);

      const publicDto = await deliveryService.getPublicTracking({
        trackingNumber: shipment.trackingNumber,
      });

      assert.strictEqual(publicDto.trackingNumber, shipment.trackingNumber);
      assert.strictEqual(publicDto.carrierCode, 'WYNKIE_FLEET');
      assert.strictEqual(publicDto.destination.city, 'Bangalore');
      assert.strictEqual(publicDto.destination.postalCode, '560001');

      // Crucial privacy protections:
      assert.strictEqual(publicDto.destination.addressLine1, undefined);
      assert.strictEqual(publicDto.driverPhone, undefined);
      assert.strictEqual(publicDto.customerPhone, undefined);
    });
  });

  // =========================================================================
  // Section 9: HTTP Controllers & Validation Integration
  // =========================================================================
  describe('Section 9: HTTP Controllers & Validation Integration', () => {
    const ShipmentController = require('../src/modules/delivery/shipment.controller');
    const DeliveryController = require('../src/modules/delivery/delivery.controller');

    let shipmentController;
    let deliveryController;

    function mockReqRes(options = {}) {
      const { body = {}, params = {}, query = {}, headers = {}, user = { id: 'usr-admin', role: 'ADMIN' } } = options;
      const req = { body, params, query, headers, user, id: 'req-test-uuid' };
      let statusCode = 200;
      let responseBody = null;
      const res = {
        status(code) {
          statusCode = code;
          return this;
        },
        json(data) {
          responseBody = data;
          return this;
        },
        getStatusCode: () => statusCode,
        getBody: () => responseBody,
      };
      const next = (err) => {
        if (err) throw err;
      };
      return { req, res, next };
    }

    beforeEach(() => {
      shipmentController = new ShipmentController(deliveryService);
      deliveryController = new DeliveryController(deliveryService);
    });

    it('POST /api/v1/shipments creates shipment via controller', async () => {
      const validUuid = '11111111-1111-4111-8111-111111111111';
      harness.state.vendorOrders.set(validUuid, {
        id: validUuid,
        customerOrderId: 'co-1',
        vendorId: 'vendor-1',
        branchId: 'branch-1',
        fulfillmentStatus: 'ACCEPTED',
      });

      const { req, res, next } = mockReqRes({
        body: {
          vendorOrderId: validUuid,
          carrierCode: 'WYNKIE_FLEET',
        },
      });

      await shipmentController.createShipment(req, res, next);
      assert.strictEqual(res.getStatusCode(), 201);
      const data = res.getBody().data;
      assert.ok(data.shipmentNumber);
      assert.strictEqual(data.vendorOrderId, validUuid);
    });

    it('POST /api/v1/delivery/tasks/dispatch dispatches delivery task via controller', async () => {
      const validUuid = '22222222-2222-4222-8222-222222222222';
      harness.state.vendorOrders.set(validUuid, {
        id: validUuid,
        customerOrderId: 'co-1',
        vendorId: 'vendor-1',
        branchId: 'branch-1',
        fulfillmentStatus: 'ACCEPTED',
      });

      const { req, res, next } = mockReqRes({
        body: {
          vendorOrderId: validUuid,
          deliveryType: 'STANDARD',
        },
      });

      await deliveryController.dispatchTask(req, res, next);
      assert.strictEqual(res.getStatusCode(), 201);
      const data = res.getBody().data;
      assert.ok(data.deliveryTask);
      assert.ok(data.customerDeliveryOtp);
    });

    it('POST /api/v1/delivery/quote returns real-time quote via controller', async () => {
      const validBranchUuid = '33333333-3333-4333-8333-333333333333';
      const { req, res, next } = mockReqRes({
        body: {
          branchId: validBranchUuid,
          dropLatitude: 12.9716,
          dropLongitude: 77.6412,
          deliveryType: 'STANDARD',
          orderAmount: 250.0,
        },
      });

      await deliveryController.getDeliveryQuote(req, res, next);
      assert.strictEqual(res.getStatusCode(), 200);
      const data = res.getBody().data;
      assert.strictEqual(data.serviceable, true);
      assert.ok(data.totalFee !== undefined);
    });

    it('GET /api/v1/delivery/tracking/:trackingNumber returns tracking DTO', async () => {
      const shipment = await deliveryService.createShipment({
        vendorOrderId: 'vo-1',
        carrierCode: 'WYNKIE_FLEET',
      });

      const { req, res, next } = mockReqRes({
        params: { trackingNumber: shipment.trackingNumber },
      });

      await deliveryController.getPublicTracking(req, res, next);
      assert.strictEqual(res.getStatusCode(), 200);
      const data = res.getBody().data;
      assert.strictEqual(data.trackingNumber, shipment.trackingNumber);
    });

    it('GET /api/v1/delivery/tasks lists assigned tasks for rider', async () => {
      const riderId = 'rider-test-uuid-1';
      const { req, res, next } = mockReqRes({
        user: { id: riderId, role: 'DELIVERY_AGENT' },
        query: {},
      });

      await deliveryController.listTasks(req, res, next);
      assert.strictEqual(res.getStatusCode(), 200);
      const data = res.getBody().data;
      assert.ok(Array.isArray(data));
    });

    it('POST /api/v1/delivery/rider/availability updates and gets availability', async () => {
      const riderId = 'rider-test-uuid-2';
      harness.state.users.set(riderId, {
        id: riderId,
        fullName: 'Authenticated Partner Two',
        role: 'DELIVERY_PARTNER',
        isActive: true,
      });
      harness.client.seedVerifiedPartner(riderId);
      const { req: updateReq, res: updateRes, next: updateNext } = mockReqRes({
        user: { id: riderId, role: 'DELIVERY_PARTNER' },
        body: { isOnline: true, latitude: 28.628, longitude: 77.3649 },
      });

      await deliveryController.updateRiderAvailability(updateReq, updateRes, updateNext);
      assert.strictEqual(updateRes.getStatusCode(), 200);
      const updateData = updateRes.getBody().data;
      assert.strictEqual(updateData.riderId, riderId);
      assert.strictEqual(updateData.isOnline, true);
      assert.strictEqual(updateData.latitude, 28.628);

      const { req: getReq, res: getRes, next: getNext } = mockReqRes({
        user: { id: riderId, role: 'DELIVERY_PARTNER' },
        query: {},
      });

      await deliveryController.getRiderAvailability(getReq, getRes, getNext);
      assert.strictEqual(getRes.getStatusCode(), 200);
      const getData = getRes.getBody().data;
      assert.strictEqual(getData.riderId, riderId);
      assert.strictEqual(getData.isOnline, true);
    });
  });

  // =========================================================================
  // Section 10: Phase 1.1 Security Stabilization Regression Tests
  // =========================================================================
  describe('Section 10: Phase 1.1 Security Stabilization Regression Tests', () => {
    const DeliveryController = require('../src/modules/delivery/delivery.controller');
    const { updateTaskStatusSchema } = require('../src/modules/delivery/delivery.validation');
    const { validateEnv } = require('../src/config/env');

    function mockHttp(options = {}) {
      const { body = {}, params = {}, query = {}, user = { id: 'rider-1', role: 'DELIVERY_PARTNER' } } = options;
      let statusCode = 200;
      let responseBody = null;
      const req = { body, params, query, headers: {}, user, id: 'sec-req-1' };
      const res = {
        status(code) {
          statusCode = code;
          return this;
        },
        json(data) {
          responseBody = data;
          return this;
        },
        getStatusCode: () => statusCode,
        getBody: () => responseBody,
      };
      const next = (err) => {
        if (err) throw err;
      };
      return { req, res, next };
    }

    it('blocks cross-rider availability IDOR on POST and GET and rejects inactive partners', async () => {
      const controller = new DeliveryController(deliveryService);
      harness.state.users.set('partner-1', {
        id: 'partner-1',
        fullName: 'Active Partner',
        role: 'DELIVERY_PARTNER',
        isActive: true,
      });
      harness.state.users.set('suspended-partner', {
        id: 'suspended-partner',
        fullName: 'Suspended Partner',
        role: 'DELIVERY_PARTNER',
        isActive: false,
      });

      // Spoofed riderId in POST body must be rejected (403)
      const spoofPost = mockHttp({
        user: { id: 'partner-1', role: 'DELIVERY_PARTNER' },
        body: { riderId: 'rider-2', isOnline: false },
      });
      await assert.rejects(
        () => controller.updateRiderAvailability(spoofPost.req, spoofPost.res, spoofPost.next),
        (err) => err.statusCode === 403
      );

      // Mismatched riderId in GET query must be rejected (403)
      const spoofGet = mockHttp({
        user: { id: 'partner-1', role: 'DELIVERY_PARTNER' },
        query: { riderId: 'rider-2' },
      });
      await assert.rejects(
        () => controller.getRiderAvailability(spoofGet.req, spoofGet.res, spoofGet.next),
        (err) => err.statusCode === 403
      );

      // Non-delivery user must be rejected (403)
      const shopperPost = mockHttp({
        user: { id: 'non-rider-user', role: 'CUSTOMER' },
        body: { isOnline: true },
      });
      await assert.rejects(
        () => controller.updateRiderAvailability(shopperPost.req, shopperPost.res, shopperPost.next),
        (err) => err.statusCode === 403
      );

      // Suspended/inactive partner must fail closed (403)
      const inactivePost = mockHttp({
        user: { id: 'suspended-partner', role: 'DELIVERY_PARTNER', isActive: false },
        body: { isOnline: true },
      });
      await assert.rejects(
        () => controller.updateRiderAvailability(inactivePost.req, inactivePost.res, inactivePost.next),
        (err) => err.statusCode === 403
      );
    });

    it('rejects missing, short, or legacy hardcoded DELIVERY_OTP_SECRET', async () => {
      const prevSecret = process.env.DELIVERY_OTP_SECRET;
      const prevNodeEnv = process.env.NODE_ENV;
      try {
        delete process.env.DELIVERY_OTP_SECRET;
        const noSecretService = new DeliveryService({ prisma: harness.client });
        await assert.rejects(
          () => noSecretService.dispatchDeliveryTask({ vendorOrderId: 'vo-1' }),
          /DELIVERY_OTP_SECRET must be explicitly configured/
        );

        const hardcodedSecretService = new DeliveryService({
          prisma: harness.client,
          otpSecret: 'wynkie_delivery_otp_handover_secret_key',
        });
        await assert.rejects(
          () => hardcodedSecretService.dispatchDeliveryTask({ vendorOrderId: 'vo-1' }),
          /DELIVERY_OTP_SECRET must be explicitly configured/
        );

        assert.throws(
          () =>
            validateEnv({
              NODE_ENV: 'staging',
              DATABASE_URL: 'postgres://staging.local/db',
              SUPABASE_URL: 'https://staging-project.supabase.co',
              SUPABASE_ANON_KEY: 'staging-anon-key',
              SUPABASE_SERVICE_ROLE_KEY: 'staging-sr-key',
              REDIS_KEY_PREFIX: 'wynkie:staging:',
              CLOUDINARY_UPLOAD_FOLDER: 'wynkie-staging',
              CASHFREE_ENV: 'sandbox',
              DELIVERY_OTP_SECRET: 'short',
            }),
          /DELIVERY_OTP_SECRET/
        );
        assert.throws(
          () =>
            validateEnv({
              NODE_ENV: 'production',
              DATABASE_URL: 'postgres://prod.local/db',
              SUPABASE_URL: 'https://prod-project.supabase.co',
              DELIVERY_OTP_SECRET: 'wynkie_delivery_otp_handover_secret_key',
            }),
          /DELIVERY_OTP_SECRET/
        );
      } finally {
        if (prevSecret === undefined) delete process.env.DELIVERY_OTP_SECRET;
        else process.env.DELIVERY_OTP_SECRET = prevSecret;
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = prevNodeEnv;
      }
    });

    it('blocks direct DELIVERED bypass in validation schema, service, and repository', async () => {
      const validationRes = updateTaskStatusSchema.safeParse({
        status: 'DELIVERED',
        latitude: 28.6,
        longitude: 77.3,
      });
      assert.strictEqual(validationRes.success, false, 'Validation schema must reject direct DELIVERED status');

      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });
      harness.state.vendorOrders.get('vo-1').fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      await assert.rejects(
        () => deliveryTaskRepo.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'DELIVERED' }),
        /Direct transition to DELIVERED is forbidden/
      );

      // Dedicated completion endpoint refuses completion prior to OTP verification
      await assert.rejects(
        () => deliveryService.completeTaskDelivery({ taskId: deliveryTask.id, user: { id: 'rider-1', role: 'DELIVERY_PARTNER' }, riderId: 'rider-1' }),
        /Customer OTP verification is required/
      );
    });

    it('prevents OTP replay and simultaneous concurrent OTP verification races', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });
      harness.state.vendorOrders.get('vo-1').fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      const first = await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });
      assert.strictEqual(first.isDelivered, true);

      // Replaying verified OTP must reject (out of transit / already verified)
      await assert.rejects(
        () =>
          deliveryService.verifyDeliveryOtp({
            taskId: deliveryTask.id,
            otp: customerDeliveryOtp,
            riderId: 'rider-1',
          }),
        /Cannot verify delivery OTP|already been verified/
      );
    });

    it('rejects concurrent in-flight OTP verification on the same task', async () => {
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });
      harness.state.vendorOrders.get('vo-1').fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      const [resA, resB] = await Promise.allSettled([
        deliveryService.verifyDeliveryOtp({ taskId: deliveryTask.id, otp: customerDeliveryOtp, riderId: 'rider-1' }),
        deliveryService.verifyDeliveryOtp({ taskId: deliveryTask.id, otp: customerDeliveryOtp, riderId: 'rider-1' }),
      ]);
      const fulfilled = [resA, resB].filter((r) => r.status === 'fulfilled');
      const rejected = [resA, resB].filter((r) => r.status === 'rejected');
      assert.strictEqual(fulfilled.length, 1);
      assert.strictEqual(rejected.length, 1);
      assert.match(rejected[0].reason.message, /already in progress|already been verified/);
    });

    it('strips otpHash and masks raw customer phone in rider task DTOs and redacts terminal PII', async () => {
      harness.state.customerOrders.get('co-1').shippingAddressSnapshot = {
        addressLine1: '42 Secret Street',
        city: 'Bangalore',
        postalCode: '560001',
        phone: '+919871234567',
      };
      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });

      assert.strictEqual(deliveryTask.otpHash, undefined);

      const activeList = await deliveryService.listDeliveryTasks({
        user: { id: 'rider-1', role: 'DELIVERY_AGENT' },
      });
      assert.strictEqual(activeList[0].otpHash, undefined);
      assert.strictEqual(activeList[0].dropAddressSnapshot.phone, '*********4567');
      assert.strictEqual(activeList[0].dropAddressSnapshot.maskedCustomerPhone, '*********4567');

      // Complete delivery -> terminal DTO redacts phone and street address for rider
      harness.state.vendorOrders.get('vo-1').fulfillmentStatus = 'READY_FOR_PICKUP';
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });
      await deliveryService.verifyDeliveryOtp({ taskId: deliveryTask.id, otp: customerDeliveryOtp, riderId: 'rider-1' });

      const completedDto = await deliveryService.getDeliveryTaskById({
        taskId: deliveryTask.id,
        user: { id: 'rider-1', role: 'DELIVERY_AGENT' },
        riderId: 'rider-1',
      });
      assert.strictEqual(completedDto.dropAddressSnapshot.phone, null);
      assert.strictEqual(completedDto.dropAddressSnapshot.addressLine1, undefined);
    });

    it('recognizes DELIVERY_PARTNER role uniformly in rider assignment and tasks', async () => {
      harness.state.users.set('unified-dp', {
        id: 'unified-dp',
        fullName: 'Unified Partner',
        phoneNumber: '+919800000001',
        role: 'DELIVERY_PARTNER',
        isActive: true,
      });
      harness.client.seedVerifiedPartner('unified-dp');
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'unified-dp',
      });
      const tasks = await deliveryService.listDeliveryTasks({
        user: { id: 'unified-dp', role: 'DELIVERY_PARTNER' },
      });
      assert.strictEqual(tasks.length, 1);
      assert.strictEqual(tasks[0].id, deliveryTask.id);
    });

    it('masks driverPhone in OrderService.getCustomerOrderById and suppresses it after DELIVERED', async () => {
      const OrderService = require('../src/modules/orders/order.service');
      const baseOrder = {
        id: 'co-mask-1',
        userId: 'cust-1',
        orderNumber: 'ORD-MASK-1',
        shippingAddressSnapshot: { city: 'Jalandhar' },
        vendorOrders: [
          {
            id: 'vo-mask-1',
            vendorOrderNumber: 'VO-MASK-1',
            items: [],
          },
        ],
        paymentIntents: [],
      };
      const makePrisma = (taskStatus) => ({
        customerOrder: {
          findUnique: async () => JSON.parse(JSON.stringify(baseOrder)),
        },
        shipment: {
          findMany: async () => [
            {
              id: 'shp-mask-1',
              vendorOrderId: 'vo-mask-1',
              shipmentNumber: 'SHP-1',
              carrierCode: 'WYNKIE_FLEET',
              trackingNumber: 'TRK-1',
              status: taskStatus === 'DELIVERED' ? 'DELIVERED' : 'IN_TRANSIT',
              deliveryTasks: [
                {
                  id: 'dt-mask-1',
                  taskNumber: 'TSK-1',
                  providerName: 'WYNKIE_FLEET',
                  taskStatus,
                  deliveryType: 'STANDARD',
                  driverName: 'Ravi Kumar',
                  driverPhone: '+919876543210',
                  trackingEvents: [],
                },
              ],
            },
          ],
        },
      });

      const activeSvc = new OrderService({ prisma: makePrisma('OUT_FOR_DELIVERY') });
      const activeRes = await activeSvc.getCustomerOrderById({ orderId: 'co-mask-1', userId: 'cust-1' });
      assert.strictEqual(activeRes.vendorOrders[0].shipments[0].deliveryTasks[0].driverPhone, '*********3210');

      const completedSvc = new OrderService({ prisma: makePrisma('DELIVERED') });
      const completedRes = await completedSvc.getCustomerOrderById({ orderId: 'co-mask-1', userId: 'cust-1' });
      assert.strictEqual(completedRes.vendorOrders[0].shipments[0].deliveryTasks[0].driverPhone, null);
      assert.strictEqual(completedRes.vendorOrders[0].shipments[0].deliveryTasks[0].driverName, null);
    });

    it('completeTaskDelivery enforces OTP + PAID Digital POD preconditions via controller and finalizes atomically', async () => {
      const controller = new DeliveryController(deliveryService);
      harness.state.vendorOrders.set('vo-complete-1', {
        id: 'vo-complete-1',
        customerOrderId: 'co-complete-1',
        vendorId: 'vendor-1',
        branchId: 'branch-1',
        fulfillmentStatus: 'READY_FOR_PICKUP',
        paymentStatus: 'PAID',
      });
      harness.state.customerOrders.set('co-complete-1', {
        id: 'co-complete-1',
        shippingAddressSnapshot: { city: 'Jalandhar' },
        checkoutSession: { paymentMethod: 'ONLINE' },
      });

      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-complete-1',
        assignedRiderId: 'rider-1',
      });
      const validTaskUuid = '44444444-4444-4444-8444-444444444444';
      const seededTask = harness.state.deliveryTasks.get(deliveryTask.id);
      harness.state.deliveryTasks.delete(deliveryTask.id);
      seededTask.id = validTaskUuid;
      harness.state.deliveryTasks.set(validTaskUuid, seededTask);

      await deliveryService.updateDeliveryTaskStatus({ taskId: validTaskUuid, newStatus: 'PICKED_UP', riderId: 'rider-1' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: validTaskUuid, newStatus: 'OUT_FOR_DELIVERY', riderId: 'rider-1' });

      // Must reject completion when OTP is not verified
      const beforeOtpReq = mockHttp({
        user: { id: 'rider-1', role: 'DELIVERY_PARTNER' },
        params: { id: validTaskUuid },
      });
      await assert.rejects(
        () => controller.completeTaskDelivery(beforeOtpReq.req, beforeOtpReq.res, beforeOtpReq.next),
        (err) => err.statusCode === 403
      );

      // Mark OTP verified & check unpaid Digital POD -> must reject 409
      harness.state.deliveryTasks.get(validTaskUuid).isOtpVerified = true;
      harness.state.vendorOrders.get('vo-complete-1').paymentStatus = 'AWAITING_DOORSTEP_QR_PAYMENT';
      harness.state.customerOrders.get('co-complete-1').checkoutSession = { paymentMethod: 'DIGITAL_POD' };
      await assert.rejects(
        () => controller.completeTaskDelivery(beforeOtpReq.req, beforeOtpReq.res, beforeOtpReq.next),
        (err) => err.statusCode === 409
      );

      // Once PAID is settled on server, completeTaskDelivery succeeds atomically
      harness.state.vendorOrders.get('vo-complete-1').paymentStatus = 'PAID';
      const paidReq = mockHttp({
        user: { id: 'rider-1', role: 'DELIVERY_PARTNER' },
        params: { id: validTaskUuid },
      });
      await controller.completeTaskDelivery(paidReq.req, paidReq.res, paidReq.next);
      assert.strictEqual(paidReq.res.getStatusCode(), 200);
      assert.strictEqual(paidReq.res.getBody().data.isDelivered, true);
      assert.strictEqual(harness.state.deliveryTasks.get(validTaskUuid).taskStatus, 'DELIVERED');
      assert.strictEqual(harness.state.shipments.get(deliveryTask.shipmentId).status, 'DELIVERED');
      assert.strictEqual(harness.state.vendorOrders.get('vo-complete-1').fulfillmentStatus, 'DELIVERED');
    });

    it('fails closed on active Employee without KYC, approved app without vehicle KYC, missing profile, absent Phase 2 model, and suspended partner across manual & automatic assignment', async () => {
      // 1. Real Phase 1.1 Prisma client without deliveryPartnerProfile model MUST fail closed
      const legacyPrisma = {
        ...harness.client,
        deliveryPartnerProfile: undefined,
      };
      legacyPrisma.$transaction = async (fn) => fn(legacyPrisma);
      const legacyTaskRepo = new DeliveryTaskRepository(legacyPrisma);
      const legacyService = new DeliveryService({
        prisma: legacyPrisma,
        shipmentRepo,
        deliveryTaskRepo: legacyTaskRepo,
        deliveryFeeRuleRepo,
        spatialRepo,
        orderRepo,
        redis: mockRedis,
        otpSecret: 'test_delivery_otp_secret_min_32_characters_ok',
      });

      const unblockedTask = await legacyService.dispatchDeliveryTask({ vendorOrderId: 'vo-1' });
      await assert.rejects(
        () => legacyService.assignRiderToTask({ taskId: unblockedTask.deliveryTask.id, riderId: 'rider-1' }),
        /Phase 2 partner profile model is not yet provisioned/
      );
      await assert.rejects(
        () => legacyService.updateRiderAvailability({ riderId: 'rider-1', isOnline: true, user: { id: 'rider-1', role: 'DELIVERY_PARTNER' } }),
        /Phase 2 partner profile model is not yet provisioned/
      );
      harness.state.deliveryTasks.clear();

      // 2. Active Employee without KYC profile -> fail closed on manual & dispatch/automatic assignment + availability
      harness.state.users.set('emp-only', { id: 'emp-only', fullName: 'Emp Only', role: 'DELIVERY_PARTNER', isActive: true });
      harness.state.employees.set('emp-only', { id: 'emp-1', userId: 'emp-only', status: 'ACTIVE' });
      harness.state.deliveryPartnerApplications.set('emp-only', { id: 'dapp-emp-1', userId: 'emp-only', status: 'APPROVED' });

      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1', assignedRiderId: 'emp-only' }),
        /Delivery partner profile missing/
      );
      // Confirm no orphaned assigned task was persisted on dispatch failure
      assert.strictEqual(harness.state.deliveryTasks.size, 0);

      const pendingTask = await deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1' });
      await assert.rejects(
        () => deliveryService.assignRiderToTask({ taskId: pendingTask.deliveryTask.id, riderId: 'emp-only' }),
        /Delivery partner profile missing/
      );
      await assert.rejects(
        () => deliveryService.updateRiderAvailability({ riderId: 'emp-only', isOnline: true }),
        /Delivery partner profile missing/
      );
      harness.state.deliveryTasks.clear();

      // 3. Approved Application without Vehicle KYC verification -> fail closed on manual & dispatch assignment
      harness.state.users.set('no-veh-dp', { id: 'no-veh-dp', fullName: 'No Vehicle KYC', role: 'DELIVERY_PARTNER', isActive: true });
      harness.client.seedVerifiedPartner('no-veh-dp', { vehicleKycVerified: false });
      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1', assignedRiderId: 'no-veh-dp' }),
        /vehicle KYC verification is incomplete/i
      );
      const tNoVeh = await deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1' });
      await assert.rejects(
        () => deliveryService.assignRiderToTask({ taskId: tNoVeh.deliveryTask.id, riderId: 'no-veh-dp' }),
        /vehicle KYC verification is incomplete/i
      );
      harness.state.deliveryTasks.clear();

      // 4. Suspended partner profile -> fail closed
      harness.state.users.set('susp-dp', { id: 'susp-dp', fullName: 'Suspended Partner', role: 'DELIVERY_PARTNER', isActive: true });
      harness.client.seedVerifiedPartner('susp-dp', { activationStatus: 'SUSPENDED' });
      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1', assignedRiderId: 'susp-dp' }),
        /activation status is SUSPENDED/i
      );
      const tSusp = await deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1' });
      await assert.rejects(
        () => deliveryService.assignRiderToTask({ taskId: tSusp.deliveryTask.id, riderId: 'susp-dp' }),
        /activation status is SUSPENDED/i
      );
      harness.state.deliveryTasks.clear();

      // 5. Missing training / agreement / background / expired doc -> fail closed
      harness.state.users.set('exp-doc-dp', { id: 'exp-doc-dp', fullName: 'Expired Doc Partner', role: 'DELIVERY_PARTNER', isActive: true });
      harness.client.seedVerifiedPartner('exp-doc-dp');
      harness.state.deliveryPartnerDocuments.set('exp-doc-dp', [
        { id: 'doc-exp', partnerProfileId: 'dprof-exp-doc-dp', documentType: 'DRIVING_LICENSE', status: 'VERIFIED', expiresAt: new Date(Date.now() - 10000) },
      ]);
      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1', assignedRiderId: 'exp-doc-dp' }),
        /invalid or expired KYC document/i
      );
    });

    it('admin approval does not auto-grant dispatch eligibility or duplicate canonical users and is concurrency-safe', async () => {
      const AdminDeliveryControlRepository = require('../src/repositories/AdminDeliveryControlRepository');
      const controlRepo = new AdminDeliveryControlRepository(harness.client);

      const candidateUserId = '55555555-5555-4555-8555-555555555555';
      harness.state.users.set(candidateUserId, {
        id: candidateUserId,
        fullName: 'Applicant Meera',
        role: 'DELIVERY_PARTNER',
        isActive: true,
      });
      harness.state.deliveryPartnerApplications.set(candidateUserId, {
        id: 'app-approve-1',
        userId: candidateUserId,
        status: 'SUBMITTED',
      });
      const initialUserCount = harness.state.users.size;

      const actorContext = { userId: 'core-admin-1', activeRole: 'CORE_ADMIN' };
      const [r1, r2] = await Promise.allSettled([
        controlRepo.reviewDeliveryApplication('app-approve-1', { actorContext, action: 'APPROVE', districtId: 'dist-1', notes: 'Docs checked' }),
        controlRepo.reviewDeliveryApplication('app-approve-1', { actorContext, action: 'APPROVE', districtId: 'dist-1', notes: 'Race retry' }),
      ]);
      assert.strictEqual([r1, r2].filter((r) => r.status === 'fulfilled').length, 1);
      assert.strictEqual([r1, r2].filter((r) => r.status === 'rejected').length, 1);

      // Canonical User count unchanged & application APPROVED
      assert.strictEqual(harness.state.users.size, initialUserCount);
      assert.strictEqual(harness.state.deliveryPartnerApplications.get(candidateUserId).status, 'APPROVED');

      // Approval alone MUST NOT grant dispatch or availability eligibility
      await assert.rejects(
        () => deliveryService.dispatchDeliveryTask({ vendorOrderId: 'vo-1', assignedRiderId: candidateUserId }),
        /Delivery partner profile missing/
      );
      await assert.rejects(
        () => deliveryService.updateRiderAvailability({ riderId: candidateUserId, isOnline: true }),
        /Delivery partner profile missing/
      );
    });

    it('isolates allowVerifiedDelivered strictly from HTTP and enforces /complete & /pod-verify authorization and client-data rejection', async () => {
      const controller = new DeliveryController(deliveryService);
      const validTaskUuid = '66666666-6666-4666-8666-666666666666';

      // Client injecting allowVerifiedDelivered in PATCH /status body or query must be rejected
      const injectedBody = mockHttp({
        user: { id: 'rider-1', role: 'DELIVERY_PARTNER' },
        params: { id: validTaskUuid },
        body: { status: 'OUT_FOR_DELIVERY', allowVerifiedDelivered: true },
      });
      await assert.rejects(
        () => controller.updateTaskStatus(injectedBody.req, injectedBody.res, injectedBody.next),
        (err) => err.statusCode === 400
      );

      const injectedQuery = {
        ...mockHttp({
          user: { id: 'rider-1', role: 'DELIVERY_PARTNER' },
          params: { id: validTaskUuid },
          body: { status: 'OUT_FOR_DELIVERY' },
        }),
      };
      injectedQuery.req.query = { allowVerifiedDelivered: 'true' };
      await assert.rejects(
        () => controller.updateTaskStatus(injectedQuery.req, injectedQuery.res, injectedQuery.next),
        (err) => err.statusCode === 403
      );

      // Client injecting allowVerifiedDelivered or payment claims on POST /complete or /pod-verify must be rejected
      const completeInjected = mockHttp({
        user: { id: 'rider-1', role: 'DELIVERY_PARTNER' },
        params: { id: validTaskUuid },
        body: { allowVerifiedDelivered: true, isOtpVerified: true },
      });
      await assert.rejects(
        () => controller.completeTaskDelivery(completeInjected.req, completeInjected.res, completeInjected.next),
        (err) => err.statusCode === 400
      );

      const podSpoofBody = mockHttp({
        user: { id: 'rider-1', role: 'DELIVERY_PARTNER' },
        params: { id: validTaskUuid },
        body: { isPaid: true, mockProviderConfirmation: { isPaid: true } },
      });
      await assert.rejects(
        () => controller.verifyTaskPodPayment(podSpoofBody.req, podSpoofBody.res, podSpoofBody.next),
        (err) => err.statusCode === 400
      );

      // Unassigned rider cannot call /complete or /pod-verify on another rider's task
      const { deliveryTask } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });
      const seededTask = harness.state.deliveryTasks.get(deliveryTask.id);
      harness.state.deliveryTasks.delete(deliveryTask.id);
      seededTask.id = validTaskUuid;
      seededTask.isOtpVerified = true;
      harness.state.deliveryTasks.set(validTaskUuid, seededTask);

      const wrongRiderComplete = mockHttp({
        user: { id: 'rider-2', role: 'DELIVERY_PARTNER' },
        params: { id: validTaskUuid },
        body: {},
      });
      await assert.rejects(
        () => controller.completeTaskDelivery(wrongRiderComplete.req, wrongRiderComplete.res, wrongRiderComplete.next),
        (err) => err.statusCode === 403
      );

      const wrongRiderPod = mockHttp({
        user: { id: 'rider-2', role: 'DELIVERY_PARTNER' },
        params: { id: validTaskUuid },
        body: {},
      });
      await assert.rejects(
        () => controller.verifyTaskPodPayment(wrongRiderPod.req, wrongRiderPod.res, wrongRiderPod.next),
        (err) => err.statusCode === 403
      );
    });

    it('rejects Vendor and Admin actors on /verify-otp, /pod-qr, /pod-verify, and /complete across routes, controller, and service', async () => {
      const controller = new DeliveryController(deliveryService);
      const validTaskUuid = '77777777-7777-4777-8777-777777777777';

      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: 'vo-1',
        assignedRiderId: 'rider-1',
      });
      const seededTask = harness.state.deliveryTasks.get(deliveryTask.id);
      harness.state.deliveryTasks.delete(deliveryTask.id);
      seededTask.id = validTaskUuid;
      seededTask.taskStatus = 'OUT_FOR_DELIVERY';
      harness.state.deliveryTasks.set(validTaskUuid, seededTask);

      const nonPartnerActors = [
        { id: 'vendor-owner-1', role: 'VENDOR_OWNER', vendorId: 'vendor-1' },
        { id: 'vendor-staff-1', role: 'VENDOR_STAFF', vendorId: 'vendor-1' },
        { id: 'core-admin-1', role: 'CORE_ADMIN', vendorId: null },
      ];

      for (const actor of nonPartnerActors) {
        for (const [method, body] of [
          ['verifyOtp', { otp: customerDeliveryOtp }],
          ['generatePodQr', {}],
          ['verifyTaskPodPayment', {}],
          ['completeTaskDelivery', {}],
        ]) {
          const ctx = mockHttp({
            user: { id: actor.id, role: actor.role },
            params: { id: validTaskUuid },
            body,
          });
          ctx.req.vendorScopeId = actor.vendorId;
          await assert.rejects(
            () => controller[method](ctx.req, ctx.res, ctx.next),
            (err) => err.statusCode === 403
          );
        }

        // Direct DeliveryService calls bypassing controller must also reject with 403
        await assert.rejects(
          () =>
            deliveryService.verifyDeliveryOtp({
              taskId: validTaskUuid,
              otp: customerDeliveryOtp,
              user: { id: actor.id, role: actor.role },
              vendorId: actor.vendorId,
            }),
          (err) => err.statusCode === 403
        );
        await assert.rejects(
          () =>
            deliveryService.generateTaskPodQr({
              taskId: validTaskUuid,
              user: { id: actor.id, role: actor.role },
              vendorId: actor.vendorId,
            }),
          (err) => err.statusCode === 403
        );
        await assert.rejects(
          () =>
            deliveryService.verifyTaskPodPayment({
              taskId: validTaskUuid,
              user: { id: actor.id, role: actor.role },
              vendorId: actor.vendorId,
            }),
          (err) => err.statusCode === 403
        );
        await assert.rejects(
          () =>
            deliveryService.completeTaskDelivery({
              taskId: validTaskUuid,
              user: { id: actor.id, role: actor.role },
              vendorId: actor.vendorId,
            }),
          (err) => err.statusCode === 403
        );
      }

      // Unassigned task cannot be verified or completed even by a valid DELIVERY_PARTNER
      seededTask.assignedRiderId = null;
      await assert.rejects(
        () => deliveryService.verifyDeliveryOtp({ taskId: validTaskUuid, otp: customerDeliveryOtp, riderId: 'rider-1' }),
        (err) => err.statusCode === 403
      );
      await assert.rejects(
        () => deliveryService.completeTaskDelivery({ taskId: validTaskUuid, riderId: 'rider-1' }),
        (err) => err.statusCode === 403
      );
    });

    it('keeps DeliveryTask non-DELIVERED when Cashfree webhook settles Digital POD payment before assigned partner completion', async () => {
      const PaymentRepository = require('../src/repositories/PaymentRepository');

      const customerOrder = {
        id: 'co-webhook-pod',
        paymentStatus: 'COLLECTION_DUE',
        orderStatus: 'CONFIRMED',
        shippingAddressSnapshot: { city: 'Bangalore' },
        checkoutSession: { paymentMethod: 'DIGITAL_POD' },
        vendorOrders: [],
      };
      const vendorOrder = {
        id: 'vo-webhook-pod',
        customerOrderId: 'co-webhook-pod',
        vendorId: 'vendor-1',
        branchId: 'branch-1',
        fulfillmentStatus: 'READY_FOR_PICKUP',
        paymentStatus: 'PENDING',
        customerOrder,
      };
      customerOrder.vendorOrders.push(vendorOrder);
      harness.state.customerOrders.set(customerOrder.id, customerOrder);
      harness.state.vendorOrders.set(vendorOrder.id, vendorOrder);
      harness.state.orderPolicySnapshots.set(vendorOrder.id, {
        id: 'ops-webhook-pod',
        vendorOrderId: vendorOrder.id,
        returnWindowMinutes: 1440,
      });

      const { deliveryTask, customerDeliveryOtp } = await deliveryService.dispatchDeliveryTask({
        vendorOrderId: vendorOrder.id,
        assignedRiderId: 'rider-1',
      });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'PICKED_UP' });
      await deliveryService.updateDeliveryTaskStatus({ taskId: deliveryTask.id, newStatus: 'OUT_FOR_DELIVERY' });

      // Step 1: Assigned partner verifies OTP -> waiting for POD payment
      const otpRes = await deliveryService.verifyDeliveryOtp({
        taskId: deliveryTask.id,
        otp: customerDeliveryOtp,
        riderId: 'rider-1',
      });
      assert.strictEqual(otpRes.pendingPayment, true);
      assert.strictEqual(harness.state.deliveryTasks.get(deliveryTask.id).taskStatus, 'HANDOVER_VERIFIED_PAYMENT_PENDING');

      // Step 2: Simulate Cashfree webhook settling payment via PaymentRepository.recordSuborderPaymentSuccess
      const podQrs = new Map([['qr-1', { id: 'qr-1', status: 'PENDING' }]]);
      const fakePaymentPrisma = {
        vendorOrder: {
          findUnique: async ({ where }) => {
            const vo = harness.state.vendorOrders.get(where.id);
            return vo ? { ...vo, customerOrder: harness.state.customerOrders.get(vo.customerOrderId) } : null;
          },
          update: async ({ where, data }) => {
            const vo = harness.state.vendorOrders.get(where.id);
            Object.assign(vo, data);
            return vo;
          },
        },
        doorstepPodQr: {
          update: async ({ where, data }) => {
            const qr = podQrs.get(where.id);
            Object.assign(qr, data);
            return qr;
          },
        },
        deliveryTask: {
          findFirst: async ({ where }) => {
            const notIn = where.taskStatus?.notIn || [];
            for (const task of harness.state.deliveryTasks.values()) {
              if (task.vendorOrderId === where.vendorOrderId && !notIn.includes(task.taskStatus)) {
                return { id: task.id, taskStatus: task.taskStatus };
              }
            }
            return null;
          },
        },
        customerOrder: {
          update: async ({ where, data }) => {
            const co = harness.state.customerOrders.get(where.id);
            Object.assign(co, data);
            return co;
          },
        },
      };

      const paymentRepo = new PaymentRepository(fakePaymentPrisma);
      await paymentRepo.recordSuborderPaymentSuccess({
        vendorOrderId: vendorOrder.id,
        doorstepPodQrId: 'qr-1',
        gatewayTransactionId: 'cf-txn-1',
      });

      // Payment is settled, but DeliveryTask MUST remain non-DELIVERED until partner completes
      assert.strictEqual(vendorOrder.paymentStatus, 'PAID');
      assert.notStrictEqual(vendorOrder.fulfillmentStatus, 'DELIVERED');
      assert.notStrictEqual(customerOrder.orderStatus, 'COMPLETED');
      assert.strictEqual(harness.state.deliveryTasks.get(deliveryTask.id).taskStatus, 'HANDOVER_VERIFIED_PAYMENT_PENDING');

      // Step 3: Assigned partner completes delivery
      const completed = await deliveryService.completeTaskDelivery({
        taskId: deliveryTask.id,
        riderId: 'rider-1',
      });
      assert.strictEqual(completed.taskStatus, 'DELIVERED');
      assert.strictEqual(vendorOrder.fulfillmentStatus, 'DELIVERED');
    });
  });
});
