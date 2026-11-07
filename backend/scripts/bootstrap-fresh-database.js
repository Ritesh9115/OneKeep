// =========================================================================
// ONE KEEP — Fresh Supabase Database Bootstrap Script
// Initializes required extensions, least-privilege role, and helper functions
// =========================================================================

const { Client } = require('pg');
require('dotenv').config();

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('DATABASE_URL is missing in environment.');
    process.exit(1);
  }

  const client = new Client({
    connectionString: dbUrl,
    ssl: { rejectUnauthorized: false },
  });

  try {
    await client.connect();
    console.log('Connected to PostgreSQL database.');

    console.log('1. Enabling required PostgreSQL extensions...');
    await client.query(`
      CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
      CREATE EXTENSION IF NOT EXISTS "pgcrypto";
      CREATE EXTENSION IF NOT EXISTS "postgis";
      CREATE EXTENSION IF NOT EXISTS "vector";
      CREATE EXTENSION IF NOT EXISTS "pg_trgm";
    `);
    console.log('Extensions verified (uuid-ossp, pgcrypto, postgis, vector, pg_trgm).');

    console.log('2. Provisioning runtime application role (onekeep_app)...');
    const roleCheck = await client.query(
      `SELECT 1 FROM pg_roles WHERE rolname = 'onekeep_app'`
    );
    if (roleCheck.rows.length === 0) {
      await client.query(`
        CREATE ROLE onekeep_app NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
      `);
      console.log('Created role onekeep_app.');
    } else {
      console.log('Role onekeep_app already exists.');
    }

    await client.query(`GRANT onekeep_app TO postgres;`);
    await client.query(`GRANT USAGE ON SCHEMA public TO onekeep_app;`);
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO onekeep_app;`);
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO onekeep_app;`);
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO onekeep_app;`);

    console.log('3. Creating transaction-local tenant context helper functions...');
    await client.query(`
      CREATE OR REPLACE FUNCTION public.current_app_user_id()
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_user_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_vendor_id()
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_vendor_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_branch_id()
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_branch_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_user_role()
      RETURNS text AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_user_role', true), '');
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;

      CREATE OR REPLACE FUNCTION public.current_app_district_code()
      RETURNS text AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_district_code', true), '');
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public;
    `);

    await client.query(`
      REVOKE ALL ON FUNCTION public.current_app_user_id() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_vendor_id() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_vendor_id() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_branch_id() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_branch_id() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_user_role() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_user_role() TO onekeep_app, postgres;

      REVOKE ALL ON FUNCTION public.current_app_district_code() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.current_app_district_code() TO onekeep_app, postgres;
    `);

    console.log('Database bootstrap completed successfully!');
  } catch (err) {
    console.error('Bootstrap failed:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

main();

