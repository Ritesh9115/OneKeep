const AppError = require('../errors/AppError');

const DEMO_SLUG_PREFIX = 'wynkie-demo-';

function isDemoSlug(slug) {
  return String(slug || '').trim().toLowerCase().startsWith(DEMO_SLUG_PREFIX);
}

async function assertNotDemoVendor(prismaOrTx, vendorId, operation = 'transaction') {
  if (!vendorId || typeof prismaOrTx?.vendor?.findUnique !== 'function') return;
  const vendor = await prismaOrTx.vendor.findUnique({
    where: { id: vendorId },
    select: { id: true, slug: true },
  });
  if (vendor && isDemoSlug(vendor.slug)) {
    throw new AppError(
      `Demo Marketplace stores cannot perform real ${operation} operations.`,
      403,
      'DEMO_CHECKOUT_FORBIDDEN'
    );
  }
}

async function assertNotDemoVendorIds(prismaOrTx, vendorIds = [], operation = 'transaction') {
  const uniqueIds = Array.from(new Set((vendorIds || []).filter(Boolean)));
  if (uniqueIds.length === 0 || typeof prismaOrTx?.vendor?.findMany !== 'function') return;
  const vendors = await prismaOrTx.vendor.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, slug: true },
  });
  if ((vendors || []).some((v) => isDemoSlug(v.slug))) {
    throw new AppError(
      `Demo Marketplace stores cannot perform real ${operation} operations.`,
      403,
      'DEMO_CHECKOUT_FORBIDDEN'
    );
  }
}

module.exports = {
  DEMO_SLUG_PREFIX,
  DEMO_SLUG_PREFIX,
  isDemoSlug,
  assertNotDemoVendor,
  assertNotDemoVendorIds,
};
