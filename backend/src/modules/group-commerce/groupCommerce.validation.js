// =========================================================================
// WYNKIE — Phase 5: Group Commerce Validation Schemas
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const createGroupCartSchema = z.object({
  title: z.string().trim().min(2).max(150),
  appliedCouponCode: z.string().trim().max(50).optional().nullable(),
});

const createInviteSchema = z.object({
  invitedUserId: uuidSchema.optional().nullable(),
  invitedEmail: z.string().trim().email().max(180).optional().nullable(),
});

const respondInviteSchema = z.object({
  token: z.string().trim().min(16).max(256),
  action: z.enum(['ACCEPT', 'DECLINE']),
});

const removeMemberSchema = z.object({
  reason: z.string().trim().min(3).max(255).optional().default('Removed by group owner'),
});

const addGroupCartItemSchema = z.object({
  listingVariantId: uuidSchema,
  branchId: uuidSchema,
  quantity: z.union([z.number(), z.string()]).refine((v) => Number(v) > 0, 'Quantity must be positive'),
  expectedVersion: z.number().int().min(1).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional().nullable(),
});

const updateGroupCartItemSchema = z.object({
  quantity: z.union([z.number(), z.string()]).refine((v) => Number(v) > 0, 'Quantity must be positive'),
  expectedVersion: z.number().int().min(1),
  idempotencyKey: z.string().trim().min(4).max(120).optional().nullable(),
});

const removeGroupCartItemSchema = z.object({
  expectedVersion: z.coerce.number().int().min(1),
});

const sendGroupMessageSchema = z.object({
  messageText: z.string().trim().min(1).max(2000),
  clientMessageId: z.string().trim().max(100).optional().nullable(),
});

const reportGroupContentSchema = z.object({
  targetUserId: uuidSchema.optional().nullable(),
  messageId: uuidSchema.optional().nullable(),
  reason: z.string().trim().min(3).max(255),
});

const initiateGroupCheckoutSchema = z.object({
  shippingAddressId: uuidSchema.optional().nullable(),
  shippingAddressSnapshot: z
    .object({
      recipientName: z.string().trim().min(1).max(150),
      phone: z.string().trim().min(6).max(20).optional(),
      line1: z.string().trim().min(2).max(255),
      city: z.string().trim().min(2).max(100),
      state: z.string().trim().min(2).max(100).optional(),
      postalCode: z.string().trim().min(4).max(20),
    })
    .optional()
    .nullable(),
  allocations: z
    .array(
      z.object({
        userId: uuidSchema,
        allocatedAmount: z.union([z.number(), z.string()]).refine((v) => Number(v) >= 0, 'Allocation must be >= 0'),
      })
    )
    .optional(),
  couponCode: z.string().trim().max(50).optional().nullable(),
  idempotencyKey: z.string().trim().min(4).max(120),
});

const initiateContributionPaymentSchema = z.object({
  paymentMethod: z.enum(['UPI', 'CARD']).optional().default('UPI'),
  idempotencyKey: z.string().trim().min(4).max(120),
});

const reviseCheckoutSchema = z.object({
  reason: z.string().trim().min(3).max(255),
  allocations: z
    .array(
      z.object({
        userId: uuidSchema,
        allocatedAmount: z.union([z.number(), z.string()]).refine((v) => Number(v) >= 0),
      })
    )
    .optional(),
  idempotencyKey: z.string().trim().min(4).max(120),
});

const confirmRevisionSchema = z.object({
  revisionRound: z.number().int().min(1).max(2),
});

const vendorCommitmentSchema = z.object({
  action: z.enum(['ACCEPT', 'REJECT']),
  reason: z.string().trim().max(255).optional().nullable(),
});

const adminModerationSchema = z.object({
  status: z.enum(['REVIEWED', 'ACTIONED', 'DISMISSED']),
  resolutionNotes: z.string().trim().min(3).max(1000),
  removeTargetMember: z.boolean().optional().default(false),
});

module.exports = {
  uuidSchema,
  createGroupCartSchema,
  createInviteSchema,
  respondInviteSchema,
  removeMemberSchema,
  addGroupCartItemSchema,
  updateGroupCartItemSchema,
  removeGroupCartItemSchema,
  sendGroupMessageSchema,
  reportGroupContentSchema,
  initiateGroupCheckoutSchema,
  initiateContributionPaymentSchema,
  reviseCheckoutSchema,
  confirmRevisionSchema,
  vendorCommitmentSchema,
  adminModerationSchema,
};
