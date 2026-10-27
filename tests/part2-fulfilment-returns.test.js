// =========================================================================
// ONE KEEP — Part 2 Test Suite: Fulfilment, 3PL Delivery, Substitutions & Refunds
// Validates:
// 1. 3PL shipment creation and delivery task assignment
// 2. Idempotent tracking events and delivery completion triggers
// 3. Grocery substitution rules (Rule DEC-08):
//    - Auto-approved if identical brand, identical spec, and price <= original
//    - Customer approval required if brand/spec differs or price increases
// 4. Customer decision on substitutions and resulting item adjustments
// 5. Partial and full refund limits: cannot exceed available captured amount
// 6. Idempotent refund creation via idempotencyKey
// =========================================================================

const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const FulfilmentRepository = require('../src/repositories/FulfilmentRepository');
const FulfilmentService = require('../src/services/FulfilmentService');

function createFulfilmentTestHarness() {
  const state = {
    vendorOrders: new Map(),
    orderItems: new Map(),
    variants: new Map(),
    shipments: new Map(),
    deliveryTasks: new Map(),
    trackingEvents: [],
    substitutions: new Map(),
    refunds: new Map(),
    refundItems: [],
    returnRequests: new Map(),
  };

  const client = {
    vendorOrder: {
      findUnique: async ({ where }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) return null;
        const refunds = [];
        for (const r of state.refunds.values()) {
          if (r.vendorOrderId === vo.id) refunds.push(r);
        }
        return { ...vo, refunds };
      },
      update: async ({ where, data }) => {
        const vo = state.vendorOrders.get(where.id);
        if (!vo) throw new Error('Order not found');
        Object.assign(vo, data);
        return vo;
      },
    },
    orderItem: {
      findUnique: async ({ where }) => state.orderItems.get(where.id) || null,
      update: async ({ where, data }) => {
        const it = state.orderItems.get(where.id);
        if (!it) throw new Error('Item not found');
        Object.assign(it, data);
        return it;
      },
    },
    listingVariant: {
      findUnique: async ({ where }) => state.variants.get(where.id) || null,
    },
    shipment: {
      create: async ({ data }) => {
        const id = `shp-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.shipments.set(id, record);
        return record;
      },
      findUnique: async ({ where }) => state.shipments.get(where.id) || null,
    },
    deliveryTask: {
      create: async ({ data }) => {
        const id = `dt-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.deliveryTasks.set(id, record);
        return record;
      },
      findUnique: async ({ where }) => {
        const dt = state.deliveryTasks.get(where.id);
        if (!dt) return null;
        const shipment = state.shipments.get(dt.shipmentId);
        return { ...dt, shipment };
      },
      update: async ({ where, data }) => {
        const dt = state.deliveryTasks.get(where.id);
        if (!dt) throw new Error('Task not found');
        Object.assign(dt, data);
        return dt;
      },
    },
    deliveryTrackingEvent: {
      findFirst: async ({ where }) => {
        return state.trackingEvents.find((e) => {
          if (where.deliveryTaskId && e.deliveryTaskId !== where.deliveryTaskId) return false;
          if (where.providerEventId && e.providerEventId !== where.providerEventId) return false;
          return true;
        }) || null;
      },
      create: async ({ data }) => {
        const id = `dte-${state.trackingEvents.length + 1}`;
        const record = { id, ...data, createdAt: new Date() };
        state.trackingEvents.push(record);
        return record;
      },
    },
    grocerySubstitution: {
      create: async ({ data }) => {
        const id = `sub-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.substitutions.set(id, record);
        return record;
      },
      findUnique: async ({ where }) => {
        const s = state.substitutions.get(where.id);
        if (!s) return null;
        const it = state.orderItems.get(s.orderItemId);
        return { ...s, orderItem: it };
      },
      update: async ({ where, data }) => {
        const s = state.substitutions.get(where.id);
        if (!s) throw new Error('Sub not found');
        Object.assign(s, data);
        return s;
      },
    },
    refund: {
      findUnique: async ({ where }) => {
        if (where.idempotencyKey) {
          for (const r of state.refunds.values()) {
            if (r.idempotencyKey === where.idempotencyKey) return r;
          }
        }
        return state.refunds.get(where.id) || null;
      },
      create: async ({ data }) => {
        const id = `ref-${Date.now()}`;
        const items = (data.items.create || []).map((it, idx) => ({
          id: `ri-${id}-${idx}`,
          refundId: id,
          ...it,
        }));
        for (const it of items) state.refundItems.push(it);
        const record = { id, ...data, items };
        state.refunds.set(id, record);
        return record;
      },
    },
    returnRequest: {
      create: async ({ data }) => {
        const id = `ret-${Date.now()}`;
        const record = { id, ...data, createdAt: new Date() };
        state.returnRequests.set(id, record);
        return record;
      },
    },
    $transaction: async (fn) => fn(client),
  };

  return { state, client };
}

describe('ONE KEEP — Part 2: Fulfilment, 3PL Delivery, Substitutions & Refunds', () => {
  let harness;
  let fulfilmentRepo;
  let fulfilmentService;
  let mockOrderRepo;

  beforeEach(() => {
    harness = createFulfilmentTestHarness();
    fulfilmentRepo = new FulfilmentRepository(harness.client);

    mockOrderRepo = {
      transitioned: [],
      transitionVendorOrderStatus: async ({ vendorOrderId, newStatus, reason }) => {
        mockOrderRepo.transitioned.push({ vendorOrderId, newStatus, reason });
        const vo = harness.state.vendorOrders.get(vendorOrderId);
        if (vo) vo.fulfillmentStatus = newStatus;
        return { success: true, newStatus };
      },
    };

    fulfilmentService = new FulfilmentService({
      prisma: harness.client,
      fulfilmentRepo,
      orderRepo: mockOrderRepo,
    });

    // Seed vendor order and order items
    harness.state.vendorOrders.set('vo-fulfil', {
      id: 'vo-fulfil',
      vendorId: 'vendor-fresh-mart',
      branchId: 'branch-fm-1',
      totalAmount: new Prisma.Decimal('500.00'),
      fulfillmentStatus: 'ACCEPTED',
      currency: 'INR',
    });

    const origVariant = {
      id: 'var-tomato-hybrid',
      sellingPrice: new Prisma.Decimal('40.00'),
      quantityUnit: 'KG',
      listing: { catalogProduct: { brandId: 'brand-veggie-1' } },
    };
    const desiVariant = {
      id: 'var-tomato-desi',
      sellingPrice: new Prisma.Decimal('38.00'),
      quantityUnit: 'KG',
      listing: { catalogProduct: { brandId: 'brand-veggie-1' } },
    };
    const premiumVariant = {
      id: 'var-tomato-premium',
      sellingPrice: new Prisma.Decimal('45.00'),
      quantityUnit: 'KG',
      listing: { catalogProduct: { brandId: 'brand-veggie-1' } },
    };

    harness.state.variants.set('var-tomato-hybrid', origVariant);
    harness.state.variants.set('var-tomato-desi', desiVariant);
    harness.state.variants.set('var-tomato-premium', premiumVariant);

    harness.state.orderItems.set('oi-tomato', {
      id: 'oi-tomato',
      vendorOrderId: 'vo-fulfil',
      listingVariantId: 'var-tomato-hybrid',
      quantity: new Prisma.Decimal('2'),
      unitPrice: new Prisma.Decimal('40.00'),
      totalAmount: new Prisma.Decimal('80.00'),
      itemStatus: 'PENDING',
      listingVariant: origVariant,
    });
  });

  it('creates 3PL shipment, delivery task, and transitions order to READY_FOR_PICKUP', async () => {
    const result = await fulfilmentService.dispatchWithDeliveryPartner({
      vendorOrderId: 'vo-fulfil',
      branchId: 'branch-fm-1',
      providerName: 'SHADOWFAX',
      pickupAddressSnapshot: { line1: 'Fresh Mart Shop 4' },
      dropAddressSnapshot: { line1: 'Flat 302, Green Park' },
      deliveryFeeCharged: '40.00',
    });

    assert.ok(result.shipment);
    assert.ok(result.deliveryTask);
    assert.equal(result.deliveryTask.providerName, 'SHADOWFAX');
    assert.equal(result.deliveryTask.taskStatus, 'ASSIGNED');

    const transition = mockOrderRepo.transitioned.find((t) => t.newStatus === 'READY_FOR_PICKUP');
    assert.ok(transition);
  });

  it('ingests tracking events idempotently and transitions order to DELIVERED when complete', async () => {
    const { deliveryTask } = await fulfilmentService.dispatchWithDeliveryPartner({
      vendorOrderId: 'vo-fulfil',
      branchId: 'branch-fm-1',
      providerName: 'SHADOWFAX',
      pickupAddressSnapshot: {},
      dropAddressSnapshot: {},
    });

    // 1. Ingest PICKED_UP event
    const ev1 = await fulfilmentService.ingestTrackingEvent({
      deliveryTaskId: deliveryTask.id,
      providerEventId: 'evt-track-1',
      eventType: 'PICKED_UP',
      status: 'IN_TRANSIT',
      latitude: 12.9716,
      longitude: 77.5946,
      description: 'Rider picked up parcel',
    });
    assert.equal(ev1.isDuplicate, false);

    // Duplicate tracking event is ignored
    const ev1Duplicate = await fulfilmentService.ingestTrackingEvent({
      deliveryTaskId: deliveryTask.id,
      providerEventId: 'evt-track-1',
      eventType: 'PICKED_UP',
      status: 'IN_TRANSIT',
    });
    assert.equal(ev1Duplicate.isDuplicate, true);

    // 2. Ingest DELIVERED event
    await fulfilmentService.ingestTrackingEvent({
      deliveryTaskId: deliveryTask.id,
      providerEventId: 'evt-track-2',
      eventType: 'DELIVERED',
      status: 'DELIVERED',
      description: 'Handed over to customer',
    });

    const deliveredTransition = mockOrderRepo.transitioned.find((t) => t.newStatus === 'DELIVERED');
    assert.ok(deliveredTransition);
  });

  it('automatically approves grocery substitutions when identical brand, spec, and price <= original (DEC-08)', async () => {
    // Original price: 40.00, Proposed: 38.00 (lower price, same brand & spec)
    const sub = await fulfilmentRepo.createGrocerySubstitution({
      orderItemId: 'oi-tomato',
      originalVariantId: 'var-tomato-hybrid',
      proposedVariantId: 'var-tomato-desi',
      originalUnitPrice: '40.00',
      proposedUnitPrice: '38.00',
      isSameBrand: true,
      isSameSpecification: true,
    });

    assert.equal(sub.status, 'AUTO_APPROVED');
    assert.equal(sub.autoApprovedReason, 'Identical brand and specification at same or lower price');
    assert.ok(sub.customerDecisionAt);
  });

  it('requires customer approval when substitution has different brand/spec or higher price (DEC-08)', async () => {
    // Proposed price: 45.00 (price increase)
    const sub = await fulfilmentRepo.createGrocerySubstitution({
      orderItemId: 'oi-tomato',
      originalVariantId: 'var-tomato-hybrid',
      proposedVariantId: 'var-tomato-premium',
      originalUnitPrice: '40.00',
      proposedUnitPrice: '45.00',
      isSameBrand: true,
      isSameSpecification: true,
    });

    assert.equal(sub.status, 'PENDING_APPROVAL');
    assert.equal(sub.autoApprovedReason, null);

    // Customer approves substitution: item updated to proposed variant and price
    const decision = await fulfilmentRepo.recordCustomerSubstitutionDecision({
      substitutionId: sub.id,
      approved: true,
    });

    assert.equal(decision.status, 'ACCEPTED');
    const updatedItem = harness.state.orderItems.get('oi-tomato');
    assert.equal(updatedItem.itemStatus, 'SUBSTITUTED');
    assert.equal(updatedItem.listingVariantId, 'var-tomato-premium');
    assert.equal(updatedItem.unitPrice.toString(), '45');
    // 45 * 2 = 90
    assert.equal(updatedItem.totalAmount.toString(), '90');
  });

  it('enforces that refund amount cannot exceed available captured order balance', async () => {
    // Order total is 500.00
    // Attempt refund of 600.00 (exceeds balance)
    await assert.rejects(
      async () => {
        await fulfilmentRepo.createRefund({
          vendorOrderId: 'vo-fulfil',
          paymentIntentId: 'pi-1',
          amount: '600.00',
          reason: 'Customer damaged items',
          idempotencyKey: 'ref-exceed-1',
        });
      },
      /Refund amount \(600\) exceeds available refundable balance \(500\)/
    );

    // Partial refund of 200.00 succeeds
    const partial1 = await fulfilmentRepo.createRefund({
      vendorOrderId: 'vo-fulfil',
      paymentIntentId: 'pi-1',
      amount: '200.00',
      reason: 'Missing item',
      idempotencyKey: 'ref-part-1',
    });
    assert.equal(partial1.isDuplicate, false);
    assert.equal(partial1.refund.amount.toString(), '200');

    // Second refund of 350.00 fails because only 300.00 is available
    await assert.rejects(
      async () => {
        await fulfilmentRepo.createRefund({
          vendorOrderId: 'vo-fulfil',
          paymentIntentId: 'pi-1',
          amount: '350.00',
          reason: 'Further complaint',
          idempotencyKey: 'ref-part-2',
        });
      },
      /Refund amount \(350\) exceeds available refundable balance \(300\)/
    );

    // Exact remaining 300.00 succeeds
    const partial2 = await fulfilmentRepo.createRefund({
      vendorOrderId: 'vo-fulfil',
      paymentIntentId: 'pi-1',
      amount: '300.00',
      reason: 'Final refund',
      idempotencyKey: 'ref-part-3',
    });
    assert.equal(partial2.refund.amount.toString(), '300');
  });

  it('enforces idempotency on duplicate refund creation with same idempotencyKey', async () => {
    const res1 = await fulfilmentRepo.createRefund({
      vendorOrderId: 'vo-fulfil',
      paymentIntentId: 'pi-1',
      amount: '50.00',
      reason: 'Duplicate check',
      idempotencyKey: 'idemp-refund-unique',
    });
    assert.equal(res1.isDuplicate, false);

    const res2 = await fulfilmentRepo.createRefund({
      vendorOrderId: 'vo-fulfil',
      paymentIntentId: 'pi-1',
      amount: '50.00',
      reason: 'Duplicate check retry',
      idempotencyKey: 'idemp-refund-unique',
    });
    assert.equal(res2.isDuplicate, true);
    assert.equal(res1.refund.id, res2.refund.id);
  });
});
