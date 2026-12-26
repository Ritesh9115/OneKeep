// =========================================================================
// WYNKIE — Equipment & Vehicle Rentals Zod Validation Schemas (MOD-10)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid({ message: 'Must be a valid UUID' });

const billingCycleEnum = z.enum(['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY'], {
  errorMap: () => ({ message: 'billingCycle must be HOURLY, DAILY, WEEKLY, or MONTHLY' }),
});

const assetConditionEnum = z.enum(['EXCELLENT', 'GOOD', 'FAIR', 'MAINTENANCE'], {
  errorMap: () => ({ message: 'assetCondition must be EXCELLENT, GOOD, FAIR, or MAINTENANCE' }),
});

const createRentalOfferingSchema = z.object({
  listingId: uuidSchema,
  billingCycle: billingCycleEnum.default('DAILY').optional(),
  ratePerCycle: z.number().or(z.string()),
  securityDepositAmount: z.number().or(z.string()).default('0.00').optional(),
  minRentalCycles: z.number().int().min(1).default(1).optional(),
  maxRentalCycles: z.number().int().min(1).optional().nullable(),
  lateReturnPenaltyPerCycle: z.number().or(z.string()).default('0.00').optional(),
  requiresInspection: z.boolean().default(true).optional(),
  cancellationWindowHours: z.number().int().min(0).max(168).default(24).optional(),
  currency: z.string().length(3).default('INR').optional(),
});

const registerRentalAssetSchema = z.object({
  branchId: uuidSchema,
  assetTag: z.string().min(2).max(100),
  serialNumber: z.string().max(100).optional().nullable(),
  assetName: z.string().min(2).max(150),
  assetCondition: assetConditionEnum.default('EXCELLENT').optional(),
  isExclusive: z.boolean().default(true).optional(),
  status: z.string().max(30).default('AVAILABLE').optional(),
});

const rentalAvailabilityQuerySchema = z.object({
  assetId: uuidSchema.optional(),
  startTime: z.string().or(z.date()),
  endTime: z.string().or(z.date()),
});

const createRentalBookingSchema = z.object({
  rentalOfferingId: uuidSchema,
  branchId: uuidSchema,
  assetId: uuidSchema.optional().nullable(),
  customerId: uuidSchema.optional(),
  rentalStartTime: z.string().or(z.date()),
  rentalEndTime: z.string().or(z.date()),
});

const recordRentalInspectionSchema = z.object({
  inspectionType: z.enum(['PRE_HANDOVER', 'POST_RETURN']),
  assetId: uuidSchema.optional().nullable(),
  checklistJson: z.record(z.string(), z.any()).default({}).optional(),
  fuelOrBatteryLevel: z.number().or(z.string()).optional().nullable(),
  hasDamageReported: z.boolean().default(false).optional(),
  damageDescription: z.string().max(1000).optional().nullable(),
  photoMediaIds: z.array(z.string()).default([]).optional(),
  notes: z.string().max(1000).optional().nullable(),
});

const settleRentalDepositSchema = z.object({
  deductedAmount: z.number().or(z.string()).default('0.00').optional(),
  refundedAmount: z.number().or(z.string()).default('0.00').optional(),
  deductionReason: z.string().max(500).optional().nullable(),
});

const listRentalBookingsQuerySchema = z.object({
  // "My bookings" in the shop, even when the shopper also owns a shop.
  mine: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  customerId: uuidSchema.optional(),
  vendorId: uuidSchema.optional(),
  branchId: uuidSchema.optional(),
  status: z.string().optional(),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  skip: z.string().or(z.number()).transform(Number).optional(),
  take: z.string().or(z.number()).transform(Number).optional(),
});

const updateRentalBookingStatusSchema = z.object({
  status: z.enum(['HANDED_OVER', 'RETURNED', 'DISPUTED', 'CANCELLED']),
  notes: z.string().max(1000).optional().nullable(),
});

module.exports = {
  uuidSchema,
  billingCycleEnum,
  assetConditionEnum,
  createRentalOfferingSchema,
  registerRentalAssetSchema,
  rentalAvailabilityQuerySchema,
  createRentalBookingSchema,
  recordRentalInspectionSchema,
  settleRentalDepositSchema,
  listRentalBookingsQuerySchema,
  updateRentalBookingStatusSchema,
};

