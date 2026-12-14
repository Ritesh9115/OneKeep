// =========================================================================
// ONE KEEP — Inventory Validation Schemas (Part 5)
// Zod schemas for inventory balances, stock reservations, branch transfers,
// POS webhook ingestion, bulk imports, and reconciliation exceptions.
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const adjustStockSchema = z.object({
  listingVariantId: uuidSchema,
  adjustmentType: z.enum([
    'MANUAL_ADJUSTMENT',
    'DAMAGED_QUARANTINE',
    'QUARANTINE_RESTORE',
    'DAMAGE_WRITE_OFF',
    'EXPIRY_DISPOSAL',
  ]),
  quantityDelta: z.union([z.number(), z.string()]).refine((val) => {
    const num = Number(val);
    return Number.isFinite(num) && num !== 0;
  }, 'Quantity delta must be a valid non-zero number'),
  reason: z.string().min(3, 'Reason must be at least 3 characters').max(500),
  idempotencyKey: z.string().max(100).optional().nullable(),
  referenceDocumentType: z.string().max(50).optional().nullable(),
  referenceDocumentId: z.string().max(100).optional().nullable(),
});

const reserveStockSchema = z.object({
  branchId: uuidSchema,
  listingVariantId: uuidSchema,
  requestedQty: z.union([z.number(), z.string()]).refine((val) => {
    const num = Number(val);
    return !isNaN(num) && num > 0;
  }, 'Requested quantity must be positive'),
  checkoutSessionId: z.string().min(1, 'Checkout session ID is required'),
  ttlMinutes: z.number().int().positive().max(60).default(5),
});

const consumeReservationSchema = z.object({
  referenceOrderId: z.string().min(1, 'Reference order ID is required'),
});

const cancelReservationSchema = z.object({
  reason: z.string().max(500).optional(),
});

const createTransferSchema = z.object({
  sourceBranchId: uuidSchema,
  targetBranchId: uuidSchema,
  notes: z.string().max(1000).optional().nullable(),
  items: z.array(
    z.object({
      listingVariantId: uuidSchema,
      requestedQty: z.union([z.number(), z.string()]).refine((val) => {
        const num = Number(val);
        return !isNaN(num) && num > 0;
      }, 'Requested transfer quantity must be positive'),
    })
  ).min(1, 'At least one item must be included in the transfer request'),
}).refine((data) => data.sourceBranchId !== data.targetBranchId, {
  message: 'Source branch and target branch cannot be the same',
  path: ['targetBranchId'],
});

const dispatchTransferSchema = z.object({
  trackingNumber: z.string().max(100).optional().nullable(),
  carrier: z.string().max(100).optional().nullable(),
});

const receiveTransferSchema = z.object({
  items: z.array(
    z.object({
      listingVariantId: uuidSchema,
      receivedQty: z.union([z.number(), z.string()]).refine((val) => Number(val) >= 0, 'Received quantity cannot be negative'),
      damagedQty: z.union([z.number(), z.string()]).optional().default(0),
      missingQty: z.union([z.number(), z.string()]).optional().default(0),
      excessQty: z.union([z.number(), z.string()]).optional().default(0),
      discrepancyReason: z.string().max(500).optional().nullable(),
    })
  ).min(1, 'At least one line item must be received'),
});

const rejectTransferSchema = z.object({
  rejectionReason: z.string().min(3, 'Rejection reason must be at least 3 characters'),
});

const cancelTransferSchema = z.object({
  cancellationReason: z.string().min(3, 'Cancellation reason must be at least 3 characters'),
});

const posConfigSchema = z.object({
  branchId: uuidSchema,
  providerName: z.string().min(2).max(50),
  syncMode: z.enum(['WEBHOOK_PUSH', 'POLL_SYNC', 'HYBRID']).default('WEBHOOK_PUSH'),
  apiKey: z.string().optional().nullable(),
  webhookSecret: z.string().optional().nullable(),
  settingsJson: z.record(z.any()).optional().default({}),
  isActive: z.boolean().optional().default(true),
});

const posWebhookEventSchema = z.object({
  externalEventId: z.string().min(1).max(100),
  eventType: z.enum(['SALE', 'RETURN', 'INVENTORY_SYNC']),
  externalSku: z.string().min(1).max(100),
  listingVariantId: uuidSchema.optional().nullable(),
  quantityDelta: z.union([z.number(), z.string()]).refine((val) => !isNaN(Number(val)), 'Invalid quantity delta'),
  occurredAt: z.string().optional(),
  rawPayload: z.any().optional(),
});

const importBatchSchema = z.object({
  branchId: uuidSchema,
  fileName: z.string().min(1).max(255),
  fileFormat: z.enum(['CSV', 'EXCEL']).default('CSV'),
  rows: z.array(
    z.object({
      sku: z.string().min(1, 'SKU is required'),
      quantity: z.union([z.number(), z.string()]),
      action: z.enum(['SET_BALANCE', 'ADJUST_DELTA']).optional().default('SET_BALANCE'),
      reason: z.string().optional(),
    })
  ).min(1, 'At least one row is required').max(5000, 'Maximum 5000 rows permitted'),
});

const reconciliationAuditSchema = z.object({
  branchId: uuidSchema,
  notes: z.string().max(500).optional().nullable(),
  physicalCounts: z.array(
    z.object({
      listingVariantId: uuidSchema,
      countedQty: z.union([z.number(), z.string()]).refine((val) => Number(val) >= 0, 'Counted quantity cannot be negative'),
    })
  ).min(1, 'At least one count must be submitted'),
});

const resolveDiscrepancySchema = z.object({
  resolutionAction: z.enum(['ACCEPT_PHYSICAL_COUNT', 'DISMISS_INVESTIGATED']),
  resolutionNotes: z.string().min(3, 'Resolution notes required').max(500),
});

module.exports = {
  adjustStockSchema,
  reserveStockSchema,
  consumeReservationSchema,
  cancelReservationSchema,
  createTransferSchema,
  dispatchTransferSchema,
  receiveTransferSchema,
  rejectTransferSchema,
  cancelTransferSchema,
  posConfigSchema,
  posWebhookEventSchema,
  importBatchSchema,
  reconciliationAuditSchema,
  resolveDiscrepancySchema,
};

