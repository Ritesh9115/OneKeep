const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Prisma } = require('@prisma/client');

const CartRepository = require('../src/repositories/CartRepository');
const CartService = require('../src/modules/cart/cart.service');

test('Phase 2 — Cart N+1 Elimination, Debounced Activity & Duplicate Read Removal', async (t) => {
  await t.test('1. getCartDetails eliminates duplicate cart fetch and debounces lastActivityAt (<5m skipped, >=5m updated)', async () => {
    const userId = crypto.randomUUID();
    const cartId = crypto.randomUUID();
    const variantId1 = crypto.randomUUID();
    const variantId2 = crypto.randomUUID();
    const branchId = crypto.randomUUID();
    const vendorId = crypto.randomUUID();

    let findFirstCalls = 0;
    let findUniqueCartCalls = 0;
    let cartUpdateCalls = 0;
    let inventoryFindManyCalls = 0;
    let inventoryFindUniqueCalls = 0;

    const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000);
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);

    const cartRecord = {
      id: cartId,
      userId,
      status: 'ACTIVE',
      cartType: 'PERSONAL',
      appliedCouponCode: null,
      appliedCouponCampaignId: null,
      lastActivityAt: twoMinAgo,
      expiresAt: null,
      items: [
        {
          id: crypto.randomUUID(),
          cartId,
          listingVariantId: variantId1,
          branchId,
          quantity: new Prisma.Decimal('2'),
          addedPrice: new Prisma.Decimal('150.00'),
          currency: 'INR',
          selectedOptions: {},
          notes: null,
          createdAt: twoMinAgo,
          updatedAt: twoMinAgo,
          listingVariant: {
            id: variantId1,
            sellingPrice: new Prisma.Decimal('150.00'),
            mrp: new Prisma.Decimal('180.00'),
            isActive: true,
            variantTitle: '500g',
            vendorSku: 'SKU-1',
            quantityUnit: 'UNIT',
            isWeighted: false,
            listing: {
              id: crypto.randomUUID(),
              title: 'Cold Brew Pack',
              vendorId,
              categoryId: crypto.randomUUID(),
              listingStatus: 'PUBLISHED',
              vendor: { id: vendorId, tradeName: 'Roasters', legalName: 'Roasters Pvt Ltd', status: 'ACTIVE' },
              media: [],
              catalogProduct: null,
            },
          },
          branch: {
            id: branchId,
            name: 'Indiranagar',
            branchCode: 'IND',
            isActive: true,
            isTemporarilyClosed: false,
            vendorId,
            isDeliveryEnabled: true,
            isPickupEnabled: true,
          },
        },
        {
          id: crypto.randomUUID(),
          cartId,
          listingVariantId: variantId2,
          branchId,
          quantity: new Prisma.Decimal('4'),
          addedPrice: new Prisma.Decimal('200.00'),
          currency: 'INR',
          selectedOptions: {},
          notes: null,
          createdAt: twoMinAgo,
          updatedAt: twoMinAgo,
          listingVariant: {
            id: variantId2,
            sellingPrice: new Prisma.Decimal('220.00'), // price changed
            mrp: new Prisma.Decimal('250.00'),
            isActive: true,
            variantTitle: '1kg',
            vendorSku: 'SKU-2',
            quantityUnit: 'UNIT',
            isWeighted: false,
            listing: {
              id: crypto.randomUUID(),
              title: 'Espresso Beans',
              vendorId,
              categoryId: crypto.randomUUID(),
              listingStatus: 'PUBLISHED',
              vendor: { id: vendorId, tradeName: 'Roasters', legalName: 'Roasters Pvt Ltd', status: 'ACTIVE' },
              media: [],
              catalogProduct: null,
            },
          },
          branch: {
            id: branchId,
            name: 'Indiranagar',
            branchCode: 'IND',
            isActive: true,
            isTemporarilyClosed: false,
            vendorId,
            isDeliveryEnabled: true,
            isPickupEnabled: true,
          },
        },
      ],
    };

    const mockPrisma = {
      cart: {
        findFirst: async () => {
          findFirstCalls += 1;
          return cartRecord;
        },
        findUnique: async () => {
          findUniqueCartCalls += 1;
          return cartRecord;
        },
        update: async ({ data }) => {
          cartUpdateCalls += 1;
          Object.assign(cartRecord, data);
          return cartRecord;
        },
      },
      inventoryBalance: {
        findMany: async ({ where }) => {
          inventoryFindManyCalls += 1;
          assert.equal(where.OR.length, 2, 'Should batch both items into a single findMany OR filter');
          return [
            {
              branchId,
              listingVariantId: variantId1,
              onHandQty: new Prisma.Decimal('10'),
              reservedQty: new Prisma.Decimal('2'),
              transferReservedQty: new Prisma.Decimal('0'),
              damagedQty: new Prisma.Decimal('1'), // sellable = 7 >= 2
            },
            {
              branchId,
              listingVariantId: variantId2,
              onHandQty: new Prisma.Decimal('3'),
              reservedQty: new Prisma.Decimal('0'),
              transferReservedQty: new Prisma.Decimal('0'),
              damagedQty: new Prisma.Decimal('0'), // sellable = 3 < 4
            },
          ];
        },
        findUnique: async () => {
          inventoryFindUniqueCalls += 1;
          throw new Error('findUnique must not be called when findMany is available');
        },
      },
    };

    const repo = new CartRepository(mockPrisma);
    const service = new CartService({ prisma: mockPrisma, cartRepo: repo });

    // Read 1: lastActivityAt is 2 mins ago (<5m) -> 1 cart fetch, 0 updates, 1 batched inventory query
    const res1 = await service.getCartDetails({ userId });
    assert.equal(findFirstCalls, 1, 'Should fetch user cart once');
    assert.equal(findUniqueCartCalls, 0, 'Must NOT call getCartWithDetails/findUnique a second time');
    assert.equal(cartUpdateCalls, 0, 'Recent cart read (<5m) must skip lastActivityAt update');
    assert.equal(inventoryFindManyCalls, 1, 'Multi-item inventory must batch into 1 findMany query');
    assert.equal(inventoryFindUniqueCalls, 0);

    assert.equal(res1.cart.subtotalAmount, 1180); // (150*2) + (220*4)
    assert.equal(res1.cart.hasPriceChanges, true);
    assert.equal(res1.cart.hasAvailabilityIssues, true);
    assert.equal(res1.cart.items[0].sellableStock, 7);
    assert.equal(res1.cart.items[0].isAvailable, true);
    assert.equal(res1.cart.items[1].sellableStock, 3);
    assert.equal(res1.cart.items[1].isAvailable, false);

    // Read 2: stale cart (10 mins ago >= 5m) -> triggers lastActivityAt update
    cartRecord.lastActivityAt = tenMinAgo;
    await service.getCartDetails({ userId });
    assert.equal(cartUpdateCalls, 1, 'Stale cart read (>=5m) must update lastActivityAt');
  });

  await t.test('2. hydrateCartDetails falls back safely to findUnique when mock lacks findMany and deduplicates duplicate pairs', async () => {
    const branchId = crypto.randomUUID();
    const variantId = crypto.randomUUID();
    let findUniqueCalls = 0;

    const mockPrisma = {
      inventoryBalance: {
        findUnique: async () => {
          findUniqueCalls += 1;
          return {
            branchId,
            listingVariantId: variantId,
            onHandQty: new Prisma.Decimal('5'),
            reservedQty: new Prisma.Decimal('1'),
            transferReservedQty: new Prisma.Decimal('0'),
            damagedQty: new Prisma.Decimal('0'),
          };
        },
      },
    };

    const repo = new CartRepository(mockPrisma);
    const fakeCart = {
      id: crypto.randomUUID(),
      userId: null,
      status: 'ACTIVE',
      items: [1, 2].map((idx) => ({
        id: `item-${idx}`,
        listingVariantId: variantId,
        branchId,
        quantity: new Prisma.Decimal('1'),
        addedPrice: new Prisma.Decimal('100.00'),
        currency: 'INR',
        listingVariant: {
          id: variantId,
          sellingPrice: new Prisma.Decimal('100.00'),
          isActive: true,
          listing: { id: 'l-1', title: 'Item', vendorId: 'v-1', listingStatus: 'PUBLISHED' },
        },
        branch: { id: branchId, name: 'Branch', isActive: true, isTemporarilyClosed: false, vendorId: 'v-1' },
      })),
    };

    const details = await repo.hydrateCartDetails(fakeCart, { revalidate: true });
    assert.equal(findUniqueCalls, 1, 'Duplicate (branchId, listingVariantId) pairs should be deduplicated');
    assert.equal(details.items.length, 2);
    assert.equal(details.items[0].sellableStock, 4);
    assert.equal(details.items[1].sellableStock, 4);
  });
});
