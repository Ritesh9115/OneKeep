const { z } = require('zod');

const createDeliveryApplicationSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  phoneNumber: z.string().trim().min(10, 'Valid phone number is required').max(20),
  email: z.string().trim().email('Valid email address required').optional().or(z.literal('')).nullable(),
  city: z.string().trim().min(2, 'City is required').max(100),
  vehicleType: z.enum(['BICYCLE', 'SCOOTER', 'MOTORCYCLE', 'EV_TWO_WHEELER', 'VAN', 'NONE']),
  drivingLicenseNumber: z.string().trim().max(60).optional().nullable(),
  serviceArea: z.string().trim().max(150).optional().nullable(),
  availabilityType: z.enum(['FULL_TIME', 'PART_TIME', 'WEEKEND']).default('FULL_TIME'),
});

const createAdvertisingInquirySchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required').max(200),
  contactName: z.string().trim().min(2, 'Contact name is required').max(120),
  contactEmail: z.string().trim().email('Valid contact email is required').max(255),
  contactPhone: z.string().trim().min(10, 'Valid contact phone is required').max(20),
  city: z.string().trim().min(2, 'City is required').max(100),
  category: z.string().trim().max(80).optional().nullable(),
  monthlyBudgetInr: z
    .union([z.coerce.number().min(0, 'Budget cannot be negative').max(100000000), z.literal(''), z.null()])
    .optional(),
  campaignGoal: z.string().trim().min(2, 'Campaign goal is required').max(80),
  message: z.string().trim().max(2000).optional().nullable(),
  vendorId: z.string().uuid().optional().nullable(),
});

module.exports = {
  createDeliveryApplicationSchema,
  createAdvertisingInquirySchema,
};
