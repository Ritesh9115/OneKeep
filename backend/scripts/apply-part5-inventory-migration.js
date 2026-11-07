// =========================================================================
// ONE KEEP — Apply Part 5 Inventory, Stock Reservations, Transfers & POS Migration
// =========================================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
require('dotenv').config();

async function run() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const migrationName = '20261102200000_part5_inventory_transfers_and_pos';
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

    // Verify tables and columns
    const tablesRes = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
        AND table_name IN ('pos_integration_configs', 'pos_sync_events', 'inventory_reconciliations')
      ORDER BY table_name;
    `);
    console.log('Verified Part 5 tables created:', tablesRes.rows.map(r => r.table_name));

    const colsRes = await client.query(`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_schema = 'public' 
        AND table_name = 'inventory_balances'
        AND column_name IN ('transfer_reserved_qty', 'damaged_qty', 'in_transit_qty');
    `);
    console.log('Verified inventory_balances new columns:', colsRes.rows);

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

run();

