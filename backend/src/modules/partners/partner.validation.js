const { z } = require('zod');
const { VEHICLE_CATEGORIES, DOCUMENT_TYPES } = require('../delivery/partnerOnboardingPolicy');

const createDeliveryApplicationSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  phoneNumber: z.string().trim().min(10, 'Valid phone number is required').max(20),
  email: z.string().trim().email('Valid email address required').optional().or(z.literal('')).nullable(),
  city: z.string().trim().min(2, 'City is required').max(100),
  vehicleType: z.enum(VEHICLE_CATEGORIES),
  drivingLicenseNumber: z.string().trim().max(60).optional().nullable(),
  serviceArea: z.string().trim().max(150).optional().nullable(),
  availabilityType: z.enum(['FULL_TIME', 'PART_TIME', 'WEEKEND']).default('FULL_TIME'),
});

const saveDeliveryDraftSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phoneNumber: z.string().trim().min(10).max(20).optional(),
    email: z.string().trim().email().max(255).optional().or(z.literal('')).nullable(),
    dateOfBirth: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'dateOfBirth must be YYYY-MM-DD').optional().nullable(),
    addressLine1: z.string().trim().min(4).max(255).optional().nullable(),
    city: z.string().trim().min(2).max(100).optional(),
    postalCode: z.string().trim().min(4).max(20).optional().nullable(),
    districtId: z.string().uuid('Valid districtId UUID required').optional().nullable(),
    vehicleCategory: z.enum(VEHICLE_CATEGORIES).optional(),
    vehicleType: z.enum(VEHICLE_CATEGORIES).optional(),
    vehicleRegistrationNumber: z.string().trim().min(4).max(40).optional().or(z.literal('')).nullable(),
    drivingLicenseNumber: z.string().trim().min(4).max(60).optional().or(z.literal('')).nullable(),
    emergencyContactName: z.string().trim().min(2).max(120).optional().nullable(),
    emergencyContactPhone: z.string().trim().min(10).max(20).optional().nullable(),
    panNumber: z.string().trim().regex(/^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/, 'Invalid PAN format').optional().or(z.literal('')).nullable(),
    panLast4: z.string().trim().length(4, 'panLast4 must be 4 characters').optional().nullable(),
    bankAccountNumber: z.string().trim().regex(/^[0-9]{6,20}$/, 'Invalid bank account number').optional().or(z.literal('')).nullable(),
    bankAccountLast4: z.string().trim().regex(/^[0-9]{4}$/, 'bankAccountLast4 must be 4 digits').optional().nullable(),
    ifscCode: z.string().trim().regex(/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/, 'Invalid IFSC code format').optional().or(z.literal('')).nullable(),
    accountHolderName: z.string().trim().min(2).max(150).optional().nullable(),
    serviceArea: z.string().trim().max(150).optional().nullable(),
    availabilityType: z.enum(['FULL_TIME', 'PART_TIME', 'WEEKEND']).optional(),
    acceptAgreement: z.boolean().optional(),
  })
  .strict();

const attachDeliveryDocumentSchema = z
  .object({
    documentType: z.enum(DOCUMENT_TYPES),
    mediaAssetId: z.string().uuid('Valid mediaAssetId UUID required'),
    expiresAt: z.string().datetime({ offset: true }).optional().or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable(),
  })
  .strict();

const completeDeliveryTrainingSchema = z
  .object({
    answers: z.record(z.string().min(1).max(60), z.string().min(1).max(10)),
  })
  .strict();

const submitDeliveryApplicationSchema = z
  .object({
    acceptAgreement: z.boolean().optional(),
  })
  .strict();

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
  saveDeliveryDraftSchema,
  attachDeliveryDocumentSchema,
  completeDeliveryTrainingSchema,
  submitDeliveryApplicationSchema,
  createAdvertisingInquirySchema,
};
