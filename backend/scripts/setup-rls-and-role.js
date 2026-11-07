const { Pool } = require('pg');
require('dotenv').config();

async function setupRlsAndRole() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();

  try {
    console.log('--- 1. Setting up onekeep_app role and grants ---');
    // Ensure onekeep_app exists
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'onekeep_app') THEN
          CREATE ROLE onekeep_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
        END IF;
      END $$;
    `);

    // Grant onekeep_app to postgres so test suites can SET ROLE onekeep_app in pooled sessions
    await client.query(`GRANT onekeep_app TO postgres;`);

    // Schema permissions
    await client.query(`GRANT USAGE ON SCHEMA public TO onekeep_app;`);
    await client.query(`REVOKE CREATE ON SCHEMA public FROM onekeep_app;`);

    // DML permissions on application tables
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO onekeep_app;`);
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO onekeep_app;`);
    await client.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO onekeep_app;`);

    // Explicitly restrict _prisma_migrations from onekeep_app
    await client.query(`REVOKE ALL ON TABLE _prisma_migrations FROM onekeep_app;`);

    // Default privileges for postgres creating future objects
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO onekeep_app;`);
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO onekeep_app;`);
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO onekeep_app;`);

    console.log('--- 2. Setting up transaction context helper functions ---');
    await client.query(`
      CREATE OR REPLACE FUNCTION public.current_app_user_id() 
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_user_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

      CREATE OR REPLACE FUNCTION public.current_app_vendor_id() 
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_vendor_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

      CREATE OR REPLACE FUNCTION public.current_app_branch_id() 
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_branch_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

      CREATE OR REPLACE FUNCTION public.current_app_user_role() 
      RETURNS text AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_user_role', true), '');
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

      CREATE OR REPLACE FUNCTION public.current_app_district_id() 
      RETURNS uuid AS $$
      BEGIN
        RETURN NULLIF(current_setting('app.current_district_id', true), '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp;

      GRANT EXECUTE ON FUNCTION public.current_app_user_id() TO onekeep_app;
      GRANT EXECUTE ON FUNCTION public.current_app_vendor_id() TO onekeep_app;
      GRANT EXECUTE ON FUNCTION public.current_app_branch_id() TO onekeep_app;
      GRANT EXECUTE ON FUNCTION public.current_app_user_role() TO onekeep_app;
      GRANT EXECUTE ON FUNCTION public.current_app_district_id() TO onekeep_app;
    `);

    console.log('--- 3. Hardening PostgREST: Revoking anon/authenticated access to public schema ---');
    await client.query(`
      REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
      REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
      REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
      REVOKE USAGE ON SCHEMA public FROM anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
    `);

    console.log('All roles, helpers, and PostgREST lockdowns configured successfully!');
  } finally {
    client.release();
    await pool.end();
  }
}

setupRlsAndRole().catch(console.error);
