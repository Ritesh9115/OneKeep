/**
 * Canonical WYNKIE Business Types & Multi-Vertical Capability Mapping
 * Preserves raw backend values (including legacy ELECTRONICS / FASHION) without lossy rewriting.
 */
export const CANONICAL_BUSINESS_TYPES = [
  {
    code: 'RETAIL',
    label: 'Retail & Lifestyle',
    description: 'Apparel, electronics, home goods, books & general retail stores',
    defaultVerticals: ['RETAIL'],
    requiredDocsHint: ['GST Registration or Udyam', 'PAN / Business Identity'],
  },
  {
    code: 'GROCERY',
    label: 'Grocery & Daily Needs',
    description: 'Supermarkets, kirana stores, fresh produce, dairy & staples',
    defaultVerticals: ['GROCERY'],
    requiredDocsHint: ['FSSAI Basic/State License', 'Shop & Establishment / GST'],
  },
  {
    code: 'PHARMACY',
    label: 'Pharmacy & Wellness',
    description: 'Licensed medical stores, OTC healthcare & wellness products',
    defaultVerticals: ['PHARMACY'],
    requiredDocsHint: ['Drug License (20B/21B)', 'Pharmacist Registration & GST'],
  },
  {
    code: 'FOOD_BEVERAGE',
    label: 'Food & Beverage',
    description: 'Restaurants, bakeries, cloud kitchens, cafes & sweets',
    defaultVerticals: ['FOOD_BEVERAGE'],
    requiredDocsHint: ['FSSAI Registration/License', 'Trade License / GST'],
  },
  {
    code: 'SERVICE',
    label: 'Local Services',
    description: 'Repairs, salons, clinics, home maintenance & bookings',
    defaultVerticals: ['SERVICE'],
    requiredDocsHint: ['Business Identity / PAN', 'Service Trade Registration'],
  },
  {
    code: 'RENTAL',
    label: 'Equipment & Rentals',
    description: 'Tools, electronics, vehicles, event gear & short-term rentals',
    defaultVerticals: ['RENTAL'],
    requiredDocsHint: ['Business Identity / GST', 'Rental Liability Proof'],
  },
];

export const LEGACY_BUSINESS_TYPE_ALIASES = {
  ELECTRONICS: {
    code: 'ELECTRONICS',
    canonicalCode: 'RETAIL',
    label: 'Electronics & Appliances',
    description: 'Mobile phones, computers, accessories & home electronics',
  },
  FASHION: {
    code: 'FASHION',
    canonicalCode: 'RETAIL',
    label: 'Fashion & Apparel',
    description: 'Clothing, footwear, accessories & boutique retail',
  },
};

export function getBusinessTypeMeta(rawType) {
  const normalized = String(rawType || 'RETAIL').toUpperCase();
  const canonical = CANONICAL_BUSINESS_TYPES.find((t) => t.code === normalized);
  if (canonical) return canonical;
  const legacy = LEGACY_BUSINESS_TYPE_ALIASES[normalized];
  if (legacy) {
    const parent = CANONICAL_BUSINESS_TYPES.find((t) => t.code === legacy.canonicalCode);
    return {
      ...parent,
      ...legacy,
    };
  }
  return {
    code: normalized,
    label: normalized.replace(/_/g, ' '),
    description: 'Custom store vertical',
    defaultVerticals: [normalized],
    requiredDocsHint: ['Business Registration Document'],
  };
}
