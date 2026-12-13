// =========================================================================
// WYNKIE — Delivery & Shipment Validation Schemas (MOD-08)
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const createShipmentSchema = z.object({
  vendorOrderId: uuidSchema,
  carrierCode: z.string().min(2).max(50).optional().default('WYNKIE_FLEET'),
  dimensionsLengthCm: z.number().positive().optional().nullable(),
  dimensionsWidthCm: z.number().positive().optional().nullable(),
  dimensionsHeightCm: z.number().positive().optional().nullable(),
  packageWeightKg: z.number().positive().optional().nullable(),
  parcelMetadata: z.record(z.any()).optional().nullable(),
});

const dispatchDeliveryTaskSchema = z.object({
  vendorOrderId: uuidSchema,
  shipmentId: uuidSchema.optional().nullable(),
  deliveryType: z.enum(['STANDARD', 'EXPRESS']).optional().default('STANDARD'),
  providerName: z.string().min(2).max(50).optional().default('WYNKIE_FLEET'),
  assignedRiderId: uuidSchema.optional().nullable(),
});

const updateTaskStatusSchema = z.object({
  status: z.enum([
    'ACCEPTED',
    'AT_PICKUP',
    'PICKED_UP',
    'IN_TRANSIT',
    'OUT_FOR_DELIVERY',
    'FAILED',
    'CANCELLED',
    'EXCEPTION',
  ]),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  accuracyMeters: z.number().nonnegative().optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  failureReason: z.string().max(500).optional().nullable(),
  exceptionDetails: z.record(z.any()).optional().nullable(),
}).strict();

const verifyOtpSchema = z.object({
  otp: z.string().regex(/^\d{6}$/, 'OTP must be exactly 6 numeric digits'),
}).strict();

const updateAvailabilitySchema = z.object({
  isOnline: z.boolean(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
}).strict();

const updateLocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().nonnegative().max(5000).optional().nullable(),
  heading: z.number().min(0).max(360).optional().nullable(),
  speedKmh: z.number().nonnegative().max(200).optional().nullable(),
  capturedAt: z.string().datetime().optional().nullable(),
}).strict();

const podVerifySchema = z.object({
  qrCodeId: z.string().trim().min(3).max(120).optional().nullable(),
}).strict();

const assignRiderSchema = z.object({
  riderId: uuidSchema,
}).strict();

const completeTaskSchema = z.object({}).strict();

const createFeeRuleSchema = z.object({
  vendorId: uuidSchema.optional().nullable(),
  branchId: uuidSchema.optional().nullable(),
  deliveryType: z.enum(['STANDARD', 'EXPRESS']).optional().default('STANDARD'),
  minDistanceKm: z.number().nonnegative().optional().default(0.0),
  maxDistanceKm: z.number().positive('maxDistanceKm must be greater than 0'),
  baseFeeAmount: z.number().nonnegative('baseFeeAmount cannot be negative'),
  perKmFeeAmount: z.number().nonnegative('perKmFeeAmount cannot be negative').optional().default(0.0),
  freeDeliveryThresholdAmount: z.number().positive().optional().nullable(),
  surgeMultiplier: z.number().min(0.5).max(10.0).optional().default(1.0),
  effectiveFrom: z.string().datetime().optional().nullable(),
  effectiveUntil: z.string().datetime().optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

const deliveryQuoteSchema = z.object({
  branchId: uuidSchema,
  dropLatitude: z.number().min(-90).max(90),
  dropLongitude: z.number().min(-180).max(180),
  deliveryType: z.enum(['STANDARD', 'EXPRESS']).optional().default('STANDARD'),
  orderAmount: z.number().nonnegative().optional().default(0.0),
});

const previewBatchesSchema = z.object({
  branchId: uuidSchema.optional().nullable(),
  districtId: uuidSchema.optional().nullable(),
}).strict();

const batchStopPlanSchema = z.object({
  taskId: uuidSchema,
  taskNumber: z.string().max(50).optional(),
  stopSequence: z.number().int().min(1).max(5),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  h3Cell: z.string().max(20).optional().nullable(),
  legDistanceMeters: z.number().int().nonnegative(),
  legDurationSeconds: z.number().int().nonnegative(),
  dropSummary: z.record(z.any()).optional().nullable(),
}).strict();

const confirmBatchSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120),
  partnerId: uuidSchema,
  plan: z.object({
    branchId: uuidSchema,
    districtId: uuidSchema.optional().nullable(),
    deliveryType: z.enum(['STANDARD', 'EXPRESS']).default('STANDARD'),
    routingProvider: z.string().min(2).max(50),
    routingProfile: z.string().min(2).max(50).optional(),
    routingVersion: z.string().max(40).optional(),
    h3Resolution: z.number().int().min(5).max(11).optional(),
    totalDistanceMeters: z.number().int().nonnegative(),
    totalDurationSeconds: z.number().int().nonnegative(),
    individualDistanceMeters: z.number().int().nonnegative().optional().nullable(),
    individualDurationSeconds: z.number().int().nonnegative().optional().nullable(),
    savingsDistanceMeters: z.number().int().nonnegative().optional().nullable(),
    savingsDurationSeconds: z.number().int().nonnegative().optional().nullable(),
    routeGeometry: z.record(z.any()).optional().nullable(),
    solver: z.string().max(50).optional(),
    planHash: z.string().length(64).optional(),
    stops: z.array(batchStopPlanSchema).min(1).max(5),
  }).strict(),
}).strict();

const cancelBatchSchema = z.object({
  reason: z.string().trim().min(3).max(500),
}).strict();

const requestPayoutSchema = z.object({
  amount: z.number().positive(),
  idempotencyKey: z.string().trim().min(8).max(120),
}).strict();

module.exports = {
  uuidSchema,
  createShipmentSchema,
  dispatchDeliveryTaskSchema,
  updateTaskStatusSchema,
  verifyOtpSchema,
  updateAvailabilitySchema,
  updateLocationSchema,
  podVerifySchema,
  assignRiderSchema,
  completeTaskSchema,
  createFeeRuleSchema,
  deliveryQuoteSchema,
  previewBatchesSchema,
  confirmBatchSchema,
  cancelBatchSchema,
  requestPayoutSchema,
};

