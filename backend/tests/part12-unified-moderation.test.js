// =========================================================================
// ONE KEEP — MOD-12: Unified Moderation & Immutable Audit Logging Test Suite
// Verifies:
// 1. applyModerationAction resolves previousState, newState, vendorId, branchId
// 2. Multi-target audit logging (SOCIAL_POST, POST_COMMENT, PRODUCT_REVIEW, CONVERSATION_MESSAGE)
// 3. PostgreSQL trigger trg_prevent_moderation_actions_mutation blocks UPDATE & DELETE
// =========================================================================

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
const SocialCommunityRepository = require('../src/repositories/SocialCommunityRepository');
require('dotenv').config();

const isLiveDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase.co'));

describe('ONE KEEP — MOD-12: Unified Moderation & Immutable Audit Logging', () => {
  describe('1. Repository-Level Unified Moderation Logging', () => {
    function createMockPrisma() {
      const records = {
        socialPost: [
          { id: 'post-100', moderationStatus: 'APPROVED', authorVendorId: 'vendor-uuid-1' },
        ],
        postComment: [
          { id: 'comment-200', moderationStatus: 'APPROVED' },
        ],
        verifiedReview: [
          { id: 'review-300', status: 'PUBLISHED', vendorId: 'vendor-uuid-2' },
        ],
        conversationMessage: [
          {
            id: 'msg-400',
            deletedAt: null,
            conversation: { vendorId: 'vendor-uuid-3', branchId: 'branch-uuid-3' },
          },
        ],
        contentReport: [
          { id: 'rep-500', status: 'PENDING' },
        ],
        moderationAction: [],
      };

      const mock = {
        socialPost: {
          findUnique: async ({ where }) => records.socialPost.find((p) => p.id === where.id) || null,
          update: async ({ where, data }) => {
            const p = records.socialPost.find((item) => item.id === where.id);
            if (p) Object.assign(p, data);
            return p;
          },
        },
        postComment: {
          findUnique: async ({ where }) => records.postComment.find((c) => c.id === where.id) || null,
          update: async ({ where, data }) => {
            const c = records.postComment.find((item) => item.id === where.id);
            if (c) Object.assign(c, data);
            return c;
          },
        },
        verifiedReview: {
          findUnique: async ({ where }) => records.verifiedReview.find((r) => r.id === where.id) || null,
          update: async ({ where, data }) => {
            const r = records.verifiedReview.find((item) => item.id === where.id);
            if (r) Object.assign(r, data);
            return r;
          },
        },
        conversationMessage: {
          findUnique: async ({ where }) => records.conversationMessage.find((m) => m.id === where.id) || null,
          update: async ({ where, data }) => {
            const m = records.conversationMessage.find((item) => item.id === where.id);
            if (m) Object.assign(m, data);
            return m;
          },
        },
        contentReport: {
          findUnique: async ({ where }) => records.contentReport.find((cr) => cr.id === where.id) || null,
          update: async ({ where, data }) => {
            const cr = records.contentReport.find((item) => item.id === where.id);
            if (cr) Object.assign(cr, data);
            return cr;
          },
        },
        moderationAction: {
          create: async ({ data }) => {
            const action = { id: `act-${Date.now()}`, ...data, createdAt: new Date() };
            records.moderationAction.push(action);
            return action;
          },
        },
        $transaction: async (fn) => fn(mock),
      };

      return { mock, records };
    }

    it('records previousState, newState, and vendorId for SOCIAL_POST', async () => {
      const { mock, records } = createMockPrisma();
      const repo = new SocialCommunityRepository(mock);

      const action = await repo.applyModerationAction({
        reportId: 'rep-500',
        moderatorUserId: 'mod-1',
        targetType: 'SOCIAL_POST',
        targetId: 'post-100',
        actionType: 'CONTENT_REMOVED',
        actionNotes: 'Spam post',
      });

      assert.equal(action.previousState, 'APPROVED');
      assert.equal(action.newState, 'REMOVED');
      assert.equal(action.vendorId, 'vendor-uuid-1');
      assert.equal(action.branchId, null);

      const post = records.socialPost.find((p) => p.id === 'post-100');
      assert.equal(post.moderationStatus, 'REMOVED');
      assert.ok(post.deletedAt);
    });

    it('records previousState, newState, vendorId, and branchId for CONVERSATION_MESSAGE', async () => {
      const { mock, records } = createMockPrisma();
      const repo = new SocialCommunityRepository(mock);

      const action = await repo.applyModerationAction({
        reportId: null,
        moderatorUserId: 'mod-1',
        targetType: 'CONVERSATION_MESSAGE',
        targetId: 'msg-400',
        actionType: 'CONTENT_REMOVED',
        actionNotes: 'Harassment in chat',
      });

      assert.equal(action.previousState, 'ACTIVE');
      assert.equal(action.newState, 'REMOVED');
      assert.equal(action.vendorId, 'vendor-uuid-3');
      assert.equal(action.branchId, 'branch-uuid-3');

      const msg = records.conversationMessage.find((m) => m.id === 'msg-400');
      assert.ok(msg.deletedAt);
    });

    it('records previousState and newState for PRODUCT_REVIEW', async () => {
      const { mock } = createMockPrisma();
      const repo = new SocialCommunityRepository(mock);

      const action = await repo.applyModerationAction({
        reportId: null,
        moderatorUserId: 'mod-1',
        targetType: 'PRODUCT_REVIEW',
        targetId: 'review-300',
        actionType: 'CONTENT_HIDDEN',
        actionNotes: 'Inappropriate language in review',
      });

      assert.equal(action.previousState, 'PUBLISHED');
      assert.equal(action.newState, 'HIDDEN');
      assert.equal(action.vendorId, 'vendor-uuid-2');
    });
  });

  describe('2. Live Supabase PostgreSQL Trigger: trg_prevent_moderation_actions_mutation', { skip: !isLiveDb }, () => {
    let pool;
    let existingUserId = null;

    before(async () => {
      pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 2,
      });
      const userRes = await pool.query('SELECT id FROM users LIMIT 1');
      if (userRes.rows.length > 0) {
        existingUserId = userRes.rows[0].id;
      }
    });

    after(async () => {
      if (pool) {
        await pool.end();
      }
    });

    it('enforces append-only immutable ledger: rejects UPDATE on moderation_actions', async () => {
      if (!existingUserId) return; // Skip if no users exist in database
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        // Create a dummy moderation action
        const insertRes = await client.query(`
          INSERT INTO moderation_actions (
            moderator_user_id,
            target_type,
            target_id,
            action_type,
            action_notes,
            previous_state,
            new_state
          ) VALUES (
            $1,
            'SOCIAL_POST',
            '00000000-0000-0000-0000-000000000002',
            'CONTENT_REMOVED',
            'Initial reason',
            'APPROVED',
            'REMOVED'
          ) RETURNING id;
        `, [existingUserId]);

        const actionId = insertRes.rows[0].id;

        // Attempt to UPDATE action_notes (Must fail due to trigger)
        await assert.rejects(
          async () => {
            await client.query(`
              UPDATE moderation_actions
              SET action_notes = 'Tampered notes'
              WHERE id = $1;
            `, [actionId]);
          },
          (err) => {
            return err.message.includes('moderation_actions is an immutable append-only audit ledger');
          }
        );

        await client.query('ROLLBACK');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    });

    it('enforces append-only immutable ledger: rejects DELETE on moderation_actions', async () => {
      if (!existingUserId) return; // Skip if no users exist in database
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const insertRes = await client.query(`
          INSERT INTO moderation_actions (
            moderator_user_id,
            target_type,
            target_id,
            action_type,
            action_notes,
            previous_state,
            new_state
          ) VALUES (
            $1,
            'SOCIAL_POST',
            '00000000-0000-0000-0000-000000000002',
            'WARNING_ISSUED',
            'Test warning',
            'APPROVED',
            'FLAGGED'
          ) RETURNING id;
        `, [existingUserId]);

        const actionId = insertRes.rows[0].id;

        // Attempt to DELETE the record (Must fail due to trigger)
        await assert.rejects(
          async () => {
            await client.query(`
              DELETE FROM moderation_actions
              WHERE id = $1;
            `, [actionId]);
          },
          (err) => {
            return err.message.includes('moderation_actions is an immutable append-only audit ledger');
          }
        );

        await client.query('ROLLBACK');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    });
  });
});
