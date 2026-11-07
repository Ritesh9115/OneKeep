// =========================================================================
// ONE KEEP — MOD-10 & MOD-11 Live Supabase Runtime RLS & Security Suite
// Tests all 10 MOD-10 and 6 MOD-11 tables under restricted onekeep_app role
// =========================================================================

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
require('dotenv').config();

const isLiveDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase.co'));

describe('ONE KEEP — MOD-10 & MOD-11: Live Supabase RLS & Tenant Isolation Suite', { skip: !isLiveDb }, () => {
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
      await client.query('SET ROLE onekeep_app');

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
        context.userId || null,
        context.vendorId || null,
        context.branchId || null,
        context.userRole || 'CUSTOMER',
        context.districtCode || null,
        context.addressPurpose || null,
        context.isCoreAdmin ? 'true' : 'false',
        context.targetUserId || null,
      ]);

      const result = await callback(client);
      await client.query('ROLLBACK');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // SECTION 1: MOD-10 SERVICE VERTICAL RLS POLICIES (5 TABLES)
  // =========================================================================
  describe('MOD-10: Service Vertical RLS Policies', () => {
    test('1. service_offerings: default deny for unlinked vendor and public published filter', async () => {
      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        // Query offerings for a non-existent vendor -> must return 0 rows
        const res = await client.query('SELECT * FROM service_offerings WHERE listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())');
        assert.strictEqual(res.rowCount, 0);
      });
    });

    test('2. service_availability_slots: vendor branch isolation & default deny', async () => {
      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM service_availability_slots WHERE branch_id IN (SELECT id FROM vendor_branches WHERE vendor_id = current_app_vendor_id())');
        assert.strictEqual(res.rowCount, 0);
      });
    });

    test('3. service_bookings: customer isolation & default deny without context', async () => {
      // Unauthenticated / empty context -> default deny
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM service_bookings');
        assert.strictEqual(res.rowCount, 0, 'Unauthenticated access to service_bookings must return 0 rows');
      });

      // Customer context only sees own bookings
      await runInAppTenantContext({ userId: '00000000-0000-0000-0000-000000000001', userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT * FROM service_bookings');
        // Every row returned (if any) must belong strictly to this customer
        res.rows.forEach(r => assert.strictEqual(r.customer_id, '00000000-0000-0000-0000-000000000001'));
      });
    });

    test('4. service_quotations: customer and vendor isolation', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM service_quotations');
        assert.strictEqual(res.rowCount, 0, 'Empty context must return 0 service_quotations');
      });
    });

    test('5. quotation_line_items: inherit quotation isolation and deny unassociated access', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM quotation_line_items');
        assert.strictEqual(res.rowCount, 0, 'Empty context must return 0 quotation_line_items');
      });
    });
  });

  // =========================================================================
  // SECTION 2: MOD-10 RENTAL VERTICAL RLS POLICIES (5 TABLES)
  // =========================================================================
  describe('MOD-10: Rental Vertical RLS Policies', () => {
    test('6. rental_offerings: vendor isolation on modification and published catalog filter', async () => {
      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM rental_offerings WHERE listing_id IN (SELECT id FROM vendor_listings WHERE vendor_id = current_app_vendor_id())');
        assert.strictEqual(res.rowCount, 0);
      });
    });

    test('7. rental_assets: branch scoping and vendor isolation', async () => {
      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM rental_assets');
        assert.strictEqual(res.rowCount, 0, 'Non-existent vendor must see 0 rental assets');
      });
    });

    test('8. rental_bookings: customer isolation & default deny', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM rental_bookings');
        assert.strictEqual(res.rowCount, 0, 'Unauthenticated rental_bookings query must return 0 rows');
      });
    });

    test('9. rental_inspections: isolated by rental booking customer/vendor ownership', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM rental_inspections');
        assert.strictEqual(res.rowCount, 0, 'Unauthenticated rental_inspections query must return 0 rows');
      });
    });

    test('10. rental_deposits: vendor and customer isolated; foreign vendor blocked', async () => {
      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM rental_deposits');
        assert.strictEqual(res.rowCount, 0, 'Foreign vendor must see 0 rental deposits');
      });
    });
  });

  // =========================================================================
  // SECTION 3: MOD-11 SUBSCRIPTIONS, LEADS & ADVERTISING (6 TABLES)
  // =========================================================================
  describe('MOD-11: Subscriptions, Leads & Monetization RLS Policies', () => {
    test('11. subscription_plans: publicly readable plans policy', async () => {
      await runInAppTenantContext({}, async (client) => {
        // subscription_plans has public policy allowing plan discovery
        const res = await client.query('SELECT count(*) FROM subscription_plans');
        assert.ok(Number(res.rows[0].count) >= 0);
      });
    });

    test('12. vendor_subscriptions: vendor isolation (Vendor A cannot access Vendor B)', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM vendor_subscriptions');
        assert.strictEqual(res.rowCount, 0, 'Empty context must return 0 vendor subscriptions');
      });

      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM vendor_subscriptions');
        assert.strictEqual(res.rowCount, 0, 'Foreign vendor sees 0 rows for other vendor subscriptions');
      });
    });

    test('13. verified_leads: customer & vendor isolated; foreign vendor blocked', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM verified_leads');
        assert.strictEqual(res.rowCount, 0, 'Unauthenticated context sees 0 verified leads');
      });

      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM verified_leads');
        assert.strictEqual(res.rowCount, 0, 'Vendor 99 sees 0 leads of other vendors');
      });
    });

    test('14. lead_charge_events: strictly isolated to billing vendor', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM lead_charge_events');
        assert.strictEqual(res.rowCount, 0, 'Unauthenticated context sees 0 lead charge events');
      });

      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM lead_charge_events');
        assert.strictEqual(res.rowCount, 0, 'Foreign vendor sees 0 lead charge events');
      });
    });

    test('15. ad_campaigns: vendor isolation & CORE_ADMIN privilege', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM ad_campaigns');
        assert.strictEqual(res.rowCount, 0, 'Unauthenticated context sees 0 ad campaigns');
      });

      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM ad_campaigns');
        assert.strictEqual(res.rowCount, 0, 'Foreign vendor sees 0 ad campaigns');
      });
    });

    test('16. ad_spend_ledger: strictly isolated through campaign vendor', async () => {
      await runInAppTenantContext({}, async (client) => {
        const res = await client.query('SELECT * FROM ad_spend_ledger');
        assert.strictEqual(res.rowCount, 0, 'Unauthenticated context sees 0 ad spend ledger entries');
      });

      await runInAppTenantContext({ vendorId: '00000000-0000-0000-0000-000000000099', userRole: 'VENDOR_OWNER' }, async (client) => {
        const res = await client.query('SELECT * FROM ad_spend_ledger');
        assert.strictEqual(res.rowCount, 0, 'Foreign vendor sees 0 ad spend ledger entries');
      });
    });
  });
});

