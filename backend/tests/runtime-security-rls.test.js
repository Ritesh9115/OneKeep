// =========================================================================
// ONE KEEP — Part 1 Final Runtime Privileges & Tenant Isolation Test Suite
// Verifies least-privilege role, RLS policies, trigger protection, and pooling
// =========================================================================

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
require('dotenv').config();

const isLiveDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase.co'));

describe('ONE KEEP — Part 1: Database Runtime Security & Tenant Isolation Suite', { skip: !isLiveDb }, () => {
  let pool;

  before(async () => {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
    });
  });

  after(async () => {
    if (pool) {
      await pool.end();
    }
  });

  /**
   * Helper: Runs a transaction as onekeep_app with local tenant context
   */
  async function runInAppTenantContext(context, callback) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Switch session to unprivileged onekeep_app runtime role
      await client.query('SET ROLE onekeep_app');

      // Set transaction-local configuration parameters (is_local = true)
      await client.query(`
        SELECT 
          set_config('app.current_user_id', COALESCE($1, ''), true),
          set_config('app.current_vendor_id', COALESCE($2, ''), true),
          set_config('app.current_branch_id', COALESCE($3, ''), true),
          set_config('app.current_user_role', COALESCE($4, ''), true),
          set_config('app.current_district_code', COALESCE($5, ''), true),
          set_config('app.address_access_purpose', COALESCE($6, ''), true),
          set_config('app.is_core_admin', COALESCE($7, ''), true),
          set_config('app.address_target_user_id', COALESCE($8, ''), true);
      `, [
        context.userId || '',
        context.vendorId || '',
        context.branchId || '',
        context.userRole || '',
        context.districtCode || '',
        context.addressAccessPurpose || '',
        context.isCoreAdmin !== undefined ? String(context.isCoreAdmin) : (context.userRole === 'CORE_ADMIN' ? 'true' : ''),
        context.addressTargetUserId || '',
      ]);

      const res = await callback(client);

      await client.query('RESET ROLE');
      await client.query('COMMIT');
      return res;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (_) { }
      try {
        await client.query('RESET ROLE');
      } catch (_) { }
      throw err;
    } finally {
      client.release();
    }
  }

  // Setup helper for generating test fixtures using admin postgres session
  async function createTestFixtures() {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const now = Date.now() + Math.floor(Math.random() * 1000000);

      // Create 2 vendors
      const v1Res = await client.query(`
        INSERT INTO vendors (legal_name, trade_name, slug, status, primary_contact_name, primary_contact_email, primary_contact_phone)
        VALUES ('Vendor One Legal', 'Vendor One Trade', 'v1-${now}', 'ACTIVE', 'Contact One', 'v1-${now}@test.com', '+919876543211')
        RETURNING id;
      `);
      const vendor1Id = v1Res.rows[0].id;

      const v2Res = await client.query(`
        INSERT INTO vendors (legal_name, trade_name, slug, status, primary_contact_name, primary_contact_email, primary_contact_phone)
        VALUES ('Vendor Two Legal', 'Vendor Two Trade', 'v2-${now}', 'DRAFT', 'Contact Two', 'v2-${now}@test.com', '+919876543212')
        RETURNING id;
      `);
      const vendor2Id = v2Res.rows[0].id;

      // Branches for Vendor 1
      const br1Res = await client.query(`
        INSERT INTO vendor_branches (vendor_id, branch_code, name, slug, phone_number, address_line1, city, state, postal_code, country_code, latitude, longitude, district_jurisdiction_code, is_pickup_enabled)
        VALUES ($1, 'BR1-${now}', 'Branch 1', 'br1-${now}', '+919876543211', '123 Market St', 'Delhi', 'Delhi', '110001', 'IN', 28.6139, 77.2090, 'DELHI_CENTRAL', true)
        RETURNING id;
      `, [vendor1Id]);
      const branch1Id = br1Res.rows[0].id;

      // Unmapped Branch for Vendor 1 (district_jurisdiction_code = NULL, is_pickup_enabled = false)
      const br2Res = await client.query(`
        INSERT INTO vendor_branches (vendor_id, branch_code, name, slug, phone_number, address_line1, city, state, postal_code, country_code, latitude, longitude, district_jurisdiction_code, is_pickup_enabled)
        VALUES ($1, 'BR2-${now}', 'Branch 2', 'br2-${now}', '+919876543211', '456 Secret Warehouse', 'Delhi', 'Delhi', '110002', 'IN', 28.6140, 77.2091, NULL, false)
        RETURNING id;
      `, [vendor1Id]);
      const branch2Id = br2Res.rows[0].id;

      // Branch for Vendor 2 in MUMBAI_SOUTH
      const br3Res = await client.query(`
        INSERT INTO vendor_branches (vendor_id, branch_code, name, slug, phone_number, address_line1, city, state, postal_code, country_code, latitude, longitude, district_jurisdiction_code, is_pickup_enabled)
        VALUES ($1, 'BR3-${now}', 'Branch 3', 'br3-${now}', '+919876543212', '789 Marine Drive', 'Mumbai', 'Maharashtra', '400001', 'IN', 18.9220, 72.8347, 'MUMBAI_SOUTH', true)
        RETURNING id;
      `, [vendor2Id]);
      const branch3Id = br3Res.rows[0].id;

      // Create 2 customers
      const u1Res = await client.query(`INSERT INTO users (email) VALUES ('cust1-${now}@test.com') RETURNING id;`);
      const customer1Id = u1Res.rows[0].id;

      const u2Res = await client.query(`INSERT INTO users (email) VALUES ('cust2-${now}@test.com') RETURNING id;`);
      const customer2Id = u2Res.rows[0].id;

      // Customer 1 address
      const addr1Res = await client.query(`
        INSERT INTO user_addresses (user_id, recipient_name, recipient_phone, address_line1, city, state, postal_code, country_code, latitude, longitude, address_label)
        VALUES ($1, 'John Doe', '+919876543210', 'Home Address 1', 'Delhi', 'Delhi', '110001', 'IN', 28.61, 77.20, 'Home')
        RETURNING id;
      `, [customer1Id]);
      const address1Id = addr1Res.rows[0].id;

      // Category & Product for listing & inventory
      const catRes = await client.query(`
        INSERT INTO categories (name, slug, depth, display_order, vertical_type, is_enabled)
        VALUES ('Cat-${now}', 'cat-${now}', 1, 0, 'PRODUCT', true)
        RETURNING id;
      `);
      const catId = catRes.rows[0].id;

      const prodRes = await client.query(`
        INSERT INTO catalog_products (category_id, canonical_title, slug, vertical_type, is_active, is_canonical_verified)
        VALUES ($1, 'Prod-${now}', 'prod-${now}', 'PRODUCT', true, true)
        RETURNING id;
      `, [catId]);
      const prodId = prodRes.rows[0].id;

      const varRes = await client.query(`
        INSERT INTO catalog_variants (catalog_product_id, variant_name, attributes_json, is_active)
        VALUES ($1, 'Default Variant', '{}'::jsonb, true)
        RETURNING id;
      `, [prodId]);
      const variantId = varRes.rows[0].id;

      // Vendor 1 listing & variant
      const vl1Res = await client.query(`
        INSERT INTO vendor_listings (vendor_id, catalog_product_id, category_id, title, slug, listing_status)
        VALUES ($1, $2, $3, 'V1 Public Listing', 'v1-pub-${now}', 'PUBLISHED')
        RETURNING id;
      `, [vendor1Id, prodId, catId]);
      const listing1Id = vl1Res.rows[0].id;

      const lv1Res = await client.query(`
        INSERT INTO listing_variants (listing_id, catalog_variant_id, vendor_sku, variant_title, currency, mrp, selling_price, quantity_unit, is_weighted, is_active, attributes_json)
        VALUES ($1, $2, 'SKU1-${now}', 'V1 Variant', 'INR', 100.00, 90.00, 'PIECE', false, true, '{}'::jsonb)
        RETURNING id;
      `, [listing1Id, variantId]);
      const listingVariant1Id = lv1Res.rows[0].id;

      // Vendor 2 private DRAFT listing & variant
      const vl2Res = await client.query(`
        INSERT INTO vendor_listings (vendor_id, catalog_product_id, category_id, title, slug, listing_status)
        VALUES ($1, $2, $3, 'V2 Draft Listing', 'v2-draft-${now}', 'DRAFT')
        RETURNING id;
      `, [vendor2Id, prodId, catId]);
      const listing2Id = vl2Res.rows[0].id;

      const lv2Res = await client.query(`
        INSERT INTO listing_variants (listing_id, catalog_variant_id, vendor_sku, variant_title, currency, mrp, selling_price, quantity_unit, is_weighted, is_active, attributes_json)
        VALUES ($1, $2, 'SKU2-${now}', 'V2 Variant', 'INR', 200.00, 180.00, 'PIECE', false, true, '{}'::jsonb)
        RETURNING id;
      `, [listing2Id, variantId]);
      const listingVariant2Id = lv2Res.rows[0].id;

      // Customer 1 order & Vendor 1 order
      const co1Res = await client.query(`
        INSERT INTO customer_orders (
          order_number, user_id, shipping_address_snapshot, subtotal_amount, delivery_fee_amount, tax_amount, discount_amount, total_amount, currency, payment_status, order_status, placed_at
        ) VALUES (
          'CO1-${now}', $1, '{"address": "Delhi"}'::jsonb, 1500.00, 50.00, 50.00, 0.00, 1600.00, 'INR', 'PAID', 'PLACED', now()
        ) RETURNING id;
      `, [customer1Id]);
      const customerOrder1Id = co1Res.rows[0].id;

      const vo1Res = await client.query(`
        INSERT INTO vendor_orders (
          vendor_order_number, customer_order_id, vendor_id, branch_id, subtotal_amount, delivery_fee_amount, tax_amount, discount_amount, total_amount, commission_rate, commission_amount, vendor_payout_amount, currency, fulfillment_status
        ) VALUES (
          'VO1-${now}', $1, $2, $3, 1500.00, 50.00, 50.00, 0.00, 1600.00, 0.10, 150.00, 1450.00, 'INR', 'PENDING_ACCEPTANCE'
        ) RETURNING id;
      `, [customerOrder1Id, vendor1Id, branch1Id]);
      const vendorOrder1Id = vo1Res.rows[0].id;

      // Customer 2 order & Vendor 2 order
      const co2Res = await client.query(`
        INSERT INTO customer_orders (
          order_number, user_id, shipping_address_snapshot, subtotal_amount, delivery_fee_amount, tax_amount, discount_amount, total_amount, currency, payment_status, order_status, placed_at
        ) VALUES (
          'CO2-${now}', $1, '{"address": "Mumbai"}'::jsonb, 2500.00, 50.00, 50.00, 0.00, 2600.00, 'INR', 'PAID', 'PLACED', now()
        ) RETURNING id;
      `, [customer2Id]);
      const customerOrder2Id = co2Res.rows[0].id;

      const vo2Res = await client.query(`
        INSERT INTO vendor_orders (
          vendor_order_number, customer_order_id, vendor_id, branch_id, subtotal_amount, delivery_fee_amount, tax_amount, discount_amount, total_amount, commission_rate, commission_amount, vendor_payout_amount, currency, fulfillment_status
        ) VALUES (
          'VO2-${now}', $1, $2, $3, 2500.00, 50.00, 50.00, 0.00, 2600.00, 0.10, 250.00, 2350.00, 'INR', 'PENDING_ACCEPTANCE'
        ) RETURNING id;
      `, [customerOrder2Id, vendor2Id, branch3Id]);
      const vendorOrder2Id = vo2Res.rows[0].id;

      // Inventory balance for Vendor 1 at Branch 1
      const inv1Res = await client.query(`
        INSERT INTO inventory_balances (branch_id, listing_variant_id, on_hand_qty, reserved_qty, reorder_threshold_qty)
        VALUES ($1, $2, 100.000, 0.000, 10.000)
        RETURNING id;
      `, [branch1Id, listingVariant1Id]);
      const inv1Id = inv1Res.rows[0].id;

      // Inventory balance for Vendor 2 at Branch 3
      const inv2Res = await client.query(`
        INSERT INTO inventory_balances (branch_id, listing_variant_id, on_hand_qty, reserved_qty, reorder_threshold_qty)
        VALUES ($1, $2, 50.000, 0.000, 5.000)
        RETURNING id;
      `, [branch3Id, listingVariant2Id]);
      const inv2Id = inv2Res.rows[0].id;

      // District role in user_platform_roles
      const distUserRes = await client.query(`INSERT INTO users (email) VALUES ('dist-${now}@test.com') RETURNING id;`);
      const districtUserId = distUserRes.rows[0].id;

      const roleRes = await client.query(`SELECT id FROM platform_roles WHERE role_code = 'DISTRICT_ADMIN' LIMIT 1;`);
      let distRoleId;
      if (roleRes.rows.length > 0) {
        distRoleId = roleRes.rows[0].id;
      } else {
        const nr = await client.query(`
          INSERT INTO platform_roles (name, role_code, is_system_role, is_active)
          VALUES ('District Admin', 'DISTRICT_ADMIN', false, true)
          RETURNING id;
        `);
        distRoleId = nr.rows[0].id;
      }

      await client.query(`
        INSERT INTO user_platform_roles (user_id, role_id, district_jurisdiction_code)
        VALUES ($1, $2, 'DELHI_CENTRAL');
      `, [districtUserId, distRoleId]);

      await client.query('COMMIT');

      return {
        vendor1Id,
        vendor2Id,
        branch1Id,
        branch2Id,
        branch3Id,
        customer1Id,
        customer2Id,
        address1Id,
        listing1Id,
        listing2Id,
        customerOrder1Id,
        customerOrder2Id,
        vendorOrder1Id,
        vendorOrder2Id,
        inv1Id,
        inv2Id,
        variantId,
        listingVariant1Id,
        listingVariant2Id,
        districtUserId,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // -------------------------------------------------------------------------
  // TEST 1: Vendor A cannot read Vendor B's orders
  // -------------------------------------------------------------------------
  test('1. Vendor A cannot read Vendor B orders', async () => {
    const f = await createTestFixtures();

    // Vendor 1 context
    await runInAppTenantContext({ vendorId: f.vendor1Id }, async (client) => {
      // Vendor 1 sees their own order
      const ownOrders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder1Id]);
      assert.equal(ownOrders.rows.length, 1, 'Vendor 1 must see own order');

      // Vendor 1 CANNOT see Vendor 2 order
      const bOrders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder2Id]);
      assert.equal(bOrders.rows.length, 0, 'Vendor 1 must NOT see Vendor 2 order');
    });

    // Vendor 2 context
    await runInAppTenantContext({ vendorId: f.vendor2Id }, async (client) => {
      // Vendor 2 sees their own order
      const ownOrders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder2Id]);
      assert.equal(ownOrders.rows.length, 1, 'Vendor 2 must see own order');

      // Vendor 2 CANNOT see Vendor 1 order
      const aOrders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder1Id]);
      assert.equal(aOrders.rows.length, 0, 'Vendor 2 must NOT see Vendor 1 order');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 2: Vendor A cannot read Vendor B's private listings or mutate vendor data
  // -------------------------------------------------------------------------
  test('2. Vendor A cannot read Vendor B listings or private vendor data', async () => {
    const f = await createTestFixtures();

    // Vendor 1 context
    await runInAppTenantContext({ vendorId: f.vendor1Id }, async (client) => {
      // Vendor 1 cannot see Vendor 2 draft listing
      const res = await client.query('SELECT id FROM vendor_listings WHERE id = $1', [f.listing2Id]);
      assert.equal(res.rows.length, 0, 'Vendor 1 must not see Vendor 2 DRAFT listing');

      // Vendor 1 cannot mutate Vendor 2 profile
      const updateRes = await client.query(
        "UPDATE vendors SET trade_name = 'HACKED' WHERE id = $1",
        [f.vendor2Id]
      );
      assert.equal(updateRes.rowCount, 0, 'Vendor 1 cannot update Vendor 2 data');
    });

    // Vendor 2 sees their own draft listing
    await runInAppTenantContext({ vendorId: f.vendor2Id }, async (client) => {
      const res = await client.query('SELECT id FROM vendor_listings WHERE id = $1', [f.listing2Id]);
      assert.equal(res.rows.length, 1, 'Vendor 2 must see own draft listing');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 3: Vendor A cannot change Vendor B's inventory
  // -------------------------------------------------------------------------
  test('3. Vendor A cannot change Vendor B inventory', async () => {
    const f = await createTestFixtures();

    // 1. Vendor 1 attempts to alter Vendor 2 inventory balance (0 rows affected)
    await runInAppTenantContext({ vendorId: f.vendor1Id }, async (client) => {
      const updateRes = await client.query(
        'UPDATE inventory_balances SET on_hand_qty = 999.000 WHERE id = $1',
        [f.inv2Id]
      );
      assert.equal(updateRes.rowCount, 0, 'Vendor 1 cannot update Vendor 2 inventory');
    });

    // 2. Vendor 1 attempts to insert inventory balance for Vendor 2 branch (rejected by RLS or cross-tenant trigger)
    await assert.rejects(
      async () => {
        await runInAppTenantContext({ vendorId: f.vendor1Id }, async (client) => {
          await client.query(`
            INSERT INTO inventory_balances (branch_id, listing_variant_id, on_hand_qty, reserved_qty, reorder_threshold_qty)
            VALUES ($1, $2, 888.000, 0.000, 10.000)
          `, [f.branch3Id, f.listingVariant2Id]);
        });
      },
      /(violates row-level security policy|Cross-tenant inventory balance invariant violation)/i,
      'Vendor 1 cannot insert inventory for Vendor 2 branch'
    );
  });

  // -------------------------------------------------------------------------
  // TEST 4: Vendor staff cannot access unassigned branches
  // -------------------------------------------------------------------------
  test('4. Vendor staff cannot access unassigned branches', async () => {
    const f = await createTestFixtures();

    // Staff member assigned ONLY to branch 1
    await runInAppTenantContext(
      { vendorId: f.vendor1Id, branchId: f.branch1Id },
      async (client) => {
        // Can access Branch 1 order
        const br1Orders = await client.query(
          'SELECT id FROM vendor_orders WHERE id = $1',
          [f.vendorOrder1Id]
        );
        assert.equal(br1Orders.rows.length, 1, 'Staff sees assigned Branch 1 order');

        // Cannot access Branch 2 data (even within same vendor)
        const br2Balances = await client.query(
          'SELECT id FROM inventory_balances WHERE branch_id = $1',
          [f.branch2Id]
        );
        assert.equal(br2Balances.rows.length, 0, 'Staff cannot see unassigned Branch 2 inventory');
      }
    );
  });

  // -------------------------------------------------------------------------
  // TEST 5: Customer cannot access another customer's private records
  // -------------------------------------------------------------------------
  test('5. Customer cannot access another customer private records', async () => {
    const f = await createTestFixtures();

    // Customer 2 tries to access Customer 1 data
    await runInAppTenantContext({ userId: f.customer2Id, userRole: 'CUSTOMER' }, async (client) => {
      // Cannot see Customer 1 order
      const orders = await client.query('SELECT id FROM customer_orders WHERE id = $1', [f.customerOrder1Id]);
      assert.equal(orders.rows.length, 0, 'Customer 2 cannot view Customer 1 order');

      // Cannot see Customer 1 address
      const addrs = await client.query('SELECT id FROM user_addresses WHERE id = $1', [f.address1Id]);
      assert.equal(addrs.rows.length, 0, 'Customer 2 cannot view Customer 1 saved address');
    });

    // Customer 1 can access own data
    await runInAppTenantContext({ userId: f.customer1Id, userRole: 'CUSTOMER' }, async (client) => {
      const orders = await client.query('SELECT id FROM customer_orders WHERE id = $1', [f.customerOrder1Id]);
      assert.equal(orders.rows.length, 1, 'Customer 1 sees own order');

      const addrs = await client.query('SELECT id FROM user_addresses WHERE id = $1', [f.address1Id]);
      assert.equal(addrs.rows.length, 1, 'Customer 1 sees own address');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 6: District Admin is restricted to assigned districts
  // -------------------------------------------------------------------------
  test('6. District Admin is restricted to assigned districts', async () => {
    const f = await createTestFixtures();

    // District Admin for DELHI_CENTRAL
    await runInAppTenantContext(
      { userId: f.districtUserId, userRole: 'DISTRICT_ADMIN', districtCode: 'DELHI_CENTRAL' },
      async (client) => {
        // Can access Delhi branch with matched district jurisdiction code
        const delhiBranches = await client.query(
          'SELECT id FROM vendor_branches WHERE id = $1',
          [f.branch1Id]
        );
        assert.equal(delhiBranches.rows.length, 1, 'District Admin sees assigned Delhi branch');

        // Cannot access unmapped branch (district_jurisdiction_code IS NULL)
        const unmappedBranches = await client.query(
          'SELECT id FROM vendor_branches WHERE id = $1',
          [f.branch2Id]
        );
        assert.equal(unmappedBranches.rows.length, 0, 'District Admin cannot see unmapped branch');

        // Cannot access Mumbai branch (cross-district)
        const mumbaiBranches = await client.query(
          'SELECT id FROM vendor_branches WHERE id = $1',
          [f.branch3Id]
        );
        assert.equal(mumbaiBranches.rows.length, 0, 'District Admin cannot see unassigned Mumbai branch');
      }
    );
  });

  // -------------------------------------------------------------------------
  // TEST 7: Core Admin permissions work only through authorized backend paths
  // -------------------------------------------------------------------------
  test('7. Core Admin permissions work only through authorized backend paths', async () => {
    const f = await createTestFixtures();

    // Customer role cannot access platform_roles
    await runInAppTenantContext({ userId: f.customer1Id, userRole: 'CUSTOMER' }, async (client) => {
      const roles = await client.query('SELECT id FROM platform_roles');
      assert.equal(roles.rows.length, 0, 'Customer role cannot see platform roles');
    });

    // Core Admin role can access platform_roles and cross-tenant orders
    await runInAppTenantContext({ userRole: 'CORE_ADMIN' }, async (client) => {
      const roles = await client.query('SELECT id FROM platform_roles');
      assert.ok(roles.rows.length > 0, 'Core Admin sees platform roles');

      const v1Orders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder1Id]);
      assert.equal(v1Orders.rows.length, 1, 'Core Admin can inspect Vendor 1 order');

      const v2Orders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder2Id]);
      assert.equal(v2Orders.rows.length, 1, 'Core Admin can inspect Vendor 2 order');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 8: Tenant context cannot leak across pooled database connections
  // -------------------------------------------------------------------------
  test('8. Tenant context cannot leak across pooled database connections', async () => {
    const f = await createTestFixtures();

    const client = await pool.connect();
    try {
      // 1. Transaction 1: Sets Vendor 1 context with is_local = true
      await client.query('BEGIN');
      await client.query('SET ROLE onekeep_app');
      await client.query("SELECT set_config('app.current_vendor_id', $1, true)", [f.vendor1Id]);

      const t1Res = await client.query('SELECT public.current_app_vendor_id() as vid');
      assert.equal(t1Res.rows[0].vid, f.vendor1Id, 'Transaction 1 has Vendor 1 context');
      await client.query('RESET ROLE');
      await client.query('COMMIT');

      // 2. Transaction 2 on same client: No context set
      await client.query('BEGIN');
      await client.query('SET ROLE onekeep_app');
      const t2Res = await client.query('SELECT public.current_app_vendor_id() as vid');
      assert.equal(t2Res.rows[0].vid, null, 'Transaction 2 MUST have NULL vendor context (no leak)');

      // Orders query in Transaction 2 must return 0 rows
      const emptyOrders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder1Id]);
      assert.equal(emptyOrders.rows.length, 0, 'No orders visible after transaction committed');

      await client.query('RESET ROLE');
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  // -------------------------------------------------------------------------
  // TEST 9: Missing tenant context denies restricted access
  // -------------------------------------------------------------------------
  test('9. Missing tenant context denies restricted access (default deny)', async () => {
    const f = await createTestFixtures();

    // Blank context with onekeep_app
    await runInAppTenantContext({}, async (client) => {
      // Restricted vendor orders -> 0
      const vo = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder1Id]);
      assert.equal(vo.rows.length, 0, 'Restricted vendor order denied without context');

      // Restricted customer orders -> 0
      const co = await client.query('SELECT id FROM customer_orders WHERE id = $1', [f.customerOrder1Id]);
      assert.equal(co.rows.length, 0, 'Restricted customer order denied without context');

      // Platform roles -> 0
      const pr = await client.query('SELECT id FROM platform_roles');
      assert.equal(pr.rows.length, 0, 'Platform roles denied without Core Admin context');

      // Public catalog -> readable
      const cat = await client.query('SELECT id FROM categories LIMIT 1');
      assert.ok(cat.rows.length > 0, 'Public catalog is readable without tenant context');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 10: Runtime role cannot disable or modify database triggers
  // -------------------------------------------------------------------------
  test('10. Runtime role cannot disable or modify database triggers', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE onekeep_app');

      // Attempt to disable ledger mutation trigger
      await assert.rejects(
        async () => {
          await client.query('ALTER TABLE vendor_ledger_entries DISABLE TRIGGER trg_prevent_ledger_entry_mutation;');
        },
        /must be owner of (relation|table) vendor_ledger_entries/i,
        'Non-owner runtime role must NOT be able to disable triggers'
      );

      // Attempt to drop trigger
      await assert.rejects(
        async () => {
          await client.query('DROP TRIGGER trg_prevent_ledger_entry_mutation ON vendor_ledger_entries;');
        },
        /must be owner of (relation|table) vendor_ledger_entries/i,
        'Non-owner runtime role must NOT be able to drop triggers'
      );

      // Attempt to bypass triggers via session_replication_role
      await assert.rejects(
        async () => {
          await client.query("SET session_replication_role = 'replica';");
        },
        /permission denied to set parameter "session_replication_role"/i,
        'Non-superuser runtime role must NOT be able to set session_replication_role'
      );

      await client.query('RESET ROLE');
    } finally {
      client.release();
    }
  });

  // -------------------------------------------------------------------------
  // TEST 11: Runtime role cannot alter schema or migrations
  // -------------------------------------------------------------------------
  test('11. Runtime role cannot alter schema or migrations', async () => {
    const client = await pool.connect();
    try {
      await client.query('SET ROLE onekeep_app');

      // Attempt DDL: ALTER TABLE
      await assert.rejects(
        async () => {
          await client.query('ALTER TABLE vendors ADD COLUMN hacker_col text;');
        },
        /must be owner of table vendors/i,
        'Runtime role must NOT alter table schema'
      );

      // Attempt DDL: DROP TABLE
      await assert.rejects(
        async () => {
          await client.query('DROP TABLE categories;');
        },
        /must be owner of table categories/i,
        'Runtime role must NOT drop tables'
      );

      // Attempt DDL: CREATE TABLE in public schema
      await assert.rejects(
        async () => {
          await client.query('CREATE TABLE malicious_table (id uuid);');
        },
        /permission denied for schema public/i,
        'Runtime role must NOT create tables in public schema'
      );

      // Attempt to tamper with _prisma_migrations
      await assert.rejects(
        async () => {
          await client.query(`
            INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at)
            VALUES ('fake-id', 'fake-hash', 'malicious_migration', now());
          `);
        },
        /permission denied for table _prisma_migrations/i,
        'Runtime role must NOT access or modify _prisma_migrations'
      );

      await client.query('RESET ROLE');
    } finally {
      client.release();
    }
  });

  // -------------------------------------------------------------------------
  // TEST 12: Existing inventory, refund, and ledger immutability tests
  // -------------------------------------------------------------------------
  test('12. Immutable vendor ledger entries cannot be updated or deleted', async () => {
    const f = await createTestFixtures();

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Insert ledger entry as Vendor 1
      const lRes = await client.query(`
        INSERT INTO vendor_ledger_entries (
          journal_batch_id, vendor_id, account_type, entry_type, amount, currency, description, reference_type, reference_id
        ) VALUES (
          gen_random_uuid(), $1, 'LIABILITY_VENDOR_PAYABLE', 'CREDIT', 500.00, 'INR', 'Test payable', 'ORDER_ITEM', gen_random_uuid()::text
        ) RETURNING id;
      `, [f.vendor1Id]);
      const ledgerId = lRes.rows[0].id;
      await client.query('COMMIT');

      // 1. Layer 1 (RLS): onekeep_app cannot update or delete (0 rows affected due to no UPDATE/DELETE policy)
      await runInAppTenantContext({ vendorId: f.vendor1Id }, async (appClient) => {
        const updateRes = await appClient.query(
          'UPDATE vendor_ledger_entries SET amount = 9999.00 WHERE id = $1',
          [ledgerId]
        );
        assert.equal(updateRes.rowCount, 0, 'Ledger updates blocked by RLS default-deny');

        const deleteRes = await appClient.query(
          'DELETE FROM vendor_ledger_entries WHERE id = $1',
          [ledgerId]
        );
        assert.equal(deleteRes.rowCount, 0, 'Ledger deletes blocked by RLS default-deny');
      });

      // 2. Layer 2 (Database Trigger): Even if executed by table owner/privileged role, trigger strictly blocks UPDATE and DELETE
      await assert.rejects(
        async () => {
          await client.query(
            'UPDATE vendor_ledger_entries SET amount = 9999.00 WHERE id = $1',
            [ledgerId]
          );
        },
        /Financial ledger entries are strictly immutable/i,
        'Database trigger strictly prevents UPDATE on vendor_ledger_entries'
      );

      await assert.rejects(
        async () => {
          await client.query(
            'DELETE FROM vendor_ledger_entries WHERE id = $1',
            [ledgerId]
          );
        },
        /Financial ledger entries are strictly immutable/i,
        'Database trigger strictly prevents DELETE on vendor_ledger_entries'
      );

    } finally {
      client.release();
    }
  });

  // -------------------------------------------------------------------------
  // TEST 13: Anonymous/public browsing discovery vs private data isolation
  // -------------------------------------------------------------------------
  test('13. Anonymous/public browsing can query published listings and branches, but cannot query private data', async () => {
    const f = await createTestFixtures();

    // Blank/anonymous context
    await runInAppTenantContext({}, async (client) => {
      // 1. Can query published listing
      const pubListings = await client.query('SELECT id, title, listing_status FROM vendor_listings WHERE id = $1', [f.listing1Id]);
      assert.equal(pubListings.rows.length, 1, 'Public user can query PUBLISHED listing');
      assert.equal(pubListings.rows[0].listing_status, 'PUBLISHED');

      // 2. Cannot query DRAFT listing
      const draftListings = await client.query('SELECT id FROM vendor_listings WHERE id = $1', [f.listing2Id]);
      assert.equal(draftListings.rows.length, 0, 'Public user CANNOT query DRAFT listing');

      // 3. Can query active listing variant for published listing
      const variants = await client.query('SELECT id, variant_title, selling_price FROM listing_variants WHERE id = $1', [f.listingVariant1Id]);
      assert.equal(variants.rows.length, 1, 'Public user can query active variant for published listing');

      // 4. Cannot query variant for DRAFT listing
      const draftVariants = await client.query('SELECT id FROM listing_variants WHERE id = $1', [f.listingVariant2Id]);
      assert.equal(draftVariants.rows.length, 0, 'Public user CANNOT query variant for DRAFT listing');

      // 5. Can query public categories & brands
      const cats = await client.query('SELECT id FROM categories WHERE is_enabled = true LIMIT 1');
      assert.ok(cats.rows.length > 0, 'Public user can query enabled categories');

      // 6. Can query active branches of active vendors
      const activeBranches = await client.query('SELECT id FROM vendor_branches WHERE id = $1', [f.branch1Id]);
      assert.equal(activeBranches.rows.length, 1, 'Public user can query active branch');

      // 7. Cannot query private customer addresses
      const addrs = await client.query('SELECT id FROM user_addresses WHERE id = $1', [f.address1Id]);
      assert.equal(addrs.rows.length, 0, 'Public user CANNOT query user_addresses');

      // 8. Cannot query vendor orders
      const vOrders = await client.query('SELECT id FROM vendor_orders WHERE id = $1', [f.vendorOrder1Id]);
      assert.equal(vOrders.rows.length, 0, 'Public user CANNOT query vendor_orders');

      // 9. Cannot query inventory balances
      const inv = await client.query('SELECT id FROM inventory_balances WHERE id = $1', [f.inv1Id]);
      assert.equal(inv.rows.length, 0, 'Public user CANNOT query inventory_balances');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 14: Authenticated customer discovery, address book privacy, and vendor isolation
  // -------------------------------------------------------------------------
  test('14. Authenticated customer can manage own addresses, view published catalog, but cannot access vendor private data', async () => {
    const f = await createTestFixtures();

    await runInAppTenantContext({ userId: f.customer1Id, userRole: 'CUSTOMER' }, async (client) => {
      // 1. Can discover published listings
      const pubListings = await client.query('SELECT id FROM vendor_listings WHERE id = $1', [f.listing1Id]);
      assert.equal(pubListings.rows.length, 1, 'Customer can view published listing');

      // 2. Can view and insert own saved addresses
      const ownAddrs = await client.query('SELECT id FROM user_addresses WHERE user_id = $1', [f.customer1Id]);
      assert.ok(ownAddrs.rows.length >= 1, 'Customer sees own addresses');

      const newAddr = await client.query(`
        INSERT INTO user_addresses (user_id, recipient_name, recipient_phone, address_line1, city, state, postal_code, country_code, latitude, longitude, address_label)
        VALUES ($1, 'Office Delivery', '+919876543210', 'Office 402', 'Delhi', 'Delhi', '110002', 'IN', 28.62, 77.21, 'Work')
        RETURNING id;
      `, [f.customer1Id]);
      assert.ok(newAddr.rows[0].id, 'Customer can insert own address');

      // 3. Cannot read other customer addresses
      const otherAddrs = await client.query('SELECT id FROM user_addresses WHERE user_id = $1', [f.customer2Id]);
      assert.equal(otherAddrs.rows.length, 0, 'Customer CANNOT view other customer addresses');

      // 4. Cannot read vendor orders or private inventory
      const vOrders = await client.query('SELECT id FROM vendor_orders');
      assert.equal(vOrders.rows.length, 0, 'Customer CANNOT view vendor orders');

      const inv = await client.query('SELECT id FROM inventory_balances');
      assert.equal(inv.rows.length, 0, 'Customer CANNOT view inventory balances');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 15: Authenticated vendor manages own listings/orders, accesses order address snapshot, but CANNOT access customer address book
  // -------------------------------------------------------------------------
  test('15. Authenticated vendor manages own catalog/orders, accesses order address snapshot, but CANNOT access customer address book', async () => {
    const f = await createTestFixtures();

    // Vendor 1 context
    await runInAppTenantContext({ vendorId: f.vendor1Id }, async (client) => {
      // 1. Can view own published listing AND mutate it
      const ownListings = await client.query('SELECT id FROM vendor_listings WHERE id = $1', [f.listing1Id]);
      assert.equal(ownListings.rows.length, 1, 'Vendor 1 sees own listing');

      const updateOwn = await client.query("UPDATE vendor_listings SET description = 'Updated by Vendor 1' WHERE id = $1", [f.listing1Id]);
      assert.equal(updateOwn.rowCount, 1, 'Vendor 1 can update own listing');

      // 2. Can browse other vendor published listings (marketplace discovery), but cannot see other vendors' drafts
      const v2Draft = await client.query('SELECT id FROM vendor_listings WHERE id = $1', [f.listing2Id]);
      assert.equal(v2Draft.rows.length, 0, 'Vendor 1 CANNOT see Vendor 2 DRAFT listing');

      // 3. Cannot mutate another vendor's listing
      const hackListing = await client.query("UPDATE vendor_listings SET title = 'HACKED' WHERE id = $1", [f.listing2Id]);
      assert.equal(hackListing.rowCount, 0, 'Vendor 1 cannot update Vendor 2 listing');

      // 4. CANNOT query customer address book (user_addresses)
      const custAddrs = await client.query('SELECT id, recipient_name, address_line1 FROM user_addresses');
      assert.equal(custAddrs.rows.length, 0, 'Vendor CANNOT query customer address book (user_addresses returns 0 rows)');

      // 5. CAN access fulfillment delivery address snapshot on customer_orders for their specific order
      const orderSnapshot = await client.query(
        'SELECT id, shipping_address_snapshot FROM customer_orders WHERE id = $1',
        [f.customerOrder1Id]
      );
      assert.equal(orderSnapshot.rows.length, 1, 'Vendor can access order shipping address snapshot for fulfillment');
      assert.ok(orderSnapshot.rows[0].shipping_address_snapshot, 'Shipping address snapshot is present');

      // 6. CANNOT query customer_orders for orders belonging exclusively to other vendors
      const otherOrder = await client.query(
        'SELECT id FROM customer_orders WHERE id = $1',
        [f.customerOrder2Id]
      );
      assert.equal(otherOrder.rows.length, 0, 'Vendor 1 CANNOT access customer order belonging exclusively to Vendor 2');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 16: District Admin exact jurisdiction authorization
  // -------------------------------------------------------------------------
  test('16. District Admin exact jurisdiction authorization without loose matching', async () => {
    const f = await createTestFixtures();

    // District Admin for DELHI_CENTRAL
    await runInAppTenantContext(
      { userId: f.districtUserId, userRole: 'DISTRICT_ADMIN', districtCode: 'DELHI_CENTRAL' },
      async (client) => {
        // 1. Can view branches in DELHI_CENTRAL matching jurisdiction code
        const delhiBranches = await client.query('SELECT id, district_jurisdiction_code FROM vendor_branches WHERE id = $1', [f.branch1Id]);
        assert.equal(delhiBranches.rows.length, 1, 'District Admin sees matched DELHI_CENTRAL branch');
        assert.equal(delhiBranches.rows[0].district_jurisdiction_code, 'DELHI_CENTRAL');

        // 2. Denied access to unmapped branch where district_jurisdiction_code IS NULL
        const unmappedBranches = await client.query('SELECT id FROM vendor_branches WHERE id = $1', [f.branch2Id]);
        assert.equal(unmappedBranches.rows.length, 0, 'District Admin CANNOT access branch where district_jurisdiction_code IS NULL');

        // 3. Cannot view branch in MUMBAI_SOUTH (cross-district)
        const mumbaiBranches = await client.query('SELECT id, city FROM vendor_branches WHERE id = $1', [f.branch3Id]);
        assert.equal(mumbaiBranches.rows.length, 0, 'District Admin CANNOT see MUMBAI_SOUTH branch');

        // 3. Can see user_platform_roles for DELHI_CENTRAL
        const ownRoles = await client.query('SELECT id FROM user_platform_roles WHERE district_jurisdiction_code = $1', ['DELHI_CENTRAL']);
        assert.ok(ownRoles.rows.length >= 1, 'District Admin sees roles in DELHI_CENTRAL');

        // 4. Cannot see user_platform_roles for other districts
        const otherRoles = await client.query('SELECT id FROM user_platform_roles WHERE district_jurisdiction_code = $1', ['MUMBAI_SOUTH']);
        assert.equal(otherRoles.rows.length, 0, 'District Admin CANNOT see roles in MUMBAI_SOUTH');
      }
    );
  });

  // -------------------------------------------------------------------------
  // TEST 17: Security functions are SECURITY INVOKER with unprivileged execution blocked
  // -------------------------------------------------------------------------
  test('17. Security functions are SECURITY INVOKER and unprivileged execution is blocked', async () => {
    const client = await pool.connect();
    try {
      // 1. Check pg_proc metadata for prosecdef = false and search_path
      const procRes = await client.query(`
        SELECT proname, prosecdef, proconfig
        FROM pg_proc
        WHERE proname IN ('current_app_user_id', 'current_app_vendor_id', 'current_app_branch_id', 'current_app_user_role', 'current_app_district_code');
      `);
      assert.equal(procRes.rows.length, 5, 'All 5 helper functions exist');
      for (const r of procRes.rows) {
        assert.equal(r.prosecdef, false, `${r.proname} must be SECURITY INVOKER (prosecdef = false)`);
        assert.deepEqual(r.proconfig, ['search_path=pg_catalog, public'], `${r.proname} search_path must be pinned`);
      }

      // 2. Unprivileged anon execution is strictly blocked
      await assert.rejects(
        async () => {
          await client.query('SET ROLE anon');
          await client.query('SELECT public.current_app_user_id()');
        },
        /permission denied/i,
        'anon role must NOT be able to execute helper functions'
      );
      try { await client.query('RESET ROLE'); } catch (_) {}

      // 3. Unprivileged authenticated execution is strictly blocked
      await assert.rejects(
        async () => {
          await client.query('SET ROLE authenticated');
          await client.query('SELECT public.current_app_user_id()');
        },
        /permission denied/i,
        'authenticated role must NOT be able to execute helper functions'
      );
      try { await client.query('RESET ROLE'); } catch (_) {}

      // 4. Application runtime role onekeep_app can execute safely
      await client.query('SET ROLE onekeep_app');
      const appRes = await client.query('SELECT public.current_app_user_id() as uid, public.current_app_vendor_id() as vid');
      assert.equal(appRes.rows[0].uid, null, 'onekeep_app executes safely returning null when unset');
      await client.query('RESET ROLE');

    } finally {
      try { await client.query('RESET ROLE'); } catch (_) {}
      client.release();
    }
  });

  // -------------------------------------------------------------------------
  // TEST 18: Authentication bootstrap lifecycle under RLS
  // -------------------------------------------------------------------------
  test('18. Authentication bootstrap lifecycle allows OTP and user onboarding while blocking unauthorized user discovery', async () => {
    const now = Date.now() + Math.floor(Math.random() * 100000);
    const testPhone = `+919811${now.toString().slice(-6)}`;
    const testEmail = `newuser-${now}@test.com`;

    // 1. Unauthenticated client cannot dump users table
    await runInAppTenantContext({}, async (client) => {
      const dumpedUsers = await client.query('SELECT id, email FROM users');
      assert.equal(dumpedUsers.rows.length, 0, 'Unauthenticated client CANNOT dump users table (returns 0 rows)');
    });

    // 2. Auth service context (AUTH_SERVICE) can create OTP challenge and onboard new user
    let newUserId;
    await runInAppTenantContext({ userRole: 'AUTH_SERVICE' }, async (client) => {
      // Insert OTP challenge
      const otpRes = await client.query(`
        INSERT INTO otp_challenges (phone_number, otp_code_hash, purpose, expires_at)
        VALUES ($1, 'salted_hash_xyz', 'LOGIN', now() + interval '5 minutes')
        RETURNING id;
      `, [testPhone]);
      assert.ok(otpRes.rows[0].id, 'Auth service can insert OTP challenge');

      // Create new user upon OTP verification
      const userRes = await client.query(`
        INSERT INTO users (email, phone_number, display_name)
        VALUES ($1, $2, 'New Customer')
        RETURNING id;
      `, [testEmail, testPhone]);
      newUserId = userRes.rows[0].id;
      assert.ok(newUserId, 'Auth service can create new user');

      // Create auth identity
      const identRes = await client.query(`
        INSERT INTO auth_identities (user_id, provider, provider_subject)
        VALUES ($1, 'PHONE_OTP', $2)
        RETURNING id;
      `, [newUserId, testPhone]);
      assert.ok(identRes.rows[0].id, 'Auth service can create auth identity');

      // Create session
      const sessRes = await client.query(`
        INSERT INTO auth_sessions (user_id, supabase_session_id, expires_at)
        VALUES ($1, 'sess_${now}', now() + interval '30 days')
        RETURNING id;
      `, [newUserId]);
      assert.ok(sessRes.rows[0].id, 'Auth service can create session');
    });

    // 3. Once onboarded, authenticated customer can query only their own profile
    await runInAppTenantContext({ userId: newUserId, userRole: 'CUSTOMER' }, async (client) => {
      const ownProfile = await client.query('SELECT id, email FROM users WHERE id = $1', [newUserId]);
      assert.equal(ownProfile.rows.length, 1, 'Customer can see own profile');
      assert.equal(ownProfile.rows[0].email, testEmail);

      const otherProfiles = await client.query('SELECT id FROM users WHERE id <> $1', [newUserId]);
      assert.equal(otherProfiles.rows.length, 0, 'Customer CANNOT see other users profiles');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 19: Core Admin purpose-bound address book access & Vendor address isolation
  // -------------------------------------------------------------------------
  test('19. Core Admin address access is strictly purpose-bound and vendors have 0 access', async () => {
    const f = await createTestFixtures();

    // 1. Core Admin WITHOUT purpose parameter gets 0 rows (default deny)
    await runInAppTenantContext({ userRole: 'CORE_ADMIN' }, async (client) => {
      const addrs = await client.query('SELECT id, recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
      assert.equal(addrs.rows.length, 0, 'Core Admin WITHOUT purpose must get 0 rows');
    });

    // 2a. Core Admin WITH exact purpose but WITHOUT target customer scope gets 0 rows (valid purpose alone must never grant access)
    await runInAppTenantContext(
      { userRole: 'CORE_ADMIN', isCoreAdmin: true, addressAccessPurpose: 'DISPUTE_RESOLUTION' },
      async (client) => {
        const addrs = await client.query('SELECT id, recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
        assert.equal(addrs.rows.length, 0, 'Core Admin WITH purpose but WITHOUT target customer scope must get 0 rows');
      }
    );

    // 2b. Core Admin WITH exact purpose AND matching target customer scope is granted SELECT access ONLY
    await runInAppTenantContext(
      { 
        userRole: 'CORE_ADMIN', 
        isCoreAdmin: true, 
        addressAccessPurpose: 'DISPUTE_RESOLUTION',
        addressTargetUserId: f.customer1Id
      },
      async (client) => {
        // SELECT is permitted
        const addrs = await client.query('SELECT id, recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
        assert.equal(addrs.rows.length, 1, 'Core Admin WITH exact purpose and matching target customer scope is granted SELECT access');
        assert.equal(addrs.rows[0].recipient_name, 'John Doe');

        // UPDATE is strictly BLOCKED (policy is SELECT-only; customer CRUD requires user_id = current_app_user_id())
        const updateRes = await client.query("UPDATE user_addresses SET recipient_name = 'Unauthorized Core Admin Update' WHERE id = $1", [f.address1Id]);
        assert.equal(updateRes.rowCount, 0, 'Core Admin UPDATE must be blocked (0 rows affected) through address access policy');

        // DELETE is strictly BLOCKED (0 rows affected)
        const deleteRes = await client.query("DELETE FROM user_addresses WHERE id = $1", [f.address1Id]);
        assert.equal(deleteRes.rowCount, 0, 'Core Admin DELETE must be blocked (0 rows affected) through address access policy');

        // INSERT is strictly BLOCKED (violates customer CRUD WITH CHECK)
        await client.query('SAVEPOINT sp_insert');
        await assert.rejects(
          async () => {
            try {
              await client.query(`
                INSERT INTO user_addresses (user_id, recipient_name, recipient_phone, address_line1, city, state, postal_code, country_code)
                VALUES ($1, 'Rogue Entry', '+919999999999', 'Fake St', 'Delhi', 'Delhi', '110001', 'IN')
              `, [f.customer1Id]);
            } catch (err) {
              await client.query('ROLLBACK TO SAVEPOINT sp_insert');
              throw err;
            }
          },
          /violates row-level security policy/i,
          'Core Admin INSERT must be strictly blocked by RLS'
        );
        await client.query('RELEASE SAVEPOINT sp_insert');

        // Verify record remains untouched
        const verifyRes = await client.query('SELECT recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
        assert.equal(verifyRes.rows[0].recipient_name, 'John Doe', 'Address record must remain unmodified');
      }
    );

    // 2c. Core Admin WITH exact purpose and MISMATCHED target customer scope gets 0 rows
    await runInAppTenantContext(
      { 
        userRole: 'CORE_ADMIN', 
        isCoreAdmin: true, 
        addressAccessPurpose: 'DISPUTE_RESOLUTION',
        addressTargetUserId: f.customer2Id
      },
      async (client) => {
        const addrs = await client.query('SELECT id, recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
        assert.equal(addrs.rows.length, 0, 'Core Admin WITH mismatched target customer scope gets 0 rows');
      }
    );

    // 2d. Core Admin with SUFFIX-CONTAINING purpose (e.g. DISPUTE_RESOLUTION_TICKET_104) is strictly denied (0 rows)
    await runInAppTenantContext(
      { 
        userRole: 'CORE_ADMIN', 
        isCoreAdmin: true, 
        addressAccessPurpose: 'DISPUTE_RESOLUTION_TICKET_104',
        addressTargetUserId: f.customer1Id
      },
      async (client) => {
        const addrs = await client.query('SELECT id, recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
        assert.equal(addrs.rows.length, 0, 'Suffix-containing purpose must be strictly denied under exact equality allowlist');
      }
    );

    // 2e. Core Admin with MALFORMED prefix/suffix purpose (e.g. FRAUD_INVESTIGATION_ATTEMPT) is strictly denied (0 rows)
    await runInAppTenantContext(
      { 
        userRole: 'CORE_ADMIN', 
        isCoreAdmin: true, 
        addressAccessPurpose: 'FRAUD_INVESTIGATION_ATTEMPT',
        addressTargetUserId: f.customer1Id
      },
      async (client) => {
        const addrs = await client.query('SELECT id, recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
        assert.equal(addrs.rows.length, 0, 'Malformed purpose variant must be strictly denied under exact equality allowlist');
      }
    );

    // 2f. Core Admin with injection attempt or non-allowlisted purpose is strictly denied (0 rows)
    await runInAppTenantContext(
      { 
        userRole: 'CORE_ADMIN', 
        isCoreAdmin: true, 
        addressAccessPurpose: "DISPUTE_RESOLUTION'; DROP TABLE users; --",
        addressTargetUserId: f.customer1Id
      },
      async (client) => {
        const addrs = await client.query('SELECT id, recipient_name FROM user_addresses WHERE id = $1', [f.address1Id]);
        assert.equal(addrs.rows.length, 0, 'Injected or non-allowlisted purpose must be strictly denied');
      }
    );

    // 3. Vendor has 0 access to user_addresses under any circumstance
    await runInAppTenantContext(
      { vendorId: f.vendor1Id, addressAccessPurpose: 'TRYING_TO_SNOOP' },
      async (client) => {
        const addrs = await client.query('SELECT id FROM user_addresses');
        assert.equal(addrs.rows.length, 0, 'Vendor must receive 0 rows from user_addresses');
      }
    );
  });

  // -------------------------------------------------------------------------
  // TEST 20: Branch address and coordinate visibility
  // -------------------------------------------------------------------------
  test('20. Branch address and coordinates are masked when isPickupEnabled is false', async () => {
    const f = await createTestFixtures();
    const SpatialRepository = require('../src/repositories/SpatialRepository');

    // Run query under onekeep_app public browse
    await runInAppTenantContext({}, async (client) => {
      // Branch 1 has is_pickup_enabled = true -> exact address line and coords
      const br1Res = await client.query(`
        SELECT 
          id,
          CASE WHEN is_pickup_enabled = true THEN address_line1 ELSE NULL END AS "addressLine1",
          CASE WHEN is_pickup_enabled = true THEN latitude::float ELSE ROUND(latitude::numeric, 2)::float END AS "latitude",
          CASE WHEN is_pickup_enabled = true THEN longitude::float ELSE ROUND(longitude::numeric, 2)::float END AS "longitude",
          is_pickup_enabled AS "isPickupEnabled"
        FROM vendor_branches WHERE id = $1;
      `, [f.branch1Id]);
      assert.equal(br1Res.rows.length, 1);
      assert.equal(br1Res.rows[0].addressLine1, '123 Market St', 'Pickup branch exposes exact street address');
      assert.equal(br1Res.rows[0].latitude, 28.6139, 'Pickup branch exposes exact latitude');

      // Branch 2 has is_pickup_enabled = false -> addressLine1 is NULL, coords rounded
      const br2Res = await client.query(`
        SELECT 
          id,
          CASE WHEN is_pickup_enabled = true THEN address_line1 ELSE NULL END AS "addressLine1",
          CASE WHEN is_pickup_enabled = true THEN latitude::float ELSE ROUND(latitude::numeric, 2)::float END AS "latitude",
          CASE WHEN is_pickup_enabled = true THEN longitude::float ELSE ROUND(longitude::numeric, 2)::float END AS "longitude",
          is_pickup_enabled AS "isPickupEnabled"
        FROM vendor_branches WHERE id = $1;
      `, [f.branch2Id]);
      assert.equal(br2Res.rows.length, 1);
      assert.equal(br2Res.rows[0].addressLine1, null, 'Non-pickup branch nullifies exact street address');
      assert.equal(br2Res.rows[0].latitude, 28.61, 'Non-pickup branch rounds latitude to 2 decimal places');
    });

    // Verify SpatialRepository.toPublicBranchDto
    const mockPickupBranch = {
      id: f.branch1Id,
      addressLine1: '123 Market St',
      latitude: '28.6139000',
      longitude: '77.2090000',
      isPickupEnabled: true,
    };
    const dtoPickup = SpatialRepository.toPublicBranchDto(mockPickupBranch);
    assert.equal(dtoPickup.addressLine1, '123 Market St');
    assert.equal(dtoPickup.latitude, 28.6139);

    const mockNonPickupBranch = {
      id: f.branch2Id,
      addressLine1: '456 Secret Warehouse',
      latitude: '28.6140000',
      longitude: '77.2091000',
      isPickupEnabled: false,
    };
    const dtoNonPickup = SpatialRepository.toPublicBranchDto(mockNonPickupBranch);
    assert.equal(dtoNonPickup.addressLine1, null, 'DTO nullifies address for non-pickup branch');
    assert.equal(dtoNonPickup.latitude, 28.61, 'DTO rounds coordinates for non-pickup branch');
  });

  // -------------------------------------------------------------------------
  // TEST 21: Vendor Order Field Minimisation
  // -------------------------------------------------------------------------
  test('21. Vendor order fulfillment projection minimises customer private fields', async () => {
    const f = await createTestFixtures();
    const OrderRepository = require('../src/repositories/OrderRepository');

    const mockCustomerOrder = {
      id: f.customerOrder1Id,
      userId: f.customer1Id,
      checkoutSessionId: 'sess_secret_token_123',
      shippingAddressId: f.address1Id,
      billingAddressId: f.address1Id,
      shippingAddressSnapshot: { addressLine1: '123 Customer Home', city: 'Delhi' },
      billingAddressSnapshot: { addressLine1: '456 Private Billing', taxId: 'TAX999' },
      subtotalAmount: '5000.00',
      totalAmount: '5500.00',
    };

    const mockVendorOrder = {
      id: f.vendorOrder1Id,
      vendorOrderNumber: 'VO1-123',
      customerOrderId: f.customerOrder1Id,
      vendorId: f.vendor1Id,
      branchId: f.branch1Id,
      fulfillmentStatus: 'PENDING_ACCEPTANCE',
      subtotalAmount: '1500.00',
      deliveryFeeAmount: '50.00',
      taxAmount: '50.00',
      discountAmount: '0.00',
      totalAmount: '1600.00',
      items: [{ id: 'item-1', itemTitleSnapshot: 'Widget A', quantity: '2' }],
    };

    const vendorDto = OrderRepository.toVendorOrderDto(mockVendorOrder, mockCustomerOrder);

    // Verified projections
    assert.equal(vendorDto.id, f.vendorOrder1Id);
    assert.equal(vendorDto.vendorOrderNumber, 'VO1-123');
    assert.equal(vendorDto.totalAmount, '1600.00', 'Vendor sees only vendor sub-total');
    assert.deepEqual(vendorDto.shippingAddressSnapshot, { addressLine1: '123 Customer Home', city: 'Delhi' });
    assert.equal(vendorDto.items.length, 1);

    // Verified privacy omissions
    assert.equal(vendorDto.billingAddressSnapshot, undefined, 'billingAddressSnapshot must be excluded');
    assert.equal(vendorDto.billingAddressId, undefined, 'billingAddressId must be excluded');
    assert.equal(vendorDto.shippingAddressId, undefined, 'shippingAddressId must be excluded');
    assert.equal(vendorDto.checkoutSessionId, undefined, 'checkoutSessionId must be excluded');
    assert.notEqual(vendorDto.totalAmount, '5500.00', 'Multi-vendor total must not leak');
  });

  // -------------------------------------------------------------------------
  // TEST 22: Cart and Checkout fine-grained RLS under onekeep_app
  // -------------------------------------------------------------------------
  test('22. Cart and Checkout RLS allows customer workflows while isolating cross-customer data', async () => {
    const f = await createTestFixtures();

    let cart1Id;
    let checkoutSess1Id;

    // Customer 1 context
    await runInAppTenantContext({ userId: f.customer1Id, userRole: 'CUSTOMER' }, async (client) => {
      // 1. Customer 1 can insert cart
      const cartRes = await client.query(`
        INSERT INTO carts (user_id, cart_token, status, expires_at)
        VALUES ($1, 'cart_tok_${Date.now()}', 'ACTIVE', now() + interval '30 days')
        RETURNING id;
      `, [f.customer1Id]);
      cart1Id = cartRes.rows[0].id;
      assert.ok(cart1Id, 'Customer 1 creates cart');

      // 2. Customer 1 adds item to cart
      const itemRes = await client.query(`
        INSERT INTO cart_items (cart_id, listing_variant_id, quantity, added_price, currency)
        VALUES ($1, $2, 2.000, 90.00, 'INR')
        RETURNING id;
      `, [cart1Id, f.listingVariant1Id]);
      assert.ok(itemRes.rows[0].id, 'Customer 1 adds item');

      // 3. Customer 1 creates checkout session
      const sessRes = await client.query(`
        INSERT INTO checkout_sessions (session_token, user_id, cart_id, fulfillment_type, subtotal_amount, delivery_fee_amount, tax_amount, discount_amount, total_amount, currency, status, expires_at)
        VALUES ('sess_tok_${Date.now()}', $1, $2, 'DELIVERY', 180.00, 20.00, 10.00, 0.00, 210.00, 'INR', 'PENDING', now() + interval '15 minutes')
        RETURNING id;
      `, [f.customer1Id, cart1Id]);
      checkoutSess1Id = sessRes.rows[0].id;
      assert.ok(checkoutSess1Id, 'Customer 1 creates checkout session');

      // 4. Customer 1 adds checkout item
      const coItemRes = await client.query(`
        INSERT INTO checkout_items (checkout_session_id, listing_variant_id, vendor_id, branch_id, quantity, unit_price, subtotal_amount, tax_amount, total_amount, currency, item_title_snapshot, vendor_sku_snapshot)
        VALUES ($1, $2, $3, $4, 2.000, 90.00, 180.00, 10.00, 190.00, 'INR', 'Widget', 'SKU-01')
        RETURNING id;
      `, [checkoutSess1Id, f.listingVariant1Id, f.vendor1Id, f.branch1Id]);
      assert.ok(coItemRes.rows[0].id, 'Customer 1 adds checkout item');
    });

    // Customer 2 context: strictly cannot access Customer 1's cart or session
    await runInAppTenantContext({ userId: f.customer2Id, userRole: 'CUSTOMER' }, async (client) => {
      const c1 = await client.query('SELECT id FROM carts WHERE id = $1', [cart1Id]);
      assert.equal(c1.rows.length, 0, 'Customer 2 cannot view Customer 1 cart');

      const items = await client.query('SELECT id FROM cart_items WHERE cart_id = $1', [cart1Id]);
      assert.equal(items.rows.length, 0, 'Customer 2 cannot view Customer 1 cart items');

      const sess = await client.query('SELECT id FROM checkout_sessions WHERE id = $1', [checkoutSess1Id]);
      assert.equal(sess.rows.length, 0, 'Customer 2 cannot view Customer 1 checkout session');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 23: Stock Reservation lifecycle & Background Reaper Worker under onekeep_app
  // -------------------------------------------------------------------------
  test('23. Stock reservations and reaper worker function securely under onekeep_app', async () => {
    const f = await createTestFixtures();
    let resId;

    // Customer 1 creates a stock reservation holding stock
    await runInAppTenantContext({ userId: f.customer1Id, userRole: 'CUSTOMER' }, async (client) => {
      const res = await client.query(`
        INSERT INTO stock_reservations (branch_id, listing_variant_id, quantity, reservation_status, checkout_session_id, user_id, expires_at)
        VALUES ($1, $2, 3.000, 'PENDING', gen_random_uuid(), $3, now() - interval '1 minute')
        RETURNING id;
      `, [f.branch1Id, f.listingVariant1Id, f.customer1Id]);
      resId = res.rows[0].id;
      assert.ok(resId, 'Stock reservation created');

      // Record reservation hold in inventory_movements
      const movRes = await client.query(`
        INSERT INTO inventory_movements (branch_id, listing_variant_id, movement_type, quantity_delta, balance_after_on_hand, balance_after_reserved, reference_document_type, reference_document_id, reason, performed_by_user_id)
        VALUES ($1, $2, 'RESERVATION_HOLD', 0.000, 100.000, 3.000, 'STOCK_RESERVATION', $3, 'Test Hold', $4)
        RETURNING id;
      `, [f.branch1Id, f.listingVariant1Id, resId, f.customer1Id]);
      assert.ok(movRes.rows[0].id, 'Inventory movement created');
    });

    // Reaper sweep executing as SYSTEM_WORKER
    await runInAppTenantContext({ userRole: 'SYSTEM_WORKER' }, async (client) => {
      // Find expired pending reservation
      const expired = await client.query(`
        SELECT id FROM stock_reservations 
        WHERE id = $1 AND reservation_status = 'PENDING' AND expires_at < now();
      `, [resId]);
      assert.equal(expired.rows.length, 1, 'Reaper finds expired reservation');

      // Reaper updates status to RELEASED_EXPIRED
      const updateRes = await client.query(`
        UPDATE stock_reservations 
        SET reservation_status = 'RELEASED_EXPIRED', released_at = now()
        WHERE id = $1 AND reservation_status = 'PENDING';
      `, [resId]);
      assert.equal(updateRes.rowCount, 1, 'Reaper transitions reservation to RELEASED_EXPIRED');

      // Reaper logs release movement
      const relMov = await client.query(`
        INSERT INTO inventory_movements (branch_id, listing_variant_id, movement_type, quantity_delta, balance_after_on_hand, balance_after_reserved, reference_document_type, reference_document_id, reason)
        VALUES ($1, $2, 'RESERVATION_RELEASE_EXPIRED', 0.000, 100.000, 0.000, 'STOCK_RESERVATION', $3, 'Expired reservation released by reaper')
        RETURNING id;
      `, [f.branch1Id, f.listingVariant1Id, resId]);
      assert.ok(relMov.rows[0].id, 'Reaper logs release movement');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 24: Policy write semantics WITH CHECK prevent cross-tenant spoofing
  // -------------------------------------------------------------------------
  test('24. Policy WITH CHECK prevents cross-tenant spoofing and data tampering', async () => {
    const f = await createTestFixtures();

    // 1. Vendor 1 attempts to insert order_items for Vendor 2's order
    await assert.rejects(
      async () => {
        await runInAppTenantContext({ vendorId: f.vendor1Id }, async (client) => {
          await client.query(`
            INSERT INTO order_items (vendor_order_id, listing_variant_id, quantity, unit_price, tax_rate, tax_amount, discount_amount, total_amount, currency, item_title_snapshot, vendor_sku_snapshot)
            VALUES ($1, $2, 1.000, 50.00, 0.00, 0.00, 0.00, 50.00, 'INR', 'Injected', 'SKU-HACK')
          `, [f.vendorOrder2Id, f.listingVariant1Id]);
        });
      },
      /violates row-level security policy/i,
      'Vendor 1 cannot insert order items for Vendor 2 order'
    );

    // 2. Vendor 1 attempts to reassign vendor_id on vendor_listings to Vendor 2 (rejected by WITH CHECK)
    await assert.rejects(
      async () => {
        await runInAppTenantContext({ vendorId: f.vendor1Id }, async (client) => {
          await client.query(
            'UPDATE vendor_listings SET vendor_id = $1 WHERE id = $2',
            [f.vendor2Id, f.listing1Id]
          );
        });
      },
      /violates row-level security policy/i,
      'Vendor 1 cannot reassign vendor_id to Vendor 2'
    );

    // 3. Customer 1 attempts to insert address for Customer 2
    await assert.rejects(
      async () => {
        await runInAppTenantContext({ userId: f.customer1Id, userRole: 'CUSTOMER' }, async (client) => {
          await client.query(`
            INSERT INTO user_addresses (user_id, recipient_name, recipient_phone, address_line1, city, state, postal_code, country_code, latitude, longitude, address_label)
            VALUES ($1, 'Tampered Address', '+919999999999', 'Evil Lane', 'Delhi', 'Delhi', '110001', 'IN', 28.6, 77.2, 'Tampered')
          `, [f.customer2Id]);
        });
      },
      /violates row-level security policy/i,
      'Customer 1 cannot insert address for Customer 2'
    );
  });

  // -------------------------------------------------------------------------
  // TEST 25: All 11 truly deferred tables remain in strict fail-closed default-deny
  // -------------------------------------------------------------------------
  test('25. All 11 truly deferred tables remain strictly inaccessible (fail-closed default deny)', async () => {
    const deferredTables = [
      'delivery_fee_rules',
      'import_jobs',
      'import_rows',
      'invoice_lines',
      'invoices',
      'payment_allocations',
      'payout_requests',
      'settlement_batches',
      'stock_transfer_items',
      'stock_transfers',
      'vendor_payout_accounts',
    ];

    // Under onekeep_app, each table must return 0 rows for SELECT and fail on INSERT
    await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
      for (const table of deferredTables) {
        const res = await client.query(`SELECT count(*) as cnt FROM ${table}`);
        assert.equal(parseInt(res.rows[0].cnt, 10), 0, `Deferred table ${table} must return 0 rows for customer`);
      }
    });

    await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000001' }, async (client) => {
      for (const table of deferredTables) {
        const res = await client.query(`SELECT count(*) as cnt FROM ${table}`);
        assert.equal(parseInt(res.rows[0].cnt, 10), 0, `Deferred table ${table} must return 0 rows for vendor`);
      }
    });
  });

  // -------------------------------------------------------------------------
  // TEST 26: vendor_compliance_documents RLS isolation & adjudication controls
  // -------------------------------------------------------------------------
  test('26. vendor_compliance_documents isolates vendor evidence and restricts adjudication to Core Admin', async () => {
    const f = await createTestFixtures();
    const docId = crypto.randomUUID();

    // 1. Vendor 1 uploads compliance document with status = 'SUBMITTED'
    await runInAppTenantContext({ vendorId: f.vendor1Id, userRole: 'VENDOR_OWNER' }, async (client) => {
      const res = await client.query(`
        INSERT INTO vendor_compliance_documents (id, vendor_id, document_type, document_identifier, status)
        VALUES ($1, $2, 'GSTIN_CERTIFICATE', '32AABCU9603R1ZM', 'SUBMITTED')
        RETURNING id, status;
      `, [docId, f.vendor1Id]);
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].status, 'SUBMITTED');
    });

    // 2. Vendor 1 can read its own document
    await runInAppTenantContext({ vendorId: f.vendor1Id, userRole: 'VENDOR_OWNER' }, async (client) => {
      const res = await client.query(`SELECT id FROM vendor_compliance_documents WHERE id = $1`, [docId]);
      assert.equal(res.rows.length, 1);
    });

    // 3. Vendor 2 CANNOT read Vendor 1's document (returns 0 rows)
    await runInAppTenantContext({ vendorId: f.vendor2Id, userRole: 'VENDOR_OWNER' }, async (client) => {
      const res = await client.query(`SELECT id FROM vendor_compliance_documents WHERE id = $1`, [docId]);
      assert.equal(res.rows.length, 0, 'Vendor 2 must not see Vendor 1 compliance document');
    });

    // 4. Anonymous / Public customer CANNOT read any compliance documents
    await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
      const res = await client.query(`SELECT id FROM vendor_compliance_documents WHERE id = $1`, [docId]);
      assert.equal(res.rows.length, 0, 'Public/customer must not see vendor compliance document');
    });

    // 5. Vendor 1 attempts to self-adjudicate status to 'VERIFIED' -> blocked by RLS
    await runInAppTenantContext({ vendorId: f.vendor1Id, userRole: 'VENDOR_OWNER' }, async (client) => {
      const res = await client.query(`
        UPDATE vendor_compliance_documents SET status = 'VERIFIED' WHERE id = $1
      `, [docId]);
      assert.equal(res.rowCount, 0, 'Vendor cannot self-adjudicate or update compliance document');
    });

    // 6. Vendor 1 attempts to insert with status = 'VERIFIED' -> violates WITH CHECK
    await assert.rejects(
      () => runInAppTenantContext({ vendorId: f.vendor1Id, userRole: 'VENDOR_OWNER' }, async (client) => {
        await client.query(`
          INSERT INTO vendor_compliance_documents (vendor_id, document_type, status)
          VALUES ($1, 'FSSAI_LICENSE', 'VERIFIED')
        `, [f.vendor1Id]);
      }),
      /violates row-level security policy/i,
      'Vendor cannot insert document directly in VERIFIED status'
    );

    // 7. Core Admin can read and adjudicate status to 'VERIFIED'
    await runInAppTenantContext({ userRole: 'CORE_ADMIN', isCoreAdmin: true }, async (client) => {
      const updateRes = await client.query(`
        UPDATE vendor_compliance_documents SET status = 'VERIFIED', verified_at = now() WHERE id = $1 RETURNING status;
      `, [docId]);
      assert.equal(updateRes.rows.length, 1);
      assert.equal(updateRes.rows[0].status, 'VERIFIED');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 27: compliance_rules governance & District Admin proposal isolation
  // -------------------------------------------------------------------------
  test('27. compliance_rules allows District Admin proposal while reserving approval strictly to Core Admin', async () => {
    const f = await createTestFixtures();
    const ruleId = crypto.randomUUID();

    // 1. Vendor cannot insert or modify compliance rules
    await assert.rejects(
      () => runInAppTenantContext({ vendorId: f.vendor1Id, userRole: 'VENDOR_OWNER' }, async (client) => {
        await client.query(`
          INSERT INTO compliance_rules (business_type, required_document_type, is_active, status)
          VALUES ('RETAIL', 'EVIL_DOC', true, 'ACTIVE')
        `);
      }),
      /violates row-level security policy/i,
      'Vendor cannot insert compliance rules'
    );

    // 2. District Admin can propose a rule for their district (status: 'PROPOSED', is_active: false)
    await runInAppTenantContext({ userRole: 'DISTRICT_ADMIN', districtCode: 'DELHI_CENTRAL' }, async (client) => {
      const res = await client.query(`
        INSERT INTO compliance_rules (id, business_type, district_jurisdiction_code, required_document_type, is_active, status)
        VALUES ($1, 'RESTAURANT', 'DELHI_CENTRAL', 'HEALTH_SAFETY_CERT', false, 'PROPOSED')
        RETURNING id, status;
      `, [ruleId]);
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].status, 'PROPOSED');
    });

    // 3. District Admin CANNOT propose a rule with is_active = true (violates WITH CHECK)
    await assert.rejects(
      () => runInAppTenantContext({ userRole: 'DISTRICT_ADMIN', districtCode: 'DELHI_CENTRAL' }, async (client) => {
        await client.query(`
          INSERT INTO compliance_rules (business_type, district_jurisdiction_code, required_document_type, is_active, status)
          VALUES ('RESTAURANT', 'DELHI_CENTRAL', 'UNAUTHORIZED_ACTIVE', true, 'ACTIVE')
        `);
      }),
      /violates row-level security policy/i,
      'District Admin cannot insert active compliance rules directly'
    );

    // 4. District Admin CANNOT update or approve rule
    await runInAppTenantContext({ userRole: 'DISTRICT_ADMIN', districtCode: 'DELHI_CENTRAL' }, async (client) => {
      const res = await client.query(`
        UPDATE compliance_rules SET is_active = true, status = 'ACTIVE' WHERE id = $1
      `, [ruleId]);
      assert.equal(res.rowCount, 0, 'District Admin cannot update or approve compliance rules');
    });

    // 5. Core Admin can approve rule (setting is_active = true, status = 'ACTIVE')
    await runInAppTenantContext({ userRole: 'CORE_ADMIN', isCoreAdmin: true }, async (client) => {
      const res = await client.query(`
        UPDATE compliance_rules SET is_active = true, status = 'ACTIVE' WHERE id = $1 RETURNING status, is_active;
      `, [ruleId]);
      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].status, 'ACTIVE');
      assert.equal(res.rows[0].is_active, true);
    });
  });

  // -------------------------------------------------------------------------
  // TEST 28: security_audit_logs immutability trigger & RLS read isolation
  // -------------------------------------------------------------------------
  test('28. security_audit_logs allows append-only inserts, blocks reads to non-admins, and prevents mutation at trigger level', async () => {
    const f = await createTestFixtures();
    const logId = crypto.randomUUID();

    // 1. Runtime role can insert audit log when actor_user_id matches current_app_user_id
    await runInAppTenantContext({ userRole: 'VENDOR_OWNER', vendorId: f.vendor1Id, userId: f.customer1Id }, async (client) => {
      const res = await client.query(`
        INSERT INTO security_audit_logs (id, actor_user_id, actor_role, action, target_entity_type, target_entity_id)
        VALUES ($1, $2, 'VENDOR_OWNER', 'VENDOR_TEST_ACTION', 'VENDOR', $3)
      `, [logId, f.customer1Id, f.vendor1Id]);
      assert.equal(res.rowCount, 1);
    });

    // 1b. Anti-forgery verification: non-admin cannot forge another user's actor_user_id
    await assert.rejects(
      () => runInAppTenantContext({ userRole: 'VENDOR_OWNER', vendorId: f.vendor1Id, userId: f.customer1Id }, async (client) => {
        await client.query(`
          INSERT INTO security_audit_logs (id, actor_user_id, actor_role, action, target_entity_type, target_entity_id)
          VALUES ($1, $2, 'CORE_ADMIN', 'FORGED_ADMIN_ACTION', 'VENDOR', $3)
        `, [crypto.randomUUID(), f.customer2Id, f.vendor1Id]);
      }),
      /violates row-level security policy for table "security_audit_logs"/i,
      'Forged actor_user_id must be strictly blocked by RLS'
    );

    // 2. Vendor cannot read audit logs (returns 0 rows)
    await runInAppTenantContext({ userRole: 'VENDOR_OWNER', vendorId: f.vendor1Id }, async (client) => {
      const res = await client.query(`SELECT id FROM security_audit_logs WHERE id = $1`, [logId]);
      assert.equal(res.rows.length, 0, 'Vendor cannot read security audit logs');
    });

    // 3. Customer cannot read audit logs (returns 0 rows)
    await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
      const res = await client.query(`SELECT id FROM security_audit_logs WHERE id = $1`, [logId]);
      assert.equal(res.rows.length, 0, 'Customer cannot read security audit logs');
    });

    // 4. Core Admin can read audit logs
    await runInAppTenantContext({ userRole: 'CORE_ADMIN', isCoreAdmin: true }, async (client) => {
      const res = await client.query(`SELECT id FROM security_audit_logs WHERE id = $1`, [logId]);
      assert.equal(res.rows.length, 1, 'Core Admin can read security audit logs');
    });

    // 5. UPDATE on security_audit_logs is rejected by permission under runtime role
    await assert.rejects(
      () => runInAppTenantContext({ userRole: 'CORE_ADMIN', isCoreAdmin: true }, async (client) => {
        await client.query(`UPDATE security_audit_logs SET action = 'MUTATED' WHERE id = $1`, [logId]);
      }),
      /permission denied/i,
      'UPDATE on security audit logs must be rejected by table permission for onekeep_app'
    );

    // 6. DELETE on security_audit_logs is rejected by permission under runtime role
    await assert.rejects(
      () => runInAppTenantContext({ userRole: 'CORE_ADMIN', isCoreAdmin: true }, async (client) => {
        await client.query(`DELETE FROM security_audit_logs WHERE id = $1`, [logId]);
      }),
      /permission denied/i,
      'DELETE on security audit logs must be rejected by table permission for onekeep_app'
    );

    // 7. Even if attempted via privileged connection, database trigger strictly prevents mutation
    await assert.rejects(
      () => pool.query(`UPDATE security_audit_logs SET action = 'MUTATED' WHERE id = $1`, [logId]),
      /Security audit log records are immutable/i,
      'UPDATE on security audit logs must be rejected by trigger'
    );

    await assert.rejects(
      () => pool.query(`DELETE FROM security_audit_logs WHERE id = $1`, [logId]),
      /Security audit log records are immutable/i,
      'DELETE on security audit logs must be rejected by trigger'
    );
  });

  // -------------------------------------------------------------------------
  // TEST 29: branch_operating_hours interval integrity and overlap prevention trigger
  // -------------------------------------------------------------------------
  test('29. branch_operating_hours database trigger enforces interval sequence and blocks overlapping hours', async () => {
    const f = await createTestFixtures();

    // 1. Invalid sequence (open_time >= close_time) is rejected by trigger
    await assert.rejects(
      () => pool.query(`
        INSERT INTO branch_operating_hours (branch_id, day_of_week, open_time, close_time)
        VALUES ($1, 1, '18:00:00', '09:00:00')
      `, [f.branch1Id]),
      /open_time .* must precede close_time/i,
      'Database trigger must reject open_time >= close_time'
    );

    // 2. Valid first interval succeeds
    const h1Res = await pool.query(`
      INSERT INTO branch_operating_hours (branch_id, day_of_week, open_time, close_time)
      VALUES ($1, 2, '09:00:00', '13:00:00')
      RETURNING id;
    `, [f.branch1Id]);
    assert.ok(h1Res.rows[0].id);

    // 3. Overlapping interval on same day is rejected by exclusion trigger
    await assert.rejects(
      () => pool.query(`
        INSERT INTO branch_operating_hours (branch_id, day_of_week, open_time, close_time)
        VALUES ($1, 2, '12:00:00', '17:00:00')
      `, [f.branch1Id]),
      /Overlapping operating hours detected/i,
      'Database trigger must reject overlapping interval on same day'
    );

    // 4. Non-overlapping afternoon shift on same day succeeds
    const h2Res = await pool.query(`
      INSERT INTO branch_operating_hours (branch_id, day_of_week, open_time, close_time)
      VALUES ($1, 2, '14:00:00', '18:00:00')
      RETURNING id;
    `, [f.branch1Id]);
    assert.ok(h2Res.rows[0].id);

    // 5. Boundary touching intervals on the same day (e.g. 18:00:00 to 22:00:00 meeting at 18:00:00) succeed
    const h3Res = await pool.query(`
      INSERT INTO branch_operating_hours (branch_id, day_of_week, open_time, close_time)
      VALUES ($1, 2, '18:00:00', '22:00:00')
      RETURNING id;
    `, [f.branch1Id]);
    assert.ok(h3Res.rows[0].id);

    // 6. Midnight shift partitioning across midnight boundary (Day 2: 22:00:00-23:59:59 and Day 3: 00:00:00-04:00:00)
    const h4Res = await pool.query(`
      INSERT INTO branch_operating_hours (branch_id, day_of_week, open_time, close_time)
      VALUES ($1, 2, '22:00:00', '23:59:59')
      RETURNING id;
    `, [f.branch1Id]);
    assert.ok(h4Res.rows[0].id);

    const h5Res = await pool.query(`
      INSERT INTO branch_operating_hours (branch_id, day_of_week, open_time, close_time)
      VALUES ($1, 3, '00:00:00', '04:00:00')
      RETURNING id;
    `, [f.branch1Id]);
    assert.ok(h5Res.rows[0].id);
  });

  // -------------------------------------------------------------------------
  // TEST 30: Part 5 POS Configurations & Reconciliations RLS Multi-Tenant Isolation
  // -------------------------------------------------------------------------
  test('30. pos_integration_configs and inventory_reconciliations enforce tenant isolation under onekeep_app', async () => {
    const f = await createTestFixtures();

    // 1. Insert pos_integration_config for vendor 1 as privileged session
    const cfgRes = await pool.query(`
      INSERT INTO pos_integration_configs (vendor_id, branch_id, provider_name, sync_mode)
      VALUES ($1, $2, 'PETPOOJA', 'WEBHOOK_PUSH')
      RETURNING id;
    `, [f.vendor1Id, f.branch1Id]);
    const cfgId = cfgRes.rows[0].id;

    // 2. Vendor 1 can read its own config
    await runInAppTenantContext({ userRole: 'VENDOR_OWNER', vendorId: f.vendor1Id }, async (client) => {
      const res = await client.query(`SELECT id FROM pos_integration_configs WHERE id = $1`, [cfgId]);
      assert.equal(res.rows.length, 1, 'Vendor 1 must see its own POS config');
    });

    // 3. Vendor 2 cannot read Vendor 1's config (returns 0 rows)
    await runInAppTenantContext({ userRole: 'VENDOR_OWNER', vendorId: f.vendor2Id }, async (client) => {
      const res = await client.query(`SELECT id FROM pos_integration_configs WHERE id = $1`, [cfgId]);
      assert.equal(res.rows.length, 0, 'Vendor 2 must NOT see Vendor 1 POS config');
    });

    // 4. Customer cannot read POS configs
    await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
      const res = await client.query(`SELECT id FROM pos_integration_configs WHERE id = $1`, [cfgId]);
      assert.equal(res.rows.length, 0, 'Customer must NOT see POS config');
    });
  });

  // -------------------------------------------------------------------------
  // TEST 31: Part 5 inventory_movements Ledger Immutability Trigger
  // -------------------------------------------------------------------------
  test('31. inventory_movements trigger strictly prevents UPDATE and DELETE mutations', async () => {
    const f = await createTestFixtures();

    // Insert a valid inventory movement as admin
    const movRes = await pool.query(`
      INSERT INTO inventory_movements (
        branch_id, listing_variant_id, movement_type, quantity_delta,
        balance_after_on_hand, balance_after_reserved, reference_document_type, reference_document_id
      ) VALUES (
        $1, $2, 'OPENING_BALANCE', 100.000, 100.000, 0.000, 'INITIAL_SETUP', 'INIT-01'
      ) RETURNING id;
    `, [f.branch1Id, f.listingVariant1Id]);
    const movId = movRes.rows[0].id;

    // Attempting to UPDATE movement must be blocked by database trigger
    await assert.rejects(
      () => pool.query(`UPDATE inventory_movements SET quantity_delta = 999.000 WHERE id = $1`, [movId]),
      /Inventory movement ledger entries are strictly immutable/i,
      'Database trigger must strictly reject UPDATE on inventory_movements'
    );

    // Attempting to DELETE movement must be blocked by database trigger
    await assert.rejects(
      () => pool.query(`DELETE FROM inventory_movements WHERE id = $1`, [movId]),
      /Inventory movement ledger entries are strictly immutable/i,
      'Database trigger must strictly reject DELETE on inventory_movements'
    );
  });

  // -------------------------------------------------------------------------
  // TEST 32: Part 5 inventory_balances Cross-Tenant Invariant Trigger
  // -------------------------------------------------------------------------
  test('32. inventory_balances trigger strictly prevents cross-tenant variant assignment', async () => {
    const f = await createTestFixtures();

    // Attempt to assign Vendor 1's listing variant to Vendor 2's branch
    await assert.rejects(
      () => pool.query(`
        INSERT INTO inventory_balances (branch_id, listing_variant_id, on_hand_qty, reserved_qty)
        VALUES ($1, $2, 50.000, 0.000)
      `, [f.branch3Id, f.variant1Id]), // branch3 is Vendor 2, variant1 is Vendor 1
      /Cross-tenant inventory balance invariant violation/i,
      'Database trigger must reject cross-tenant inventory balance row'
    );
  });

  // -------------------------------------------------------------------------
  // TEST 33: Part 5 stock_transfers Cross-Tenant Prevention Trigger
  // -------------------------------------------------------------------------
  test('33. stock_transfers trigger strictly prevents cross-tenant branch transfers', async () => {
    const f = await createTestFixtures();

    // Attempt transfer between Vendor 1 source branch and Vendor 2 target branch
    await assert.rejects(
      () => pool.query(`
        INSERT INTO stock_transfers (vendor_id, source_branch_id, target_branch_id, transfer_number, status)
        VALUES ($1, $2, $3, 'TRF-ILLEGAL-01', 'REQUESTED')
      `, [f.vendor1Id, f.branch1Id, f.branch3Id]), // branch3 belongs to Vendor 2!
      /Cross-tenant stock transfer violation/i,
      'Database trigger must reject stock transfer between different vendors'
    );
  });
});
