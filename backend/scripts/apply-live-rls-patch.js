// =========================================================================
// ONE KEEP — Live PostgreSQL RLS Policy Reconciliation Patch
// Re-applies exact invariant RLS policies for auth bootstrap, customer orders,
// user addresses separation, security invoker helpers, and audit log permissions.
// =========================================================================

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function main() {
  const client = await pool.connect();
  try {
    console.log('Beginning RLS reconciliation patch...');
    await client.query('BEGIN');

    // 1. Context Helper Functions (SECURITY INVOKER)
    console.log('1. Setting helper functions to SECURITY INVOKER...');
    await client.query(`
      CREATE OR REPLACE FUNCTION public.current_app_user_id() 
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_user_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_vendor_id() 
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_vendor_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_branch_id() 
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_branch_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_user_role() 
      RETURNS text AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_user_role', true), '');
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_district_code() 
      RETURNS text AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_district_code', true), '');
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_vendor_id() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_vendor_id() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_branch_id() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_branch_id() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_user_role() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_user_role() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_district_code() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_district_code() TO onekeep_app, postgres;
    `);

    // 2. Refined Vendor Listings & Listing Variants & Inventory Balances
    console.log('2. Applying vendor_listings, listing_variants, and inventory_balances RLS policies...');
    await client.query(`
      DROP POLICY IF EXISTS inventory_balances_tenant_isolation ON inventory_balances;
      CREATE POLICY inventory_balances_tenant_isolation ON inventory_balances
      FOR ALL TO onekeep_app
      USING (
        (
          current_app_vendor_id() IS NOT NULL
          AND branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id())
        )
        OR current_app_user_role() = 'CORE_ADMIN'
      )
      WITH CHECK (
        (
          current_app_vendor_id() IS NOT NULL
          AND branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id())
        )
        OR current_app_user_role() = 'CORE_ADMIN'
      );

      DROP POLICY IF EXISTS vendor_listings_tenant_isolation ON vendor_listings;
      DROP POLICY IF EXISTS vendor_listings_select ON vendor_listings;
      DROP POLICY IF EXISTS vendor_listings_insert ON vendor_listings;
      DROP POLICY IF EXISTS vendor_listings_update ON vendor_listings;
      DROP POLICY IF EXISTS vendor_listings_delete ON vendor_listings;

      CREATE POLICY vendor_listings_select ON vendor_listings
      FOR SELECT TO onekeep_app
      USING (
        (listing_status = 'PUBLISHED' AND is_available_online = true AND vendor_id IN (SELECT id FROM vendors WHERE status = 'ACTIVE'))
        OR (vendor_id = current_app_vendor_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY vendor_listings_insert ON vendor_listings
      FOR INSERT TO onekeep_app
      WITH CHECK (
        (vendor_id = current_app_vendor_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY vendor_listings_update ON vendor_listings
      FOR UPDATE TO onekeep_app
      USING (
        (vendor_id = current_app_vendor_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      )
      WITH CHECK (
        (vendor_id = current_app_vendor_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY vendor_listings_delete ON vendor_listings
      FOR DELETE TO onekeep_app
      USING (
        (vendor_id = current_app_vendor_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      DROP POLICY IF EXISTS listing_variants_tenant_isolation ON listing_variants;
      DROP POLICY IF EXISTS listing_variants_select ON listing_variants;
      DROP POLICY IF EXISTS listing_variants_insert ON listing_variants;
      DROP POLICY IF EXISTS listing_variants_update ON listing_variants;
      DROP POLICY IF EXISTS listing_variants_delete ON listing_variants;

      CREATE POLICY listing_variants_select ON listing_variants
      FOR SELECT TO onekeep_app
      USING (
        (is_active = true AND listing_id IN (SELECT id FROM vendor_listings WHERE listing_status = 'PUBLISHED' AND is_available_online = true))
        OR (listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id()))
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY listing_variants_insert ON listing_variants
      FOR INSERT TO onekeep_app
      WITH CHECK (
        (listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id()))
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY listing_variants_update ON listing_variants
      FOR UPDATE TO onekeep_app
      USING (
        (listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id()))
        OR (current_app_user_role() = 'CORE_ADMIN')
      )
      WITH CHECK (
        (listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id()))
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY listing_variants_delete ON listing_variants
      FOR DELETE TO onekeep_app
      USING (
        (listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id()))
        OR (current_app_user_role() = 'CORE_ADMIN')
      );
    `);

    // 3. Customer Orders (Fulfillment Address Snapshot access for Vendors)
    console.log('3. Applying customer_orders RLS policies...');
    await client.query(`
      DROP POLICY IF EXISTS customer_orders_isolation ON customer_orders;
      DROP POLICY IF EXISTS customer_orders_select ON customer_orders;
      DROP POLICY IF EXISTS customer_orders_insert ON customer_orders;
      DROP POLICY IF EXISTS customer_orders_update ON customer_orders;
      DROP POLICY IF EXISTS customer_orders_delete ON customer_orders;

      CREATE POLICY customer_orders_select ON customer_orders
      FOR SELECT TO onekeep_app
      USING (
        (user_id = current_app_user_id())
        OR (id IN (SELECT customer_order_id FROM vendor_orders WHERE vendor_id = current_app_vendor_id()))
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY customer_orders_insert ON customer_orders
      FOR INSERT TO onekeep_app
      WITH CHECK (
        (user_id = current_app_user_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY customer_orders_update ON customer_orders
      FOR UPDATE TO onekeep_app
      USING (
        (user_id = current_app_user_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      )
      WITH CHECK (
        (user_id = current_app_user_id())
        OR (current_app_user_role() = 'CORE_ADMIN')
      );

      CREATE POLICY customer_orders_delete ON customer_orders
      FOR DELETE TO onekeep_app
      USING (
        (current_app_user_role() = 'CORE_ADMIN')
      );
    `);

    // 4. User Addresses Separation (Customer CRUD vs Core Admin Purpose-Bound SELECT)
    console.log('4. Applying separated user_addresses RLS policies...');
    await client.query(`
      DROP POLICY IF EXISTS user_addresses_isolation ON user_addresses;
      DROP POLICY IF EXISTS user_addresses_customer_crud ON user_addresses;
      DROP POLICY IF EXISTS user_addresses_admin_select ON user_addresses;

      CREATE POLICY user_addresses_customer_crud ON user_addresses
      FOR ALL TO onekeep_app
      USING (user_id = current_app_user_id())
      WITH CHECK (user_id = current_app_user_id());

      CREATE POLICY user_addresses_admin_select ON user_addresses
      FOR SELECT TO onekeep_app
      USING (
        (current_app_user_role() = 'CORE_ADMIN')
        AND (NULLIF(current_setting('app.is_core_admin', true), '') = 'true')
        AND (NULLIF(current_setting('app.address_access_purpose', true), '') IN (
          'FRAUD_INVESTIGATION',
          'DISPUTE_RESOLUTION',
          'STATUTORY_COMPLIANCE',
          'SUPPORT_ESCALATION'
        ))
        AND (NULLIF(current_setting('app.address_target_user_id', true), '') IS NOT NULL)
        AND (user_id = (NULLIF(current_setting('app.address_target_user_id', true), ''))::uuid)
      );
    `);

    // 5. Auth Bootstrap Lifecycle (users, auth_identities, auth_sessions, otp_challenges)
    console.log('5. Applying auth bootstrap RLS policies (AUTH_SERVICE)...');
    await client.query(`
      DROP POLICY IF EXISTS users_policy ON users;
      DROP POLICY IF EXISTS users_select ON users;
      DROP POLICY IF EXISTS users_insert ON users;
      DROP POLICY IF EXISTS users_update ON users;

      CREATE POLICY users_select ON users
      FOR SELECT TO onekeep_app
      USING (
        (id = current_app_user_id())
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      );

      CREATE POLICY users_insert ON users
      FOR INSERT TO onekeep_app
      WITH CHECK (
        (current_app_user_id() IS NULL)
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      );

      CREATE POLICY users_update ON users
      FOR UPDATE TO onekeep_app
      USING (
        (id = current_app_user_id())
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      )
      WITH CHECK (
        (id = current_app_user_id())
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      );

      DROP POLICY IF EXISTS auth_identities_policy ON auth_identities;
      CREATE POLICY auth_identities_policy ON auth_identities
      FOR ALL TO onekeep_app
      USING (
        (user_id = current_app_user_id())
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      )
      WITH CHECK (
        (user_id = current_app_user_id())
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      );

      DROP POLICY IF EXISTS auth_sessions_policy ON auth_sessions;
      CREATE POLICY auth_sessions_policy ON auth_sessions
      FOR ALL TO onekeep_app
      USING (
        (user_id = current_app_user_id())
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      )
      WITH CHECK (
        (user_id = current_app_user_id())
        OR (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
      );

      DROP POLICY IF EXISTS otp_challenges_policy ON otp_challenges;
      CREATE POLICY otp_challenges_policy ON otp_challenges
      FOR ALL TO onekeep_app
      USING (
        (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
        OR (current_app_user_id() IS NULL)
      )
      WITH CHECK (
        (current_app_user_role() IN ('AUTH_SERVICE', 'CORE_ADMIN'))
        OR (current_app_user_id() IS NULL)
      );
    `);

    // 6. Security Audit Logs Privilege Lockdown (Append-only)
    console.log('6. Enforcing append-only table privileges on security_audit_logs...');
    await client.query(`
      REVOKE UPDATE, DELETE ON TABLE security_audit_logs FROM onekeep_app;
      GRANT SELECT, INSERT ON TABLE security_audit_logs TO onekeep_app;
    `);

    await client.query('COMMIT');
    console.log('RLS reconciliation patch completed successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Patch failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
