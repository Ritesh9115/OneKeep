// =========================================================================
// ONE KEEP — Search & Discovery Request Validation Schemas (Zod)
// Rejects duplicate scalar query parameters with HTTP 400 VALIDATION_ERROR.
// Preserves explicitly schema-approved array parameters.
// =========================================================================

const { z } = require('zod');

const coerceScalarString = (paramName, schema) => z.preprocess((val, ctx) => {
  if (Array.isArray(val)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Duplicate scalar query parameter '${paramName}' is not allowed`,
    });
    return z.NEVER;
  }
  return val;
}, schema);

const coerceScalarNumber = (paramName, schema) => z.preprocess((val, ctx) => {
  if (Array.isArray(val)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Duplicate scalar query parameter '${paramName}' is not allowed`,
    });
    return z.NEVER;
  }
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  return isNaN(num) ? val : num;
}, schema);

const coerceScalarBoolean = (paramName) => z.preprocess((val, ctx) => {
  if (Array.isArray(val)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Duplicate scalar query parameter '${paramName}' is not allowed`,
    });
    return z.NEVER;
  }
  if (val === undefined || val === null) return undefined;
  if (typeof val === 'boolean') return val;
  if (val === 'true' || val === '1') return true;
  if (val === 'false' || val === '0') return false;
  return val;
}, z.boolean().optional());

const searchQuerySchema = z.object({
  q: coerceScalarString('q', z.string().max(300, 'Search query cannot exceed 300 characters').optional().default('')),
  category: coerceScalarString('category', z.string().max(100).optional()),
  limit: coerceScalarNumber('limit', z.number().int().min(1, 'Limit must be at least 1').max(100, 'Limit cannot exceed 100').default(20)),
  offset: coerceScalarNumber('offset', z.number().int().min(0, 'Offset cannot be negative').default(0)),
  lat: coerceScalarNumber('lat', z.number().min(-90, 'Latitude must be between -90 and 90').max(90, 'Latitude must be between -90 and 90').optional()),
  lng: coerceScalarNumber('lng', z.number().min(-180, 'Longitude must be between -180 and 180').max(180, 'Longitude must be between -180 and 180').optional()),
  radiusKm: coerceScalarNumber('radiusKm', z.number().positive('Radius must be positive').max(100, 'Radius cannot exceed 100km').optional()),
  minPrice: coerceScalarNumber('minPrice', z.number().min(0).optional()),
  maxPrice: coerceScalarNumber('maxPrice', z.number().min(0).optional()),
  minRating: coerceScalarNumber('minRating', z.number().min(0).max(5).optional()),
  sortBy: coerceScalarString('sortBy', z.string().max(50).optional()),
  inStockOnly: coerceScalarBoolean('inStockOnly'),
  preferVector: coerceScalarBoolean('preferVector'),
  useGenerative: coerceScalarBoolean('useGenerative'),
  useHybrid: coerceScalarBoolean('useHybrid'),
}).strict();

const autocompleteQuerySchema = z.object({
  q: coerceScalarString('q', z.string().min(1, 'Search prefix is required').max(100, 'Prefix cannot exceed 100 characters')),
  limit: coerceScalarNumber('limit', z.number().int().min(1).max(50).default(8)),
}).strict();

const nearbyBranchesQuerySchema = z.object({
  latitude: coerceScalarNumber('latitude', z.number().min(-90).max(90)),
  longitude: coerceScalarNumber('longitude', z.number().min(-180).max(180)),
  radiusKm: coerceScalarNumber('radiusKm', z.number().positive().max(100).optional().default(10)),
  activeOnly: coerceScalarBoolean('activeOnly'),
}).strict();

module.exports = {
  searchQuerySchema,
  autocompleteQuerySchema,
  nearbyBranchesQuerySchema,
  coerceScalarString,
  coerceScalarNumber,
  coerceScalarBoolean,
};
