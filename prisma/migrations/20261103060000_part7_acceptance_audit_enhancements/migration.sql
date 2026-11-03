-- AlterTable order_policy_snapshots: exact return window minutes & UTC deadline
ALTER TABLE "order_policy_snapshots" 
ADD COLUMN IF NOT EXISTS "return_window_minutes" INT DEFAULT 2880,
ADD COLUMN IF NOT EXISTS "return_deadline_at" TIMESTAMPTZ(6);

-- AlterTable invoices: document type, financial year & statutory eligibility
ALTER TABLE "invoices"
ADD COLUMN IF NOT EXISTS "document_type" VARCHAR(30) NOT NULL DEFAULT 'TAX_INVOICE',
ADD COLUMN IF NOT EXISTS "financial_year" VARCHAR(10),
ADD COLUMN IF NOT EXISTS "is_statutory_eligible" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable credit_notes: document type & financial year
ALTER TABLE "credit_notes"
ADD COLUMN IF NOT EXISTS "document_type" VARCHAR(30) NOT NULL DEFAULT 'TAX_CREDIT_NOTE',
ADD COLUMN IF NOT EXISTS "financial_year" VARCHAR(10);

