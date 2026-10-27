-- =========================================================================
-- ONE KEEP — Database Migration: Part 2
-- Commerce, Multi-Vendor Checkout, Split Orders, Payments, Financial Ledger,
-- Returns, Grocery Substitutions, 3PL Delivery, and Payout Settlements
-- =========================================================================

-- -------------------------------------------------------------------------
-- DOMAIN 8: CARTS & MULTI-VENDOR CHECKOUT SESSIONS
-- -------------------------------------------------------------------------

CREATE TABLE "carts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID,
    "cart_token" VARCHAR(100),
    "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_carts" PRIMARY KEY ("id"),
    CONSTRAINT "uq_carts_token" UNIQUE ("cart_token"),
    CONSTRAINT "fk_carts_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_carts_status" CHECK ("status" IN ('ACTIVE', 'CONVERTED', 'ABANDONED'))
);

CREATE INDEX "idx_carts_user_status" ON "carts" ("user_id", "status");

CREATE TABLE "cart_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "cart_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "added_price" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_cart_items" PRIMARY KEY ("id"),
    CONSTRAINT "uq_cart_items_cart_sku" UNIQUE ("cart_id", "listing_variant_id"),
    CONSTRAINT "fk_ci_cart" FOREIGN KEY ("cart_id") REFERENCES "carts" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_ci_variant" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_ci_qty" CHECK ("quantity" > 0),
    CONSTRAINT "chk_ci_price" CHECK ("added_price" >= 0)
);

CREATE INDEX "idx_ci_cart_id" ON "cart_items" ("cart_id");

CREATE TABLE "checkout_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_token" VARCHAR(100) NOT NULL,
    "user_id" UUID NOT NULL,
    "cart_id" UUID,
    "shipping_address_id" UUID,
    "billing_address_id" UUID,
    "fulfillment_type" VARCHAR(30) NOT NULL DEFAULT 'DELIVERY',
    "subtotal_amount" DECIMAL(12, 2) NOT NULL,
    "delivery_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_checkout_sessions" PRIMARY KEY ("id"),
    CONSTRAINT "uq_checkout_sessions_token" UNIQUE ("session_token"),
    CONSTRAINT "fk_cs_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_cs_cart" FOREIGN KEY ("cart_id") REFERENCES "carts" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_cs_shipping_addr" FOREIGN KEY ("shipping_address_id") REFERENCES "user_addresses" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_cs_billing_addr" FOREIGN KEY ("billing_address_id") REFERENCES "user_addresses" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_cs_status" CHECK ("status" IN ('PENDING', 'COMPLETED', 'EXPIRED', 'CANCELLED')),
    CONSTRAINT "chk_cs_fulfillment" CHECK ("fulfillment_type" IN ('DELIVERY', 'PICKUP')),
    CONSTRAINT "chk_cs_amounts" CHECK (
        "subtotal_amount" >= 0 AND 
        "delivery_fee_amount" >= 0 AND 
        "tax_amount" >= 0 AND 
        "discount_amount" >= 0 AND 
        "total_amount" >= 0
    )
);

CREATE INDEX "idx_cs_user_status" ON "checkout_sessions" ("user_id", "status");
CREATE INDEX "idx_cs_expires_at" ON "checkout_sessions" ("expires_at");

CREATE TABLE "checkout_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "checkout_session_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "unit_price" DECIMAL(12, 2) NOT NULL,
    "subtotal_amount" DECIMAL(12, 2) NOT NULL,
    "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "item_title_snapshot" VARCHAR(255) NOT NULL,
    "vendor_sku_snapshot" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_checkout_items" PRIMARY KEY ("id"),
    CONSTRAINT "fk_cki_session" FOREIGN KEY ("checkout_session_id") REFERENCES "checkout_sessions" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_cki_variant" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_cki_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_cki_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_cki_qty" CHECK ("quantity" > 0),
    CONSTRAINT "chk_cki_price" CHECK ("unit_price" >= 0 AND "subtotal_amount" >= 0 AND "total_amount" >= 0)
);

CREATE INDEX "idx_cki_session" ON "checkout_items" ("checkout_session_id");
CREATE INDEX "idx_cki_vendor" ON "checkout_items" ("vendor_id");

-- -------------------------------------------------------------------------
-- DOMAIN 9: ORDERS & STATUS HISTORY
-- -------------------------------------------------------------------------

CREATE TABLE "customer_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_number" VARCHAR(50) NOT NULL,
    "user_id" UUID NOT NULL,
    "checkout_session_id" UUID,
    "shipping_address_id" UUID,
    "billing_address_id" UUID,
    "shipping_address_snapshot" JSONB NOT NULL,
    "billing_address_snapshot" JSONB,
    "subtotal_amount" DECIMAL(12, 2) NOT NULL,
    "delivery_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "payment_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "order_status" VARCHAR(30) NOT NULL DEFAULT 'PLACED',
    "placed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_customer_orders" PRIMARY KEY ("id"),
    CONSTRAINT "uq_co_number" UNIQUE ("order_number"),
    CONSTRAINT "uq_co_checkout_session" UNIQUE ("checkout_session_id"),
    CONSTRAINT "fk_co_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_co_session" FOREIGN KEY ("checkout_session_id") REFERENCES "checkout_sessions" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_co_shipping_addr" FOREIGN KEY ("shipping_address_id") REFERENCES "user_addresses" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_co_billing_addr" FOREIGN KEY ("billing_address_id") REFERENCES "user_addresses" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_co_amounts" CHECK (
        "subtotal_amount" >= 0 AND 
        "delivery_fee_amount" >= 0 AND 
        "tax_amount" >= 0 AND 
        "discount_amount" >= 0 AND 
        "total_amount" >= 0
    ),
    CONSTRAINT "chk_co_payment_status" CHECK ("payment_status" IN ('PENDING', 'AUTHORIZED', 'PAID', 'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED')),
    CONSTRAINT "chk_co_order_status" CHECK ("order_status" IN ('PLACED', 'PROCESSING', 'COMPLETED', 'CANCELLED'))
);

CREATE INDEX "idx_co_user_status" ON "customer_orders" ("user_id", "order_status");
CREATE INDEX "idx_co_placed_at" ON "customer_orders" ("placed_at");

CREATE TABLE "vendor_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_order_number" VARCHAR(50) NOT NULL,
    "customer_order_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "subtotal_amount" DECIMAL(12, 2) NOT NULL,
    "delivery_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "commission_rate" DECIMAL(5, 4) NOT NULL DEFAULT 0.1000,
    "commission_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "vendor_payout_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "fulfillment_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_ACCEPTANCE',
    "accepted_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "cancellation_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_orders" PRIMARY KEY ("id"),
    CONSTRAINT "uq_vo_number" UNIQUE ("vendor_order_number"),
    CONSTRAINT "fk_vo_customer_order" FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_vo_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_vo_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_vo_amounts" CHECK (
        "subtotal_amount" >= 0 AND 
        "delivery_fee_amount" >= 0 AND 
        "tax_amount" >= 0 AND 
        "discount_amount" >= 0 AND 
        "total_amount" >= 0
    ),
    CONSTRAINT "chk_vo_commission" CHECK ("commission_rate" >= 0 AND "commission_amount" >= 0 AND "vendor_payout_amount" >= 0),
    CONSTRAINT "chk_vo_status" CHECK ("fulfillment_status" IN ('PENDING_ACCEPTANCE', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'DELIVERED', 'REJECTED', 'CANCELLED'))
);

CREATE INDEX "idx_vo_vendor_status" ON "vendor_orders" ("vendor_id", "fulfillment_status");
CREATE INDEX "idx_vo_branch_id" ON "vendor_orders" ("branch_id");
CREATE INDEX "idx_vo_customer_order_id" ON "vendor_orders" ("customer_order_id");

CREATE TABLE "order_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_order_id" UUID NOT NULL,
    "listing_variant_id" UUID NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "unit_price" DECIMAL(12, 2) NOT NULL,
    "unit_cost_price" DECIMAL(12, 2),
    "tax_rate" DECIMAL(5, 4) NOT NULL DEFAULT 0.0000,
    "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "item_title_snapshot" VARCHAR(255) NOT NULL,
    "vendor_sku_snapshot" VARCHAR(100) NOT NULL,
    "attributes_snapshot" JSONB,
    "item_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_order_items" PRIMARY KEY ("id"),
    CONSTRAINT "fk_oi_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_oi_variant" FOREIGN KEY ("listing_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_oi_qty" CHECK ("quantity" > 0),
    CONSTRAINT "chk_oi_price" CHECK ("unit_price" >= 0 AND "total_amount" >= 0),
    CONSTRAINT "chk_oi_status" CHECK ("item_status" IN ('PENDING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'SUBSTITUTED', 'RETURNED'))
);

CREATE INDEX "idx_oi_vendor_order" ON "order_items" ("vendor_order_id");
CREATE INDEX "idx_oi_variant" ON "order_items" ("listing_variant_id");

CREATE TABLE "order_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_order_id" UUID NOT NULL,
    "previous_status" VARCHAR(30),
    "new_status" VARCHAR(30) NOT NULL,
    "changed_by_user_id" UUID,
    "reason" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_order_status_history" PRIMARY KEY ("id"),
    CONSTRAINT "fk_osh_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_osh_user" FOREIGN KEY ("changed_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "idx_osh_order_created" ON "order_status_history" ("vendor_order_id", "created_at");

-- -------------------------------------------------------------------------
-- DOMAIN 10: PAYMENTS, WEBHOOKS & ALLOCATIONS
-- -------------------------------------------------------------------------

CREATE TABLE "payment_intents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "customer_order_id" UUID NOT NULL,
    "gateway_provider" VARCHAR(50) NOT NULL,
    "gateway_transaction_id" VARCHAR(100),
    "gateway_order_id" VARCHAR(100),
    "amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(30) NOT NULL DEFAULT 'CREATED',
    "payment_method_type" VARCHAR(50),
    "idempotency_key" VARCHAR(100) NOT NULL,
    "error_message" TEXT,
    "authorized_at" TIMESTAMPTZ(6),
    "captured_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_payment_intents" PRIMARY KEY ("id"),
    CONSTRAINT "uq_pi_idempotency" UNIQUE ("idempotency_key"),
    CONSTRAINT "uq_pi_gateway_txn" UNIQUE ("gateway_transaction_id"),
    CONSTRAINT "fk_pi_customer_order" FOREIGN KEY ("customer_order_id") REFERENCES "customer_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_pi_amount" CHECK ("amount" > 0),
    CONSTRAINT "chk_pi_status" CHECK ("status" IN ('CREATED', 'REQUIRES_PAYMENT_METHOD', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED'))
);

CREATE INDEX "idx_pi_customer_order" ON "payment_intents" ("customer_order_id");
CREATE INDEX "idx_pi_status" ON "payment_intents" ("status");

CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "gateway_provider" VARCHAR(50) NOT NULL,
    "event_id" VARCHAR(100) NOT NULL,
    "event_type" VARCHAR(100) NOT NULL,
    "payload_json" JSONB NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'RECEIVED',
    "processing_error" TEXT,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_webhook_events" PRIMARY KEY ("id"),
    CONSTRAINT "uq_we_provider_event" UNIQUE ("gateway_provider", "event_id"),
    CONSTRAINT "chk_we_status" CHECK ("status" IN ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED'))
);

CREATE INDEX "idx_we_status" ON "webhook_events" ("status");

CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_intent_id" UUID NOT NULL,
    "vendor_order_id" UUID NOT NULL,
    "allocated_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_payment_allocations" PRIMARY KEY ("id"),
    CONSTRAINT "uq_pa_intent_order" UNIQUE ("payment_intent_id", "vendor_order_id"),
    CONSTRAINT "fk_pa_intent" FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_pa_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_pa_amount" CHECK ("allocated_amount" > 0)
);

CREATE INDEX "idx_pa_vendor_order" ON "payment_allocations" ("vendor_order_id");

-- -------------------------------------------------------------------------
-- DOMAIN 11: REFUNDS, RETURNS & POLICY SNAPSHOTS
-- -------------------------------------------------------------------------

CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "refund_number" VARCHAR(50) NOT NULL,
    "vendor_order_id" UUID NOT NULL,
    "payment_intent_id" UUID NOT NULL,
    "gateway_refund_id" VARCHAR(100),
    "amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "reason" VARCHAR(255) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'INITIATED',
    "idempotency_key" VARCHAR(100) NOT NULL,
    "initiated_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_refunds" PRIMARY KEY ("id"),
    CONSTRAINT "uq_refunds_number" UNIQUE ("refund_number"),
    CONSTRAINT "uq_refunds_idempotency" UNIQUE ("idempotency_key"),
    CONSTRAINT "uq_refunds_gateway_id" UNIQUE ("gateway_refund_id"),
    CONSTRAINT "fk_refunds_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_refunds_payment_intent" FOREIGN KEY ("payment_intent_id") REFERENCES "payment_intents" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_refunds_user" FOREIGN KEY ("initiated_by_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "chk_refunds_amount" CHECK ("amount" > 0),
    CONSTRAINT "chk_refunds_status" CHECK ("status" IN ('INITIATED', 'PROCESSING', 'SUCCEEDED', 'FAILED'))
);

CREATE INDEX "idx_refunds_vendor_order" ON "refunds" ("vendor_order_id");
CREATE INDEX "idx_refunds_payment_intent" ON "refunds" ("payment_intent_id");

CREATE TABLE "refund_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "refund_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "refund_amount" DECIMAL(12, 2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_refund_items" PRIMARY KEY ("id"),
    CONSTRAINT "fk_ri_refund" FOREIGN KEY ("refund_id") REFERENCES "refunds" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_ri_order_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_ri_qty" CHECK ("quantity" > 0),
    CONSTRAINT "chk_ri_amount" CHECK ("refund_amount" > 0)
);

CREATE INDEX "idx_ri_refund" ON "refund_items" ("refund_id");
CREATE INDEX "idx_ri_order_item" ON "refund_items" ("order_item_id");

CREATE TABLE "return_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "return_number" VARCHAR(50) NOT NULL,
    "vendor_order_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "request_type" VARCHAR(30) NOT NULL DEFAULT 'RETURN',
    "status" VARCHAR(30) NOT NULL DEFAULT 'REQUESTED',
    "customer_reason" TEXT NOT NULL,
    "vendor_response" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_return_requests" PRIMARY KEY ("id"),
    CONSTRAINT "uq_rr_number" UNIQUE ("return_number"),
    CONSTRAINT "fk_rr_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_rr_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_rr_type" CHECK ("request_type" IN ('RETURN', 'EXCHANGE')),
    CONSTRAINT "chk_rr_status" CHECK ("status" IN ('REQUESTED', 'APPROVED', 'REJECTED', 'PICKED_UP', 'COMPLETED', 'CANCELLED'))
);

CREATE INDEX "idx_rr_vendor_order" ON "return_requests" ("vendor_order_id");
CREATE INDEX "idx_rr_user" ON "return_requests" ("user_id");

CREATE TABLE "return_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "return_request_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "reason_code" VARCHAR(50) NOT NULL,
    "condition_report" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_return_items" PRIMARY KEY ("id"),
    CONSTRAINT "fk_rti_request" FOREIGN KEY ("return_request_id") REFERENCES "return_requests" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_rti_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_rti_qty" CHECK ("quantity" > 0)
);

CREATE INDEX "idx_rti_request" ON "return_items" ("return_request_id");
CREATE INDEX "idx_rti_item" ON "return_items" ("order_item_id");

CREATE TABLE "order_policy_snapshots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_order_id" UUID NOT NULL,
    "return_window_days" INT NOT NULL DEFAULT 7,
    "cancellation_window_minutes" INT NOT NULL DEFAULT 15,
    "policy_text_snapshot" TEXT NOT NULL,
    "policy_version" VARCHAR(50) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_order_policy_snapshots" PRIMARY KEY ("id"),
    CONSTRAINT "uq_ops_order" UNIQUE ("vendor_order_id"),
    CONSTRAINT "fk_ops_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_ops_windows" CHECK ("return_window_days" >= 0 AND "cancellation_window_minutes" >= 0)
);

-- -------------------------------------------------------------------------
-- DOMAIN 12: GROCERY SUBSTITUTIONS
-- -------------------------------------------------------------------------

CREATE TABLE "grocery_substitutions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "order_item_id" UUID NOT NULL,
    "original_variant_id" UUID NOT NULL,
    "proposed_variant_id" UUID NOT NULL,
    "original_unit_price" DECIMAL(12, 2) NOT NULL,
    "proposed_unit_price" DECIMAL(12, 2) NOT NULL,
    "price_difference" DECIMAL(12, 2) NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'PENDING_APPROVAL',
    "auto_approved_reason" VARCHAR(255),
    "customer_decision_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_grocery_substitutions" PRIMARY KEY ("id"),
    CONSTRAINT "fk_gs_order_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_gs_orig_variant" FOREIGN KEY ("original_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_gs_prop_variant" FOREIGN KEY ("proposed_variant_id") REFERENCES "listing_variants" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_gs_status" CHECK ("status" IN ('AUTO_APPROVED', 'PENDING_APPROVAL', 'ACCEPTED', 'REJECTED'))
);

CREATE INDEX "idx_gs_order_item" ON "grocery_substitutions" ("order_item_id");
CREATE INDEX "idx_gs_status" ON "grocery_substitutions" ("status");

-- -------------------------------------------------------------------------
-- DOMAIN 13: FULFILMENT, SHIPMENTS & 3PL DELIVERY
-- -------------------------------------------------------------------------

CREATE TABLE "shipments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shipment_number" VARCHAR(50) NOT NULL,
    "vendor_order_id" UUID NOT NULL,
    "package_weight_kg" DECIMAL(6, 3),
    "status" VARCHAR(30) NOT NULL DEFAULT 'PREPARED',
    "dispatched_at" TIMESTAMPTZ(6),
    "delivered_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_shipments" PRIMARY KEY ("id"),
    CONSTRAINT "uq_shipments_number" UNIQUE ("shipment_number"),
    CONSTRAINT "fk_shipments_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_shipments_status" CHECK ("status" IN ('PREPARED', 'DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'RETURNED_TO_SELLER'))
);

CREATE INDEX "idx_shipments_order" ON "shipments" ("vendor_order_id");

CREATE TABLE "delivery_tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "task_number" VARCHAR(50) NOT NULL,
    "shipment_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "provider_name" VARCHAR(50) NOT NULL,
    "provider_task_id" VARCHAR(100),
    "task_status" VARCHAR(30) NOT NULL DEFAULT 'ASSIGNED',
    "pickup_address_snapshot" JSONB NOT NULL,
    "drop_address_snapshot" JSONB NOT NULL,
    "delivery_fee_charged" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "driver_name" VARCHAR(100),
    "driver_phone" VARCHAR(20),
    "tracking_url" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_delivery_tasks" PRIMARY KEY ("id"),
    CONSTRAINT "uq_dt_task_number" UNIQUE ("task_number"),
    CONSTRAINT "fk_dt_shipment" FOREIGN KEY ("shipment_id") REFERENCES "shipments" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_dt_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_dt_status" CHECK ("task_status" IN ('ASSIGNED', 'DRIVER_ACCEPTED', 'ARRIVED_AT_STORE', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'))
);

CREATE INDEX "idx_dt_shipment" ON "delivery_tasks" ("shipment_id");
CREATE INDEX "idx_dt_branch" ON "delivery_tasks" ("branch_id");
CREATE INDEX "idx_dt_provider_task" ON "delivery_tasks" ("provider_task_id");

CREATE TABLE "delivery_tracking_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delivery_task_id" UUID NOT NULL,
    "provider_event_id" VARCHAR(100),
    "event_type" VARCHAR(50) NOT NULL,
    "status" VARCHAR(50) NOT NULL,
    "latitude" DECIMAL(10, 7),
    "longitude" DECIMAL(10, 7),
    "description" TEXT,
    "event_timestamp" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_delivery_tracking_events" PRIMARY KEY ("id"),
    CONSTRAINT "fk_dte_task" FOREIGN KEY ("delivery_task_id") REFERENCES "delivery_tasks" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "idx_dte_task_time" ON "delivery_tracking_events" ("delivery_task_id", "event_timestamp");

CREATE TABLE "delivery_fee_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID,
    "branch_id" UUID,
    "min_distance_km" DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
    "max_distance_km" DECIMAL(6, 2) NOT NULL,
    "base_fee_amount" DECIMAL(12, 2) NOT NULL,
    "per_km_fee_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "free_delivery_threshold_amount" DECIMAL(12, 2),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_delivery_fee_rules" PRIMARY KEY ("id"),
    CONSTRAINT "fk_dfr_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_dfr_branch" FOREIGN KEY ("branch_id") REFERENCES "vendor_branches" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_dfr_dist" CHECK ("min_distance_km" >= 0 AND "max_distance_km" > "min_distance_km"),
    CONSTRAINT "chk_dfr_fee" CHECK ("base_fee_amount" >= 0 AND "per_km_fee_amount" >= 0)
);

CREATE INDEX "idx_dfr_lookup" ON "delivery_fee_rules" ("vendor_id", "branch_id", "is_active");

-- -------------------------------------------------------------------------
-- DOMAIN 14: INVOICES & TAX BREAKDOWNS
-- -------------------------------------------------------------------------

CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_number" VARCHAR(50) NOT NULL,
    "vendor_order_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "customer_name_snapshot" VARCHAR(150) NOT NULL,
    "vendor_gstin_snapshot" VARCHAR(30),
    "subtotal_amount" DECIMAL(12, 2) NOT NULL,
    "tax_amount" DECIMAL(12, 2) NOT NULL,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "invoice_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_invoices" PRIMARY KEY ("id"),
    CONSTRAINT "uq_invoices_number" UNIQUE ("invoice_number"),
    CONSTRAINT "fk_invoices_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_invoices_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_invoices_amounts" CHECK ("subtotal_amount" >= 0 AND "tax_amount" >= 0 AND "total_amount" >= 0)
);

CREATE INDEX "idx_invoices_order" ON "invoices" ("vendor_order_id");
CREATE INDEX "idx_invoices_vendor" ON "invoices" ("vendor_id");

CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "order_item_id" UUID NOT NULL,
    "line_index" INT NOT NULL,
    "item_title_snapshot" VARCHAR(255) NOT NULL,
    "quantity" DECIMAL(12, 3) NOT NULL,
    "unit_price" DECIMAL(12, 2) NOT NULL,
    "tax_rate" DECIMAL(5, 4) NOT NULL DEFAULT 0.0000,
    "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_invoice_lines" PRIMARY KEY ("id"),
    CONSTRAINT "uq_invoice_lines_idx" UNIQUE ("invoice_id", "line_index"),
    CONSTRAINT "fk_il_invoice" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fk_il_order_item" FOREIGN KEY ("order_item_id") REFERENCES "order_items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_il_qty" CHECK ("quantity" > 0)
);

CREATE INDEX "idx_il_invoice" ON "invoice_lines" ("invoice_id");

-- -------------------------------------------------------------------------
-- DOMAIN 15: DOUBLE-ENTRY FINANCIAL LEDGER, SETTLEMENTS & PAYOUTS
-- -------------------------------------------------------------------------

CREATE TABLE "vendor_ledger_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "journal_batch_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "vendor_order_id" UUID,
    "account_type" VARCHAR(50) NOT NULL,
    "entry_type" VARCHAR(10) NOT NULL,
    "amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "description" VARCHAR(255) NOT NULL,
    "reference_type" VARCHAR(50) NOT NULL,
    "reference_id" VARCHAR(100),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_ledger_entries" PRIMARY KEY ("id"),
    CONSTRAINT "fk_vle_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_vle_vendor_order" FOREIGN KEY ("vendor_order_id") REFERENCES "vendor_orders" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_vle_entry_type" CHECK ("entry_type" IN ('DEBIT', 'CREDIT')),
    CONSTRAINT "chk_vle_account" CHECK ("account_type" IN (
        'ASSET_GATEWAY_CLEARING', 
        'LIABILITY_VENDOR_PAYABLE', 
        'REVENUE_PLATFORM_COMMISSION', 
        'EXPENSE_COMMISSION_CLAWBACK', 
        'LIABILITY_REFUND_PAYABLE', 
        'LIABILITY_DELIVERY_PAYABLE', 
        'BANK_PAYOUT_CLEARING'
    )),
    CONSTRAINT "chk_vle_amount" CHECK ("amount" > 0)
);

CREATE INDEX "idx_vle_batch" ON "vendor_ledger_entries" ("journal_batch_id");
CREATE INDEX "idx_vle_vendor_created" ON "vendor_ledger_entries" ("vendor_id", "created_at");
CREATE INDEX "idx_vle_ref" ON "vendor_ledger_entries" ("reference_type", "reference_id");

CREATE TABLE "vendor_payout_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "vendor_id" UUID NOT NULL,
    "account_holder_name" VARCHAR(150) NOT NULL,
    "bank_name" VARCHAR(100) NOT NULL,
    "account_number_encrypted" VARCHAR(255) NOT NULL,
    "account_number_masked" VARCHAR(30) NOT NULL,
    "ifsc_code" VARCHAR(20) NOT NULL,
    "upi_id" VARCHAR(100),
    "is_primary" BOOLEAN NOT NULL DEFAULT true,
    "verification_status" VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_vendor_payout_accounts" PRIMARY KEY ("id"),
    CONSTRAINT "fk_vpa_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "chk_vpa_status" CHECK ("verification_status" IN ('PENDING', 'VERIFIED', 'REJECTED'))
);

CREATE INDEX "idx_vpa_vendor" ON "vendor_payout_accounts" ("vendor_id");

CREATE TABLE "settlement_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_number" VARCHAR(50) NOT NULL,
    "start_date" TIMESTAMPTZ(6) NOT NULL,
    "end_date" TIMESTAMPTZ(6) NOT NULL,
    "total_amount" DECIMAL(12, 2) NOT NULL,
    "total_orders_count" INT NOT NULL DEFAULT 0,
    "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_settlement_batches" PRIMARY KEY ("id"),
    CONSTRAINT "uq_sb_number" UNIQUE ("batch_number"),
    CONSTRAINT "chk_sb_status" CHECK ("status" IN ('OPEN', 'CALCULATED', 'APPROVED', 'PROCESSED', 'FAILED')),
    CONSTRAINT "chk_sb_amount" CHECK ("total_amount" >= 0)
);

CREATE INDEX "idx_sb_status" ON "settlement_batches" ("status");

CREATE TABLE "payout_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payout_number" VARCHAR(50) NOT NULL,
    "vendor_id" UUID NOT NULL,
    "settlement_batch_id" UUID,
    "payout_account_id" UUID NOT NULL,
    "amount" DECIMAL(12, 2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(30) NOT NULL DEFAULT 'REQUESTED',
    "gateway_payout_id" VARCHAR(100),
    "failure_reason" TEXT,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pk_payout_requests" PRIMARY KEY ("id"),
    CONSTRAINT "uq_pr_number" UNIQUE ("payout_number"),
    CONSTRAINT "uq_pr_gateway_id" UNIQUE ("gateway_payout_id"),
    CONSTRAINT "fk_pr_vendor" FOREIGN KEY ("vendor_id") REFERENCES "vendors" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fk_pr_batch" FOREIGN KEY ("settlement_batch_id") REFERENCES "settlement_batches" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "fk_pr_account" FOREIGN KEY ("payout_account_id") REFERENCES "vendor_payout_accounts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "chk_pr_status" CHECK ("status" IN ('REQUESTED', 'PROCESSING', 'SUCCEEDED', 'FAILED')),
    CONSTRAINT "chk_pr_amount" CHECK ("amount" > 0)
);

CREATE INDEX "idx_pr_vendor_status" ON "payout_requests" ("vendor_id", "status");
CREATE INDEX "idx_pr_batch" ON "payout_requests" ("settlement_batch_id");
