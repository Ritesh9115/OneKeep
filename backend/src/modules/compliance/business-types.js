// =========================================================================
// ONE KEEP — Canonical Business Type Taxonomy & Multi-Vertical Capabilities
// Bridges Shop onboarding values, Compliance evaluator rules, and Vendor Portal UI.
// =========================================================================

const CANONICAL_BUSINESS_TYPES = Object.freeze([
  'RETAIL',
  'GROCERY',
  'PHARMACY',
  'FOOD_BEVERAGE',
  'SERVICE',
  'RENTAL',
]);

const BUSINESS_TYPE_ALIASES = Object.freeze({
  RETAIL: 'RETAIL',
  COMMERCIAL: 'RETAIL',
  ELECTRONICS: 'RETAIL',
  FASHION: 'RETAIL',
  OTHER: 'RETAIL',
  GROCERY: 'GROCERY',
  GROCERIES: 'GROCERY',
  PHARMACY: 'PHARMACY',
  PHARMACIES: 'PHARMACY',
  HEALTHCARE: 'PHARMACY',
  MEDICAL: 'PHARMACY',
  FOOD_BEVERAGE: 'FOOD_BEVERAGE',
  FOOD_AND_BEVERAGE: 'FOOD_BEVERAGE',
  FOOD: 'FOOD_BEVERAGE',
  RESTAURANT: 'FOOD_BEVERAGE',
  RESTAURANTS: 'FOOD_BEVERAGE',
  SERVICE: 'SERVICE',
  SERVICES: 'SERVICE',
  RENTAL: 'RENTAL',
  RENTALS: 'RENTAL',
});

const CAPABILITIES_BY_BUSINESS_TYPE = Object.freeze({
  RETAIL: {
    canonicalType: 'RETAIL',
    catalogListings: true,
    branchInventory: true,
    retailOrders: true,
    posSync: true,
    restaurantMenuKot: false,
    serviceAppointments: false,
    equipmentRentals: false,
    mandatoryComplianceDocs: ['GSTIN_CERTIFICATE'],
  },
  GROCERY: {
    canonicalType: 'GROCERY',
    catalogListings: true,
    branchInventory: true,
    retailOrders: true,
    posSync: true,
    restaurantMenuKot: false,
    serviceAppointments: false,
    equipmentRentals: false,
    mandatoryComplianceDocs: ['FSSAI_LICENSE'],
  },
  PHARMACY: {
    canonicalType: 'PHARMACY',
    catalogListings: true,
    branchInventory: true,
    retailOrders: true,
    posSync: true,
    restaurantMenuKot: false,
    serviceAppointments: false,
    equipmentRentals: false,
    mandatoryComplianceDocs: ['DRUG_LICENSE'],
  },
  FOOD_BEVERAGE: {
    canonicalType: 'FOOD_BEVERAGE',
    catalogListings: true,
    branchInventory: true,
    retailOrders: true,
    posSync: true,
    restaurantMenuKot: true,
    serviceAppointments: false,
    equipmentRentals: false,
    mandatoryComplianceDocs: ['FSSAI_LICENSE'],
  },
  SERVICE: {
    canonicalType: 'SERVICE',
    catalogListings: true,
    branchInventory: false,
    retailOrders: false,
    posSync: false,
    restaurantMenuKot: false,
    serviceAppointments: true,
    equipmentRentals: false,
    mandatoryComplianceDocs: ['PAN_CARD'],
  },
  RENTAL: {
    canonicalType: 'RENTAL',
    catalogListings: true,
    branchInventory: false,
    retailOrders: false,
    posSync: false,
    restaurantMenuKot: false,
    serviceAppointments: false,
    equipmentRentals: true,
    mandatoryComplianceDocs: ['PAN_CARD'],
  },
});

/**
 * Allowed values for `vendors.business_type` enforced by PostgreSQL CHECK constraint `chk_vendors_business_type`.
 */
const DB_ALLOWED_VENDOR_BUSINESS_TYPES = Object.freeze([
  'RETAIL',
  'GROCERY',
  'RESTAURANT',
  'SERVICES',
  'RENTALS',
  'HYBRID',
]);

const CANONICAL_TO_DB_BUSINESS_TYPE = Object.freeze({
  RETAIL: 'RETAIL',
  GROCERY: 'GROCERY',
  PHARMACY: 'RETAIL',
  FOOD_BEVERAGE: 'RESTAURANT',
  SERVICE: 'SERVICES',
  RENTAL: 'RENTALS',
});

/**
 * Normalize legacy/UI/onboarding businessType strings to canonical vertical classification.
 *
 * @param {string} rawType
 * @returns {string}
 */
function normalizeBusinessType(rawType) {
  const clean = String(rawType || 'RETAIL').trim().toUpperCase();
  if (clean === 'HYBRID') return 'RETAIL';
  return BUSINESS_TYPE_ALIASES[clean] || 'RETAIL';
}

/**
 * Map UI/canonical vertical(s) into a valid `vendors.business_type` DB value
 * that satisfies PostgreSQL constraint `chk_vendors_business_type`.
 * Preserves multi-vertical selection as `HYBRID`, while specific canonical
 * verticals (e.g. PHARMACY, FOOD_BEVERAGE, SERVICE, RENTAL) are also recorded
 * verbatim in `vendor_vertical_capabilities`.
 *
 * @param {string} rawType
 * @param {string[]|null} [enabledVerticals]
 * @returns {string}
 */
function toDbVendorBusinessType(rawType, enabledVerticals = null) {
  const cleanRaw = String(rawType || '').trim().toUpperCase();
  const normalizedVerticals = Array.isArray(enabledVerticals)
    ? Array.from(new Set(enabledVerticals.map((v) => normalizeBusinessType(v)).filter(Boolean)))
    : [];

  if (cleanRaw === 'HYBRID' || normalizedVerticals.length > 1) {
    return 'HYBRID';
  }

  const canonical = normalizeBusinessType(cleanRaw || normalizedVerticals[0] || 'RETAIL');
  return CANONICAL_TO_DB_BUSINESS_TYPE[canonical] || 'RETAIL';
}

/**
 * Resolve multi-vertical module capability flags for a vendor businessType.
 *
 * @param {string} rawType
 */
function getBusinessCapabilities(rawType) {
  const canonical = normalizeBusinessType(rawType);
  return CAPABILITIES_BY_BUSINESS_TYPE[canonical] || CAPABILITIES_BY_BUSINESS_TYPE.RETAIL;
}

module.exports = {
  CANONICAL_BUSINESS_TYPES,
  DB_ALLOWED_VENDOR_BUSINESS_TYPES,
  BUSINESS_TYPE_ALIASES,
  CAPABILITIES_BY_BUSINESS_TYPE,
  normalizeBusinessType,
  toDbVendorBusinessType,
  getBusinessCapabilities,
};
