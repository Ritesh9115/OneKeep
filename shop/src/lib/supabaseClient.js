// =========================================================================
// WYNKIE Shop — Single Supabase Browser Auth Client (PKCE & Recovery Only)
// Refresh-token persistence & rotation belong exclusively to the backend
// HttpOnly cookie (`wynkie_rt`) via `POST /api/v1/auth/refresh`.
// Browser Supabase storage only holds ephemeral PKCE `-code-verifier` in
// sessionStorage during an active OAuth redirect; session tokens stay in memory.
// =========================================================================

import { createClient } from '@supabase/supabase-js';

const PLACEHOLDER_HOSTS = new Set(['your-project-ref.supabase.co', 'localhost']);
const ephemeralSessionStore = new Map();

function readPublicSupabaseConfig() {
  const rawUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const rawAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

  if (!rawUrl || !rawAnonKey) return null;
  if (rawAnonKey === 'your-supabase-anon-key' || rawAnonKey.startsWith('dummy_')) return null;

  try {
    const parsed = new URL(rawUrl);
    if (!['https:', 'http:'].includes(parsed.protocol)) return null;
    if (PLACEHOLDER_HOSTS.has(parsed.hostname)) return null;
  } catch {
    return null;
  }

  return {
    url: rawUrl,
    anonKey: rawAnonKey,
  };
}

export function isPkceVerifierStorageKey(key) {
  return typeof key === 'string' && key.endsWith('-code-verifier');
}

/**
 * Custom Supabase storage adapter:
 * - Stores `-code-verifier` (and PKCE flow slot/index keys) in sessionStorage so PKCE survives top-level OAuth redirects.
 * - Keeps any temporary Supabase session object strictly in JS memory (never localStorage/sessionStorage).
 */
export function createPkceEphemeralStorage() {
  return {
    getItem(key) {
      if (isPkceVerifierStorageKey(key)) {
        try {
          const persisted = typeof window !== 'undefined' && window.sessionStorage
            ? window.sessionStorage.getItem(key)
            : null;
          if (persisted !== null) return persisted;
        } catch {
          // fallback to memory store
        }
        return ephemeralSessionStore.get(key) ?? null;
      }
      return ephemeralSessionStore.get(key) ?? null;
    },
    setItem(key, value) {
      const normalized = String(value);
      if (isPkceVerifierStorageKey(key)) {
        try {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            window.sessionStorage.setItem(key, normalized);
            return;
          }
        } catch {
          // fallback to memory when sessionStorage unavailable
        }
      }
      ephemeralSessionStore.set(key, normalized);
    },
    removeItem(key) {
      ephemeralSessionStore.delete(key);
      if (isPkceVerifierStorageKey(key)) {
        try {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            window.sessionStorage.removeItem(key);
          }
        } catch {
          // ignore
        }
      }
    },
  };
}

/**
 * Returns true if an active Supabase PKCE code verifier is currently stored.
 */
export function hasPersistedPkceVerifier() {
  for (const key of ephemeralSessionStore.keys()) {
    if (isPkceVerifierStorageKey(key) && ephemeralSessionStore.get(key)) {
      return true;
    }
  }
  try {
    const store = typeof window !== 'undefined' ? window.sessionStorage : null;
    if (store && typeof store.length === 'number') {
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (isPkceVerifierStorageKey(key) && store.getItem(key)) {
          return true;
        }
      }
    }
  } catch {
    // ignore storage unavailability
  }
  return false;
}

/**
 * Wipes ephemeral in-memory Supabase handshake state and any legacy Supabase
 * session entries previously written to localStorage/sessionStorage.
 */
export function clearSupabaseEphemeralStorage() {
  ephemeralSessionStore.clear();
  for (const storageName of ['localStorage', 'sessionStorage']) {
    try {
      const store = typeof window !== 'undefined' ? window[storageName] : null;
      if (!store || typeof store.length !== 'number') continue;
      const keys = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && /^sb-.*-(auth-token|code-verifier)$/.test(key)) {
          keys.push(key);
        }
      }
      for (const key of keys) {
        store.removeItem(key);
      }
    } catch {
      // ignore storage unavailability
    }
  }
}

// Clear any pre-existing sb-*-auth-token session objects from earlier builds on module load
// without touching sessionStorage PKCE -code-verifier entries needed across OAuth redirects.
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const key = window.localStorage.key(i);
      if (key && /^sb-.*-auth-token(-user)?$/.test(key)) {
        window.localStorage.removeItem(key);
      }
    }
  }
} catch {
  // ignore
}

let supabaseSingleton = null;

/**
 * Returns the single Supabase browser Auth client instance when configured,
 * scoped strictly to PKCE OAuth handshake and recovery links.
 * `detectSessionInUrl` MUST remain `false` because AuthCallbackPage explicitly performs
 * a single-flight `exchangeCodeForSession(code)` — enabling auto URL detection causes
 * GoTrueClient._initialize() to consume and delete the `-code-verifier` before the
 * callback runs its own exchange, producing "PKCE code verifier not found in storage".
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

export function isSupabaseConfigured() {
  return Boolean(readPublicSupabaseConfig());
}

export function getSupabasePublicUrl() {
  return readPublicSupabaseConfig()?.url || null;
}

/**
 * Reset cached singleton and memory store (for test environments only).
 */
export function _resetSupabaseClientForTests() {
  ephemeralSessionStore.clear();
  supabaseSingleton = null;
}
