// =========================================================================
// WYNKIE — POS & Advanced Store Operations Validation Schemas (Phase 4)
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const createRegisterSchema = z.object({
  branchId: uuidSchema,
  registerCode: z.string().trim().min(2).max(50),
  registerName: z.string().trim().min(2).max(120),
  assignedUserIds: z.array(uuidSchema).optional().default([]),
});

const updateRegisterStatusSchema = z.object({
  branchId: uuidSchema,
  isActive: z.boolean(),
});

const openShiftSchema = z.object({
  registerId: uuidSchema,
  branchId: uuidSchema,
  openingFloat: z.union([z.number(), z.string()]).refine((v) => Number(v) >= 0, 'openingFloat must be >= 0'),
});

const drawerMovementSchema = z
  .object({
    movementType: z.enum(['CASH_DROP', 'ADJUSTMENT']),
    amount: z.union([z.number(), z.string()]).refine((v) => Number(v) !== 0, 'amount cannot be zero'),
    reason: z.string().trim().min(3).max(255),
    idempotencyKey: z.string().trim().min(4).max(120),
  })
  .refine((d) => (d.movementType === 'CASH_DROP' ? Number(d.amount) > 0 : true), {
    message: 'CASH_DROP amount must be strictly positive',
    path: ['amount'],
  });

const closeShiftSchema = z.object({
  actualCountedCash: z.union([z.number(), z.string()]).refine((v) => Number(v) >= 0, 'actualCountedCash must be >= 0'),
  approvalNotes: z.string().max(1000).optional().nullable(),
});

const posTenderInputSchema = z.object({
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD']),
  amount: z.union([z.number(), z.string()]).refine((v) => Number(v) > 0, 'Tender amount must be positive'),
  cashReceived: z.union([z.number(), z.string()]).optional().nullable(),
  externalTerminalRef: z.string().trim().max(120).optional().nullable(),
});

const createPosSaleSchema = z.object({
  registerId: uuidSchema,
  shiftId: uuidSchema,
  branchId: uuidSchema,
  customerId: uuidSchema.optional().nullable(),
  walkInCustomerName: z.string().trim().max(150).optional().nullable(),
  walkInCustomerPhone: z.string().trim().max(20).optional().nullable(),
  customerGstin: z.string().trim().max(30).optional().nullable(),
  items: z
    .array(
      z.object({
        listingVariantId: uuidSchema,
        quantity: z.union([z.number(), z.string()]).refine((v) => Number(v) > 0, 'Quantity must be positive'),
      })
    )
    .min(1, 'At least one item is required'),
  discount: z
    .object({
      type: z.enum(['FIXED_AMOUNT', 'PERCENTAGE']),
      value: z.union([z.number(), z.string()]).refine((v) => Number(v) >= 0, 'Discount value must be >= 0'),
      reason: z.string().trim().min(3).max(255),
    })
    .optional()
    .nullable(),
  tenders: z.array(posTenderInputSchema).min(1, 'At least one tender is required'),
  exchangeFromSaleId: uuidSchema.optional().nullable(),
  idempotencyKey: z.string().trim().min(4).max(120),
});

const createPosReturnSchema = z.object({
  posSaleId: uuidSchema,
  branchId: uuidSchema.optional(),
  shiftId: uuidSchema.optional().nullable(),
  refundMethod: z.enum(['CASH', 'UPI', 'CARD']),
  externalRefundRef: z.string().trim().max(120).optional().nullable(),
  reason: z.string().trim().min(3).max(255),
  items: z
    .array(
      z.object({
        posSaleItemId: uuidSchema,
        quantity: z.union([z.number(), z.string()]).refine((v) => Number(v) > 0, 'Return quantity must be positive'),
        disposition: z.enum(['RESTOCKABLE', 'DAMAGED', 'QUARANTINED']),
      })
    )
    .min(1, 'At least one return item is required'),
  idempotencyKey: z.string().trim().min(4).max(120),
});

const createPosExchangeSchema = z.object({
  returnData: createPosReturnSchema,
  replacementSale: createPosSaleSchema,
});

module.exports = {
  uuidSchema,
  createRegisterSchema,
  updateRegisterStatusSchema,
  openShiftSchema,
  drawerMovementSchema,
  closeShiftSchema,
  createPosSaleSchema,
  createPosReturnSchema,
  createPosExchangeSchema,
};
