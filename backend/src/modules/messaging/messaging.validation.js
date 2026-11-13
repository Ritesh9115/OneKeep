// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Validation Schemas (MOD-12)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid({ message: 'Invalid UUID format' });

const createConversationSchema = z.object({
  vendorId: z.string().min(1, { message: 'vendorId is required' }).max(100),
  branchId: uuidSchema.optional().nullable(),
  contextType: z.enum(['GENERAL_INQUIRY', 'ORDER_INQUIRY', 'SERVICE_INQUIRY', 'RENTAL_INQUIRY']).optional(),
  contextOrderId: uuidSchema.optional().nullable(),
  contextBookingId: uuidSchema.optional().nullable(),
  contextRentalBookingId: uuidSchema.optional().nullable(),
  contextListingId: uuidSchema.optional().nullable(),
  subject: z.string().max(200).optional().nullable(),
});

const listConversationsQuerySchema = z.object({
  cursor: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  vendorId: uuidSchema.optional(),
  asCustomer: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .optional()
    .transform((v) => v === true || v === 'true' || v === '1'),
  scope: z.enum(['customer', 'vendor', 'all']).optional(),
});

const getMessagesQuerySchema = z.object({
  cursor: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const sendMessageSchema = z.object({
  messageText: z.string().min(1, { message: 'Message text is required' }).max(5000, { message: 'Message cannot exceed 5000 characters' }),
  mediaAssetId: uuidSchema.optional().nullable(),
  clientMessageId: z.string().max(100).optional().nullable(),
});

module.exports = {
  uuidSchema,
  createConversationSchema,
  listConversationsQuerySchema,
  getMessagesQuerySchema,
  sendMessageSchema,
};

