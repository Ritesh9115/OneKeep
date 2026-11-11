// =========================================================================
// WYNKIE — Search & Discovery Context Cache Service
// Preserves discovery state, active filters, search queries, and results across
// intra-app navigation (Home, Search, Cart) with a 10-minute TTL.
// =========================================================================

const SEARCH_STORAGE_KEY = 'wynkie_search_context';
const HOME_DISCOVERY_KEY = 'wynkie_home_discovery_context';
const TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Save search context into sessionStorage
 */
export function saveSearchContext(data) {
  try {
    sessionStorage.setItem(
      SEARCH_STORAGE_KEY,
      JSON.stringify({
        ...data,
        timestamp: Date.now(),
      })
    );
  } catch {
    // sessionStorage quota or security restriction fallback
  }
}

/**
 * Retrieve saved search context if within 10-minute TTL
 */
export function getSavedSearchContext() {
  try {
    const raw = sessionStorage.getItem(SEARCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.timestamp && Date.now() - parsed.timestamp < TTL_MS) {
      return parsed;
    }
    // Expired
    sessionStorage.removeItem(SEARCH_STORAGE_KEY);
  } catch {
    // Ignore error
  }
  return null;
}

/**
 * Save home discovery filter state
 */
export function saveHomeDiscoveryContext(data) {
  try {
    sessionStorage.setItem(
      HOME_DISCOVERY_KEY,
      JSON.stringify({
        ...data,
        timestamp: Date.now(),
      })
    );
  } catch {}
}

/**
 * Get home discovery filter state
 */
export function getSavedHomeDiscoveryContext() {
  try {
    const raw = sessionStorage.getItem(HOME_DISCOVERY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.timestamp && Date.now() - parsed.timestamp < TTL_MS) {
      return parsed;
    }
    sessionStorage.removeItem(HOME_DISCOVERY_KEY);
  } catch {}
  return null;
}

