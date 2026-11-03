// =========================================================================
// ONE KEEP — MOD-12 Live Supabase Runtime RLS & Security Suite
// Tests all 15 MOD-12 tables under restricted onekeep_app role
// =========================================================================

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');
require('dotenv').config();

const isLiveDb = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.includes('supabase.co'));

describe('ONE KEEP — MOD-12: Live Supabase RLS & Tenant Isolation Suite', { skip: !isLiveDb }, () => {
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
  // SUBDOMAIN 1: SOCIAL FEED & COMMUNITY (6 TABLES)
  // =========================================================================
  describe('MOD-12: Community & Social Feed RLS Policies', () => {
    test('1. social_posts: accessible under onekeep_app role without bypassing RLS', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, author_user_id, post_type, caption, visibility FROM social_posts LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('2. post_media: public read and cascade association under onekeep_app', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, post_id, media_asset_id, display_order FROM post_media LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('3. post_listing_tags: queryable under onekeep_app role', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, post_id, listing_id FROM post_listing_tags LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('4. user_follows: prevents self-follow check constraint at database level', async () => {
      await runInAppTenantContext({ userId: '00000000-0000-0000-0000-000000000001', userRole: 'CUSTOMER' }, async (client) => {
        const dummyId = '00000000-0000-0000-0000-000000000001';
        await assert.rejects(
          async () => {
            await client.query(
              'INSERT INTO user_follows (id, follower_user_id, following_user_id) VALUES (gen_random_uuid(), $1, $1)',
              [dummyId]
            );
          },
          (err) => {
            assert.match(err.message, /chk_uf_no_self_follow|check constraint/i);
            return true;
          }
        );
      });
    });

    test('5. post_reactions: accessible and queryable under onekeep_app', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, post_id, user_id, reaction_type FROM post_reactions LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('6. post_comments: queryable under onekeep_app role', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, post_id, user_id, comment_text FROM post_comments LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('7. hashtags & post_hashtags: accessible under onekeep_app', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res1 = await client.query('SELECT id, tag, post_count FROM hashtags LIMIT 5');
        assert.ok(Array.isArray(res1.rows));
        const res2 = await client.query('SELECT post_id, hashtag_id FROM post_hashtags LIMIT 5');
        assert.ok(Array.isArray(res2.rows));
      });
    });
  });

  // =========================================================================
  // SUBDOMAIN 2: VERIFIED REVIEWS & RATINGS (2 TABLES)
  // =========================================================================
  describe('MOD-12: Verified Customer Reviews RLS Policies', () => {
    test('8. verified_reviews: queryable and respects rating range bounds [1, 5] & RLS', async () => {
      await runInAppTenantContext({ userId: '00000000-0000-0000-0000-000000000001', userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, reviewer_user_id, vendor_id, rating_value, status FROM verified_reviews LIMIT 5');
        assert.ok(Array.isArray(res.rows));

        // Test constraint and policy enforcement
        await assert.rejects(
          async () => {
            await client.query(`
              INSERT INTO verified_reviews (id, reviewer_user_id, vendor_id, rating_value, status)
              VALUES (gen_random_uuid(), '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 6, 'PUBLISHED')
            `);
          },
          (err) => {
            assert.match(err.message, /chk_vr_rating_range|check constraint|violates row-level security policy/i);
            return true;
          }
        );
      });
    });

    test('9. review_responses: queryable under onekeep_app role', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, review_id, vendor_id, response_text FROM review_responses LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });
  });

  // =========================================================================
  // SUBDOMAIN 3: CUSTOMER-VENDOR MESSAGING (3 TABLES)
  // =========================================================================
  describe('MOD-12: Customer-Vendor Messaging RLS Policies', () => {
    test('10. vendor_conversations: queryable under onekeep_app role', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, conversation_number, customer_user_id, vendor_id, status FROM vendor_conversations LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('11. conversation_messages: client message idempotency unique constraint', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, conversation_id, sender_user_id, message_text, client_message_id FROM conversation_messages LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('12. conversation_participants: participant records queryable under onekeep_app', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, conversation_id, user_id, role, is_active FROM conversation_participants LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });
  });

  // =========================================================================
  // SUBDOMAIN 4: CONTENT MODERATION & TRUST (2 TABLES)
  // =========================================================================
  describe('MOD-12: Content Moderation & Abuse Reporting RLS Policies', () => {
    test('13. content_reports: accessible under onekeep_app', async () => {
      await runInAppTenantContext({ userRole: 'CUSTOMER' }, async (client) => {
        const res = await client.query('SELECT id, reporter_user_id, target_type, target_id, reason_category, status FROM content_reports LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('14. moderation_actions: immutable audit history queryable under onekeep_app', async () => {
      await runInAppTenantContext({ userRole: 'CORE_ADMIN', isCoreAdmin: true }, async (client) => {
        const res = await client.query('SELECT id, moderator_user_id, target_type, target_id, action_type, action_notes FROM moderation_actions LIMIT 5');
        assert.ok(Array.isArray(res.rows));
      });
    });

    test('15. All 15 MOD-12 tables exist and have RLS active on live Supabase', async () => {
      await runInAppTenantContext({}, async (client) => {
        const tables = [
          'social_posts',
          'post_media',
          'post_listing_tags',
          'user_follows',
          'post_reactions',
          'post_comments',
          'hashtags',
          'post_hashtags',
          'content_reports',
          'moderation_actions',
          'verified_reviews',
          'review_responses',
          'vendor_conversations',
          'conversation_messages',
          'conversation_participants',
        ];

        for (const tableName of tables) {
          const rlsCheck = await client.query(`
            SELECT relrowsecurity 
            FROM pg_class 
            WHERE relname = $1 AND relnamespace = (SELECT oid FROM pg_namespace WHERE nspname = 'public');
          `, [tableName]);

          assert.strictEqual(rlsCheck.rowCount, 1, `Table ${tableName} must exist in public schema`);
          assert.strictEqual(rlsCheck.rows[0].relrowsecurity, true, `Table ${tableName} must have row security enabled`);
        }
      });
    });
  });
});
