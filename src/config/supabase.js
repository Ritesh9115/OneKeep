// =========================================================================
// ONE KEEP — Supabase Configuration & Client Provider
// Initializes Supabase SDK clients for client-safe and administrative operations.
// Runtimes: Node.js 24 / Node.js 26 LTS (native global WebSocket supported).
// Real-time events in ONE KEEP are handled via Server-Sent Events (SSE) (ADR 0028).
// =========================================================================

const { createClient } = require('@supabase/supabase-js');
const config = require('./env');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://wvsytgquphupjitscwoe.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'dummy_anon_key_for_testing';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || 'dummy_service_role_key_for_testing';
const SUPABASE_JWT_SECRET = process.env.SUPABASE_JWT_SECRET || process.env.JWT_SECRET || 'onekeep_test_jwt_secret_32_characters_minimum';

// Public / Anon client (for client-initiated authentication flows)
const supabaseAnon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

// Privileged Service Role client (strictly server-side, never exposed to clients)
const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

module.exports = {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_JWT_SECRET,
  supabaseAnon,
  supabaseAdmin,
};

