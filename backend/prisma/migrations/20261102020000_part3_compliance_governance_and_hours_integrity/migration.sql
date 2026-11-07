-- =========================================================================
-- ONE KEEP — Migration: 20261102020000_part3_compliance_governance_and_hours_integrity
-- Description: Part 3 final acceptance patch schema enhancements:
--              1. Compliance rules versioning, status & governance workflow columns.
--              2. Vendor pending ownership transfer bilateral handshake metadata.
--              3. Security audit log database-level immutability trigger.
--              4. Branch operating hours overlap database-level trigger.
--              5. Hardened RLS policies for vendor_compliance_documents & compliance_rules.
-- =========================================================================

-- 1. Compliance Rules Governance & Versioning Enhancements
ALTER TABLE "public"."compliance_rules" ADD COLUMN IF NOT EXISTS "status" VARCHAR(30) NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE "public"."compliance_rules" ADD COLUMN IF NOT EXISTS "proposed_by_user_id" UUID REFERENCES "public"."users"("id") ON DELETE SET NULL;
ALTER TABLE "public"."compliance_rules" ADD COLUMN IF NOT EXISTS "approved_by_user_id" UUID REFERENCES "public"."users"("id") ON DELETE SET NULL;
ALTER TABLE "public"."compliance_rules" ADD COLUMN IF NOT EXISTS "version" INT NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS "idx_cr_status" ON "public"."compliance_rules"("status");

-- 2. Vendor Bilateral Ownership Transfer Handshake Metadata
ALTER TABLE "public"."vendors" ADD COLUMN IF NOT EXISTS "pending_ownership_transfer" JSONB;

-- 3. Security Audit Log Database-Level Immutability Enforcement
CREATE OR REPLACE FUNCTION fn_prevent_security_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Security audit log records are immutable. UPDATE and DELETE operations are forbidden.'
        USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_security_audit_log_mutation ON public.security_audit_logs;
CREATE TRIGGER trg_prevent_security_audit_log_mutation
BEFORE UPDATE OR DELETE ON public.security_audit_logs
FOR EACH ROW
EXECUTE FUNCTION fn_prevent_security_audit_log_mutation();

-- 4. Branch Operating Hours Database-Level Non-Overlap & Interval Validation
CREATE OR REPLACE FUNCTION fn_check_branch_operating_hours_no_overlap()
RETURNS TRIGGER AS $$
DECLARE
    v_conflict_count INT;
BEGIN
    IF NEW.is_closed = true THEN
        RETURN NEW;
    END IF;

    IF NEW.open_time >= NEW.close_time THEN
        RAISE EXCEPTION 'Invalid operating hours: open_time (%) must precede close_time (%)', NEW.open_time, NEW.close_time
            USING ERRCODE = 'check_violation';
    END IF;

    SELECT count(*)
    INTO v_conflict_count
    FROM public.branch_operating_hours
    WHERE branch_id = NEW.branch_id
      AND day_of_week = NEW.day_of_week
      AND is_closed = false
      AND id != COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid)
      AND (
          (NEW.open_time < close_time AND NEW.close_time > open_time)
      );

    IF v_conflict_count > 0 THEN
        RAISE EXCEPTION 'Overlapping operating hours detected for branch % on day %: interval % - % overlaps with existing schedule',
            NEW.branch_id, NEW.day_of_week, NEW.open_time, NEW.close_time
            USING ERRCODE = 'exclusion_violation';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_check_branch_operating_hours_no_overlap ON public.branch_operating_hours;
CREATE TRIGGER trg_check_branch_operating_hours_no_overlap
BEFORE INSERT OR UPDATE ON public.branch_operating_hours
FOR EACH ROW
EXECUTE FUNCTION fn_check_branch_operating_hours_no_overlap();

-- 5. Revoke Any Update/Delete Permissions on Security Audit Logs
REVOKE UPDATE, DELETE ON "public"."security_audit_logs" FROM onekeep_app;
GRANT SELECT, INSERT ON "public"."security_audit_logs" TO onekeep_app;

-- 6. Hardened RLS Policies for vendor_compliance_documents
DROP POLICY IF EXISTS "vcd_vendor_isolation" ON "public"."vendor_compliance_documents";

DROP POLICY IF EXISTS "vcd_select" ON "public"."vendor_compliance_documents";
CREATE POLICY "vcd_select" ON "public"."vendor_compliance_documents"
FOR SELECT TO onekeep_app
USING (
    vendor_id = current_app_vendor_id()
    OR current_app_user_role() = 'CORE_ADMIN'
    OR (
        current_app_user_role() = 'DISTRICT_ADMIN'
        AND vendor_id IN (
            SELECT vb.vendor_id FROM public.vendor_branches vb
            WHERE vb.district_jurisdiction_code = current_app_district_code()
        )
    )
);

DROP POLICY IF EXISTS "vcd_insert" ON "public"."vendor_compliance_documents";
CREATE POLICY "vcd_insert" ON "public"."vendor_compliance_documents"
FOR INSERT TO onekeep_app
WITH CHECK (
    (vendor_id = current_app_vendor_id() AND status = 'SUBMITTED')
    OR current_app_user_role() = 'CORE_ADMIN'
);

DROP POLICY IF EXISTS "vcd_update" ON "public"."vendor_compliance_documents";
CREATE POLICY "vcd_update" ON "public"."vendor_compliance_documents"
FOR UPDATE TO onekeep_app
USING (current_app_user_role() = 'CORE_ADMIN')
WITH CHECK (current_app_user_role() = 'CORE_ADMIN');

DROP POLICY IF EXISTS "vcd_delete" ON "public"."vendor_compliance_documents";
CREATE POLICY "vcd_delete" ON "public"."vendor_compliance_documents"
FOR DELETE TO onekeep_app
USING (current_app_user_role() = 'CORE_ADMIN');

-- 7. Hardened RLS Policies for compliance_rules
DROP POLICY IF EXISTS "compliance_rules_read" ON "public"."compliance_rules";
CREATE POLICY "compliance_rules_read" ON "public"."compliance_rules"
FOR SELECT TO onekeep_app
USING (
    (is_active = true AND status = 'ACTIVE')
    OR current_app_user_role() = 'CORE_ADMIN'
    OR (
        current_app_user_role() = 'DISTRICT_ADMIN'
        AND district_jurisdiction_code = current_app_district_code()
    )
);

DROP POLICY IF EXISTS "compliance_rules_district_propose" ON "public"."compliance_rules";
CREATE POLICY "compliance_rules_district_propose" ON "public"."compliance_rules"
FOR INSERT TO onekeep_app
WITH CHECK (
    current_app_user_role() = 'DISTRICT_ADMIN'
    AND district_jurisdiction_code = current_app_district_code()
    AND is_active = false
    AND status = 'PROPOSED'
);

DROP POLICY IF EXISTS "compliance_rules_admin_modify" ON "public"."compliance_rules";
CREATE POLICY "compliance_rules_admin_modify" ON "public"."compliance_rules"
FOR ALL TO onekeep_app
USING (current_app_user_role() = 'CORE_ADMIN')
WITH CHECK (current_app_user_role() = 'CORE_ADMIN');

