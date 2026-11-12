// =========================================================================
// ONE KEEP — Comprehensive RLS Policy Deployment Script
// Configures fine-grained policies for all 97 active tables and verifies
// fail-closed default-deny on the 11 truly deferred tables.
// =========================================================================

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function main() {
  const client = await pool.connect();
  try {
    console.log('Beginning comprehensive RLS policy deployment...');
    await client.query('BEGIN');

    // -----------------------------------------------------------------------
    // 1. UPDATE VENDOR BRANCHES POLICY: Strict District Jurisdiction Code
    // -----------------------------------------------------------------------
    console.log('1. Updating vendor_branches RLS policy for strict district jurisdiction...');
    await client.query(`DROP POLICY IF EXISTS vendor_branches_select ON vendor_branches;`);
    await client.query(`
      CREATE POLICY vendor_branches_select ON vendor_branches
        FOR SELECT TO onekeep_app
        USING (
          current_app_user_role() = 'CORE_ADMIN'
          OR (
            current_app_user_role() = 'DISTRICT_ADMIN' 
            AND district_jurisdiction_code IS NOT NULL 
            AND district_jurisdiction_code = current_app_district_code()
          )
          OR (
            COALESCE(current_app_user_role(), '') <> 'DISTRICT_ADMIN'
            AND vendor_id = current_app_vendor_id()
            AND (current_app_branch_id() IS NULL OR id = current_app_branch_id())
          )
          OR (
            COALESCE(current_app_user_role(), '') <> 'DISTRICT_ADMIN'
            AND is_active = true
            AND vendor_id IN (SELECT id FROM vendors WHERE status = 'ACTIVE')
          )
        );
    `);

    // -----------------------------------------------------------------------
    // 2. UPDATE USER ADDRESSES POLICY: Purpose-Bound Core Admin Access
    // -----------------------------------------------------------------------
    console.log('2. Updating user_addresses RLS policy for purpose-bound Core Admin...');
    await client.query(`DROP POLICY IF EXISTS user_addresses_isolation ON user_addresses;`);
    await client.query(`DROP POLICY IF EXISTS user_addresses_customer_crud ON user_addresses;`);
    await client.query(`DROP POLICY IF EXISTS user_addresses_admin_select ON user_addresses;`);
    await client.query(`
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

    // -----------------------------------------------------------------------
    // 3. CART & CHECKOUT POLICIES
    // -----------------------------------------------------------------------
    console.log('3. Applying Cart & Checkout RLS policies...');

    // carts
    await client.query(`DROP POLICY IF EXISTS carts_select ON carts;`);
    await client.query(`DROP POLICY IF EXISTS carts_insert ON carts;`);
    await client.query(`DROP POLICY IF EXISTS carts_update ON carts;`);
    await client.query(`DROP POLICY IF EXISTS carts_delete ON carts;`);
    await client.query(`
      CREATE POLICY carts_select ON carts FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR (user_id IS NULL AND current_app_user_id() IS NULL)
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY carts_insert ON carts FOR INSERT TO onekeep_app
        WITH CHECK (
          user_id = current_app_user_id()
          OR (user_id IS NULL AND current_app_user_id() IS NULL)
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY carts_update ON carts FOR UPDATE TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR (user_id IS NULL AND current_app_user_id() IS NULL)
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR (user_id IS NULL AND current_app_user_id() IS NULL)
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY carts_delete ON carts FOR DELETE TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // cart_items
    await client.query(`DROP POLICY IF EXISTS cart_items_select ON cart_items;`);
    await client.query(`DROP POLICY IF EXISTS cart_items_insert ON cart_items;`);
    await client.query(`DROP POLICY IF EXISTS cart_items_update ON cart_items;`);
    await client.query(`DROP POLICY IF EXISTS cart_items_delete ON cart_items;`);
    await client.query(`
      CREATE POLICY cart_items_select ON cart_items FOR SELECT TO onekeep_app
        USING (
          cart_id IN (
            SELECT id FROM carts
            WHERE user_id = current_app_user_id()
               OR (user_id IS NULL AND current_app_user_id() IS NULL)
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
      CREATE POLICY cart_items_insert ON cart_items FOR INSERT TO onekeep_app
        WITH CHECK (
          cart_id IN (
            SELECT id FROM carts
            WHERE user_id = current_app_user_id()
               OR (user_id IS NULL AND current_app_user_id() IS NULL)
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
      CREATE POLICY cart_items_update ON cart_items FOR UPDATE TO onekeep_app
        USING (
          cart_id IN (
            SELECT id FROM carts
            WHERE user_id = current_app_user_id()
               OR (user_id IS NULL AND current_app_user_id() IS NULL)
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        )
        WITH CHECK (
          cart_id IN (
            SELECT id FROM carts
            WHERE user_id = current_app_user_id()
               OR (user_id IS NULL AND current_app_user_id() IS NULL)
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
      CREATE POLICY cart_items_delete ON cart_items FOR DELETE TO onekeep_app
        USING (
          cart_id IN (
            SELECT id FROM carts
            WHERE user_id = current_app_user_id()
               OR (user_id IS NULL AND current_app_user_id() IS NULL)
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
    `);

    // checkout_sessions
    await client.query(`DROP POLICY IF EXISTS checkout_sessions_select ON checkout_sessions;`);
    await client.query(`DROP POLICY IF EXISTS checkout_sessions_insert ON checkout_sessions;`);
    await client.query(`DROP POLICY IF EXISTS checkout_sessions_update ON checkout_sessions;`);
    await client.query(`
      CREATE POLICY checkout_sessions_select ON checkout_sessions FOR SELECT TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY checkout_sessions_insert ON checkout_sessions FOR INSERT TO onekeep_app
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY checkout_sessions_update ON checkout_sessions FOR UPDATE TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // checkout_items
    await client.query(`DROP POLICY IF EXISTS checkout_items_select ON checkout_items;`);
    await client.query(`DROP POLICY IF EXISTS checkout_items_insert ON checkout_items;`);
    await client.query(`
      CREATE POLICY checkout_items_select ON checkout_items FOR SELECT TO onekeep_app
        USING (
          checkout_session_id IN (SELECT id FROM checkout_sessions WHERE user_id = current_app_user_id())
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY checkout_items_insert ON checkout_items FOR INSERT TO onekeep_app
        WITH CHECK (
          checkout_session_id IN (SELECT id FROM checkout_sessions WHERE user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // -----------------------------------------------------------------------
    // 4. STOCK & INVENTORY POLICIES
    // -----------------------------------------------------------------------
    console.log('4. Applying Stock & Inventory RLS policies...');

    // stock_reservations
    await client.query(`DROP POLICY IF EXISTS stock_reservations_select ON stock_reservations;`);
    await client.query(`DROP POLICY IF EXISTS stock_reservations_insert ON stock_reservations;`);
    await client.query(`DROP POLICY IF EXISTS stock_reservations_update ON stock_reservations;`);
    await client.query(`
      CREATE POLICY stock_reservations_select ON stock_reservations FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY stock_reservations_insert ON stock_reservations FOR INSERT TO onekeep_app
        WITH CHECK (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY stock_reservations_update ON stock_reservations FOR UPDATE TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
          OR branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
          OR branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
        );
    `);

    // inventory_movements (Immutable movement ledger - zero update/delete)
    await client.query(`DROP POLICY IF EXISTS inventory_movements_select ON inventory_movements;`);
    await client.query(`DROP POLICY IF EXISTS inventory_movements_insert ON inventory_movements;`);
    await client.query(`
      CREATE POLICY inventory_movements_select ON inventory_movements FOR SELECT TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR (performed_by_user_id IS NOT NULL AND performed_by_user_id = current_app_user_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY inventory_movements_insert ON inventory_movements FOR INSERT TO onekeep_app
        WITH CHECK (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_id() IS NOT NULL
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
    `);

    // -----------------------------------------------------------------------
    // 5. ORDERS & FULFILMENT POLICIES
    // -----------------------------------------------------------------------
    console.log('5. Applying Orders & Fulfilment RLS policies...');

    // order_items
    await client.query(`DROP POLICY IF EXISTS order_items_select ON order_items;`);
    await client.query(`DROP POLICY IF EXISTS order_items_insert ON order_items;`);
    await client.query(`DROP POLICY IF EXISTS order_items_update ON order_items;`);
    await client.query(`
      CREATE POLICY order_items_select ON order_items FOR SELECT TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY order_items_insert ON order_items FOR INSERT TO onekeep_app
        WITH CHECK (
          vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY order_items_update ON order_items FOR UPDATE TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // order_status_history (Immutable audit history)
    await client.query(`DROP POLICY IF EXISTS order_status_history_select ON order_status_history;`);
    await client.query(`DROP POLICY IF EXISTS order_status_history_insert ON order_status_history;`);
    await client.query(`
      CREATE POLICY order_status_history_select ON order_status_history FOR SELECT TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY order_status_history_insert ON order_status_history FOR INSERT TO onekeep_app
        WITH CHECK (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
          OR vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
        );
    `);

    // order_policy_snapshots
    await client.query(`DROP POLICY IF EXISTS order_policy_snapshots_select ON order_policy_snapshots;`);
    await client.query(`DROP POLICY IF EXISTS order_policy_snapshots_insert ON order_policy_snapshots;`);
    await client.query(`
      CREATE POLICY order_policy_snapshots_select ON order_policy_snapshots FOR SELECT TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY order_policy_snapshots_insert ON order_policy_snapshots FOR INSERT TO onekeep_app
        WITH CHECK (
          vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // delivery_tasks (linked via branch_id)
    await client.query(`DROP POLICY IF EXISTS delivery_tasks_select ON delivery_tasks;`);
    await client.query(`DROP POLICY IF EXISTS delivery_tasks_modify ON delivery_tasks;`);
    await client.query(`
      CREATE POLICY delivery_tasks_select ON delivery_tasks FOR SELECT TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY delivery_tasks_modify ON delivery_tasks FOR ALL TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        )
        WITH CHECK (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
    `);

    // delivery_tracking_events (linked via delivery_task)
    await client.query(`DROP POLICY IF EXISTS delivery_tracking_events_select ON delivery_tracking_events;`);
    await client.query(`DROP POLICY IF EXISTS delivery_tracking_events_insert ON delivery_tracking_events;`);
    await client.query(`
      CREATE POLICY delivery_tracking_events_select ON delivery_tracking_events FOR SELECT TO onekeep_app
        USING (
          delivery_task_id IN (
            SELECT id FROM delivery_tasks
            WHERE branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          )
          OR delivery_task_id IN (
            SELECT dt.id FROM delivery_tasks dt
            JOIN shipments s ON s.id = dt.shipment_id
            JOIN vendor_orders vo ON vo.id = s.vendor_order_id
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY delivery_tracking_events_insert ON delivery_tracking_events FOR INSERT TO onekeep_app
        WITH CHECK (
          delivery_task_id IN (
            SELECT id FROM delivery_tasks
            WHERE branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          )
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
    `);

    // grocery_substitutions
    await client.query(`DROP POLICY IF EXISTS grocery_substitutions_select ON grocery_substitutions;`);
    await client.query(`DROP POLICY IF EXISTS grocery_substitutions_modify ON grocery_substitutions;`);
    await client.query(`
      CREATE POLICY grocery_substitutions_select ON grocery_substitutions FOR SELECT TO onekeep_app
        USING (
          order_item_id IN (
            SELECT oi.id FROM order_items oi
            JOIN vendor_orders vo ON vo.id = oi.vendor_order_id
            WHERE vo.vendor_id = current_app_vendor_id()
          )
          OR order_item_id IN (
            SELECT oi.id FROM order_items oi
            JOIN vendor_orders vo ON vo.id = oi.vendor_order_id
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY grocery_substitutions_modify ON grocery_substitutions FOR ALL TO onekeep_app
        USING (
          order_item_id IN (
            SELECT oi.id FROM order_items oi
            JOIN vendor_orders vo ON vo.id = oi.vendor_order_id
            WHERE vo.vendor_id = current_app_vendor_id()
          )
          OR order_item_id IN (
            SELECT oi.id FROM order_items oi
            JOIN vendor_orders vo ON vo.id = oi.vendor_order_id
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          order_item_id IN (
            SELECT oi.id FROM order_items oi
            JOIN vendor_orders vo ON vo.id = oi.vendor_order_id
            WHERE vo.vendor_id = current_app_vendor_id()
          )
          OR order_item_id IN (
            SELECT oi.id FROM order_items oi
            JOIN vendor_orders vo ON vo.id = oi.vendor_order_id
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // shipments
    await client.query(`DROP POLICY IF EXISTS shipments_select ON shipments;`);
    await client.query(`DROP POLICY IF EXISTS shipments_modify ON shipments;`);
    await client.query(`
      CREATE POLICY shipments_select ON shipments FOR SELECT TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY shipments_modify ON shipments FOR ALL TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // return_requests
    await client.query(`DROP POLICY IF EXISTS return_requests_select ON return_requests;`);
    await client.query(`DROP POLICY IF EXISTS return_requests_modify ON return_requests;`);
    await client.query(`
      CREATE POLICY return_requests_select ON return_requests FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY return_requests_modify ON return_requests FOR ALL TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // return_items
    await client.query(`DROP POLICY IF EXISTS return_items_select ON return_items;`);
    await client.query(`DROP POLICY IF EXISTS return_items_modify ON return_items;`);
    await client.query(`
      CREATE POLICY return_items_select ON return_items FOR SELECT TO onekeep_app
        USING (
          return_request_id IN (
            SELECT id FROM return_requests
            WHERE user_id = current_app_user_id()
               OR vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
      CREATE POLICY return_items_modify ON return_items FOR ALL TO onekeep_app
        USING (
          return_request_id IN (
            SELECT id FROM return_requests
            WHERE user_id = current_app_user_id()
               OR vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        )
        WITH CHECK (
          return_request_id IN (
            SELECT id FROM return_requests
            WHERE user_id = current_app_user_id()
               OR vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
    `);

    // refunds
    await client.query(`DROP POLICY IF EXISTS refunds_select ON refunds;`);
    await client.query(`DROP POLICY IF EXISTS refunds_modify ON refunds;`);
    await client.query(`
      CREATE POLICY refunds_select ON refunds FOR SELECT TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR vendor_order_id IN (
            SELECT vo.id FROM vendor_orders vo
            JOIN customer_orders co ON co.id = vo.customer_order_id
            WHERE co.user_id = current_app_user_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY refunds_modify ON refunds FOR ALL TO onekeep_app
        USING (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // refund_items
    await client.query(`DROP POLICY IF EXISTS refund_items_select ON refund_items;`);
    await client.query(`DROP POLICY IF EXISTS refund_items_modify ON refund_items;`);
    await client.query(`
      CREATE POLICY refund_items_select ON refund_items FOR SELECT TO onekeep_app
        USING (
          refund_id IN (
            SELECT id FROM refunds
            WHERE vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
               OR vendor_order_id IN (
                 SELECT vo.id FROM vendor_orders vo
                 JOIN customer_orders co ON co.id = vo.customer_order_id
                 WHERE co.user_id = current_app_user_id()
               )
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
      CREATE POLICY refund_items_modify ON refund_items FOR ALL TO onekeep_app
        USING (
          refund_id IN (
            SELECT id FROM refunds
            WHERE vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        )
        WITH CHECK (
          refund_id IN (
            SELECT id FROM refunds
            WHERE vendor_order_id IN (SELECT id FROM vendor_orders WHERE vendor_id = current_app_vendor_id())
               OR current_app_user_role() = 'CORE_ADMIN'
          )
        );
    `);

    // -----------------------------------------------------------------------
    // 6. VENDOR BRANCH OPERATIONS & STAFFING POLICIES
    // -----------------------------------------------------------------------
    console.log('6. Applying Branch Operations & Staffing RLS policies...');

    // branch_operating_hours
    await client.query(`DROP POLICY IF EXISTS branch_operating_hours_select ON branch_operating_hours;`);
    await client.query(`DROP POLICY IF EXISTS branch_operating_hours_modify ON branch_operating_hours;`);
    await client.query(`
      CREATE POLICY branch_operating_hours_select ON branch_operating_hours FOR SELECT TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE is_active = true)
          OR branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY branch_operating_hours_modify ON branch_operating_hours FOR ALL TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // branch_temporary_closures
    await client.query(`DROP POLICY IF EXISTS branch_temporary_closures_select ON branch_temporary_closures;`);
    await client.query(`DROP POLICY IF EXISTS branch_temporary_closures_modify ON branch_temporary_closures;`);
    await client.query(`
      CREATE POLICY branch_temporary_closures_select ON branch_temporary_closures FOR SELECT TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE is_active = true)
          OR branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY branch_temporary_closures_modify ON branch_temporary_closures FOR ALL TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // vendor_memberships
    await client.query(`DROP POLICY IF EXISTS vendor_memberships_select ON vendor_memberships;`);
    await client.query(`DROP POLICY IF EXISTS vendor_memberships_modify ON vendor_memberships;`);
    await client.query(`
      CREATE POLICY vendor_memberships_select ON vendor_memberships FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY vendor_memberships_modify ON vendor_memberships FOR ALL TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // vendor_roles
    await client.query(`DROP POLICY IF EXISTS vendor_roles_select ON vendor_roles;`);
    await client.query(`DROP POLICY IF EXISTS vendor_roles_modify ON vendor_roles;`);
    await client.query(`
      CREATE POLICY vendor_roles_select ON vendor_roles FOR SELECT TO onekeep_app
        USING (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY vendor_roles_modify ON vendor_roles FOR ALL TO onekeep_app
        USING (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // vendor_role_permissions
    await client.query(`DROP POLICY IF EXISTS vendor_role_permissions_select ON vendor_role_permissions;`);
    await client.query(`DROP POLICY IF EXISTS vendor_role_permissions_modify ON vendor_role_permissions;`);
    await client.query(`
      CREATE POLICY vendor_role_permissions_select ON vendor_role_permissions FOR SELECT TO onekeep_app
        USING (
          vendor_role_id IN (SELECT id FROM vendor_roles WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY vendor_role_permissions_modify ON vendor_role_permissions FOR ALL TO onekeep_app
        USING (
          vendor_role_id IN (SELECT id FROM vendor_roles WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          vendor_role_id IN (SELECT id FROM vendor_roles WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // -----------------------------------------------------------------------
    // 7. CATALOG METADATA & MEDIA ASSETS POLICIES
    // -----------------------------------------------------------------------
    console.log('7. Applying Catalog Metadata & Media Assets RLS policies...');

    // category_attribute_definitions (Public read, Core Admin write)
    await client.query(`DROP POLICY IF EXISTS category_attribute_definitions_select ON category_attribute_definitions;`);
    await client.query(`DROP POLICY IF EXISTS category_attribute_definitions_modify ON category_attribute_definitions;`);
    await client.query(`
      CREATE POLICY category_attribute_definitions_select ON category_attribute_definitions FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY category_attribute_definitions_modify ON category_attribute_definitions FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN');
    `);

    // catalog_product_media (Public read, Core Admin write)
    await client.query(`DROP POLICY IF EXISTS catalog_product_media_select ON catalog_product_media;`);
    await client.query(`DROP POLICY IF EXISTS catalog_product_media_modify ON catalog_product_media;`);
    await client.query(`
      CREATE POLICY catalog_product_media_select ON catalog_product_media FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY catalog_product_media_modify ON catalog_product_media FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN');
    `);

    // product_identifiers (Public read, Core Admin write)
    await client.query(`DROP POLICY IF EXISTS product_identifiers_select ON product_identifiers;`);
    await client.query(`DROP POLICY IF EXISTS product_identifiers_modify ON product_identifiers;`);
    await client.query(`
      CREATE POLICY product_identifiers_select ON product_identifiers FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY product_identifiers_modify ON product_identifiers FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN');
    `);

    // media_assets (uploaded_by_user_id, moderation_status)
    await client.query(`DROP POLICY IF EXISTS media_assets_select ON media_assets;`);
    await client.query(`DROP POLICY IF EXISTS media_assets_modify ON media_assets;`);
    await client.query(`
      CREATE POLICY media_assets_select ON media_assets FOR SELECT TO onekeep_app
        USING (
          moderation_status = 'APPROVED'
          OR uploaded_by_user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY media_assets_modify ON media_assets FOR ALL TO onekeep_app
        USING (
          uploaded_by_user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          uploaded_by_user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // media_derivatives
    await client.query(`DROP POLICY IF EXISTS media_derivatives_select ON media_derivatives;`);
    await client.query(`DROP POLICY IF EXISTS media_derivatives_modify ON media_derivatives;`);
    await client.query(`
      CREATE POLICY media_derivatives_select ON media_derivatives FOR SELECT TO onekeep_app
        USING (
          media_asset_id IN (SELECT id FROM media_assets WHERE moderation_status = 'APPROVED' OR uploaded_by_user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY media_derivatives_modify ON media_derivatives FOR ALL TO onekeep_app
        USING (
          media_asset_id IN (SELECT id FROM media_assets WHERE uploaded_by_user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          media_asset_id IN (SELECT id FROM media_assets WHERE uploaded_by_user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // -----------------------------------------------------------------------
    // 8. VERTICALS: RESTAURANTS POLICIES
    // -----------------------------------------------------------------------
    console.log('8. Applying Restaurant Verticals RLS policies...');

    // restaurant_menus
    await client.query(`DROP POLICY IF EXISTS restaurant_menus_select ON restaurant_menus;`);
    await client.query(`DROP POLICY IF EXISTS restaurant_menus_modify ON restaurant_menus;`);
    await client.query(`
      CREATE POLICY restaurant_menus_select ON restaurant_menus FOR SELECT TO onekeep_app
        USING (
          (is_active = true AND branch_id IN (SELECT id FROM vendor_branches WHERE is_active = true))
          OR branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY restaurant_menus_modify ON restaurant_menus FOR ALL TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // restaurant_menu_items
    await client.query(`DROP POLICY IF EXISTS restaurant_menu_items_select ON restaurant_menu_items;`);
    await client.query(`DROP POLICY IF EXISTS restaurant_menu_items_modify ON restaurant_menu_items;`);
    await client.query(`
      CREATE POLICY restaurant_menu_items_select ON restaurant_menu_items FOR SELECT TO onekeep_app
        USING (
          (is_available = true AND menu_id IN (SELECT id FROM restaurant_menus WHERE is_active = true))
          OR menu_id IN (SELECT id FROM restaurant_menus WHERE branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY restaurant_menu_items_modify ON restaurant_menu_items FOR ALL TO onekeep_app
        USING (
          menu_id IN (SELECT id FROM restaurant_menus WHERE branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          menu_id IN (SELECT id FROM restaurant_menus WHERE branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id()))
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // menu_item_modifiers
    await client.query(`DROP POLICY IF EXISTS menu_item_modifiers_select ON menu_item_modifiers;`);
    await client.query(`DROP POLICY IF EXISTS menu_item_modifiers_modify ON menu_item_modifiers;`);
    await client.query(`
      CREATE POLICY menu_item_modifiers_select ON menu_item_modifiers FOR SELECT TO onekeep_app
        USING (
          menu_item_id IN (SELECT id FROM restaurant_menu_items WHERE is_available = true)
          OR menu_item_id IN (SELECT rmi.id FROM restaurant_menu_items rmi JOIN restaurant_menus rm ON rm.id = rmi.menu_id JOIN vendor_branches vb ON vb.id = rm.branch_id WHERE vb.vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY menu_item_modifiers_modify ON menu_item_modifiers FOR ALL TO onekeep_app
        USING (
          menu_item_id IN (SELECT rmi.id FROM restaurant_menu_items rmi JOIN restaurant_menus rm ON rm.id = rmi.menu_id JOIN vendor_branches vb ON vb.id = rm.branch_id WHERE vb.vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          menu_item_id IN (SELECT rmi.id FROM restaurant_menu_items rmi JOIN restaurant_menus rm ON rm.id = rmi.menu_id JOIN vendor_branches vb ON vb.id = rm.branch_id WHERE vb.vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // modifier_options
    await client.query(`DROP POLICY IF EXISTS modifier_options_select ON modifier_options;`);
    await client.query(`DROP POLICY IF EXISTS modifier_options_modify ON modifier_options;`);
    await client.query(`
      CREATE POLICY modifier_options_select ON modifier_options FOR SELECT TO onekeep_app
        USING (
          modifier_group_id IN (SELECT id FROM menu_item_modifiers)
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY modifier_options_modify ON modifier_options FOR ALL TO onekeep_app
        USING (
          modifier_group_id IN (SELECT mim.id FROM menu_item_modifiers mim JOIN restaurant_menu_items rmi ON rmi.id = mim.menu_item_id JOIN restaurant_menus rm ON rm.id = rmi.menu_id JOIN vendor_branches vb ON vb.id = rm.branch_id WHERE vb.vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          modifier_group_id IN (SELECT mim.id FROM menu_item_modifiers mim JOIN restaurant_menu_items rmi ON rmi.id = mim.menu_item_id JOIN restaurant_menus rm ON rm.id = rmi.menu_id JOIN vendor_branches vb ON vb.id = rm.branch_id WHERE vb.vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // -----------------------------------------------------------------------
    // 9. VERTICALS: SERVICES POLICIES
    // -----------------------------------------------------------------------
    console.log('9. Applying Service Verticals RLS policies...');

    // service_offerings
    await client.query(`DROP POLICY IF EXISTS service_offerings_select ON service_offerings;`);
    await client.query(`DROP POLICY IF EXISTS service_offerings_modify ON service_offerings;`);
    await client.query(`
      CREATE POLICY service_offerings_select ON service_offerings FOR SELECT TO onekeep_app
        USING (
          listing_id IN (SELECT id FROM vendor_listings WHERE listing_status = 'PUBLISHED')
          OR listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY service_offerings_modify ON service_offerings FOR ALL TO onekeep_app
        USING (
          listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // service_availability_slots
    await client.query(`DROP POLICY IF EXISTS service_availability_slots_select ON service_availability_slots;`);
    await client.query(`DROP POLICY IF EXISTS service_availability_slots_modify ON service_availability_slots;`);
    await client.query(`
      CREATE POLICY service_availability_slots_select ON service_availability_slots FOR SELECT TO onekeep_app
        USING (
          (is_active = true AND branch_id IN (SELECT id FROM vendor_branches WHERE is_active = true))
          OR branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY service_availability_slots_modify ON service_availability_slots FOR ALL TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        )
        WITH CHECK (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
    `);

    // service_quotations
    await client.query(`DROP POLICY IF EXISTS service_quotations_select ON service_quotations;`);
    await client.query(`DROP POLICY IF EXISTS service_quotations_modify ON service_quotations;`);
    await client.query(`
      CREATE POLICY service_quotations_select ON service_quotations FOR SELECT TO onekeep_app
        USING (
          customer_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY service_quotations_modify ON service_quotations FOR ALL TO onekeep_app
        USING (
          customer_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          customer_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // quotation_line_items
    await client.query(`DROP POLICY IF EXISTS quotation_line_items_select ON quotation_line_items;`);
    await client.query(`DROP POLICY IF EXISTS quotation_line_items_modify ON quotation_line_items;`);
    await client.query(`
      CREATE POLICY quotation_line_items_select ON quotation_line_items FOR SELECT TO onekeep_app
        USING (
          quotation_id IN (SELECT id FROM service_quotations WHERE customer_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY quotation_line_items_modify ON quotation_line_items FOR ALL TO onekeep_app
        USING (
          quotation_id IN (SELECT id FROM service_quotations WHERE customer_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          quotation_id IN (SELECT id FROM service_quotations WHERE customer_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // -----------------------------------------------------------------------
    // 10. VERTICALS: RENTALS POLICIES
    // -----------------------------------------------------------------------
    console.log('10. Applying Rental Verticals RLS policies...');

    // rental_offerings
    await client.query(`DROP POLICY IF EXISTS rental_offerings_select ON rental_offerings;`);
    await client.query(`DROP POLICY IF EXISTS rental_offerings_modify ON rental_offerings;`);
    await client.query(`
      CREATE POLICY rental_offerings_select ON rental_offerings FOR SELECT TO onekeep_app
        USING (
          listing_id IN (SELECT id FROM vendor_listings WHERE listing_status = 'PUBLISHED')
          OR listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY rental_offerings_modify ON rental_offerings FOR ALL TO onekeep_app
        USING (
          listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // rental_assets
    await client.query(`DROP POLICY IF EXISTS rental_assets_select ON rental_assets;`);
    await client.query(`DROP POLICY IF EXISTS rental_assets_modify ON rental_assets;`);
    await client.query(`
      CREATE POLICY rental_assets_select ON rental_assets FOR SELECT TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY rental_assets_modify ON rental_assets FOR ALL TO onekeep_app
        USING (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // rental_deposits (has vendor_id & rental_booking_id)
    await client.query(`DROP POLICY IF EXISTS rental_deposits_select ON rental_deposits;`);
    await client.query(`DROP POLICY IF EXISTS rental_deposits_modify ON rental_deposits;`);
    await client.query(`
      CREATE POLICY rental_deposits_select ON rental_deposits FOR SELECT TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR rental_booking_id IN (SELECT id FROM rental_bookings WHERE customer_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY rental_deposits_modify ON rental_deposits FOR ALL TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // rental_inspections (has rental_booking_id)
    await client.query(`DROP POLICY IF EXISTS rental_inspections_select ON rental_inspections;`);
    await client.query(`DROP POLICY IF EXISTS rental_inspections_modify ON rental_inspections;`);
    await client.query(`
      CREATE POLICY rental_inspections_select ON rental_inspections FOR SELECT TO onekeep_app
        USING (
          rental_booking_id IN (SELECT id FROM rental_bookings WHERE customer_id = current_app_user_id())
          OR rental_booking_id IN (
            SELECT rb.id FROM rental_bookings rb
            JOIN vendor_branches vb ON vb.id = rb.branch_id
            WHERE vb.vendor_id = current_app_vendor_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY rental_inspections_modify ON rental_inspections FOR ALL TO onekeep_app
        USING (
          rental_booking_id IN (
            SELECT rb.id FROM rental_bookings rb
            JOIN vendor_branches vb ON vb.id = rb.branch_id
            WHERE vb.vendor_id = current_app_vendor_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          rental_booking_id IN (
            SELECT rb.id FROM rental_bookings rb
            JOIN vendor_branches vb ON vb.id = rb.branch_id
            WHERE vb.vendor_id = current_app_vendor_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // -----------------------------------------------------------------------
    // 11. MONETIZATION POLICIES
    // -----------------------------------------------------------------------
    console.log('11. Applying Monetization RLS policies...');

    // vendor_subscriptions
    await client.query(`DROP POLICY IF EXISTS vendor_subscriptions_select ON vendor_subscriptions;`);
    await client.query(`DROP POLICY IF EXISTS vendor_subscriptions_modify ON vendor_subscriptions;`);
    await client.query(`
      CREATE POLICY vendor_subscriptions_select ON vendor_subscriptions FOR SELECT TO onekeep_app
        USING (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY vendor_subscriptions_modify ON vendor_subscriptions FOR ALL TO onekeep_app
        USING (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // verified_leads (has vendor_id, customer_id)
    await client.query(`DROP POLICY IF EXISTS verified_leads_select ON verified_leads;`);
    await client.query(`DROP POLICY IF EXISTS verified_leads_modify ON verified_leads;`);
    await client.query(`
      CREATE POLICY verified_leads_select ON verified_leads FOR SELECT TO onekeep_app
        USING (
          customer_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY verified_leads_modify ON verified_leads FOR ALL TO onekeep_app
        USING (
          customer_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          customer_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // lead_charge_events (Immutable audit ledger)
    await client.query(`DROP POLICY IF EXISTS lead_charge_events_select ON lead_charge_events;`);
    await client.query(`DROP POLICY IF EXISTS lead_charge_events_insert ON lead_charge_events;`);
    await client.query(`
      CREATE POLICY lead_charge_events_select ON lead_charge_events FOR SELECT TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY lead_charge_events_insert ON lead_charge_events FOR INSERT TO onekeep_app
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // ad_campaigns
    await client.query(`DROP POLICY IF EXISTS ad_campaigns_select ON ad_campaigns;`);
    await client.query(`DROP POLICY IF EXISTS ad_campaigns_modify ON ad_campaigns;`);
    await client.query(`
      CREATE POLICY ad_campaigns_select ON ad_campaigns FOR SELECT TO onekeep_app
        USING (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY ad_campaigns_modify ON ad_campaigns FOR ALL TO onekeep_app
        USING (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // ad_spend_ledger (Immutable audit ledger)
    await client.query(`DROP POLICY IF EXISTS ad_spend_ledger_select ON ad_spend_ledger;`);
    await client.query(`DROP POLICY IF EXISTS ad_spend_ledger_insert ON ad_spend_ledger;`);
    await client.query(`
      CREATE POLICY ad_spend_ledger_select ON ad_spend_ledger FOR SELECT TO onekeep_app
        USING (
          campaign_id IN (SELECT id FROM ad_campaigns WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY ad_spend_ledger_insert ON ad_spend_ledger FOR INSERT TO onekeep_app
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // -----------------------------------------------------------------------
    // 12. PAYMENTS & WEBHOOKS & USER PROFILES POLICIES
    // -----------------------------------------------------------------------
    console.log('12. Applying Payments & User Profiles RLS policies...');

    // payment_intents (linked via customer_order_id)
    await client.query(`DROP POLICY IF EXISTS payment_intents_select ON payment_intents;`);
    await client.query(`DROP POLICY IF EXISTS payment_intents_modify ON payment_intents;`);
    await client.query(`
      CREATE POLICY payment_intents_select ON payment_intents FOR SELECT TO onekeep_app
        USING (
          customer_order_id IN (SELECT id FROM customer_orders WHERE user_id = current_app_user_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY payment_intents_modify ON payment_intents FOR ALL TO onekeep_app
        USING (
          customer_order_id IN (SELECT id FROM customer_orders WHERE user_id = current_app_user_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        )
        WITH CHECK (
          customer_order_id IN (SELECT id FROM customer_orders WHERE user_id = current_app_user_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
    `);

    // webhook_events (Core Admin / Worker only)
    await client.query(`DROP POLICY IF EXISTS webhook_events_all ON webhook_events;`);
    await client.query(`
      CREATE POLICY webhook_events_all ON webhook_events FOR ALL TO onekeep_app
        USING (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'))
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // user_profiles
    await client.query(`DROP POLICY IF EXISTS user_profiles_select ON user_profiles;`);
    await client.query(`DROP POLICY IF EXISTS user_profiles_modify ON user_profiles;`);
    await client.query(`
      CREATE POLICY user_profiles_select ON user_profiles FOR SELECT TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY user_profiles_modify ON user_profiles FOR ALL TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // -----------------------------------------------------------------------
    // 13. COMMUNITY, SOCIAL, REVIEWS, MESSAGING, NOTIFICATIONS, AI
    // -----------------------------------------------------------------------
    console.log('13. Applying Community, Reviews, Messaging & AI RLS policies...');

    // social_posts
    await client.query(`DROP POLICY IF EXISTS social_posts_select ON social_posts;`);
    await client.query(`DROP POLICY IF EXISTS social_posts_modify ON social_posts;`);
    await client.query(`
      CREATE POLICY social_posts_select ON social_posts FOR SELECT TO onekeep_app
        USING (
          (visibility = 'PUBLIC' AND archived_at IS NULL AND moderation_status = 'APPROVED' AND deleted_at IS NULL)
          OR author_user_id = current_app_user_id()
          OR (author_vendor_id IS NOT NULL AND author_vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY social_posts_modify ON social_posts FOR ALL TO onekeep_app
        USING (
          author_user_id = current_app_user_id()
          OR (author_vendor_id IS NOT NULL AND author_vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          author_user_id = current_app_user_id()
          OR (author_vendor_id IS NOT NULL AND author_vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // post_media
    await client.query(`DROP POLICY IF EXISTS post_media_select ON post_media;`);
    await client.query(`DROP POLICY IF EXISTS post_media_modify ON post_media;`);
    await client.query(`
      CREATE POLICY post_media_select ON post_media FOR SELECT TO onekeep_app
        USING (
          post_id IN (SELECT id FROM social_posts WHERE visibility = 'PUBLIC' AND archived_at IS NULL AND moderation_status = 'APPROVED' AND deleted_at IS NULL)
          OR post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY post_media_modify ON post_media FOR ALL TO onekeep_app
        USING (
          post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // post_listing_tags
    await client.query(`DROP POLICY IF EXISTS post_listing_tags_select ON post_listing_tags;`);
    await client.query(`DROP POLICY IF EXISTS post_listing_tags_modify ON post_listing_tags;`);
    await client.query(`
      CREATE POLICY post_listing_tags_select ON post_listing_tags FOR SELECT TO onekeep_app
        USING (
          post_id IN (SELECT id FROM social_posts WHERE visibility = 'PUBLIC' AND archived_at IS NULL AND moderation_status = 'APPROVED' AND deleted_at IS NULL)
          OR post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY post_listing_tags_modify ON post_listing_tags FOR ALL TO onekeep_app
        USING (
          post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // user_follows
    await client.query(`DROP POLICY IF EXISTS user_follows_select ON user_follows;`);
    await client.query(`DROP POLICY IF EXISTS user_follows_modify ON user_follows;`);
    await client.query(`
      CREATE POLICY user_follows_select ON user_follows FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY user_follows_modify ON user_follows FOR ALL TO onekeep_app
        USING (follower_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (follower_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // post_reactions
    await client.query(`DROP POLICY IF EXISTS post_reactions_select ON post_reactions;`);
    await client.query(`DROP POLICY IF EXISTS post_reactions_modify ON post_reactions;`);
    await client.query(`
      CREATE POLICY post_reactions_select ON post_reactions FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY post_reactions_modify ON post_reactions FOR ALL TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // post_comments
    await client.query(`DROP POLICY IF EXISTS post_comments_select ON post_comments;`);
    await client.query(`DROP POLICY IF EXISTS post_comments_modify ON post_comments;`);
    await client.query(`
      CREATE POLICY post_comments_select ON post_comments FOR SELECT TO onekeep_app
        USING (deleted_at IS NULL OR user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY post_comments_modify ON post_comments FOR ALL TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // hashtags (Public read)
    await client.query(`DROP POLICY IF EXISTS hashtags_select ON hashtags;`);
    await client.query(`DROP POLICY IF EXISTS hashtags_insert ON hashtags;`);
    await client.query(`
      CREATE POLICY hashtags_select ON hashtags FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY hashtags_insert ON hashtags FOR INSERT TO onekeep_app
        WITH CHECK (current_app_user_id() IS NOT NULL OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // post_hashtags
    await client.query(`DROP POLICY IF EXISTS post_hashtags_select ON post_hashtags;`);
    await client.query(`DROP POLICY IF EXISTS post_hashtags_modify ON post_hashtags;`);
    await client.query(`
      CREATE POLICY post_hashtags_select ON post_hashtags FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY post_hashtags_modify ON post_hashtags FOR ALL TO onekeep_app
        USING (
          post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          post_id IN (SELECT id FROM social_posts WHERE author_user_id = current_app_user_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // content_reports
    await client.query(`DROP POLICY IF EXISTS content_reports_select ON content_reports;`);
    await client.query(`DROP POLICY IF EXISTS content_reports_insert ON content_reports;`);
    await client.query(`DROP POLICY IF EXISTS content_reports_update ON content_reports;`);
    await client.query(`
      CREATE POLICY content_reports_select ON content_reports FOR SELECT TO onekeep_app
        USING (reporter_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY content_reports_insert ON content_reports FOR INSERT TO onekeep_app
        WITH CHECK (reporter_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY content_reports_update ON content_reports FOR UPDATE TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN');
    `);

    // moderation_actions
    await client.query(`DROP POLICY IF EXISTS moderation_actions_all ON moderation_actions;`);
    await client.query(`
      CREATE POLICY moderation_actions_all ON moderation_actions FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN');
    `);

    // verified_reviews (uses reviewer_user_id)
    await client.query(`DROP POLICY IF EXISTS verified_reviews_select ON verified_reviews;`);
    await client.query(`DROP POLICY IF EXISTS verified_reviews_modify ON verified_reviews;`);
    await client.query(`
      CREATE POLICY verified_reviews_select ON verified_reviews FOR SELECT TO onekeep_app
        USING (
          status = 'PUBLISHED'
          OR reviewer_user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY verified_reviews_modify ON verified_reviews FOR ALL TO onekeep_app
        USING (
          reviewer_user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          reviewer_user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // review_responses
    await client.query(`DROP POLICY IF EXISTS review_responses_select ON review_responses;`);
    await client.query(`DROP POLICY IF EXISTS review_responses_modify ON review_responses;`);
    await client.query(`
      CREATE POLICY review_responses_select ON review_responses FOR SELECT TO onekeep_app
        USING (
          review_id IN (SELECT id FROM verified_reviews WHERE status = 'PUBLISHED')
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY review_responses_modify ON review_responses FOR ALL TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // vendor_conversations (customer_user_id)
    await client.query(`DROP POLICY IF EXISTS vendor_conversations_select ON vendor_conversations;`);
    await client.query(`DROP POLICY IF EXISTS vendor_conversations_modify ON vendor_conversations;`);
    await client.query(`
      CREATE POLICY vendor_conversations_select ON vendor_conversations FOR SELECT TO onekeep_app
        USING (
          customer_user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY vendor_conversations_modify ON vendor_conversations FOR ALL TO onekeep_app
        USING (
          customer_user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          customer_user_id = current_app_user_id()
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // conversation_messages
    await client.query(`DROP POLICY IF EXISTS conversation_messages_select ON conversation_messages;`);
    await client.query(`DROP POLICY IF EXISTS conversation_messages_modify ON conversation_messages;`);
    await client.query(`
      CREATE POLICY conversation_messages_select ON conversation_messages FOR SELECT TO onekeep_app
        USING (
          conversation_id IN (
            SELECT id FROM vendor_conversations
            WHERE customer_user_id = current_app_user_id() OR vendor_id = current_app_vendor_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY conversation_messages_modify ON conversation_messages FOR ALL TO onekeep_app
        USING (
          sender_user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          sender_user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // conversation_participants
    await client.query(`DROP POLICY IF EXISTS conversation_participants_select ON conversation_participants;`);
    await client.query(`DROP POLICY IF EXISTS conversation_participants_modify ON conversation_participants;`);
    await client.query(`
      CREATE POLICY conversation_participants_select ON conversation_participants FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR conversation_id IN (
            SELECT id FROM vendor_conversations
            WHERE customer_user_id = current_app_user_id() OR vendor_id = current_app_vendor_id()
          )
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY conversation_participants_modify ON conversation_participants FOR ALL TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // user_notifications (recipient_user_id)
    await client.query(`DROP POLICY IF EXISTS user_notifications_select ON user_notifications;`);
    await client.query(`DROP POLICY IF EXISTS user_notifications_modify ON user_notifications;`);
    await client.query(`
      CREATE POLICY user_notifications_select ON user_notifications FOR SELECT TO onekeep_app
        USING (recipient_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY user_notifications_modify ON user_notifications FOR ALL TO onekeep_app
        USING (
          recipient_user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        )
        WITH CHECK (
          recipient_user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
    `);

    // notification_preferences
    await client.query(`DROP POLICY IF EXISTS notification_preferences_select ON notification_preferences;`);
    await client.query(`DROP POLICY IF EXISTS notification_preferences_modify ON notification_preferences;`);
    await client.query(`
      CREATE POLICY notification_preferences_select ON notification_preferences FOR SELECT TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY notification_preferences_modify ON notification_preferences FOR ALL TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // transactional_outbox_events
    await client.query(`DROP POLICY IF EXISTS transactional_outbox_events_all ON transactional_outbox_events;`);
    await client.query(`
      CREATE POLICY transactional_outbox_events_all ON transactional_outbox_events FOR ALL TO onekeep_app
        USING (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'))
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // discovery_trending_snapshots (Public read, System Worker write)
    await client.query(`DROP POLICY IF EXISTS discovery_trending_snapshots_select ON discovery_trending_snapshots;`);
    await client.query(`DROP POLICY IF EXISTS discovery_trending_snapshots_modify ON discovery_trending_snapshots;`);
    await client.query(`
      CREATE POLICY discovery_trending_snapshots_select ON discovery_trending_snapshots FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY discovery_trending_snapshots_modify ON discovery_trending_snapshots FOR ALL TO onekeep_app
        USING (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'))
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // ai_interaction_sessions
    await client.query(`DROP POLICY IF EXISTS ai_interaction_sessions_select ON ai_interaction_sessions;`);
    await client.query(`DROP POLICY IF EXISTS ai_interaction_sessions_modify ON ai_interaction_sessions;`);
    await client.query(`
      CREATE POLICY ai_interaction_sessions_select ON ai_interaction_sessions FOR SELECT TO onekeep_app
        USING (user_id = current_app_user_id() OR vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY ai_interaction_sessions_modify ON ai_interaction_sessions FOR ALL TO onekeep_app
        USING (user_id = current_app_user_id() OR vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (user_id = current_app_user_id() OR vendor_id = current_app_vendor_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // ai_interaction_messages
    await client.query(`DROP POLICY IF EXISTS ai_interaction_messages_select ON ai_interaction_messages;`);
    await client.query(`DROP POLICY IF EXISTS ai_interaction_messages_modify ON ai_interaction_messages;`);
    await client.query(`
      CREATE POLICY ai_interaction_messages_select ON ai_interaction_messages FOR SELECT TO onekeep_app
        USING (
          session_id IN (SELECT id FROM ai_interaction_sessions WHERE user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY ai_interaction_messages_modify ON ai_interaction_messages FOR ALL TO onekeep_app
        USING (
          session_id IN (SELECT id FROM ai_interaction_sessions WHERE user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          session_id IN (SELECT id FROM ai_interaction_sessions WHERE user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // ai_tool_executions
    await client.query(`DROP POLICY IF EXISTS ai_tool_executions_select ON ai_tool_executions;`);
    await client.query(`DROP POLICY IF EXISTS ai_tool_executions_modify ON ai_tool_executions;`);
    await client.query(`
      CREATE POLICY ai_tool_executions_select ON ai_tool_executions FOR SELECT TO onekeep_app
        USING (
          session_id IN (SELECT id FROM ai_interaction_sessions WHERE user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY ai_tool_executions_modify ON ai_tool_executions FOR ALL TO onekeep_app
        USING (
          session_id IN (SELECT id FROM ai_interaction_sessions WHERE user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        )
        WITH CHECK (
          session_id IN (SELECT id FROM ai_interaction_sessions WHERE user_id = current_app_user_id() OR vendor_id = current_app_vendor_id())
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // ai_search_query_logs
    await client.query(`DROP POLICY IF EXISTS ai_search_query_logs_select ON ai_search_query_logs;`);
    await client.query(`DROP POLICY IF EXISTS ai_search_query_logs_insert ON ai_search_query_logs;`);
    await client.query(`
      CREATE POLICY ai_search_query_logs_select ON ai_search_query_logs FOR SELECT TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
      CREATE POLICY ai_search_query_logs_insert ON ai_search_query_logs FOR INSERT TO onekeep_app
        WITH CHECK (
          user_id = current_app_user_id()
          OR (user_id IS NULL AND current_app_user_id() IS NULL)
          OR current_app_user_role() = 'CORE_ADMIN'
        );
    `);

    // -----------------------------------------------------------------------
    // 14. PHASE 6: COMMENT LIKES, USER BLOCKS, COUPONS, PARTNER APPLICATIONS
    // -----------------------------------------------------------------------
    console.log('14. Applying Phase 6 RLS policies (comment_likes, user_blocks, coupons, applications)...');

    await client.query(`
      ALTER TABLE IF EXISTS comment_likes ENABLE ROW LEVEL SECURITY;
      ALTER TABLE IF EXISTS user_blocks ENABLE ROW LEVEL SECURITY;
      ALTER TABLE IF EXISTS coupon_campaigns ENABLE ROW LEVEL SECURITY;
      ALTER TABLE IF EXISTS coupon_grants ENABLE ROW LEVEL SECURITY;
      ALTER TABLE IF EXISTS coupon_redemptions ENABLE ROW LEVEL SECURITY;
      ALTER TABLE IF EXISTS campaign_budget_ledger ENABLE ROW LEVEL SECURITY;
      ALTER TABLE IF EXISTS delivery_partner_applications ENABLE ROW LEVEL SECURITY;
      ALTER TABLE IF EXISTS advertising_inquiries ENABLE ROW LEVEL SECURITY;

      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE comment_likes TO onekeep_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE user_blocks TO onekeep_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE coupon_campaigns TO onekeep_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE coupon_grants TO onekeep_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE coupon_redemptions TO onekeep_app;
      GRANT SELECT, INSERT ON TABLE campaign_budget_ledger TO onekeep_app;
      REVOKE UPDATE, DELETE ON TABLE campaign_budget_ledger FROM onekeep_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE delivery_partner_applications TO onekeep_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE advertising_inquiries TO onekeep_app;
    `);

    // comment_likes
    await client.query(`DROP POLICY IF EXISTS comment_likes_select ON comment_likes;`);
    await client.query(`DROP POLICY IF EXISTS comment_likes_modify ON comment_likes;`);
    await client.query(`
      CREATE POLICY comment_likes_select ON comment_likes FOR SELECT TO onekeep_app USING (true);
      CREATE POLICY comment_likes_modify ON comment_likes FOR ALL TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // user_blocks
    await client.query(`DROP POLICY IF EXISTS user_blocks_select ON user_blocks;`);
    await client.query(`DROP POLICY IF EXISTS user_blocks_modify ON user_blocks;`);
    await client.query(`
      CREATE POLICY user_blocks_select ON user_blocks FOR SELECT TO onekeep_app
        USING (
          blocker_user_id = current_app_user_id()
          OR blocked_user_id = current_app_user_id()
          OR blocked_vendor_id = current_app_vendor_id()
          OR current_app_user_role() = 'CORE_ADMIN'
        );
      CREATE POLICY user_blocks_modify ON user_blocks FOR ALL TO onekeep_app
        USING (blocker_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (blocker_user_id = current_app_user_id() OR current_app_user_role() = 'CORE_ADMIN');
    `);

    // coupon_campaigns
    await client.query(`DROP POLICY IF EXISTS coupon_campaigns_select ON coupon_campaigns;`);
    await client.query(`DROP POLICY IF EXISTS coupon_campaigns_modify ON coupon_campaigns;`);
    await client.query(`DROP POLICY IF EXISTS coupon_campaigns_insert ON coupon_campaigns;`);
    await client.query(`DROP POLICY IF EXISTS coupon_campaigns_update ON coupon_campaigns;`);
    await client.query(`DROP POLICY IF EXISTS coupon_campaigns_delete ON coupon_campaigns;`);
    await client.query(`
      CREATE POLICY coupon_campaigns_select ON coupon_campaigns FOR SELECT TO onekeep_app
        USING (
          status = 'ACTIVE'
          OR vendor_id = current_app_vendor_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY coupon_campaigns_insert ON coupon_campaigns FOR INSERT TO onekeep_app
        WITH CHECK (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY coupon_campaigns_update ON coupon_campaigns FOR UPDATE TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        )
        WITH CHECK (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY coupon_campaigns_delete ON coupon_campaigns FOR DELETE TO onekeep_app
        USING (
          vendor_id = current_app_vendor_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
    `);

    // coupon_grants
    await client.query(`DROP POLICY IF EXISTS coupon_grants_select ON coupon_grants;`);
    await client.query(`DROP POLICY IF EXISTS coupon_grants_modify ON coupon_grants;`);
    await client.query(`
      CREATE POLICY coupon_grants_select ON coupon_grants FOR SELECT TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
      CREATE POLICY coupon_grants_modify ON coupon_grants FOR ALL TO onekeep_app
        USING (user_id = current_app_user_id() OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'))
        WITH CHECK (user_id = current_app_user_id() OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // coupon_redemptions
    await client.query(`DROP POLICY IF EXISTS coupon_redemptions_select ON coupon_redemptions;`);
    await client.query(`DROP POLICY IF EXISTS coupon_redemptions_modify ON coupon_redemptions;`);
    await client.query(`
      CREATE POLICY coupon_redemptions_select ON coupon_redemptions FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR campaign_id IN (SELECT id FROM coupon_campaigns WHERE vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
        );
      CREATE POLICY coupon_redemptions_modify ON coupon_redemptions FOR ALL TO onekeep_app
        USING (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'))
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // campaign_budget_ledger (append-only)
    await client.query(`DROP POLICY IF EXISTS campaign_budget_ledger_select ON campaign_budget_ledger;`);
    await client.query(`DROP POLICY IF EXISTS campaign_budget_ledger_insert ON campaign_budget_ledger;`);
    await client.query(`
      CREATE POLICY campaign_budget_ledger_select ON campaign_budget_ledger FOR SELECT TO onekeep_app
        USING (
          current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER')
          OR campaign_id IN (SELECT id FROM coupon_campaigns WHERE vendor_id = current_app_vendor_id())
        );
      CREATE POLICY campaign_budget_ledger_insert ON campaign_budget_ledger FOR INSERT TO onekeep_app
        WITH CHECK (current_app_user_role() IN ('CORE_ADMIN', 'SYSTEM_WORKER'));
    `);

    // delivery_partner_applications
    await client.query(`DROP POLICY IF EXISTS delivery_partner_applications_select ON delivery_partner_applications;`);
    await client.query(`DROP POLICY IF EXISTS delivery_partner_applications_modify ON delivery_partner_applications;`);
    await client.query(`
      CREATE POLICY delivery_partner_applications_select ON delivery_partner_applications FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
        );
      CREATE POLICY delivery_partner_applications_modify ON delivery_partner_applications FOR ALL TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
        );
    `);

    // advertising_inquiries
    await client.query(`DROP POLICY IF EXISTS advertising_inquiries_select ON advertising_inquiries;`);
    await client.query(`DROP POLICY IF EXISTS advertising_inquiries_modify ON advertising_inquiries;`);
    await client.query(`
      CREATE POLICY advertising_inquiries_select ON advertising_inquiries FOR SELECT TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR (vendor_id IS NOT NULL AND vendor_id = current_app_vendor_id())
          OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
        );
      CREATE POLICY advertising_inquiries_modify ON advertising_inquiries FOR ALL TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR current_app_user_role() IN ('CORE_ADMIN', 'DISTRICT_ADMIN')
        );
    `);

    await client.query('COMMIT');
    console.log('Successfully applied all RLS policies!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error applying RLS policies:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
