const { Pool } = require('pg');
require('dotenv').config();

async function applyRlsPolicies() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  try {
    console.log('Applying RLS policies to PostgreSQL...');

    await client.query(`
      -- Helper to drop policy if exists
      CREATE OR REPLACE FUNCTION drop_policy_if_exists(p_table text, p_policy text) RETURNS void AS $$
      BEGIN
        EXECUTE format('DROP POLICY IF EXISTS %I ON %I', p_policy, p_table);
      END;
      $$ LANGUAGE plpgsql;
    `);

    const sqlStatements = [
      // 1. VENDOR ORDERS
      `SELECT drop_policy_if_exists('vendor_orders', 'vendor_orders_tenant_isolation')`,
      `CREATE POLICY vendor_orders_tenant_isolation ON vendor_orders
        FOR ALL TO onekeep_app
        USING (
          (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id() OR branch_id IS NULL))
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id() OR branch_id IS NULL))
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 2. VENDORS
      `SELECT drop_policy_if_exists('vendors', 'vendors_select_policy')`,
      `CREATE POLICY vendors_select_policy ON vendors
        FOR SELECT TO onekeep_app
        USING (
          id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
          OR (current_app_vendor_id() IS NULL)
        )`,
      `SELECT drop_policy_if_exists('vendors', 'vendors_mutate_policy')`,
      `CREATE POLICY vendors_mutate_policy ON vendors
        FOR UPDATE TO onekeep_app
        USING (id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('vendors', 'vendors_insert_policy')`,
      `CREATE POLICY vendors_insert_policy ON vendors
        FOR INSERT TO onekeep_app
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'CUSTOMER') OR id = current_app_vendor_id() OR current_app_vendor_id() IS NULL)`,

      // 3. VENDOR BRANCHES
      `SELECT drop_policy_if_exists('vendor_branches', 'vendor_branches_tenant_isolation')`,
      `CREATE POLICY vendor_branches_tenant_isolation ON vendor_branches
        FOR ALL TO onekeep_app
        USING (
          (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR id = current_app_branch_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
          OR (current_app_user_role() = 'DISTRICT_ADMIN' AND district_id = current_app_district_id())
          OR (current_app_vendor_id() IS NULL)
        )
        WITH CHECK (
          (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR id = current_app_branch_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 4. VENDOR LISTINGS
      `SELECT drop_policy_if_exists('vendor_listings', 'vendor_listings_tenant_isolation')`,
      `CREATE POLICY vendor_listings_tenant_isolation ON vendor_listings
        FOR ALL TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
          OR (current_app_vendor_id() IS NULL AND status IN ('ACTIVE', 'PUBLISHED'))
        )
        WITH CHECK (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 5. INVENTORY BALANCES
      `SELECT drop_policy_if_exists('inventory_balances', 'inventory_balances_tenant_isolation')`,
      `CREATE POLICY inventory_balances_tenant_isolation ON inventory_balances
        FOR ALL TO onekeep_app
        USING (
          (
            branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
            AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id())
          )
          OR current_app_user_role() = 'CORE_ADMIN'
          OR (current_app_vendor_id() IS NULL)
        )
        WITH CHECK (
          (
            branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
            AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id())
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 6. VENDOR MEMBER BRANCH SCOPES
      `SELECT drop_policy_if_exists('vendor_member_branch_scopes', 'vendor_member_branch_scopes_tenant_isolation')`,
      `CREATE POLICY vendor_member_branch_scopes_tenant_isolation ON vendor_member_branch_scopes
        FOR ALL TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR membership_id IN (SELECT id FROM vendor_memberships WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          (
            branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
            AND membership_id IN (SELECT id FROM vendor_memberships WHERE vendor_id = current_app_vendor_id())
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 7. VENDOR LEDGER ENTRIES (Immutable: SELECT and INSERT only)
      `SELECT drop_policy_if_exists('vendor_ledger_entries', 'vendor_ledger_select')`,
      `CREATE POLICY vendor_ledger_select ON vendor_ledger_entries
        FOR SELECT TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,
      `SELECT drop_policy_if_exists('vendor_ledger_entries', 'vendor_ledger_insert')`,
      `CREATE POLICY vendor_ledger_insert ON vendor_ledger_entries
        FOR INSERT TO onekeep_app
        WITH CHECK (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 8. CUSTOMER ORDERS
      `SELECT drop_policy_if_exists('customer_orders', 'customer_orders_isolation')`,
      `CREATE POLICY customer_orders_isolation ON customer_orders
        FOR ALL TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 9. USER ADDRESSES
      `SELECT drop_policy_if_exists('user_addresses', 'user_addresses_isolation')`,
      `CREATE POLICY user_addresses_isolation ON user_addresses
        FOR ALL TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 10. SERVICE BOOKINGS
      `SELECT drop_policy_if_exists('service_bookings', 'service_bookings_isolation')`,
      `CREATE POLICY service_bookings_isolation ON service_bookings
        FOR ALL TO onekeep_app
        USING (
          customer_id = current_app_user_id()
          OR (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          customer_id = current_app_user_id()
          OR (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 11. RENTAL BOOKINGS
      `SELECT drop_policy_if_exists('rental_bookings', 'rental_bookings_isolation')`,
      `CREATE POLICY rental_bookings_isolation ON rental_bookings
        FOR ALL TO onekeep_app
        USING (
          customer_id = current_app_user_id()
          OR (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          customer_id = current_app_user_id()
          OR (vendor_id = current_app_vendor_id() AND (current_app_branch_id() IS NULL OR branch_id = current_app_branch_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        )`,

      // 12. DISTRICTS
      `SELECT drop_policy_if_exists('districts', 'districts_select_policy')`,
      `CREATE POLICY districts_select_policy ON districts
        FOR SELECT TO onekeep_app
        USING (
          current_app_user_role() = 'CORE_ADMIN'
          OR (current_app_user_role() = 'DISTRICT_ADMIN' AND id = current_app_district_id())
          OR current_app_user_role() IS NULL
          OR current_app_user_role() = 'CUSTOMER'
        )`,
      `SELECT drop_policy_if_exists('districts', 'districts_modify_policy')`,
      `CREATE POLICY districts_modify_policy ON districts
        FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,

      // 13. PLATFORM ROLES & PERMISSIONS
      `SELECT drop_policy_if_exists('platform_roles', 'platform_roles_isolation')`,
      `CREATE POLICY platform_roles_isolation ON platform_roles
        FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('platform_permissions', 'platform_permissions_isolation')`,
      `CREATE POLICY platform_permissions_isolation ON platform_permissions
        FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('platform_role_permissions', 'platform_role_permissions_isolation')`,
      `CREATE POLICY platform_role_permissions_isolation ON platform_role_permissions
        FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('user_platform_roles', 'user_platform_roles_isolation')`,
      `CREATE POLICY user_platform_roles_isolation ON user_platform_roles
        FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN' OR user_id = current_app_user_id())
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,

      // 14. PUBLIC CATALOG & REFERENCE TABLES
      `SELECT drop_policy_if_exists('categories', 'categories_public_policy')`,
      `CREATE POLICY categories_public_policy ON categories FOR ALL TO onekeep_app USING (true) WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('brands', 'brands_public_policy')`,
      `CREATE POLICY brands_public_policy ON brands FOR ALL TO onekeep_app USING (true) WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('catalog_products', 'catalog_products_public_policy')`,
      `CREATE POLICY catalog_products_public_policy ON catalog_products FOR ALL TO onekeep_app USING (true) WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('catalog_variants', 'catalog_variants_public_policy')`,
      `CREATE POLICY catalog_variants_public_policy ON catalog_variants FOR ALL TO onekeep_app USING (true) WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('subscription_plans', 'subscription_plans_public_policy')`,
      `CREATE POLICY subscription_plans_public_policy ON subscription_plans FOR ALL TO onekeep_app USING (true) WITH CHECK (current_app_user_role() = 'CORE_ADMIN')`,
      `SELECT drop_policy_if_exists('users', 'users_policy')`,
      `CREATE POLICY users_policy ON users FOR ALL TO onekeep_app USING (id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN' OR current_app_user_id() IS NULL) WITH CHECK (id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN' OR current_app_user_id() IS NULL)`,
    ];

    for (const stmt of sqlStatements) {
      await client.query(stmt);
    }

    // Clean up helper function
    await client.query(`DROP FUNCTION IF EXISTS drop_policy_if_exists(text, text);`);

    console.log('RLS policies applied successfully!');
  } finally {
    client.release();
    await pool.end();
  }
}

applyRlsPolicies().catch(console.error);
