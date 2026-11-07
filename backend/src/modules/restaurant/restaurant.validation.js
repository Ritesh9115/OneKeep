// =========================================================================
// WYNKIE — Restaurant & Menu Zod Validation Schemas (MOD-09)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid({ message: 'Must be a valid UUID' });

const dietaryTypeEnum = z.enum(['VEG', 'NON_VEG', 'VEGAN', 'EGG'], {
  errorMap: () => ({ message: 'dietaryType must be one of: VEG, NON_VEG, VEGAN, EGG' }),
});

const allergenEnum = z.enum([
  'MILK',
  'PEANUTS',
  'TREE_NUTS',
  'GLUTEN',
  'SOY',
  'EGG',
  'FISH',
  'CRUSTACEANS',
  'SESAME',
  'UNKNOWN',
]);

const createMenuSchema = z.object({
  branchId: uuidSchema,
  menuName: z.string().min(2).max(100),
  slug: z.string().min(2).max(120).optional(),
  description: z.string().max(1000).optional().nullable(),
  mealType: z.string().max(50).default('ALL_DAY').optional(),
  displayOrder: z.number().int().default(0).optional(),
  startTime: z.string().or(z.date()).optional().nullable(),
  endTime: z.string().or(z.date()).optional().nullable(),
  daysOfWeek: z.array(z.number().int().min(1).max(7)).default([1, 2, 3, 4, 5, 6, 7]).optional(),
  isActive: z.boolean().default(true).optional(),
});

const listMenusQuerySchema = z.object({
  branchId: uuidSchema,
  isActiveOnly: z
    .string()
    .optional()
    .transform((val) => val === 'true'),
  includeItems: z
    .string()
    .optional()
    .transform((val) => val === 'true'),
});

const addMenuItemSchema = z.object({
  listingId: uuidSchema,
  sectionName: z.string().max(100).optional().nullable(),
  dietaryType: dietaryTypeEnum.default('VEG'),
  allergens: z.array(allergenEnum).default(['UNKNOWN']).optional(),
  isSpicy: z.boolean().default(false).optional(),
  spiceLevel: z.number().int().min(0).max(5).default(0).optional(),
  preparationTimeMinutes: z.number().int().min(1).max(240).default(15).optional(),
  packagingFee: z.number().or(z.string()).default('0.00').optional(),
  displayOrder: z.number().int().default(0).optional(),
  isAvailable: z.boolean().default(true).optional(),
});

const updateItemAvailabilitySchema = z.object({
  isAvailable: z.boolean({ required_error: 'isAvailable is required' }),
  outOfStockReason: z.string().max(255).optional().nullable(),
});

const modifierOptionInputSchema = z.object({
  optionName: z.string().min(1).max(100),
  priceAdjustment: z.number().or(z.string()).default('0.00').optional(),
  isDefault: z.boolean().default(false).optional(),
  isAvailable: z.boolean().default(true).optional(),
  displayOrder: z.number().int().default(0).optional(),
});

const addModifierGroupSchema = z.object({
  groupName: z.string().min(1).max(100),
  minSelections: z.number().int().min(0).default(0).optional(),
  maxSelections: z.number().int().min(1).default(1).optional(),
  isRequired: z.boolean().default(false).optional(),
  displayOrder: z.number().int().default(0).optional(),
  options: z.array(modifierOptionInputSchema).default([]).optional(),
});

const addModifierOptionSchema = z.object({
  optionName: z.string().min(1).max(100),
  priceAdjustment: z.number().or(z.string()).default('0.00').optional(),
  isDefault: z.boolean().default(false).optional(),
  isAvailable: z.boolean().default(true).optional(),
  displayOrder: z.number().int().default(0).optional(),
});

const updateOptionAvailabilitySchema = z.object({
  isAvailable: z.boolean({ required_error: 'isAvailable is required' }),
});

const generateKotSchema = z.object({
  kitchenStation: z.string().max(50).default('MAIN_KITCHEN').optional(),
  priority: z.enum(['STANDARD', 'URGENT', 'VIP']).default('STANDARD').optional(),
  specialInstructions: z.string().max(1000).optional().nullable(),
});

const updateKotStatusSchema = z.object({
  newStatus: z.enum(['QUEUED', 'IN_PREPARATION', 'READY_FOR_HANDOVER', 'ON_HOLD', 'CANCELLED', 'REJECTED'], {
    errorMap: () => ({ message: 'Invalid KOT status' }),
  }),
  cancellationReason: z.string().max(500).optional().nullable(),
});

const kdsQuerySchema = z.object({
  status: z.string().optional(),
  kitchenStation: z.string().optional(),
  activeOnly: z
    .string()
    .optional()
    .transform((val) => val === 'true'),
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 50)),
  offset: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 0)),
});

module.exports = {
  uuidSchema,
  dietaryTypeEnum,
  allergenEnum,
  createMenuSchema,
  listMenusQuerySchema,
  addMenuItemSchema,
  updateItemAvailabilitySchema,
  addModifierGroupSchema,
  addModifierOptionSchema,
  updateOptionAvailabilitySchema,
  generateKotSchema,
  updateKotStatusSchema,
  kdsQuerySchema,
};

