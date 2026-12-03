// =========================================================================
// WYNKIE Shop — Lazy Supabase Browser Auth Client (PKCE & Recovery Only)
// Refresh-token persistence & rotation belong exclusively to the backend
// HttpOnly cookie (`wynkie_rt`) via `POST /api/v1/auth/refresh`.
// Loaded dynamically on OAuth / recovery routes and user sign-in clicks so
// initial homepage paint never downloads @supabase/supabase-js.
// =========================================================================

import { createClient } from '@supabase/supabase-js';
import {
  readPublicSupabaseConfig,
  createPkceEphemeralStorage,
  ephemeralSessionStore,
  isPkceVerifierStorageKey,
  hasPersistedPkceVerifier,
  clearSupabaseEphemeralStorage,
  isSupabaseConfigured,
  getSupabasePublicUrl,
} from './supabaseStorage';

let supabaseSingleton = null;

/**
 * Returns the single Supabase browser Auth client instance when configured,
 * scoped strictly to PKCE OAuth handshake and recovery links.
 */
export function getSupabaseClient() {
  if (supabaseSingleton) return supabaseSingleton;

  const cfg = readPublicSupabaseConfig();
  if (!cfg) return null;

  supabaseSingleton = createClient(cfg.url, cfg.anonKey, {
    auth: {
      storage: createPkceEphemeralStorage(),
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });

  return supabaseSingleton;
}

export async function getSupabaseClientAsync() {
  return getSupabaseClient();
}

/**
 * Reset cached singleton and memory store (for test environments only).
 */
export function _resetSupabaseClientForTests() {
  ephemeralSessionStore.clear();
  supabaseSingleton = null;
}

export {
  isPkceVerifierStorageKey,
  createPkceEphemeralStorage,
  hasPersistedPkceVerifier,
  clearSupabaseEphemeralStorage,
  isSupabaseConfigured,
  getSupabasePublicUrl,
};
