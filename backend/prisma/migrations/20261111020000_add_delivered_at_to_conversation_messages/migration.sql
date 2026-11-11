-- Forward-only additive migration: Add delivered_at to conversation_messages
ALTER TABLE "conversation_messages" ADD COLUMN IF NOT EXISTS "delivered_at" TIMESTAMPTZ(6);

