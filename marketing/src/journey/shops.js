// Where each shop in the 3D market leads: real WYNKIE shops first, then shop types.
export const SHOP_URL = typeof __WYNKIE_SHOP_URL__ === 'string' ? __WYNKIE_SHOP_URL__ : 'https://shop.wynkie.in';

const category = (id, name, text) => Object.freeze({
  id, name, text, href: `${SHOP_URL}/search?category=${id}`, action: `See ${name.toLowerCase()}`,
});

export const CATEGORIES = Object.freeze([
  category('groceries', 'Groceries', 'Fresh vegetables, milk and daily needs'),
  category('restaurants', 'Food', 'Meals, snacks and bakery items'),
  category('fashion', 'Clothes', 'Clothes and shoes from local shops'),
  category('services', 'Repairs', 'Phone repair, plumbing and home help'),
  category('rentals', 'On rent', 'Cameras, tools and more for a few days'),
  Object.freeze({ id: 'all', name: 'All shops', text: 'Every shop on WYNKIE, in one place', href: `${SHOP_URL}/discover`, action: 'See all shops' }),
]);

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

// Every branch with a real position, for the pins on the phone map.
function toPlaces(branches) {
  if (!Array.isArray(branches)) return [];
  return branches.filter(({ latitude, longitude, isActive }) => isActive !== false && Number(latitude) && Number(longitude)).map((branch) => ({
    lat: Number(branch.latitude),
    lon: Number(branch.longitude),
    text: [...new Set([branch.addressLine1, branch.city].filter(Boolean))].join(', '),
  }));
}

export function toShops(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((shop) => shop?.slug && shop.tradeName && !shop.isDemo && (!shop.status || shop.status === 'ACTIVE')).map((shop) => {
    const branch = shop.branches?.[0];
    const area = [branch?.addressLine1 || shop.addressLine1, branch?.city || shop.city].filter(Boolean);
    return {
      id: `shop-${shop.slug}`,
      name: shop.tradeName,
      text: [...new Set(area)].join(', ') || TYPES[shop.businessType] || 'Local shop',
      places: toPlaces(shop.branches),
      photo: safePicture(shop.bannerUrl) || safePicture(shop.logoUrl),
      href: `${SHOP_URL}/shops/${encodeURIComponent(shop.slug)}`,
      action: 'Visit shop',
    };
  });
}

export async function loadShops({ signal } = {}) {
  const response = await fetch('/api/v1/vendors/public?limit=100', { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Shops could not be loaded (${response.status})`);
  return toShops((await response.json())?.data);
}

// Asked for once, used by the list, the phone map and the 3D market.
let asked;
export const liveShops = () => (asked ??= loadShops());
