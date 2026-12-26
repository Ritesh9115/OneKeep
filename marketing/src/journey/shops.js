// The places shown on the map: real WYNKIE shops first, then shop types.
export const SHOP_URL = typeof __WYNKIE_SHOP_URL__ === 'string' ? __WYNKIE_SHOP_URL__ : 'https://shop.wynkie.in';

const category = (id, name, text, photo, lon, lat, icon) => Object.freeze({
  id, name, text, photo: `/homepage/${photo}.webp`, lon, lat, icon,
  href: `${SHOP_URL}/search?category=${id}`, action: `See ${name.toLowerCase()}`, kind: 'category',
});

export const CATEGORIES = Object.freeze([
  category('groceries', 'Groceries', 'Fresh vegetables, milk and daily needs', 'grocery', 75.5692, 31.3252, '🥬'),
  category('restaurants', 'Food', 'Meals, snacks and bakery items', 'food', 75.5852, 31.3262, '🍛'),
  category('fashion', 'Clothes', 'Clothes and shoes from local shops', 'retail', 75.5785, 31.3203, '👕'),
  category('services', 'Repairs', 'Phone repair, plumbing and home help', 'services', 75.5688, 31.3146, '🔧'),
  category('rentals', 'On rent', 'Cameras, tools and more for a few days', 'rentals', 75.5872, 31.3158, '📷'),
]);

const number = (value) => (value === null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const TYPES = {
  RETAIL: 'Local shop', GROCERY: 'Grocery shop', PHARMACY: 'Medical shop', RESTAURANT: 'Food', FOOD: 'Food',
  FOOD_BEVERAGE: 'Food', SERVICE: 'Service', SERVICES: 'Service', RENTAL: 'On rent', RENTALS: 'On rent',
};

function safePicture(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function toShops(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((shop) => shop?.slug && shop.tradeName && !shop.isDemo && (!shop.status || shop.status === 'ACTIVE')).map((shop) => {
    const branch = (shop.branches || []).find((b) => number(b.latitude) !== null && number(b.longitude) !== null);
    const area = [branch?.addressLine1 || shop.addressLine1, branch?.city || shop.city].filter(Boolean);
    return {
      id: `shop-${shop.slug}`,
      name: shop.tradeName,
      text: [...new Set(area)].join(', ') || TYPES[shop.businessType] || 'Local shop',
      type: TYPES[shop.businessType] || 'Local shop',
      photo: safePicture(shop.bannerUrl) || safePicture(shop.logoUrl),
      lon: branch ? number(branch.longitude) : null,
      lat: branch ? number(branch.latitude) : null,
      href: `${SHOP_URL}/shops/${encodeURIComponent(shop.slug)}`,
      action: 'Visit shop',
      kind: 'shop',
    };
  });
}

export async function loadShops({ signal } = {}) {
  const response = await fetch('/api/v1/vendors/public?limit=24', { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Shops could not be loaded (${response.status})`);
  return toShops((await response.json())?.data);
}

export const onMap = (shop, area) => shop.lon !== null && shop.lat !== null &&
  shop.lon > area.west && shop.lon < area.east && shop.lat > area.south && shop.lat < area.north;
