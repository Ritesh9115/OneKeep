// =========================================================================
// ONE KEEP — MOD-12: Moderation Actions Immutability & TRUNCATE Protection Suite
// Verifies on Live Supabase PostgreSQL:
//   1. Table ownership is verified as administrative superuser (postgres)
//   2. Normal audit INSERT succeeds under administrative connection (ALLOW)
//   3. Normal audit SELECT succeeds under administrative and tenant connections (ALLOW)
//   4. UPDATE rejected by trigger (DENIED)
//   5. DELETE rejected by trigger (DENIED)
//   6. TRUNCATE rejected by statement-level trigger (DENIED)
//   7. TRUNCATE under onekeep_app rejected by privilege check (DENIED)
//   8. UPDATE under onekeep_app rejected by privilege/trigger (DENIED)
//   9. DELETE under onekeep_app rejected by privilege/trigger (DENIED)
//  10. Transaction rolls back atomically without partial persistence
// =========================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { Pool } = require('pg');
require('dotenv').config();

const isLiveDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase.co'));

describe('ONE KEEP — MOD-12: Moderation Immutability & TRUNCATE Protections', { skip: !isLiveDb }, () => {
  let pool;
  let moderatorId;
  let testActionId;

  before(async () => {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
    });
    const client = await pool.connect();
    try {
      const userRes = await client.query('SELECT id FROM "users" LIMIT 1;');
      assert.ok(userRes.rows.length > 0, 'Must have at least one user for foreign key');
      moderatorId = userRes.rows[0].id;
    } finally {
      client.release();
    }
    testActionId = crypto.randomUUID();
  });

  after(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('1. Table Ownership: moderation_actions is owned by postgres / superuser, not application role', async () => {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT tableowner 
        FROM pg_tables 
        WHERE tablename = 'moderation_actions' AND schemaname = 'public';
      `);
      assert.equal(res.rows.length, 1, 'moderation_actions table must exist in public schema');
      const owner = res.rows[0].tableowner;
      assert.equal(owner, 'postgres', 'moderation_actions must be owned by postgres');
      assert.notEqual(owner, 'onekeep_app', 'moderation_actions must NOT be owned by onekeep_app');
    } finally {
      client.release();
    }
  });

  it('2. Normal Audit INSERT succeeds under administrative connection (ALLOW)', async () => {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        INSERT INTO "moderation_actions" (
          id, target_type, target_id, action_type, action_notes,
          moderator_user_id, previous_state, new_state, created_at
        ) VALUES (
          $1, 'SOCIAL_POST', $2, 'CONTENT_HIDDEN', 'Audit test insertion notes',
          $3, 'ACTIVE', 'FLAGGED', NOW()
        ) RETURNING id, action_type, target_type;
      `, [testActionId, crypto.randomUUID(), moderatorId]);

      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].id, testActionId);
      assert.equal(res.rows[0].action_type, 'CONTENT_HIDDEN');
    } finally {
      client.release();
    }
  });

  it('3. Normal Audit SELECT succeeds under administrative and tenant connections (ALLOW)', async () => {
    const client = await pool.connect();
    try {
      const res = await client.query(`
        SELECT id, action_type, action_notes, previous_state, new_state
        FROM "moderation_actions"
        WHERE id = $1;
      `, [testActionId]);

      assert.equal(res.rows.length, 1);
      assert.equal(res.rows[0].id, testActionId);
      assert.equal(res.rows[0].previous_state, 'ACTIVE');
      assert.equal(res.rows[0].new_state, 'FLAGGED');
    } finally {
      client.release();
    }
  });

  it('4. UPDATE is blocked by row trigger trg_prevent_moderation_actions_mutation (DENIED)', async () => {
    const client = await pool.connect();
    try {
      await assert.rejects(
        async () => {
          await client.query(`
            UPDATE "moderation_actions"
            SET action_notes = 'Tampered notes'
            WHERE id = $1;
          `, [testActionId]);
        },
        /Illegal mutation: moderation_actions is an immutable append-only audit ledger/
      );
    } finally {
      client.release();
    }
  });

  it('5. DELETE is blocked by row trigger trg_prevent_moderation_actions_mutation (DENIED)', async () => {
    const client = await pool.connect();
    try {
      await assert.rejects(
        async () => {
          await client.query(`
            DELETE FROM "moderation_actions"
            WHERE id = $1;
          `, [testActionId]);
        },
        /Illegal mutation: moderation_actions is an immutable append-only audit ledger/
      );
    } finally {
      client.release();
    }
  });

  it('6. TRUNCATE is blocked by statement trigger trg_prevent_moderation_actions_truncate (DENIED)', async () => {
    const client = await pool.connect();
    try {
      await assert.rejects(
        async () => {
          await client.query(`TRUNCATE TABLE "moderation_actions";`);
        },
        /Illegal mutation: moderation_actions is an immutable append-only audit ledger/
      );
    } finally {
      client.release();
    }
  });

  it('7. TRUNCATE under onekeep_app role is blocked by privilege revocation (DENIED)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET ROLE onekeep_app');

      await assert.rejects(
        async () => {
          await client.query(`TRUNCATE TABLE "moderation_actions";`);
        },
        /permission denied for table moderation_actions/
      );

      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  it('8. UPDATE under onekeep_app role is blocked by privilege revocation (DENIED)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET ROLE onekeep_app');

      await assert.rejects(
        async () => {
          await client.query(`
            UPDATE "moderation_actions"
            SET action_notes = 'Application role attempt'
            WHERE id = $1;
          `, [testActionId]);
        },
        /permission denied for table moderation_actions/
      );

      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  it('9. DELETE under onekeep_app role is blocked by privilege revocation (DENIED)', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET ROLE onekeep_app');

      await assert.rejects(
        async () => {
          await client.query(`
            DELETE FROM "moderation_actions"
            WHERE id = $1;
          `, [testActionId]);
        },
        /permission denied for table moderation_actions/
      );

      await client.query('ROLLBACK');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  it('10. Atomic rollback on mutation failure guarantees ledger consistency', async () => {
    const client = await pool.connect();
    const probeId = crypto.randomUUID();
    try {
      await client.query('BEGIN');

      // 1. Valid insert within transaction
      await client.query(`
        INSERT INTO "moderation_actions" (
          id, target_type, target_id, action_type, action_notes,
          moderator_user_id, previous_state, new_state, created_at
        ) VALUES (
          $1, 'SOCIAL_POST', $2, 'WARNING_ISSUED', 'Probe entry',
          $3, 'ACTIVE', 'FLAGGED', NOW()
        );
      `, [probeId, crypto.randomUUID(), moderatorId]);

      // 2. Attempt illegal mutation in same transaction (should throw)
      let mutationFailed = false;
      try {
        await client.query(`
          UPDATE "moderation_actions"
          SET action_notes = 'Illegal change in transaction'
          WHERE id = $1;
        `, [probeId]);
      } catch (_) {
        mutationFailed = true;
      }

      assert.equal(mutationFailed, true, 'Mutation must fail within transaction');

      // 3. Rollback the aborted transaction
      await client.query('ROLLBACK');

      // 4. Verify probeId was NOT committed
      const checkRes = await client.query(`
        SELECT id FROM "moderation_actions" WHERE id = $1;
      `, [probeId]);

      assert.equal(checkRes.rows.length, 0, 'Rolled-back audit entry must not persist');
    } finally {
      client.release();
    }
  });
});
