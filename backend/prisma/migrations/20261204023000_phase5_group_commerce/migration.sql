-- WYNKIE Phase 5: Group Commerce & Collaborative Shopping (Local / Unapplied)
-- Reuses vendor_conversations, conversation_messages, conversation_participants,
-- stock_reservations, customer_orders, vendor_orders, transactional_outbox_events,
-- and vendor_ledger_entries.

ALTER TABLE "vendor_conversations"
  ALTER COLUMN "vendor_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "group_cart_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "vendor_conversations_group_cart_id_key"
  ON "vendor_conversations" ("group_cart_id")
  WHERE "group_cart_id" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "group_carts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_code" VARCHAR(40) NOT NULL UNIQUE,
  "title" VARCHAR(150) NOT NULL,
  "owner_user_id" UUID NOT NULL,
  "status" VARCHAR(35) NOT NULL DEFAULT 'ACTIVE',
  "version" INTEGER NOT NULL DEFAULT 1,
  "currency" CHAR(3) NOT NULL DEFAULT 'INR',
  "applied_coupon_code" VARCHAR(50),
  "expires_at" TIMESTAMPTZ(6),
  "cancelled_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_carts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "group_carts_owner_user_id_status_idx"
  ON "group_carts" ("owner_user_id", "status");
CREATE INDEX IF NOT EXISTS "group_carts_status_created_at_idx"
  ON "group_carts" ("status", "created_at");

CREATE TABLE IF NOT EXISTS "group_cart_members" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_cart_id" UUID NOT NULL REFERENCES "group_carts"("id") ON DELETE CASCADE,
  "user_id" UUID NOT NULL,
  "role" VARCHAR(30) NOT NULL DEFAULT 'GROUP_MEMBER',
  "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "left_at" TIMESTAMPTZ(6),
  "removed_by_user_id" UUID,
  "removal_reason" VARCHAR(255),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_cart_members_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "group_cart_members_group_cart_id_user_id_key"
  ON "group_cart_members" ("group_cart_id", "user_id");
CREATE INDEX IF NOT EXISTS "group_cart_members_user_id_status_idx"
  ON "group_cart_members" ("user_id", "status");

CREATE TABLE IF NOT EXISTS "group_cart_invites" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_cart_id" UUID NOT NULL REFERENCES "group_carts"("id") ON DELETE CASCADE,
  "invited_by_user_id" UUID NOT NULL,
  "invited_user_id" UUID,
  "invited_email" VARCHAR(180),
  "token_hash" VARCHAR(128) NOT NULL UNIQUE,
  "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "redeemed_by_user_id" UUID,
  "redeemed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_cart_invites_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "group_cart_invites_group_cart_id_status_idx"
  ON "group_cart_invites" ("group_cart_id", "status");
CREATE INDEX IF NOT EXISTS "group_cart_invites_invited_user_id_status_idx"
  ON "group_cart_invites" ("invited_user_id", "status");

CREATE TABLE IF NOT EXISTS "group_cart_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_cart_id" UUID NOT NULL REFERENCES "group_carts"("id") ON DELETE CASCADE,
  "listing_variant_id" UUID NOT NULL,
  "vendor_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "added_by_user_id" UUID NOT NULL,
  "quantity" DECIMAL(12, 3) NOT NULL,
  "unit_price_snapshot" DECIMAL(12, 2) NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  "version" INTEGER NOT NULL DEFAULT 1,
  "idempotency_key" VARCHAR(120) UNIQUE,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_cart_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "group_cart_items_group_cart_id_listing_variant_id_added_by_user_id_key"
  ON "group_cart_items" ("group_cart_id", "listing_variant_id", "added_by_user_id");
CREATE INDEX IF NOT EXISTS "group_cart_items_group_cart_id_status_idx"
  ON "group_cart_items" ("group_cart_id", "status");
CREATE INDEX IF NOT EXISTS "group_cart_items_vendor_id_branch_id_idx"
  ON "group_cart_items" ("vendor_id", "branch_id");

CREATE TABLE IF NOT EXISTS "group_checkout_attempts" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_cart_id" UUID NOT NULL REFERENCES "group_carts"("id") ON DELETE CASCADE,
  "attempt_number" INTEGER NOT NULL,
  "revision_round" INTEGER NOT NULL DEFAULT 0,
  "parent_attempt_id" UUID,
  "status" VARCHAR(40) NOT NULL DEFAULT 'PENDING_CONTRIBUTIONS',
  "initiated_by_user_id" UUID NOT NULL,
  "shipping_address_id" UUID,
  "shipping_address_snapshot" JSONB,
  "subtotal_amount" DECIMAL(12, 2) NOT NULL,
  "vendor_discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "platform_coupon_discount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "delivery_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "platform_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "total_amount" DECIMAL(12, 2) NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'INR',
  "reservation_expires_at" TIMESTAMPTZ(6) NOT NULL,
  "payment_deadline_at" TIMESTAMPTZ(6) NOT NULL,
  "escalation_at" TIMESTAMPTZ(6) NOT NULL,
  "escalated_to_ops_at" TIMESTAMPTZ(6),
  "revision_summary_json" JSONB,
  "customer_order_id" UUID UNIQUE,
  "idempotency_key" VARCHAR(120) NOT NULL UNIQUE,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_checkout_attempts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "group_checkout_attempts_group_cart_id_attempt_number_key"
  ON "group_checkout_attempts" ("group_cart_id", "attempt_number");
CREATE INDEX IF NOT EXISTS "group_checkout_attempts_status_reservation_expires_at_idx"
  ON "group_checkout_attempts" ("status", "reservation_expires_at");
CREATE INDEX IF NOT EXISTS "group_checkout_attempts_status_escalation_at_idx"
  ON "group_checkout_attempts" ("status", "escalation_at");

CREATE TABLE IF NOT EXISTS "group_contributions" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "checkout_attempt_id" UUID NOT NULL REFERENCES "group_checkout_attempts"("id") ON DELETE CASCADE,
  "group_cart_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "allocated_amount" DECIMAL(12, 2) NOT NULL,
  "paid_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
  "payment_method" VARCHAR(20) NOT NULL DEFAULT 'UPI',
  "status" VARCHAR(35) NOT NULL DEFAULT 'PENDING',
  "gateway_provider" VARCHAR(30),
  "gateway_order_id" VARCHAR(120) UNIQUE,
  "gateway_payment_id" VARCHAR(120),
  "qr_payload" TEXT,
  "payment_attempt_count" INTEGER NOT NULL DEFAULT 0,
  "confirmed_revision_round" INTEGER NOT NULL DEFAULT 0,
  "paid_at" TIMESTAMPTZ(6),
  "refund_id" VARCHAR(120),
  "refund_status" VARCHAR(30),
  "refunded_at" TIMESTAMPTZ(6),
  "failure_reason" VARCHAR(255),
  "payment_idempotency_key" VARCHAR(120) UNIQUE,
  "idempotency_key" VARCHAR(120) NOT NULL UNIQUE,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_contributions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "group_contributions_checkout_attempt_id_user_id_key"
  ON "group_contributions" ("checkout_attempt_id", "user_id");
CREATE INDEX IF NOT EXISTS "group_contributions_user_id_status_idx"
  ON "group_contributions" ("user_id", "status");
CREATE INDEX IF NOT EXISTS "group_contributions_status_updated_at_idx"
  ON "group_contributions" ("status", "updated_at");

CREATE TABLE IF NOT EXISTS "group_cart_audit_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_cart_id" UUID NOT NULL REFERENCES "group_carts"("id") ON DELETE CASCADE,
  "actor_user_id" UUID NOT NULL,
  "event_type" VARCHAR(60) NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_cart_audit_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "group_cart_audit_events_group_cart_id_created_at_idx"
  ON "group_cart_audit_events" ("group_cart_id", "created_at");
CREATE INDEX IF NOT EXISTS "group_cart_audit_events_actor_user_id_event_type_idx"
  ON "group_cart_audit_events" ("actor_user_id", "event_type");

CREATE TABLE IF NOT EXISTS "group_moderation_reports" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "group_cart_id" UUID NOT NULL REFERENCES "group_carts"("id") ON DELETE CASCADE,
  "reporter_user_id" UUID NOT NULL,
  "target_user_id" UUID,
  "message_id" UUID,
  "reason" VARCHAR(255) NOT NULL,
  "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
  "reviewed_by_user_id" UUID,
  "resolution_notes" TEXT,
  "reviewed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_moderation_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "group_moderation_reports_group_cart_id_status_idx"
  ON "group_moderation_reports" ("group_cart_id", "status");
CREATE INDEX IF NOT EXISTS "group_moderation_reports_status_created_at_idx"
  ON "group_moderation_reports" ("status", "created_at");

CREATE TABLE IF NOT EXISTS "group_vendor_rejection_refunds" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vendor_order_id" UUID NOT NULL,
  "checkout_attempt_id" UUID NOT NULL,
  "group_contribution_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "currency" CHAR(3) NOT NULL DEFAULT 'INR',
  "refund_id" VARCHAR(120) NOT NULL UNIQUE,
  "gateway_order_id" VARCHAR(120) NOT NULL,
  "gateway_refund_id" VARCHAR(120),
  "status" VARCHAR(35) NOT NULL DEFAULT 'PENDING_GATEWAY_REFUND',
  "failure_reason" VARCHAR(255),
  "idempotency_key" VARCHAR(120) NOT NULL UNIQUE,
  "refunded_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "group_vendor_rejection_refunds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "group_vendor_rejection_refunds_vendor_order_id_group_contribution_id_key"
  ON "group_vendor_rejection_refunds" ("vendor_order_id", "group_contribution_id");
CREATE INDEX IF NOT EXISTS "group_vendor_rejection_refunds_vendor_order_id_status_idx"
  ON "group_vendor_rejection_refunds" ("vendor_order_id", "status");
CREATE INDEX IF NOT EXISTS "group_vendor_rejection_refunds_group_contribution_id_idx"
  ON "group_vendor_rejection_refunds" ("group_contribution_id");
