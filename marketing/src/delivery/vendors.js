export const SHOP_PLATFORM = typeof __WYNKIE_SHOP_URL__ === 'string' ? __WYNKIE_SHOP_URL__ : 'https://shop.wynkie.in';

export function visitShop(vendor) {
  if (vendor?.destination) {
    try {
      const url = new URL(vendor.destination);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        const demo = url.href === SHOP_PLATFORM + '/';
        return { href: url.href, label: demo ? 'Explore WYNKIE Shop' : 'Visit Shop' };
      }
    } catch {
      // A missing or malformed listing URL falls back to the existing shop platform.
    }
  }
  return { href: SHOP_PLATFORM, label: 'Explore WYNKIE Shop' };
}

export const VENDORS = Object.freeze([
  Object.freeze({ id: 'kirana', name: 'Neighbourhood Kirana', category: 'Grocery', destination: SHOP_PLATFORM, placement: 'featured', priority: 10, x: -11.4 }),
  Object.freeze({ id: 'pharmacy', name: 'Corner Pharmacy', category: 'Pharmacy', destination: SHOP_PLATFORM, placement: 'standard', priority: 0, x: -5.32 }),
  Object.freeze({ id: 'bakery', name: 'The Corner Bakery', category: 'Bakery & café', destination: SHOP_PLATFORM, placement: 'standard', priority: 0, x: .62 }),
]);

export const PLACEMENT = Object.freeze({
  standard: { label: '', lighting: 0, attention: 0 },
  featured: { label: 'Featured demo', lighting: .17, attention: .12 },
  sponsored: { label: 'Sponsored demo', lighting: .19, attention: .16 },
});

export function priorityVendor(vendors = VENDORS) {
  return vendors.reduce((best, vendor) => !best || vendor.priority + PLACEMENT[vendor.placement].attention >
    best.priority + PLACEMENT[best.placement].attention ? vendor : best, null);
}

export const DELIVERY_VENDOR = priorityVendor();
export const marketInteraction = (progress) => progress >= .26 && progress < .76;
