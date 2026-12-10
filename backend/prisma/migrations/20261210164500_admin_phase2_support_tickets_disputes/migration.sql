-- =========================================================================
-- WYNKIE Admin Phase 2: Customer Care Tickets & Order Dispute Cases
-- Forward-only, additive migration (zero destructive DDL).
-- =========================================================================

CREATE TABLE IF NOT EXISTS "support_tickets" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "ticket_number" VARCHAR(50) NOT NULL,
  "category" VARCHAR(50) NOT NULL,
  "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
  "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
  "subject" VARCHAR(200) NOT NULL,
  "description" TEXT NOT NULL,
  "requester_user_id" UUID,
  "vendor_id" UUID,
  "customer_order_id" UUID,
  "vendor_order_id" UUID,
  "region_id" UUID,
  "district_id" UUID,
  "assigned_agent_id" UUID,
  "supervisor_id" UUID,
  "escalated_to_role" VARCHAR(50),
  "escalated_at" TIMESTAMPTZ(6),
  "escalation_reason" TEXT,
  "first_response_at" TIMESTAMPTZ(6),
  "latest_response_at" TIMESTAMPTZ(6),
  "sla_due_at" TIMESTAMPTZ(6),
  "resolved_at" TIMESTAMPTZ(6),
  "closed_at" TIMESTAMPTZ(6),
  "resolution_summary" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_tickets_ticket_number_key" UNIQUE ("ticket_number"),
  CONSTRAINT "support_tickets_requester_user_id_fkey" FOREIGN KEY ("requester_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "support_tickets_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "support_tickets_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "support_tickets_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "support_tickets_assigned_agent_id_fkey" FOREIGN KEY ("assigned_agent_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "support_tickets_supervisor_id_fkey" FOREIGN KEY ("supervisor_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "support_tickets_status_priority_idx" ON "support_tickets"("status", "priority");
CREATE INDEX IF NOT EXISTS "support_tickets_assigned_agent_id_status_idx" ON "support_tickets"("assigned_agent_id", "status");
CREATE INDEX IF NOT EXISTS "support_tickets_region_id_district_id_idx" ON "support_tickets"("region_id", "district_id");
CREATE INDEX IF NOT EXISTS "support_tickets_requester_user_id_idx" ON "support_tickets"("requester_user_id");
CREATE INDEX IF NOT EXISTS "support_tickets_vendor_id_idx" ON "support_tickets"("vendor_id");

CREATE TABLE IF NOT EXISTS "support_ticket_messages" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "ticket_id" UUID NOT NULL,
  "sender_type" VARCHAR(30) NOT NULL,
  "sender_user_id" UUID,
  "body" TEXT NOT NULL,
  "attachment_media_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_ticket_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_ticket_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "support_ticket_messages_sender_user_id_fkey" FOREIGN KEY ("sender_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "support_ticket_messages_ticket_id_created_at_idx" ON "support_ticket_messages"("ticket_id", "created_at");

CREATE TABLE IF NOT EXISTS "support_ticket_notes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "ticket_id" UUID NOT NULL,
  "author_user_id" UUID NOT NULL,
  "author_role" VARCHAR(50) NOT NULL,
  "note" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_ticket_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_ticket_notes_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "support_ticket_notes_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "support_ticket_notes_ticket_id_created_at_idx" ON "support_ticket_notes"("ticket_id", "created_at");

CREATE TABLE IF NOT EXISTS "support_ticket_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "ticket_id" UUID NOT NULL,
  "actor_user_id" UUID,
  "actor_role" VARCHAR(50) NOT NULL,
  "action" VARCHAR(60) NOT NULL,
  "from_status" VARCHAR(30),
  "to_status" VARCHAR(30),
  "details" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_ticket_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_ticket_history_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "support_ticket_history_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "support_ticket_history_ticket_id_created_at_idx" ON "support_ticket_history"("ticket_id", "created_at");

CREATE TABLE IF NOT EXISTS "order_dispute_cases" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "dispute_number" VARCHAR(50) NOT NULL,
  "customer_order_id" UUID,
  "vendor_order_id" UUID,
  "vendor_id" UUID,
  "customer_user_id" UUID,
  "ticket_id" UUID,
  "region_id" UUID,
  "district_id" UUID,
  "category" VARCHAR(50) NOT NULL,
  "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
  "status" VARCHAR(30) NOT NULL DEFAULT 'OPEN',
  "assigned_to_employee_id" UUID,
  "summary" TEXT NOT NULL,
  "internal_notes" TEXT,
  "resolution" TEXT,
  "refund_requested_amount" DECIMAL(12, 2),
  "refund_request_status" VARCHAR(30),
  "resolved_by_user_id" UUID,
  "resolved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_dispute_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_dispute_cases_dispute_number_key" UNIQUE ("dispute_number"),
  CONSTRAINT "order_dispute_cases_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "order_dispute_cases_customer_user_id_fkey" FOREIGN KEY ("customer_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "order_dispute_cases_resolved_by_user_id_fkey" FOREIGN KEY ("resolved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "order_dispute_cases_region_id_fkey" FOREIGN KEY ("region_id") REFERENCES "platform_regions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "order_dispute_cases_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "platform_districts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "order_dispute_cases_assigned_to_employee_id_fkey" FOREIGN KEY ("assigned_to_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "order_dispute_cases_status_priority_idx" ON "order_dispute_cases"("status", "priority");
CREATE INDEX IF NOT EXISTS "order_dispute_cases_region_id_district_id_idx" ON "order_dispute_cases"("region_id", "district_id");
CREATE INDEX IF NOT EXISTS "order_dispute_cases_vendor_id_idx" ON "order_dispute_cases"("vendor_id");
CREATE INDEX IF NOT EXISTS "order_dispute_cases_customer_user_id_idx" ON "order_dispute_cases"("customer_user_id");
