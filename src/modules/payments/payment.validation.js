// =========================================================================
// WYNKIE — Payment Validation Schemas (Part 6)
// Zod schemas for payment intents, webhook payloads, and Digital POD
// =========================================================================

const { z } = require('zod');

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidSchema = z.string().regex(uuidRegex, 'Must be a valid UUID');

const initiatePaymentSchema = z.object({
  checkoutSessionId: uuidSchema.optional().nullable(),
  customerOrderId: uuidSchema.optional().nullable(),
  paymentMethodType: z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'DIGITAL_POD', 'COD']).default('UPI'),
  gatewayProvider: z.enum(['RAZORPAY', 'STRIPE', 'CASHFREE', 'INTERNAL_MOCK']).default('RAZORPAY'),
  idempotencyKey: z.string().max(100).optional().nullable(),
});

const webhookEventSchema = z.object({
  gatewayProvider: z.string().min(1, 'Gateway provider is required'),
  eventId: z.string().min(1, 'Event ID is required'),
  eventType: z.string().min(1, 'Event type is required'),
  payload: z.record(z.any()),
  reservationIds: z.array(z.string()).optional().default([]),
});

module.exports = {
  initiatePaymentSchema,
  webhookEventSchema,
};

