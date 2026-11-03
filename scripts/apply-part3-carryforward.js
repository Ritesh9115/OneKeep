// =========================================================================
// ONE KEEP — Part 3 Carry-Forward Migration Applier
// Applies 20261102040000_part3_carry_forward_audit_rls_and_matrix
// =========================================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
require('dotenv').config();

const migrationDir = path.join(__dirname, '../prisma/migrations/20261102040000_part3_carry_forward_audit_rls_and_matrix');
const migrationSqlFile = path.join(migrationDir, 'migration.sql');
const migrationSql = fs.readFileSync(migrationSqlFile, 'utf8');
const checksum = crypto.createHash('sha256').update(migrationSql).digest('hex');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function main() {
  const client = await pool.connect();
  try {
    console.log('Beginning Part 3 Carry-Forward Migration...');
    await client.query('BEGIN');

    console.log('Executing migration SQL...');
    await client.query(migrationSql);

    console.log('Recording migration in _prisma_migrations...');
    await client.query(
      `INSERT INTO "_prisma_migrations" (
        id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count
      )
      SELECT 
        gen_random_uuid(),
        $1::varchar,
        now(),
        $2::varchar,
        NULL,
        NULL,
        now(),
        1
      WHERE NOT EXISTS (
        SELECT 1 FROM "_prisma_migrations" WHERE migration_name = $2::varchar
      );`,
      [checksum, '20261102040000_part3_carry_forward_audit_rls_and_matrix']
    );

    await client.query('COMMIT');
    console.log('✓ Part 3 Carry-Forward Migration applied and recorded successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main();

