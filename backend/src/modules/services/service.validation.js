// =========================================================================
// WYNKIE — Service Appointments Zod Validation Schemas (MOD-10)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid({ message: 'Must be a valid UUID' });

const pricingModelEnum = z.enum(['FIXED', 'STARTING_AT', 'HOURLY', 'QUOTE_REQUIRED'], {
  errorMap: () => ({ message: 'pricingModel must be FIXED, STARTING_AT, HOURLY, or QUOTE_REQUIRED' }),
});

const locationTypeEnum = z.enum(['AT_BRANCH', 'AT_CUSTOMER_HOME', 'ONLINE', 'HYBRID'], {
  errorMap: () => ({ message: 'locationType must be AT_BRANCH, AT_CUSTOMER_HOME, ONLINE, or HYBRID' }),
});

const createServiceOfferingSchema = z.object({
  listingId: uuidSchema,
  pricingModel: pricingModelEnum.default('FIXED').optional(),
  durationMinutes: z.number().int().min(5).max(1440).default(60).optional(),
  bufferMinutes: z.number().int().min(0).max(240).default(15).optional(),
  locationType: locationTypeEnum.default('AT_BRANCH').optional(),
  isQuoteRequired: z.boolean().default(false).optional(),
  maxParallelBookings: z.number().int().min(1).max(100).default(1).optional(),
  cancellationWindowHours: z.number().int().min(0).max(168).default(24).optional(),
  advanceBookingDays: z.number().int().min(1).max(365).default(30).optional(),
});

const createAvailabilitySlotSchema = z.object({
  branchId: uuidSchema,
  staffMemberId: uuidSchema.optional().nullable(),
  dayOfWeek: z.number().int().min(0).max(7),
  startTime: z.string().or(z.date()),
  endTime: z.string().or(z.date()),
  slotCapacity: z.number().int().min(1).max(100).default(1).optional(),
  isActive: z.boolean().default(true).optional(),
});

const serviceAvailabilityQuerySchema = z.object({
  branchId: uuidSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be in YYYY-MM-DD format' }),
});

const createServiceBookingSchema = z.object({
  serviceOfferingId: uuidSchema,
  branchId: uuidSchema,
  customerId: uuidSchema.optional(),
  customerAddressId: uuidSchema.optional().nullable(),
  slotId: uuidSchema.optional().nullable(),
  scheduledStartTime: z.string().or(z.date()),
  scheduledEndTime: z.string().or(z.date()),
  agreedPrice: z.number().or(z.string()).optional(),
  currency: z.string().length(3).default('INR').optional(),
  customerNotes: z.string().max(1000).optional().nullable(),
});

const updateServiceBookingStatusSchema = z.object({
  newStatus: z.enum(['CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'DECLINED']),
  reason: z.string().max(500).optional().nullable(),
  providerNotes: z.string().max(1000).optional().nullable(),
});

const lineItemSchema = z.object({
  description: z.string().min(2).max(255),
  quantity: z.number().or(z.string()).default(1).optional(),
  unitPrice: z.number().or(z.string()),
});

const createServiceQuotationSchema = z.object({
  customerId: uuidSchema,
  bookingId: uuidSchema.optional().nullable(),
  validUntil: z.string().or(z.date()),
  notes: z.string().max(1000).optional().nullable(),
  lineItems: z.array(lineItemSchema).min(1, { message: 'Quotation requires at least one line item' }),
});

const listServiceBookingsQuerySchema = z.object({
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

module.exports = {
  uuidSchema,
  pricingModelEnum,
  locationTypeEnum,
  createServiceOfferingSchema,
  createAvailabilitySlotSchema,
  serviceAvailabilityQuerySchema,
  createServiceBookingSchema,
  updateServiceBookingStatusSchema,
  createServiceQuotationSchema,
  listServiceBookingsQuerySchema,
};

