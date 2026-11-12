// =========================================================================
// WYNKIE — Order Validation Schemas (Part 6)
// Zod schemas for order status transitions, cancellations, and substitutions
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const cancelOrderSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason must be at least 3 characters').max(500),
});

const vendorStatusTransitionSchema = z.object({
  newStatus: z.enum([
    'ACCEPTED',
    'PREPARING',
    'READY_FOR_PICKUP',
    'IN_TRANSIT',
    'DELIVERED',
    'REJECTED',
    'CANCELLED',
  ]),
  reason: z.string().max(500).optional().nullable(),
  metadata: z.record(z.any()).optional().nullable(),
});

const vendorRejectionSchema = z.object({
  reason: z.string().min(3, 'Rejection reason must be at least 3 characters').max(500),
});

const grocerySubstitutionSchema = z.object({
  orderItemId: uuidSchema,
  proposedVariantId: uuidSchema,
  reason: z.string().max(500).optional().nullable(),
});

module.exports = {
  cancelOrderSchema,
  vendorStatusTransitionSchema,
  vendorRejectionSchema,
  grocerySubstitutionSchema,
};

