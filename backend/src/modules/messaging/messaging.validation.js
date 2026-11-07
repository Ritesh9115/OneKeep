// =========================================================================
// ONE KEEP — Customer-Vendor Messaging Validation Schemas (MOD-12)
// =========================================================================

const { z } = require('zod');

const uuidSchema = z.string().uuid({ message: 'Invalid UUID format' });

const createConversationSchema = z.object({
  vendorId: uuidSchema,
  branchId: uuidSchema.optional().nullable(),
  contextType: z.enum(['GENERAL_INQUIRY', 'ORDER_INQUIRY', 'SERVICE_INQUIRY', 'RENTAL_INQUIRY']).default('ORDER_INQUIRY'),
  contextOrderId: uuidSchema.optional().nullable(),
  contextBookingId: uuidSchema.optional().nullable(),
  contextRentalBookingId: uuidSchema.optional().nullable(),
  contextListingId: uuidSchema.optional().nullable(),
});

const listConversationsQuerySchema = z.object({
  cursor: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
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

