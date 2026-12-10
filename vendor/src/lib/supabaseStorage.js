/**
 * Ephemeral Supabase auth storage for Vendor Hub.
 * Access and refresh tokens are NEVER persisted in localStorage, sessionStorage, or JS-readable cookies.
 * Only ephemeral PKCE code-verifier keys are bridged across the OAuth redirect via
 * sessionStorage, short-lived localStorage, and a SameSite=Lax cookie so OAuth succeeds
 * even across tabs or www <-> apex origin redirects.
 */
const memoryStore = new Map();
const PKCE_LS_PREFIX = 'wynkie_pkce_tmp:';
const PKCE_TTL_SECONDS = 600;

function isPkceVerifierKey(key) {
  return typeof key === 'string' && key.includes('code-verifier');
}

function getWynkieCookieDomainAttr() {
  try {
    const host = typeof window !== 'undefined' ? String(window.location?.hostname || '').toLowerCase() : '';
    if (host === 'wynkie.in' || host.endsWith('.wynkie.in')) {
      return '; Domain=.wynkie.in';
    }
  } catch {
    // ignore
  }
  return '';
}

function getCookieSecureAttr() {
  try {
    return typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : '';
  } catch {
    return '';
  }
}

function writePkceCookie(key, value) {
  if (typeof document === 'undefined') return;
  try {
    const name = encodeURIComponent(`${PKCE_LS_PREFIX}${key}`);
    const encodedVal = encodeURIComponent(String(value));
    const domainAttr = getWynkieCookieDomainAttr();
    const secureAttr = getCookieSecureAttr();
    document.cookie = `${name}=${encodedVal}; Path=/; Max-Age=${PKCE_TTL_SECONDS}; SameSite=Lax${secureAttr}${domainAttr}`;
  } catch {
    // ignore cookie write errors
  }
}

function readPkceCookie(key) {
  if (typeof document === 'undefined' || !document.cookie) return null;
  try {
    const targetName = `${encodeURIComponent(`${PKCE_LS_PREFIX}${key}`)}=`;
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(targetName)) {
        return decodeURIComponent(trimmed.slice(targetName.length));
      }
    }
  } catch {
    // ignore malformed cookies
  }
  return null;
}

function deletePkceCookie(key) {
  if (typeof document === 'undefined') return;
  try {
    const name = encodeURIComponent(`${PKCE_LS_PREFIX}${key}`);
    const secureAttr = getCookieSecureAttr();
    document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secureAttr}`;
    const domainAttr = getWynkieCookieDomainAttr();
    if (domainAttr) {
      document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secureAttr}${domainAttr}`;
    }
  } catch {
    // ignore
  }
}

function writePkceLocalFallback(key, value) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      `${PKCE_LS_PREFIX}${key}`,
      JSON.stringify({ v: String(value), exp: Date.now() + PKCE_TTL_SECONDS * 1000 })
    );
  } catch {
    // ignore quota errors
  }
}

function readPkceLocalFallback(key) {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const fullKey = `${PKCE_LS_PREFIX}${key}`;
  try {
    const raw = window.localStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.v !== 'string' || (parsed.exp && Date.now() > parsed.exp)) {
      window.localStorage.removeItem(fullKey);
      return null;
    }
    return parsed.v;
  } catch {
    return null;
  }
}

function deletePkceLocalFallback(key) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(`${PKCE_LS_PREFIX}${key}`);
  } catch {
    // ignore
  }
}

export const vendorSupabaseStorage = {
  getItem(key) {
    if (memoryStore.has(key)) {
      return memoryStore.get(key);
    }
    if (!isPkceVerifierKey(key)) {
      return null;
    }
    if (typeof window !== 'undefined' && window.sessionStorage) {
      try {
        const ssVal = window.sessionStorage.getItem(key);
        if (ssVal !== null) return ssVal;
      } catch {
        // fallback below
      }
    }
    const lsVal = readPkceLocalFallback(key);
    if (lsVal !== null) return lsVal;

    const cookieVal = readPkceCookie(key);
    if (cookieVal !== null) return cookieVal;

    return null;
  },
  setItem(key, value) {
    memoryStore.set(key, value);
    if (!isPkceVerifierKey(key)) return;
    if (typeof window !== 'undefined' && window.sessionStorage) {
      try {
        window.sessionStorage.setItem(key, value);
      } catch {
        // Ignore storage quota errors
      }
    }
    writePkceLocalFallback(key, value);
    writePkceCookie(key, value);
  },
  removeItem(key) {
    memoryStore.delete(key);
    if (typeof window !== 'undefined' && window.sessionStorage) {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        // Ignore
      }
    }
    if (isPkceVerifierKey(key)) {
      deletePkceLocalFallback(key);
      deletePkceCookie(key);
    }
  },
};
