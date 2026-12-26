// Behaviour the vendor, shop and delivery apps depend on, plus what must never reach a public page.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');

const ListingService = require('../src/modules/catalog/listing.service');
const { hydrateListing } = require('../src/shared/utils/listingHydrator');
const CartRepository = require('../src/repositories/CartRepository');
const { createDistributedRateLimiter } = require('../src/middleware/rate-limit/redisRateLimiter');
const load = (path, name) => {
  const mod = require(path);
  return mod[name] || mod;
};
const PosService = load('../src/modules/pos/pos.service', 'PosService');
const ServiceBookingService = load('../src/services/ServiceBookingService', 'ServiceBookingService');
const DeliveryService = load('../src/services/DeliveryService', 'DeliveryService');
const GroupCommerceService = load('../src/modules/group-commerce/groupCommerce.service', 'GroupCommerceService');

const money = (v) => new Prisma.Decimal(v);

describe('products', () => {
  test('editing cannot publish a product or move it to another shop', async () => {
    let saved;
    const service = new ListingService({ updateListing: async (_id, data) => { saved = data; return data; } });
    await service.updateListing('l1', { title: ' Rice ', listingStatus: 'PUBLISHED', vendorId: 'other' }, 'v1');
    assert.deepEqual(saved, { title: 'Rice' });
    await assert.rejects(async () => service.updateListing('l1', { listingStatus: 'PUBLISHED' }, 'v1'), (e) => e.statusCode === 400);
  });

  test('a public product never carries owner contacts, tax or payout details, or the buying price', () => {
    const json = JSON.stringify(
      hydrateListing({
        id: 'l1',
        title: 'Rice',
        vendorId: 'v1',
        vendor: {
          id: 'v1', tradeName: 'Shop', primaryContactEmail: 'SECRET', primaryContactPhone: 'SECRET', primaryContactName: 'SECRET',
          taxIdentifier: 'SECRET', cashfreeVendorId: 'SECRET', legalName: 'SECRET', rejectionReason: 'SECRET',
        },
        variants: [{ id: 'x', isActive: true, sellingPrice: '10', mrp: '12', costPrice: 'SECRET' }],
      })
    );
    assert.match(json, /Shop/);
    assert.doesNotMatch(json, /SECRET/);
  });
});

test('the cart charges for menu extras, but not for extras of another dish', async () => {
  const options = [
    { id: 'cheese', optionName: 'Extra cheese', priceAdjustment: '40.00', modifierGroup: { menuItem: { listingId: 'l1' } } },
    { id: 'other', optionName: 'Not this dish', priceAdjustment: '-90.00', modifierGroup: { menuItem: { listingId: 'l2' } } },
  ];
  const repo = new CartRepository({ modifierOption: { findMany: async () => options } });
  const cart = await repo.hydrateCartDetails(
    {
      id: 'c', userId: 'u', status: 'ACTIVE',
      items: [{
        id: 'i', listingVariantId: 'x', quantity: money(2), addedPrice: money(250), currency: 'INR',
        selectedOptions: { modifierOptionIds: ['cheese', 'other'] },
        listingVariant: { sellingPrice: money(250), isActive: true, listing: { id: 'l1', title: 'Pizza', vendorId: 'v', listingStatus: 'PUBLISHED' } },
      }],
    },
    { revalidate: false }
  );
  const line = (cart.items || cart.lineItems)[0];
  assert.equal(line.currentPrice, 290);
  assert.equal(line.totalPrice, 580);
  assert.deepEqual(line.extras, [{ name: 'Extra cheese', price: 40 }]);
  assert.equal(line.isPriceChanged, false);
});

test('a counter sale is found by receipt number, only by its own shop and branch', async () => {
  const sale = {
    id: 's', saleNumber: 'POS-1-001', vendorId: 'v1', branchId: 'b1', status: 'COMPLETED', totalAmount: money(100),
    items: [{ id: 'i', itemTitleSnapshot: 'Rice', unitPrice: money(50), quantity: money(2), returnedQuantity: money(1) }],
  };
  const service = Object.create(PosService.prototype);
  service.prisma = { posSale: { findUnique: async ({ where }) => (where.saleNumber === sale.saleNumber ? sale : null) } };
  const found = await service.findSaleByNumber({ vendorId: 'v1', branchId: 'b1', saleNumber: ' pos-1-001 ' });
  assert.equal(found.items[0].returnableQuantity, 1);
  for (const who of [{ vendorId: 'v2', branchId: 'b1' }, { vendorId: 'v1', branchId: 'b2' }, { vendorId: undefined }]) {
    await assert.rejects(() => service.findSaleByNumber({ ...who, saleNumber: 'POS-1-001' }), (e) => e.statusCode === 404);
  }
});

test('"my bookings" always means the signed-in person, even for a shop owner', async () => {
  let query;
  const service = Object.create(ServiceBookingService.prototype);
  service.serviceBookingRepo = { getServiceBookings: async (q) => { query = q; return { bookings: [] }; } };
  await service.listServiceBookings({ mine: true, take: 50, customerId: 'someone-else' }, { userId: 'me', role: 'VENDOR_OWNER', vendorId: 'v1' });
  assert.equal(query.customerId, 'me');
  assert.equal(query.vendorId, undefined);
});

test('a group order can only go to an address the payer owns', async () => {
  const service = Object.create(GroupCommerceService.prototype);
  const tx = { userAddress: { findFirst: async ({ where }) => (where.userId === 'me' ? { recipientName: 'Asha', addressLine1: '12 Model Town', city: 'Jalandhar' } : null) } };
  const snapshot = await service._resolveShippingSnapshot(tx, { shippingAddressId: 'a' }, 'me');
  assert.equal(snapshot.addressLine1, '12 Model Town');
  await assert.rejects(() => service._resolveShippingSnapshot(tx, { shippingAddressId: 'a' }, 'stranger'), (e) => e.statusCode === 422);
});

test('riders see what to collect and where, not the shop’s earnings', () => {
  const service = Object.create(DeliveryService.prototype);
  const order = {
    totalAmount: money(320), paymentStatus: 'PENDING', commissionRate: 'SECRET', commissionAmount: 'SECRET', vendorPayoutAmount: 'SECRET',
    vendor: { tradeName: 'Shop', primaryContactEmail: 'SECRET' }, branch: { addressLine1: 'Main road', city: 'Jalandhar', phoneNumber: '123' }, items: [],
  };
  const open = service._riderOrderDetails({ taskStatus: 'ASSIGNED', shipment: { vendorOrder: order } });
  assert.equal(open.orderTotal, 320);
  assert.equal(open.paymentMethod, 'DIGITAL_POD');
  assert.doesNotMatch(JSON.stringify(open), /SECRET/);
  assert.equal(service._riderOrderDetails({ taskStatus: 'DELIVERED', shipment: { vendorOrder: order } }).vendor.phone, null);
});

test('forging addresses gives a sign-in attacker 3 times the normal limit, not 10', async () => {
  const saved = process.env.RENDER;
  process.env.RENDER = 'true';
  try {
    const limiter = createDistributedRateLimiter({
      name: 'login-cap', maxRequests: 2, sharedPeerMultiplier: 3, redis: { isAvailable: () => false, getClient: () => null },
    });
    let allowed = 0;
    for (let i = 0; i < 20; i += 1) {
      const req = { ip: '162.158.1.1', path: '/login', headers: { 'cf-connecting-ip': '1.2.3.4', 'x-vercel-forwarded-for': `9.9.9.${i}` } };
      await limiter(req, { setHeader() {} }, (err) => { if (!err) allowed += 1; });
    }
    assert.equal(allowed, 6);
  } finally {
    if (saved === undefined) delete process.env.RENDER;
    else process.env.RENDER = saved;
  }
});
