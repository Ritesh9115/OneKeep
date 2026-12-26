// =========================================================================
// WYNKIE Shop — Last Home Feed
// Keeps the first page of the signed-in user's feed on this device so the home
// page has content on screen while fresh posts are loading. Tied to one user
// and removed on logout together with the rest of the viewer's cached data.
// =========================================================================

const STORAGE_KEY = 'wynkie_home_feed';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function readFeedCache(userId) {
  if (!userId) return null;
  try {
    const cached = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (cached?.userId !== userId || Date.now() - Number(cached.savedAt || 0) > MAX_AGE_MS) return null;
    return Array.isArray(cached.feed?.posts) && cached.feed.posts.length > 0 ? cached.feed : null;
  } catch {
    return null;
  }
}

export function saveFeedCache(userId, feed) {
  if (!userId || !Array.isArray(feed?.posts)) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ userId, feed, savedAt: Date.now() }));
  } catch {
    clearFeedCache(); // Storage full: an outdated feed is worse than none
  }
}

export function clearFeedCache() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage unavailability
  }
}
