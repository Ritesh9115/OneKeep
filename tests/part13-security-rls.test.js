// =========================================================================
// ONE KEEP — MOD-13 Live Supabase Runtime RLS & Security Suite
// Tests all 3 MOD-13 tables under restricted onekeep_app role:
// 1. user_notifications (recipient isolation)
// 2. notification_preferences (user ownership isolation)
// 3. transactional_outbox_events (insert-only for business transactions,
//    strict worker/admin isolation for queue consumption and mutation)
// =========================================================================

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Pool } = require('pg');
require('dotenv').config();

const isLiveDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase.co'));

describe('ONE KEEP — MOD-13: Live Supabase RLS & Tenant Isolation Suite', { skip: !isLiveDb }, () => {
  let pool;
  let userAId = crypto.randomUUID();
  let userBId = crypto.randomUUID();

  before(async () => {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
    });

    const userRes = await pool.query('SELECT id FROM users LIMIT 2');
    if (userRes.rows.length >= 2) {
      userAId = userRes.rows[0].id;
      userBId = userRes.rows[1].id;
    }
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
  // SUBDOMAIN 1: IN-APP USER NOTIFICATIONS RLS (user_notifications)
  // =========================================================================
  describe('user_notifications: Recipient Isolation & Access Control', () => {
    test('1. Recipient can insert and select their own notifications', async () => {
      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        const notifId = crypto.randomUUID();
        await client.query(`
          INSERT INTO user_notifications (id, recipient_user_id, notification_type, title, body, is_read, created_at)
          VALUES ($1, $2, 'ORDER_CONFIRMED', 'Order Confirmed', 'Your order is being prepared', false, NOW())
        `, [notifId, userAId]);

        const res = await client.query('SELECT id, recipient_user_id, title FROM user_notifications WHERE id = $1', [notifId]);
        assert.equal(res.rows.length, 1);
        assert.equal(res.rows[0].recipient_user_id, userAId);
      });
    });

    test('2. Tenant Isolation: Customer B cannot read Customer A notifications', async () => {
      const notifId = crypto.randomUUID();

      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        await client.query(`
          INSERT INTO user_notifications (id, recipient_user_id, notification_type, title, body, is_read, created_at)
          VALUES ($1, $2, 'PAYMENT_CAPTURED', 'Payment Received', 'Amount: ₹500', false, NOW())
        `, [notifId, userAId]);

        // In same context, Customer B queries for it
        await client.query("SELECT set_config('app.current_user_id', $1, true)", [userBId]);
        const crossRes = await client.query('SELECT id FROM user_notifications WHERE id = $1', [notifId]);
        assert.equal(crossRes.rows.length, 0, 'Customer B must not see Customer A notification');
      });
    });

    test('3. Cross-User Mutation Guard: Customer B cannot mark Customer A notification as read', async () => {
      const notifId = crypto.randomUUID();

      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        await client.query(`
          INSERT INTO user_notifications (id, recipient_user_id, notification_type, title, body, is_read, created_at)
          VALUES ($1, $2, 'SERVICE_BOOKING_CONFIRMED', 'Booking Confirmed', 'Service confirmed', false, NOW())
        `, [notifId, userAId]);

        // Switch to Customer B
        await client.query("SELECT set_config('app.current_user_id', $1, true)", [userBId]);
        const updateRes = await client.query('UPDATE user_notifications SET is_read = true WHERE id = $1', [notifId]);
        assert.equal(updateRes.rowCount, 0, 'Customer B update must affect 0 rows');
      });
    });

    test('4. Core Admin bypasses RLS and can inspect any user notification', async () => {
      const notifId = crypto.randomUUID();

      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        await client.query(`
          INSERT INTO user_notifications (id, recipient_user_id, notification_type, title, body, is_read, created_at)
          VALUES ($1, $2, 'DELIVERY_DELIVERED', 'Delivered', 'Delivered to your door', false, NOW())
        `, [notifId, userAId]);

        // Switch to Core Admin context
        await client.query("SELECT set_config('app.current_user_role', 'CORE_ADMIN', true)");
        await client.query("SELECT set_config('app.is_core_admin', 'true', true)");
        await client.query("SELECT set_config('app.current_user_id', $1, true)", [crypto.randomUUID()]);

        const adminRes = await client.query('SELECT id, recipient_user_id FROM user_notifications WHERE id = $1', [notifId]);
        assert.equal(adminRes.rows.length, 1);
        assert.equal(adminRes.rows[0].id, notifId);
      });
    });
  });

  // =========================================================================
  // SUBDOMAIN 2: NOTIFICATION PREFERENCES RLS (notification_preferences)
  // =========================================================================
  describe('notification_preferences: User Preference Isolation', () => {
    test('1. User can manage their own notification preferences', async () => {
      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        const prefId = crypto.randomUUID();
        await client.query(`
          INSERT INTO notification_preferences (id, user_id, channel, category, is_enabled, updated_at)
          VALUES ($1, $2, 'EMAIL', 'MARKETING', false, NOW())
        `, [prefId, userAId]);

        const res = await client.query('SELECT channel, category, is_enabled FROM notification_preferences WHERE id = $1', [prefId]);
        assert.equal(res.rows.length, 1);
        assert.equal(res.rows[0].is_enabled, false);
      });
    });

    test('2. Tenant Isolation: Customer B cannot read or alter Customer A preferences', async () => {
      const prefId = crypto.randomUUID();

      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        await client.query(`
          INSERT INTO notification_preferences (id, user_id, channel, category, is_enabled, updated_at)
          VALUES ($1, $2, 'SMS', 'ORDERS', true, NOW())
        `, [prefId, userAId]);

        // Switch to Customer B
        await client.query("SELECT set_config('app.current_user_id', $1, true)", [userBId]);

        const readRes = await client.query('SELECT id FROM notification_preferences WHERE id = $1', [prefId]);
        assert.equal(readRes.rows.length, 0, 'Customer B cannot read Customer A preferences');

        const updateRes = await client.query('UPDATE notification_preferences SET is_enabled = false WHERE id = $1', [prefId]);
        assert.equal(updateRes.rowCount, 0, 'Customer B cannot update Customer A preferences');
      });
    });
  });

  // =========================================================================
  // SUBDOMAIN 3: TRANSACTIONAL OUTBOX EVENTS RLS (transactional_outbox_events)
  // =========================================================================
  describe('transactional_outbox_events: Production RLS & Asymmetric Access Invariants', () => {
    test('1. Business transaction under onekeep_app (CUSTOMER) CAN enqueue PENDING outbox event', async () => {
      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        const eventId = crypto.randomUUID();
        const res = await client.query(`
          INSERT INTO transactional_outbox_events (
            id, aggregate_type, aggregate_id, event_type, idempotency_key, payload, status, attempt_count, max_attempts, next_retry_at, created_at
          ) VALUES (
            $1, 'ORDER', $2, 'ORDER_PLACED', $3, '{"orderId":"123"}', 'PENDING', 0, 5, NOW(), NOW()
          )
        `, [eventId, crypto.randomUUID(), `test_idemp_${crypto.randomUUID()}`]);

        assert.equal(res.rowCount, 1);
      });
    });

    test('2. Business transaction under onekeep_app CANNOT insert non-PENDING event (RLS check violation)', async () => {
      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        const eventId = crypto.randomUUID();
        await assert.rejects(
          async () => {
            await client.query(`
              INSERT INTO transactional_outbox_events (
                id, aggregate_type, aggregate_id, event_type, idempotency_key, payload, status, attempt_count, max_attempts, next_retry_at, created_at
              ) VALUES (
                $1, 'ORDER', $2, 'ORDER_PLACED', $3, '{"orderId":"123"}', 'PUBLISHED', 0, 5, NOW(), NOW()
              )
            `, [eventId, crypto.randomUUID(), `test_idemp_${crypto.randomUUID()}`]);
          },
          (err) => {
            assert.match(err.message, /violates row-level security policy|transactional_outbox_events/i);
            return true;
          }
        );
      });
    });

    test('3. Ordinary users (CUSTOMER/VENDOR) CANNOT read transactional outbox events', async () => {
      await runInAppTenantContext({ userId: userAId, userRole: 'CUSTOMER' }, async (client) => {
        const eventId = crypto.randomUUID();
        await client.query(`
          INSERT INTO transactional_outbox_events (
            id, aggregate_type, aggregate_id, event_type, idempotency_key, payload, status, attempt_count, max_attempts, next_retry_at, created_at
          ) VALUES (
            $1, 'PAYMENT', $2, 'PAYMENT_CAPTURED', $3, '{"paymentId":"p1"}', 'PENDING', 0, 5, NOW(), NOW()
          )
        `, [eventId, crypto.randomUUID(), `test_idemp_${crypto.randomUUID()}`]);

        // SELECT query should return 0 rows for CUSTOMER because SELECT is restricted to worker/admin
        const selectRes = await client.query('SELECT id FROM transactional_outbox_events WHERE id = $1', [eventId]);
        assert.equal(selectRes.rows.length, 0, 'Outbox queue must be completely invisible to customers');
      });
    });

    test('4. SYSTEM_WORKER role CAN select, claim, and update outbox events', async () => {
      await runInAppTenantContext({ userRole: 'SYSTEM_WORKER' }, async (client) => {
        const eventId = crypto.randomUUID();
        await client.query(`
          INSERT INTO transactional_outbox_events (
            id, aggregate_type, aggregate_id, event_type, idempotency_key, payload, status, attempt_count, max_attempts, next_retry_at, created_at
          ) VALUES (
            $1, 'SERVICE', $2, 'SERVICE_BOOKING_CONFIRMED', $3, '{"bookingId":"b1"}', 'PENDING', 0, 5, NOW(), NOW()
          )
        `, [eventId, crypto.randomUUID(), `test_idemp_${crypto.randomUUID()}`]);

        // SYSTEM_WORKER can read
        const selectRes = await client.query('SELECT id, status FROM transactional_outbox_events WHERE id = $1', [eventId]);
        assert.equal(selectRes.rows.length, 1);

        // SYSTEM_WORKER can update to PROCESSING
        const updateRes = await client.query(`
          UPDATE transactional_outbox_events 
          SET status = 'PROCESSING', claimed_by = 'worker-1', claimed_at = NOW() 
          WHERE id = $1 RETURNING id, status, claimed_by
        `, [eventId]);

        assert.equal(updateRes.rows.length, 1);
        assert.equal(updateRes.rows[0].status, 'PROCESSING');
        assert.equal(updateRes.rows[0].claimed_by, 'worker-1');
      });
    });

    test('5. CORE_ADMIN role CAN query outbox metrics and update dead-letter events', async () => {
      await runInAppTenantContext({ userRole: 'CORE_ADMIN', isCoreAdmin: true }, async (client) => {
        const eventId = crypto.randomUUID();
        await client.query(`
          INSERT INTO transactional_outbox_events (
            id, aggregate_type, aggregate_id, event_type, idempotency_key, payload, status, attempt_count, max_attempts, next_retry_at, created_at
          ) VALUES (
            $1, 'DELIVERY', $2, 'DELIVERY_DELIVERED', $3, '{"deliveryId":"d1"}', 'PENDING', 0, 5, NOW(), NOW()
          )
        `, [eventId, crypto.randomUUID(), `test_idemp_${crypto.randomUUID()}`]);

        const adminSelect = await client.query('SELECT id FROM transactional_outbox_events WHERE id = $1', [eventId]);
        assert.equal(adminSelect.rows.length, 1);

        // Transition to DEAD_LETTER and replay back to PENDING
        await client.query("UPDATE transactional_outbox_events SET status = 'DEAD_LETTER' WHERE id = $1", [eventId]);
        const replayRes = await client.query(`
          UPDATE transactional_outbox_events SET status = 'PENDING', attempt_count = 0 WHERE id = $1 RETURNING status
        `, [eventId]);
        assert.equal(replayRes.rows[0].status, 'PENDING');
      });
    });
  });
});
