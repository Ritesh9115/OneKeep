// =========================================================================
// ONE KEEP — Part 2 Phase One: Canonical District Master & User Address RLS
// =========================================================================

const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function main() {
  const client = await pool.connect();
  try {
    console.log('Beginning Part 2 Phase One Migration...');
    await client.query('BEGIN');

    // 1. Create platform_districts table
    console.log('1. Creating platform_districts table...');
    await client.query(`
      CREATE TABLE IF NOT EXISTS platform_districts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        district_code VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(150) NOT NULL,
        state VARCHAR(100) NOT NULL,
        country_code CHAR(2) NOT NULL DEFAULT 'IN',
        boundary_polygon geography(Polygon, 4326),
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now()
      );

      CREATE INDEX IF NOT EXISTS idx_platform_districts_state ON platform_districts(state);
      CREATE INDEX IF NOT EXISTS idx_platform_districts_is_active ON platform_districts(is_active);
    `);

    // 2. Seed canonical districts
    console.log('2. Seeding canonical platform districts...');
    await client.query(`
      INSERT INTO platform_districts (district_code, name, state, country_code, is_active)
      VALUES 
        ('DELHI_CENTRAL', 'Central Delhi', 'Delhi', 'IN', true),
        ('MUMBAI_SOUTH', 'South Mumbai', 'Maharashtra', 'IN', true),
        ('BANGALORE_URBAN', 'Bengaluru Urban', 'Karnataka', 'IN', true),
        ('HYDERABAD', 'Hyderabad', 'Telangana', 'IN', true),
        ('CHENNAI', 'Chennai', 'Tamil Nadu', 'IN', true),
        ('KOLKATA', 'Kolkata', 'West Bengal', 'IN', true),
        ('PUNE', 'Pune', 'Maharashtra', 'IN', true),
        ('AHMEDABAD', 'Ahmedabad', 'Gujarat', 'IN', true)
      ON CONFLICT (district_code) DO UPDATE 
      SET name = EXCLUDED.name, state = EXCLUDED.state, is_active = EXCLUDED.is_active, updated_at = now();
    `);

    // 3. Backfill unambiguous branches based on verified pin codes & city
    console.log('3. Backfilling unambiguous vendor branches...');
    const delhiRes = await client.query(`
      UPDATE vendor_branches
      SET district_jurisdiction_code = 'DELHI_CENTRAL'
      WHERE district_jurisdiction_code IS NULL
        AND postal_code IN ('110001', '110002')
        AND state = 'Delhi'
        AND city IN ('DELHI_CENTRAL', 'Delhi');
    `);
    console.log(`Backfilled ${delhiRes.rowCount} Delhi Central branches.`);

    const mumbaiRes = await client.query(`
      UPDATE vendor_branches
      SET district_jurisdiction_code = 'MUMBAI_SOUTH'
      WHERE district_jurisdiction_code IS NULL
        AND postal_code = '400001'
        AND state = 'Maharashtra'
        AND city = 'MUMBAI_SOUTH';
    `);
    console.log(`Backfilled ${mumbaiRes.rowCount} Mumbai South branches.`);

    // 4. Check for unresolved / unmapped branches
    const unresolvedRes = await client.query(`
      SELECT id, branch_code, city, state, postal_code
      FROM vendor_branches
      WHERE district_jurisdiction_code IS NULL;
    `);
    console.log(`Unresolved unmapped branches count: ${unresolvedRes.rowCount}`);
    if (unresolvedRes.rowCount > 0) {
      console.log('Unresolved branches exception list:');
      unresolvedRes.rows.forEach(r => console.log(`  - Branch ${r.branch_code} (ID: ${r.id}): city='${r.city}', state='${r.state}', postal_code='${r.postal_code}'`));
    }

    // 5. Add foreign key constraints
    console.log('5. Adding foreign key constraints to platform_districts...');
    await client.query(`
      ALTER TABLE vendor_branches
        DROP CONSTRAINT IF EXISTS fk_vb_district_jurisdiction;
      ALTER TABLE vendor_branches
        ADD CONSTRAINT fk_vb_district_jurisdiction
        FOREIGN KEY (district_jurisdiction_code)
        REFERENCES platform_districts(district_code)
        ON DELETE RESTRICT;

      ALTER TABLE user_platform_roles
        DROP CONSTRAINT IF EXISTS fk_upr_district_jurisdiction;
      ALTER TABLE user_platform_roles
        ADD CONSTRAINT fk_upr_district_jurisdiction
        FOREIGN KEY (district_jurisdiction_code)
        REFERENCES platform_districts(district_code)
        ON DELETE RESTRICT;
    `);

    // 6. Configure RLS and permissions on platform_districts
    console.log('6. Enabling RLS and grants on platform_districts...');
    await client.query(`
      ALTER TABLE platform_districts ENABLE ROW LEVEL SECURITY;

      DROP POLICY IF EXISTS platform_districts_public_select ON platform_districts;
      CREATE POLICY platform_districts_public_select ON platform_districts
        FOR SELECT TO onekeep_app
        USING (is_active = true OR current_app_user_role() = 'CORE_ADMIN');

      DROP POLICY IF EXISTS platform_districts_admin_mutate ON platform_districts;
      CREATE POLICY platform_districts_admin_mutate ON platform_districts
        FOR ALL TO onekeep_app
        USING (current_app_user_role() = 'CORE_ADMIN')
        WITH CHECK (current_app_user_role() = 'CORE_ADMIN');

      GRANT SELECT, INSERT, UPDATE, DELETE ON platform_districts TO onekeep_app;
    `);

    // 7. Tighten user_addresses RLS policy
    console.log('7. Tightening user_addresses RLS policy with explicit purpose allowlist...');
    await client.query(`DROP POLICY IF EXISTS user_addresses_isolation ON user_addresses;`);
    await client.query(`
      CREATE POLICY user_addresses_isolation ON user_addresses
        FOR ALL TO onekeep_app
        USING (
          user_id = current_app_user_id()
          OR (
            current_app_user_role() = 'CORE_ADMIN'
            AND NULLIF(current_setting('app.address_access_purpose', true), '') IN (
              'FRAUD_INVESTIGATION',
              'DISPUTE_RESOLUTION',
              'STATUTORY_COMPLIANCE',
              'SUPPORT_ESCALATION'
            )
            AND (
              NULLIF(current_setting('app.address_target_user_id', true), '') IS NULL
              OR user_id = NULLIF(current_setting('app.address_target_user_id', true), '')::uuid
            )
          )
        )
        WITH CHECK (
          user_id = current_app_user_id()
          OR (
            current_app_user_role() = 'CORE_ADMIN'
            AND NULLIF(current_setting('app.address_access_purpose', true), '') IN (
              'FRAUD_INVESTIGATION',
              'DISPUTE_RESOLUTION',
              'STATUTORY_COMPLIANCE',
              'SUPPORT_ESCALATION'
            )
            AND (
              NULLIF(current_setting('app.address_target_user_id', true), '') IS NULL
              OR user_id = NULLIF(current_setting('app.address_target_user_id', true), '')::uuid
            )
          )
        );
    `);

    await client.query('COMMIT');
    console.log('Part 2 Phase One Migration completed successfully!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Migration failed, rolled back:', err);
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

