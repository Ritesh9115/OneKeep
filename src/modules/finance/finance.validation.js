// =========================================================================
// WYNKIE — Finance, Payouts & Settlements Validation Schemas (MOD-07)
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const registerPayoutAccountSchema = z.object({
  vendorId: uuidSchema,
  accountHolderName: z.string().min(2).max(150),
  bankName: z.string().min(2).max(100),
  accountNumber: z.string().min(8).max(20),
  ifscCode: z.string().min(11).max(11),
  upiId: z.string().max(100).optional().nullable(),
  isPrimary: z.boolean().default(true),
});

const calculateSettlementSchema = z.object({
  customEndDate: z.string().datetime().optional().nullable(),
});

module.exports = {
  registerPayoutAccountSchema,
  calculateSettlementSchema,
};

