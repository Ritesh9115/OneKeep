const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set');
  }

  const client = new Client({ connectionString });
  await client.connect();
  console.log('Connected to remote Supabase PostgreSQL');

  const migrationPath = path.join(
    __dirname,
    '../prisma/migrations/20261103210000_part9_restaurant_menus_and_kot/migration.sql'
  );
  const sql = fs.readFileSync(migrationPath, 'utf8');

  console.log('Executing migration 20261103210000_part9_restaurant_menus_and_kot...');
  await client.query(sql);
  console.log('SQL DDL successfully executed.');

  // Record migration in _prisma_migrations
  const migrationName = '20261103210000_part9_restaurant_menus_and_kot';
  const existing = await client.query(
    'SELECT id FROM "_prisma_migrations" WHERE migration_name = $1',
    [migrationName]
  );

  if (existing.rows.length === 0) {
    await client.query(
      `INSERT INTO "_prisma_migrations" (id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count)
       VALUES (gen_random_uuid(), 'part9_restaurant_menus_and_kot', NOW(), $1, NULL, NULL, NOW(), 1)`,
      [migrationName]
    );
    console.log(`Recorded ${migrationName} in _prisma_migrations.`);
  } else {
    console.log(`Migration ${migrationName} was already recorded.`);
  }

  await client.end();
  console.log('Migration completed successfully.');
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});

