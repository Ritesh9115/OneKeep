/**
 * Memory-only Supabase auth storage for Vendor Hub.
 * Access and refresh tokens are NEVER persisted in localStorage or sessionStorage.
 * Only ephemeral PKCE code-verifier keys are bridged across the OAuth redirect.
 */
const memoryStore = new Map();

function isPkceVerifierKey(key) {
  return typeof key === 'string' && key.includes('code-verifier');
}

export const vendorSupabaseStorage = {
  getItem(key) {
    if (memoryStore.has(key)) {
      return memoryStore.get(key);
    }
    if (isPkceVerifierKey(key) && typeof window !== 'undefined' && window.sessionStorage) {
      try {
        return window.sessionStorage.getItem(key);
      } catch {
        return null;
      }
    }
    return null;
  },
  setItem(key, value) {
    memoryStore.set(key, value);
    if (isPkceVerifierKey(key) && typeof window !== 'undefined' && window.sessionStorage) {
      try {
        window.sessionStorage.setItem(key, value);
      } catch {
        // Ignore storage quota errors
      }
    }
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
  },
};
