// =========================================================================
// WYNKIE — Apply Part 6 Carts, Checkout & Orders Migration
// =========================================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
require('dotenv').config();

async function run() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const migrationName = '20261103020000_part6_carts_checkout_and_orders';
  const sqlPath = path.join(__dirname, '../prisma/migrations', migrationName, 'migration.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  console.log(`Applying migration: ${migrationName}...`);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);

    // Record migration in _prisma_migrations
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');
    await client.query(`
      INSERT INTO _prisma_migrations (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
      VALUES ($1, $2, now(), $3, NULL, NULL, now(), 1)
      ON CONFLICT (id) DO NOTHING;
    `, [crypto.randomUUID(), checksum, migrationName]);

    await client.query('COMMIT');
    console.log(`Migration ${migrationName} successfully applied and recorded!`);

    // Verify columns
    const colsRes = await client.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
        AND table_name = 'cart_items'
        AND column_name IN ('branch_id', 'selected_options');
    `);
    console.log('Verified cart_items columns:', colsRes.rows);

    const cartColsRes = await client.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
        AND table_name = 'carts'
        AND column_name = 'last_activity_at';
    `);
    console.log('Verified carts columns:', cartColsRes.rows);

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  run().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { run };

