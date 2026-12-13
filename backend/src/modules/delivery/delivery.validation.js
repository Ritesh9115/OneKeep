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

module.exports = {
  uuidSchema,
  createShipmentSchema,
  dispatchDeliveryTaskSchema,
  updateTaskStatusSchema,
  verifyOtpSchema,
  updateAvailabilitySchema,
  podVerifySchema,
  assignRiderSchema,
  completeTaskSchema,
  createFeeRuleSchema,
  deliveryQuoteSchema,
};

