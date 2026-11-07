const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
require('dotenv').config();

const { SpatialRepository } = require('../src/repositories/SpatialRepository');
const ServiceBookingRepository = require('../src/repositories/ServiceBookingRepository');
const NotificationOutboxRepository = require('../src/repositories/NotificationOutboxRepository');

const isLiveDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase.co'));

describe('ONE KEEP — Real Supabase PostgreSQL Integration Suite', { skip: !isLiveDb }, () => {
  let pool;
  let prisma;

  before(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
    prisma = new PrismaClient({ adapter });
  });

  after(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
    if (pool) {
      await pool.end();
    }
  });

  // Helpers for generating valid test entities within a transaction
  async function createTestVendor(client, prefix = 'v') {
    const now = Date.now() + Math.floor(Math.random() * 1000000);
    const res = await client.query(`
      INSERT INTO vendors (legal_name, trade_name, slug, primary_contact_name, primary_contact_email, primary_contact_phone)
      VALUES ($1, $2, $3, 'Contact Person', $4, '+919876543210')
      RETURNING id;
    `, [`${prefix} Legal ${now}`, `${prefix} Trade ${now}`, `${prefix}-slug-${now}`, `contact-${now}@test.com`]);
    return res.rows[0].id;
  }

  async function createTestBranch(client, vendorId, lat = 28.6139, lng = 77.2090, prefix = 'br') {
    const now = Date.now() + Math.floor(Math.random() * 1000000);
    const res = await client.query(`
      INSERT INTO vendor_branches (
        vendor_id, branch_code, name, slug, phone_number, address_line1, city, state, postal_code, latitude, longitude
      ) VALUES ($1, $2, $3, $4, '+919876543210', '123 Market St', 'Delhi', 'Delhi', '110001', $5, $6)
      RETURNING id, ST_AsText(location_geog) as geog_text;
    `, [vendorId, `CODE-${now}`, `${prefix} Branch ${now}`, `${prefix}-branch-${now}`, lat, lng]);
    return res.rows[0];
  }

  async function createTestUser(client) {
    const now = Date.now() + Math.floor(Math.random() * 1000000);
    const res = await client.query(`
      INSERT INTO users (email) VALUES ($1) RETURNING id;
    `, [`user-${now}@test.com`]);
    return res.rows[0].id;
  }

  async function createTestProductHierarchy(client, vendorId) {
    const now = Date.now() + Math.floor(Math.random() * 1000000);
    const cat = await client.query(`
      INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id;
    `, [`Cat ${now}`, `cat-${now}`]);
    const categoryId = cat.rows[0].id;

    const prod = await client.query(`
      INSERT INTO catalog_products (category_id, canonical_title, slug) VALUES ($1, $2, $3) RETURNING id;
    `, [categoryId, `Product ${now}`, `prod-${now}`]);
    const productId = prod.rows[0].id;

    const list = await client.query(`
      INSERT INTO vendor_listings (vendor_id, category_id, catalog_product_id, title, slug)
      VALUES ($1, $2, $3, $4, $5) RETURNING id;
    `, [vendorId, categoryId, productId, `Listing ${now}`, `list-${now}`]);
    const listingId = list.rows[0].id;

    const variant = await client.query(`
      INSERT INTO listing_variants (listing_id, vendor_sku, variant_title, mrp, selling_price)
      VALUES ($1, $2, $3, 100.00, 90.00) RETURNING id;
    `, [listingId, `SKU-${now}`, 'Standard Pack']);
    const variantId = variant.rows[0].id;

    return { categoryId, productId, listingId, variantId };
  }

  async function createTestOrders(client, userId, vendorId, branchId, variantId) {
    const now = Date.now() + Math.floor(Math.random() * 1000000);
    const co = await client.query(`
      INSERT INTO customer_orders (order_number, user_id, shipping_address_snapshot, subtotal_amount, total_amount)
      VALUES ($1, $2, '{"city": "Delhi"}', 90.00, 90.00) RETURNING id;
    `, [`CO-${now}`, userId]);
    const customerOrderId = co.rows[0].id;

    const vo = await client.query(`
      INSERT INTO vendor_orders (
        vendor_order_number, customer_order_id, vendor_id, branch_id, subtotal_amount, total_amount, vendor_payout_amount
      ) VALUES ($1, $2, $3, $4, 90.00, 90.00, 81.00) RETURNING id;
    `, [`VO-${now}`, customerOrderId, vendorId, branchId]);
    const vendorOrderId = vo.rows[0].id;

    const oi = await client.query(`
      INSERT INTO order_items (
        vendor_order_id, listing_variant_id, quantity, unit_price, total_amount, item_title_snapshot, vendor_sku_snapshot
      ) VALUES ($1, $2, 1.000, 90.00, 90.00, 'Standard Pack', 'SKU-SNAPSHOT') RETURNING id;
    `, [vendorOrderId, variantId]);
    const orderItemId = oi.rows[0].id;

    return { customerOrderId, vendorOrderId, orderItemId };
  }

  // =========================================================================
  // 1. SCHEMA & PHYSICAL TABLE INTEGRITY
  // =========================================================================
  describe('1. Schema & Physical Table Integrity', () => {
    test('all 108 authoritative application tables exist in public schema', async () => {
      const res = await pool.query(`
        SELECT table_name 
        FROM information_schema.tables 
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE';
      `);
      const tableNames = new Set(res.rows.map(r => r.table_name));

      const expectedPart1Tables = [
        'users', 'auth_identities', 'auth_sessions', 'otp_challenges',
        'user_addresses', 'user_profiles', 'permissions', 'platform_roles',
        'platform_role_permissions', 'user_platform_roles', 'vendor_roles',
        'vendor_role_permissions', 'vendor_memberships', 'vendor_member_branch_scopes',
        'vendors', 'vendor_branches', 'branch_operating_hours', 'branch_temporary_closures',
        'categories', 'category_attribute_definitions', 'brands', 'catalog_products',
        'catalog_variants', 'product_identifiers', 'vendor_listings', 'listing_variants',
        'listing_attribute_values', 'media_assets', 'media_derivatives', 'catalog_product_media',
        'listing_media', 'inventory_balances', 'inventory_movements', 'stock_reservations',
        'stock_transfers', 'stock_transfer_items', 'import_jobs', 'import_rows'
      ];

      const expectedPart2Tables = [
        'carts', 'cart_items', 'checkout_sessions', 'checkout_items',
        'customer_orders', 'vendor_orders', 'order_items', 'order_status_history',
        'payment_intents', 'webhook_events', 'payment_allocations', 'refunds',
        'refund_items', 'return_requests', 'return_items', 'order_policy_snapshots',
        'grocery_substitutions', 'shipments', 'delivery_tasks', 'delivery_tracking_events',
        'delivery_fee_rules', 'invoices', 'invoice_lines', 'vendor_ledger_entries',
        'vendor_payout_accounts', 'settlement_batches', 'payout_requests'
      ];

      const expectedPart3Tables = [
        'restaurant_menus', 'restaurant_menu_items', 'menu_item_modifiers', 'modifier_options',
        'service_offerings', 'service_availability_slots', 'service_bookings', 'service_quotations',
        'quotation_line_items', 'rental_offerings', 'rental_assets', 'rental_bookings',
        'rental_inspections', 'rental_deposits', 'subscription_plans', 'vendor_subscriptions',
        'verified_leads', 'lead_charge_events', 'ad_campaigns', 'ad_spend_ledger'
      ];

      const expectedPart4Tables = [
        'social_posts', 'post_media', 'post_listing_tags', 'user_follows',
        'post_reactions', 'post_comments', 'hashtags', 'post_hashtags',
        'content_reports', 'moderation_actions', 'verified_reviews', 'review_responses',
        'vendor_conversations', 'conversation_messages', 'conversation_participants',
        'user_notifications', 'notification_preferences', 'transactional_outbox_events',
        'discovery_trending_snapshots', 'ai_interaction_sessions', 'ai_interaction_messages',
        'ai_tool_executions', 'ai_search_query_logs'
      ];

      for (const t of [...expectedPart1Tables, ...expectedPart2Tables, ...expectedPart3Tables, ...expectedPart4Tables]) {
        assert.ok(tableNames.has(t), `Expected table "${t}" to exist in PostgreSQL public schema`);
      }
    });

    test('monetary and quantity precision adhere strictly to architectural standards', async () => {
      const res = await pool.query(`
        SELECT table_name, column_name, data_type, numeric_precision, numeric_scale
        FROM information_schema.columns
        WHERE table_schema = 'public' AND (
          (table_name = 'inventory_balances' AND column_name IN ('on_hand_qty', 'reserved_qty')) OR
          (table_name = 'listing_variants' AND column_name IN ('selling_price', 'mrp')) OR
          (table_name = 'customer_orders' AND column_name IN ('total_amount')) OR
          (table_name = 'vendor_ledger_entries' AND column_name IN ('amount'))
        );
      `);

      for (const row of res.rows) {
        if (row.column_name.includes('qty')) {
          assert.equal(row.numeric_precision, 12, `Quantity ${row.table_name}.${row.column_name} precision should be 12`);
          assert.equal(row.numeric_scale, 3, `Quantity ${row.table_name}.${row.column_name} scale should be 3`);
        } else {
          assert.equal(row.numeric_precision, 12, `Monetary ${row.table_name}.${row.column_name} precision should be 12`);
          assert.equal(row.numeric_scale, 2, `Monetary ${row.table_name}.${row.column_name} scale should be 2`);
        }
      }
    });

    test('order_items foreign key to vendor_orders enforces ON DELETE RESTRICT', async () => {
      const res = await pool.query(`
        SELECT rc.delete_rule
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
        JOIN information_schema.referential_constraints rc ON tc.constraint_name = rc.constraint_name
        WHERE tc.table_schema = 'public' 
          AND tc.table_name = 'order_items' 
          AND kcu.column_name = 'vendor_order_id';
      `);
      assert.ok(res.rows.length > 0, 'Foreign key on order_items(vendor_order_id) exists');
      assert.equal(res.rows[0].delete_rule, 'RESTRICT', 'Deletion of vendor_order must be RESTRICTED to preserve history');
    });

    test('partial unique index on user_addresses prevents duplicate active default delivery addresses', async () => {
      const res = await pool.query(`
        SELECT indexdef FROM pg_indexes
        WHERE schemaname = 'public' 
          AND tablename = 'user_addresses' 
          AND indexname = 'uq_user_addresses_default_delivery';
      `);
      assert.ok(res.rows.length > 0, 'Partial unique index uq_user_addresses_default_delivery exists');
      assert.match(res.rows[0].indexdef, /WHERE.*is_default_delivery = true.*is_active = true/);
    });
  });

  // =========================================================================
  // 2. POSTGRESQL TRIGGERS & PROCEDURES
  // =========================================================================
  describe('2. Custom Database Functions & Integrity Triggers', () => {
    test('trg_check_branch_scope_tenant strictly blocks cross-tenant branch scopes', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorAId = await createTestVendor(client, 'VendorA');
        const vendorBId = await createTestVendor(client, 'VendorB');

        const branchB = await createTestBranch(client, vendorBId, 28.6139, 77.2090, 'BranchB');
        const userId = await createTestUser(client);

        const r = await client.query(`INSERT INTO vendor_roles (role_code, name) VALUES ($1, 'Manager') RETURNING id;`, [`MGR-${Date.now()}`]);
        const roleId = r.rows[0].id;

        const m = await client.query(`INSERT INTO vendor_memberships (user_id, vendor_id, vendor_role_id) VALUES ($1, $2, $3) RETURNING id;`, [userId, vendorAId, roleId]);
        const membershipId = m.rows[0].id;

        await client.query('SAVEPOINT sp1');
        let errorThrown = false;
        try {
          await client.query(`INSERT INTO vendor_member_branch_scopes (membership_id, branch_id) VALUES ($1, $2);`, [membershipId, branchB.id]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /Cross-tenant violation/i);
          await client.query('ROLLBACK TO SAVEPOINT sp1');
        }
        assert.ok(errorThrown, 'Database trigger MUST reject cross-tenant branch scope assignment');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('trg_check_vendor_order_branch_tenant strictly blocks vendor orders with mismatched branches', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorAId = await createTestVendor(client, 'VendorA2');
        const vendorBId = await createTestVendor(client, 'VendorB2');

        const branchB = await createTestBranch(client, vendorBId, 28.6139, 77.2090, 'BranchB2');
        const userId = await createTestUser(client);

        const co = await client.query(`
          INSERT INTO customer_orders (order_number, user_id, shipping_address_snapshot, subtotal_amount, total_amount)
          VALUES ($1, $2, '{"city": "Delhi"}', 100.00, 100.00) RETURNING id;
        `, [`CO-${Date.now()}`, userId]);
        const customerOrderId = co.rows[0].id;

        await client.query('SAVEPOINT sp2');
        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO vendor_orders (
              vendor_order_number, customer_order_id, vendor_id, branch_id, subtotal_amount, total_amount, vendor_payout_amount
            ) VALUES ($1, $2, $3, $4, 100.00, 100.00, 90.00);
          `, [`VO-${Date.now()}`, customerOrderId, vendorAId, branchB.id]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /Cross-tenant violation/i);
          await client.query('ROLLBACK TO SAVEPOINT sp2');
        }
        assert.ok(errorThrown, 'Database trigger MUST reject vendor order with branch belonging to another vendor');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('trg_prevent_ledger_entry_mutation prevents UPDATE and DELETE on immutable financial ledger', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'LedgerV');

        const entry = await client.query(`
          INSERT INTO vendor_ledger_entries (
            journal_batch_id, vendor_id, reference_type, reference_id, account_type, entry_type, amount, currency, description
          ) VALUES (
            gen_random_uuid(), $1, 'ORDER_PAYMENT', gen_random_uuid(), 'LIABILITY_VENDOR_PAYABLE', 'CREDIT', 500.00, 'INR', 'Payment credit'
          ) RETURNING id;
        `, [vendorId]);
        const entryId = entry.rows[0].id;

        await client.query('SAVEPOINT sp_upd');
        let updateBlocked = false;
        try {
          await client.query(`UPDATE vendor_ledger_entries SET amount = 999.00 WHERE id = $1;`, [entryId]);
        } catch (err) {
          updateBlocked = true;
          assert.match(err.message, /strictly immutable and cannot be updated or deleted/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_upd');
        }
        assert.ok(updateBlocked, 'Trigger MUST block UPDATE operations on ledger entries');

        await client.query('SAVEPOINT sp_del');
        let deleteBlocked = false;
        try {
          await client.query(`DELETE FROM vendor_ledger_entries WHERE id = $1;`, [entryId]);
        } catch (err) {
          deleteBlocked = true;
          assert.match(err.message, /strictly immutable and cannot be updated or deleted/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_del');
        }
        assert.ok(deleteBlocked, 'Trigger MUST block DELETE operations on ledger entries');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });
  });

  // =========================================================================
  // 3. INVENTORY & RESERVATION INVARIANTS
  // =========================================================================
  describe('3. Inventory Concurrency, Balances & Check Constraints', () => {
    test('database CHECK constraints prevent negative inventory and reserved > on_hand', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'InvVendor');
        const branch = await createTestBranch(client, vendorId, 28.6139, 77.2090, 'InvBr');
        const { variantId } = await createTestProductHierarchy(client, vendorId);

        // Attempt 1: on_hand_qty < 0
        await client.query('SAVEPOINT sp_neg');
        let negOnHandBlocked = false;
        try {
          await client.query(`
            INSERT INTO inventory_balances (branch_id, listing_variant_id, on_hand_qty, reserved_qty)
            VALUES ($1, $2, -5.000, 0.000);
          `, [branch.id, variantId]);
        } catch (err) {
          negOnHandBlocked = true;
          assert.match(err.message, /chk_ib_/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_neg');
        }
        assert.ok(negOnHandBlocked, 'Negative on_hand_qty must be blocked by CHECK constraint');

        // Attempt 2: reserved_qty > on_hand_qty
        await client.query('SAVEPOINT sp_over');
        let overReserveBlocked = false;
        try {
          await client.query(`
            INSERT INTO inventory_balances (branch_id, listing_variant_id, on_hand_qty, reserved_qty)
            VALUES ($1, $2, 5.000, 10.000);
          `, [branch.id, variantId]);
        } catch (err) {
          overReserveBlocked = true;
          assert.match(err.message, /chk_ib_/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_over');
        }
        assert.ok(overReserveBlocked, 'reserved_qty > on_hand_qty must be blocked by CHECK constraint');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('atomic stock reservation, hold audit record, and safe cancellation work in live transactions', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'ResVendor');
        const branch = await createTestBranch(client, vendorId, 28.6139, 77.2090, 'ResBr');
        const { variantId } = await createTestProductHierarchy(client, vendorId);

        // Balance: on_hand = 10, reserved = 0
        await client.query(`
          INSERT INTO inventory_balances (branch_id, listing_variant_id, on_hand_qty, reserved_qty)
          VALUES ($1, $2, 10.000, 0.000);
        `, [branch.id, variantId]);

        // 1. Atomic reservation of 4 units
        const reserveRes = await client.query(`
          UPDATE inventory_balances
          SET reserved_qty = reserved_qty + 4.000, updated_at = NOW()
          WHERE branch_id = $1 AND listing_variant_id = $2 AND (on_hand_qty - reserved_qty) >= 4.000
          RETURNING on_hand_qty, reserved_qty;
        `, [branch.id, variantId]);
        assert.equal(reserveRes.rowCount, 1, 'Reservation update must succeed');
        assert.equal(Number(reserveRes.rows[0].reserved_qty), 4.000);

        // Record movement hold
        await client.query(`
          INSERT INTO inventory_movements (
            branch_id, listing_variant_id, movement_type, quantity_delta, balance_after_on_hand, balance_after_reserved, reference_document_type
          ) VALUES ($1, $2, 'RESERVATION_HOLD', 0.000, 10.000, 4.000, 'CHECKOUT_HOLD');
        `, [branch.id, variantId]);

        // 2. Try reserving 8 units when only 6 available (10 - 4 = 6) -> Must match 0 rows
        const overReserveRes = await client.query(`
          UPDATE inventory_balances
          SET reserved_qty = reserved_qty + 8.000, updated_at = NOW()
          WHERE branch_id = $1 AND listing_variant_id = $2 AND (on_hand_qty - reserved_qty) >= 8.000
          RETURNING on_hand_qty, reserved_qty;
        `, [branch.id, variantId]);
        assert.equal(overReserveRes.rowCount, 0, 'Oversell attempt must update 0 rows atomically');

        // 3. Cancel and release 4 units
        const releaseRes = await client.query(`
          UPDATE inventory_balances
          SET reserved_qty = reserved_qty - 4.000, updated_at = NOW()
          WHERE branch_id = $1 AND listing_variant_id = $2 AND reserved_qty >= 4.000
          RETURNING on_hand_qty, reserved_qty;
        `, [branch.id, variantId]);
        assert.equal(releaseRes.rowCount, 1, 'Release update must succeed');
        assert.equal(Number(releaseRes.rows[0].reserved_qty), 0.000);
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });
  });

  // =========================================================================
  // 4. ORDERS, DEDUPLICATION & LEDGER UNIQUENESS
  // =========================================================================
  describe('4. Orders, Payments, Deduplication & Ledger Idempotency', () => {
    test('order items deletion restriction blocks parent order deletion', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'DelOrderV');
        const branch = await createTestBranch(client, vendorId);
        const userId = await createTestUser(client);
        const { variantId } = await createTestProductHierarchy(client, vendorId);
        const { vendorOrderId } = await createTestOrders(client, userId, vendorId, branch.id, variantId);

        await client.query('SAVEPOINT sp_del_order');
        let deleteBlocked = false;
        try {
          await client.query(`DELETE FROM vendor_orders WHERE id = $1;`, [vendorOrderId]);
        } catch (err) {
          deleteBlocked = true;
          assert.match(err.message, /violates foreign key constraint.*order_items/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_del_order');
        }
        assert.ok(deleteBlocked, 'Deletion of vendor_order must be blocked by order_items RESTRICT foreign key');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('delivery_tracking_events rejects duplicate (delivery_task_id, provider_event_id)', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'DelTaskV');
        const branch = await createTestBranch(client, vendorId);
        const userId = await createTestUser(client);
        const { variantId } = await createTestProductHierarchy(client, vendorId);
        const { vendorOrderId } = await createTestOrders(client, userId, vendorId, branch.id, variantId);

        const sh = await client.query(`
          INSERT INTO shipments (shipment_number, vendor_order_id, status)
          VALUES ($1, $2, 'PREPARED') RETURNING id;
        `, [`SH-${Date.now()}`, vendorOrderId]);
        const shipmentId = sh.rows[0].id;

        const dt = await client.query(`
          INSERT INTO delivery_tasks (
            task_number, shipment_id, branch_id, provider_name, task_status,
            pickup_address_snapshot, drop_address_snapshot, delivery_fee_charged
          ) VALUES ($1, $2, $3, 'SHADOWFAX', 'ASSIGNED', '{"city": "Delhi"}', '{"city": "Delhi"}', 50.00) RETURNING id;
        `, [`TASK-${Date.now()}`, shipmentId, branch.id]);
        const taskId = dt.rows[0].id;

        const providerEventId = `EVENT-${Date.now()}`;

        // Insert first tracking event
        await client.query(`
          INSERT INTO delivery_tracking_events (
            delivery_task_id, provider_event_id, event_type, status, event_timestamp
          ) VALUES ($1, $2, 'LOCATION_PING', 'IN_TRANSIT', NOW());
        `, [taskId, providerEventId]);

        // Attempt duplicate tracking event with same provider_event_id
        await client.query('SAVEPOINT sp_dup_event');
        let duplicateBlocked = false;
        try {
          await client.query(`
            INSERT INTO delivery_tracking_events (
              delivery_task_id, provider_event_id, event_type, status, event_timestamp
            ) VALUES ($1, $2, 'LOCATION_PING', 'IN_TRANSIT', NOW());
          `, [taskId, providerEventId]);
        } catch (err) {
          duplicateBlocked = true;
          assert.match(err.message, /uq_dte_task_provider_event/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_dup_event');
        }
        assert.ok(duplicateBlocked, 'Composite unique constraint MUST reject duplicate tracking events');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('vendor_ledger_entries enforces unique composite constraint preventing double posting', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'LedgerUqV');
        const orderId = 'a0000000-0000-0000-0000-000000000001';

        // First posting
        await client.query(`
          INSERT INTO vendor_ledger_entries (
            journal_batch_id, vendor_id, reference_type, reference_id, account_type, entry_type, amount, currency, description
          ) VALUES (
            gen_random_uuid(), $1, 'ORDER_PAYMENT', $2, 'LIABILITY_VENDOR_PAYABLE', 'CREDIT', 250.00, 'INR', 'First post'
          );
        `, [vendorId, orderId]);

        // Second posting with identical vendor, referenceType, referenceId, accountType, entryType
        await client.query('SAVEPOINT sp_dup_ledger');
        let duplicateBlocked = false;
        try {
          await client.query(`
            INSERT INTO vendor_ledger_entries (
              journal_batch_id, vendor_id, reference_type, reference_id, account_type, entry_type, amount, currency, description
            ) VALUES (
              gen_random_uuid(), $1, 'ORDER_PAYMENT', $2, 'LIABILITY_VENDOR_PAYABLE', 'CREDIT', 250.00, 'INR', 'Duplicate post'
            );
          `, [vendorId, orderId]);
        } catch (err) {
          duplicateBlocked = true;
          assert.match(err.message, /uq_vle_vendor_ref_account_entry/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_dup_ledger');
        }
        assert.ok(duplicateBlocked, 'Composite constraint uq_vle_vendor_ref_account_entry MUST block duplicate posting');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('refund row locking using SELECT ... FOR UPDATE operates correctly in transaction', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const userId = await createTestUser(client);
        const co = await client.query(`
          INSERT INTO customer_orders (order_number, user_id, shipping_address_snapshot, subtotal_amount, total_amount, order_status)
          VALUES ($1, $2, '{"city": "Delhi"}', 300.00, 300.00, 'PLACED') RETURNING id;
        `, [`CO-LOCK-${Date.now()}`, userId]);
        const customerOrderId = co.rows[0].id;

        // Lock row with FOR UPDATE
        const lockRes = await client.query(`
          SELECT id, total_amount, order_status 
          FROM customer_orders 
          WHERE id = $1 
          FOR UPDATE;
        `, [customerOrderId]);
        assert.equal(lockRes.rowCount, 1, 'Row-level FOR UPDATE lock acquired successfully');
        assert.equal(Number(lockRes.rows[0].total_amount), 300.00);
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });
  });

  // =========================================================================
  // 5. GEOSPATIAL & POSTGIS
  // =========================================================================
  describe('5. PostGIS Geospatial Functionality & Triggers', () => {
    test('trg_sync_vendor_branch_location_geog automatically synchronizes coordinates to PostGIS geography Point', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'GeoVendor');

        // Insert with Delhi coordinates
        const branch = await createTestBranch(client, vendorId, 28.6139, 77.2090, 'GeoDelhi');
        assert.equal(branch.geog_text, 'POINT(77.209 28.6139)', 'Point coordinates must be (longitude, latitude)');

        // Update with Mumbai coordinates
        const bUpdate = await client.query(`
          UPDATE vendor_branches
          SET latitude = 19.0760, longitude = 72.8777
          WHERE id = $1
          RETURNING ST_AsText(location_geog) as geog_text;
        `, [branch.id]);

        assert.equal(bUpdate.rows[0].geog_text, 'POINT(72.8777 19.076)', 'Trigger must synchronize updated coordinates');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('PostGIS ST_DWithin and ST_Distance execute accurately on vendor branches', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'DistVendor');

        // Branch in Connaught Place, New Delhi (lat: 28.6315, lng: 77.2167)
        const branch = await createTestBranch(client, vendorId, 28.6315, 77.2167, 'CP');

        // Distance from India Gate (lat: 28.6129, lng: 77.2295) - approx 2.4 km
        const distRes = await client.query(`
          SELECT 
            id,
            ST_Distance(location_geog, ST_SetSRID(ST_MakePoint(77.2295, 28.6129), 4326)::geography) AS distance_meters
          FROM vendor_branches
          WHERE id = $1;
        `, [branch.id]);

        const distMeters = Math.round(Number(distRes.rows[0].distance_meters));
        assert.ok(distMeters > 2000 && distMeters < 3000, `Expected distance ~2.4km, got ${distMeters}m`);

        // Check ST_DWithin within 5km radius
        const within5km = await client.query(`
          SELECT id FROM vendor_branches
          WHERE id = $1 AND ST_DWithin(location_geog, ST_SetSRID(ST_MakePoint(77.2295, 28.6129), 4326)::geography, 5000);
        `, [branch.id]);
        assert.equal(within5km.rowCount, 1, 'CP branch must be within 5000m of India Gate');

        // Check ST_DWithin within 500m radius -> Should NOT match
        const within500m = await client.query(`
          SELECT id FROM vendor_branches
          WHERE id = $1 AND ST_DWithin(location_geog, ST_SetSRID(ST_MakePoint(77.2295, 28.6129), 4326)::geography, 500);
        `, [branch.id]);
        assert.equal(within500m.rowCount, 0, 'CP branch must NOT be within 500m of India Gate');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('GiST spatial index exists on vendor_branches.location_geog', async () => {
      const res = await pool.query(`
        SELECT indexname, indexdef FROM pg_indexes
        WHERE schemaname = 'public' 
          AND tablename = 'vendor_branches' 
          AND indexname = 'idx_vendor_branches_location_geog';
      `);
      assert.ok(res.rows.length > 0, 'Spatial index idx_vendor_branches_location_geog exists');
      assert.match(res.rows[0].indexdef, /USING gist/i, 'Index must use GiST access method');
    });
  });

  // =========================================================================
  // 6. RLS & ACCESS CONTROL
  // =========================================================================
  describe('6. Row Level Security & Database Role Verification', () => {
    test('all public application tables have Row Level Security enabled in PostgreSQL', async () => {
      const res = await pool.query(`
        SELECT tablename, rowsecurity
        FROM pg_tables
        WHERE schemaname = 'public' AND tablename != 'spatial_ref_sys';
      `);
      for (const row of res.rows) {
        assert.equal(row.rowsecurity, true, `Table "${row.tablename}" must have RLS enabled`);
      }
    });

    test('database connection user has rolbypassrls, documenting backend service role behavior', async () => {
      const res = await pool.query(`
        SELECT rolname, rolbypassrls 
        FROM pg_roles 
        WHERE rolname = current_user;
      `);
      assert.equal(res.rows[0].rolname, 'postgres');
      assert.equal(res.rows[0].rolbypassrls, true, 'User postgres in Supabase has rolbypassrls = true');
    });

    test('verifies public schema has active RLS policies protecting tenant data for runtime role', async () => {
      const res = await pool.query(`
        SELECT count(*)::int as policy_count
        FROM pg_policies
        WHERE schemaname = 'public';
      `);
      assert.ok(res.rows[0].policy_count >= 24, 'Active RLS policies exist in public schema');
    });
  });

  // =========================================================================
  // 7. PART 3 VERTICALS, CONSTRAINTS & TRIGGERS
  // =========================================================================
  describe('7. Part 3 Verticals, Exclusion Constraints & Cross-Tenant Triggers', () => {
    test('ex_rental_bookings_no_overlap exclusion constraint exists and uses btree_gist', async () => {
      const res = await pool.query(`
        SELECT conname, pg_get_constraintdef(c.oid) as condef
        FROM pg_constraint c
        JOIN pg_class t ON c.conrelid = t.oid
        WHERE t.relname = 'rental_bookings' AND c.conname = 'ex_rental_bookings_no_overlap';
      `);
      assert.ok(res.rows.length > 0, 'Exclusion constraint ex_rental_bookings_no_overlap exists');
      assert.match(res.rows[0].condef, /EXCLUDE USING gist/i, 'Must use GiST with btree_gist');
      assert.match(res.rows[0].condef, /rental_start_time.*rental_end_time/i, 'Must check start and end time range');
    });

    test('trg_check_service_booking_branch_tenant strictly blocks cross-tenant service bookings', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorAId = await createTestVendor(client, 'SvcVendorA');
        const vendorBId = await createTestVendor(client, 'SvcVendorB');
        const branchB = await createTestBranch(client, vendorBId);
        const userId = await createTestUser(client);

        const { listingId } = await createTestProductHierarchy(client, vendorAId);
        const so = await client.query(`
          INSERT INTO service_offerings (listing_id, pricing_model) VALUES ($1, 'FIXED') RETURNING id;
        `, [listingId]);
        const serviceOfferingId = so.rows[0].id;

        await client.query('SAVEPOINT sp_svc_tenant');
        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO service_bookings (
              booking_number, service_offering_id, vendor_id, branch_id, customer_id,
              scheduled_start_time, scheduled_end_time, agreed_price
            ) VALUES (
              $1, $2, $3, $4, $5, NOW() + interval '1 day', NOW() + interval '1 day 2 hours', 500.00
            );
          `, [`SB-${Date.now()}`, serviceOfferingId, vendorAId, branchB.id, userId]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /Cross-tenant violation/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_svc_tenant');
        }
        assert.ok(errorThrown, 'Database trigger MUST reject service booking with branch of another vendor');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('trg_check_rental_booking_branch_tenant strictly blocks cross-tenant rental bookings', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorAId = await createTestVendor(client, 'RentVendorA');
        const vendorBId = await createTestVendor(client, 'RentVendorB');
        const branchB = await createTestBranch(client, vendorBId);
        const userId = await createTestUser(client);

        const { listingId } = await createTestProductHierarchy(client, vendorAId);
        const ro = await client.query(`
          INSERT INTO rental_offerings (listing_id, rate_per_cycle) VALUES ($1, 100.00) RETURNING id;
        `, [listingId]);
        const rentalOfferingId = ro.rows[0].id;

        await client.query('SAVEPOINT sp_rent_tenant');
        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO rental_bookings (
              booking_number, rental_offering_id, vendor_id, branch_id, customer_id,
              rental_start_time, rental_end_time, rental_charge_amount, deposit_required_amount
            ) VALUES (
              $1, $2, $3, $4, $5, NOW() + interval '2 days', NOW() + interval '3 days', 200.00, 500.00
            );
          `, [`RB-${Date.now()}`, rentalOfferingId, vendorAId, branchB.id, userId]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /Cross-tenant violation/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_rent_tenant');
        }
        assert.ok(errorThrown, 'Database trigger MUST reject rental booking with branch of another vendor');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('chk_rd_escrow_amounts CHECK constraint prevents over-settlement of rental deposits', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const vendorId = await createTestVendor(client, 'EscrowVendor');
        const branch = await createTestBranch(client, vendorId);
        const userId = await createTestUser(client);
        const { listingId } = await createTestProductHierarchy(client, vendorId);

        const ro = await client.query(`
          INSERT INTO rental_offerings (listing_id, rate_per_cycle) VALUES ($1, 50.00) RETURNING id;
        `, [listingId]);
        const rentalOfferingId = ro.rows[0].id;

        const rb = await client.query(`
          INSERT INTO rental_bookings (
            booking_number, rental_offering_id, vendor_id, branch_id, customer_id,
            rental_start_time, rental_end_time, rental_charge_amount, deposit_required_amount
          ) VALUES (
            $1, $2, $3, $4, $5, NOW() + interval '10 days', NOW() + interval '11 days', 100.00, 1000.00
          ) RETURNING id;
        `, [`RB-DEP-${Date.now()}`, rentalOfferingId, vendorId, branch.id, userId]);
        const bookingId = rb.rows[0].id;

        // Held amount = 1000, attempt deducted (800) + refunded (400) = 1200 > 1000
        await client.query('SAVEPOINT sp_over_dep');
        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO rental_deposits (
              rental_booking_id, vendor_id, held_amount, deducted_amount, refunded_amount
            ) VALUES (
              $1, $2, 1000.00, 800.00, 400.00
            );
          `, [bookingId, vendorId]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /chk_rd_escrow_amounts/i);
          await client.query('ROLLBACK TO SAVEPOINT sp_over_dep');
        }
        assert.ok(errorThrown, 'CHECK constraint chk_rd_escrow_amounts MUST reject deposit settlement > held amount');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('service booking slot concurrency: prevents overbooking via row locking (SELECT ... FOR UPDATE)', async () => {
      const client = await pool.connect();
      let vendorId, branch, userId1, userId2, listingId, serviceOfferingId, slotId;
      try {
        await client.query('BEGIN');
        vendorId = await createTestVendor(client, 'SvcVendor');
        branch = await createTestBranch(client, vendorId);
        userId1 = await createTestUser(client);
        userId2 = await createTestUser(client);
        const hierarchy = await createTestProductHierarchy(client, vendorId);
        listingId = hierarchy.listingId;

        const so = await client.query(`
          INSERT INTO service_offerings (listing_id, pricing_model, duration_minutes, max_parallel_bookings)
          VALUES ($1, 'FIXED', 60, 1)
          RETURNING id;
        `, [listingId]);
        serviceOfferingId = so.rows[0].id;

        const slot = await client.query(`
          INSERT INTO service_availability_slots (
            service_offering_id, branch_id, day_of_week, start_time, end_time, slot_capacity, is_active
          ) VALUES ($1, $2, 1, '10:00:00', '11:00:00', 1, true)
          RETURNING id;
        `, [serviceOfferingId, branch.id]);
        slotId = slot.rows[0].id;
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        client.release();
        throw err;
      }
      client.release();

      const serviceRepo = new ServiceBookingRepository(prisma);
      const scheduledStart = new Date('2026-11-02T10:00:00.000Z');
      const scheduledEnd = new Date('2026-11-02T11:00:00.000Z');

      try {
        // Fire two concurrent booking requests simultaneously against slot capacity = 1
        const [res1, res2] = await Promise.allSettled([
          serviceRepo.requestServiceBooking({
            bookingNumber: `SB-CONC-A-${Date.now()}`,
            serviceOfferingId,
            vendorId,
            branchId: branch.id,
            customerId: userId1,
            slotId,
            scheduledStartTime: scheduledStart,
            scheduledEndTime: scheduledEnd,
            agreedPrice: '250.00',
          }),
          serviceRepo.requestServiceBooking({
            bookingNumber: `SB-CONC-B-${Date.now()}`,
            serviceOfferingId,
            vendorId,
            branchId: branch.id,
            customerId: userId2,
            slotId,
            scheduledStartTime: scheduledStart,
            scheduledEndTime: scheduledEnd,
            agreedPrice: '250.00',
          }),
        ]);

        const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
        const rejected = [res1, res2].filter((r) => r.status === 'rejected');

        assert.equal(fulfilled.length, 1, 'Exactly one concurrent booking request must succeed');
        assert.equal(rejected.length, 1, 'Exactly one concurrent booking request must be rejected');
        assert.match(rejected[0].reason.message, /Slot capacity exceeded/i);

        // Verify physical database state: exactly 1 booking exists for this slot
        const countRes = await pool.query(
          'SELECT count(*)::int AS count FROM service_bookings WHERE slot_id = $1::uuid',
          [slotId]
        );
        assert.equal(countRes.rows[0].count, 1, 'Physical database must contain exactly 1 booking row for slot');
      } finally {
        // Cleanup test data
        try {
          await pool.query('DELETE FROM service_bookings WHERE slot_id = $1::uuid', [slotId]);
          await pool.query('DELETE FROM service_availability_slots WHERE id = $1::uuid', [slotId]);
          await pool.query('DELETE FROM service_offerings WHERE id = $1::uuid', [serviceOfferingId]);
          await pool.query('DELETE FROM vendor_listings WHERE id = $1::uuid', [listingId]);
          await pool.query('DELETE FROM vendor_branches WHERE id = $1::uuid', [branch.id]);
          await pool.query('DELETE FROM vendors WHERE id = $1::uuid', [vendorId]);
          await pool.query('DELETE FROM users WHERE id IN ($1::uuid, $2::uuid)', [userId1, userId2]);
        } catch (_) {}
      }
    });
  });

  // =========================================================================
  // 8. PART 4: COMMUNITY, REVIEWS, MESSAGING, NOTIFICATIONS & AI
  // =========================================================================
  describe('8. Part 4: Community, Reviews, Messaging, Notifications & AI', () => {
    test('chk_uf_no_self_follow CHECK constraint strictly blocks self-following', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const userId = await createTestUser(client);

        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO user_follows (follower_user_id, following_user_id)
            VALUES ($1, $1);
          `, [userId]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /chk_uf_no_self_follow/i);
        }
        assert.ok(errorThrown, 'CHECK constraint chk_uf_no_self_follow MUST reject self-following');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('uq_uf_follower_user partial unique index strictly prevents duplicate user follows', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const userA = await createTestUser(client);
        const userB = await createTestUser(client);

        await client.query(`
          INSERT INTO user_follows (follower_user_id, following_user_id)
          VALUES ($1, $2);
        `, [userA, userB]);

        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO user_follows (follower_user_id, following_user_id)
            VALUES ($1, $2);
          `, [userA, userB]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /uq_uf_follower_user/i);
        }
        assert.ok(errorThrown, 'Unique index uq_uf_follower_user MUST prevent duplicate follow');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('chk_vr_rating_range CHECK constraint strictly blocks rating outside [1, 5]', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const user = await createTestUser(client);
        const vendor = await createTestVendor(client, 'RevVendor');

        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO verified_reviews (reviewer_user_id, vendor_id, review_type, rating_value)
            VALUES ($1, $2, 'VENDOR_EXPERIENCE', 6);
          `, [user, vendor]);
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /chk_vr_rating_range/i);
        }
        assert.ok(errorThrown, 'CHECK constraint chk_vr_rating_range MUST reject rating 6');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('trg_check_verified_review_vendor_match trigger blocks review with mismatched listing vendor', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const user = await createTestUser(client);
        const vendorA = await createTestVendor(client, 'RevVendorA');
        const vendorB = await createTestVendor(client, 'RevVendorB');
        const { listingId } = await createTestProductHierarchy(client, vendorB); // Listing belongs to vendor B!

        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO verified_reviews (
              reviewer_user_id, vendor_id, vendor_listing_id, review_type, rating_value
            ) VALUES (
              $1, $2, $3, 'VENDOR_EXPERIENCE', 5
            );
          `, [user, vendorA, listingId]); // Claimed vendor is vendor A!
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /Cross-tenant violation/i);
        }
        assert.ok(errorThrown, 'Trigger trg_check_verified_review_vendor_match MUST reject review with mismatched listing vendor');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('trg_check_conversation_branch_tenant trigger blocks conversation with mismatched branch vendor', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const user = await createTestUser(client);
        const vendorA = await createTestVendor(client, 'ConvVendorA');
        const vendorB = await createTestVendor(client, 'ConvVendorB');
        const branchB = await createTestBranch(client, vendorB); // Branch belongs to vendor B!

        let errorThrown = false;
        try {
          await client.query(`
            INSERT INTO vendor_conversations (
              conversation_number, customer_user_id, vendor_id, branch_id
            ) VALUES (
              $1, $2, $3, $4
            );
          `, [`CONV-TEST-${Date.now()}`, user, vendorA, branchB.id]); // Claimed vendor is vendor A!
        } catch (err) {
          errorThrown = true;
          assert.match(err.message, /Cross-tenant violation/i);
        }
        assert.ok(errorThrown, 'Trigger trg_check_conversation_branch_tenant MUST reject conversation with mismatched branch vendor');
      } finally {
        try { await client.query('ROLLBACK'); } catch (_) {}
        client.release();
      }
    });

    test('transactional_outbox_events concurrent worker claiming via SELECT ... FOR UPDATE SKIP LOCKED', async () => {
      const client = await pool.connect();
      const testIdemKey = `idem-outbox-test-${Date.now()}`;
      let eventId;

      try {
        const ins = await client.query(`
          INSERT INTO transactional_outbox_events (
            aggregate_type, aggregate_id, event_type, idempotency_key, payload, status, next_retry_at
          ) VALUES (
            'ORDER', gen_random_uuid(), 'order.dispatched', $1, '{"status": "dispatched"}'::jsonb, 'PENDING', NOW() - interval '1 minute'
          ) RETURNING id;
        `, [testIdemKey]);
        eventId = ins.rows[0].id;
      } finally {
        client.release();
      }

      const outboxRepo = new NotificationOutboxRepository(prisma);

      try {
        // Claim the event concurrently with worker ID
        const claimed = await outboxRepo.claimOutboxEvents({ batchSize: 10, claimedBy: 'worker-integration-test' });
        const target = claimed.find((c) => c.id === eventId);

        assert.ok(target, 'Worker must successfully claim pending outbox event');

        // Verify status in PostgreSQL transitioned to PROCESSING
        const checkRes = await pool.query(
          'SELECT status, claimed_by FROM transactional_outbox_events WHERE id = $1::uuid',
          [eventId]
        );
        assert.equal(checkRes.rows[0].status, 'PROCESSING');
        assert.equal(checkRes.rows[0].claimed_by, 'worker-integration-test');

        // Mark as published
        await outboxRepo.completeOutboxEvent({ eventId });
        const finalRes = await pool.query(
          'SELECT status, processed_at FROM transactional_outbox_events WHERE id = $1::uuid',
          [eventId]
        );
        assert.equal(finalRes.rows[0].status, 'PUBLISHED');
        assert.ok(finalRes.rows[0].processed_at, 'processed_at must be populated');
      } finally {
        try {
          await pool.query('DELETE FROM transactional_outbox_events WHERE id = $1::uuid', [eventId]);
        } catch (_) {}
      }
    });
  });
});
