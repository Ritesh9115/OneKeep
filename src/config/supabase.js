// =========================================================================
// ONE KEEP — Supabase Configuration & Client Provider
// Initializes Supabase SDK clients for client-safe and administrative operations
// =========================================================================

// Scoped No-Op WebSocket transport constructor for Supabase SDK initialization.
// ONE KEEP backend relies exclusively on Server-Sent Events (SSE) via Redis Pub/Sub
// for real-time messaging and notifications (ADR 0028). Supabase Realtime WebSockets
// are not used in this architecture. Providing this scoped transport avoids polluting
// globalThis.WebSocket or requiring experimental runtime flags on Node.js runtimes.
class NoOpRealtimeTransport {
  constructor(url) {
    this.url = url;
    this.readyState = 3; // CLOSED
    this.onopen = null;
    this.onclose = null;
    this.onerror = null;
    this.onmessage = null;
  }
  send() {}
  close() {}
  addEventListener() {}
  removeEventListener() {}
}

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
  realtime: {
    transport: NoOpRealtimeTransport,
  },
});

// Privileged Service Role client (strictly server-side, never exposed to clients)
const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
  realtime: {
    transport: NoOpRealtimeTransport,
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

