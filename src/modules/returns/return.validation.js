// =========================================================================
// WYNKIE — Return Request Validation Schemas (MOD-07)
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const returnItemSchema = z.object({
  orderItemId: uuidSchema,
  quantity: z.union([z.number().positive(), z.string().regex(/^\d+(\.\d+)?$/, 'Invalid decimal string')]),
  reasonCode: z.string().min(2).max(50).default('DAMAGED'),
  conditionReport: z.string().max(1000).optional().nullable(),
});

const submitReturnSchema = z.object({
  vendorOrderId: uuidSchema,
  customerReason: z.string().min(3, 'Customer reason must be at least 3 characters').max(1000),
  items: z.array(returnItemSchema).min(1, 'Return request must include at least one item'),
});

const adjudicateReturnSchema = z.object({
  decision: z.enum(['APPROVED', 'ACCEPTED', 'REJECTED']),
  vendorResponse: z.string().max(1000).optional().nullable(),
});

module.exports = {
  submitReturnSchema,
  adjudicateReturnSchema,
};
