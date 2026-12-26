// =========================================================================
// WYNKIE Shop — Session Hint
// Remembers who was last signed in so the app can render immediately while the
// real session is verified in the background. This is display data only: it
// holds no token, email, phone or permissions, and grants no API access.
// =========================================================================

const STORAGE_KEY = 'wynkie_session_hint';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // matches the backend's absolute session lifetime

const DISPLAY_FIELDS = [
  'id',
  'displayName',
  'fullName',
  'username',
  'avatarUrl',
  'avatarMediaId',
  'isPrivate',
  'hideWynksProductSuggestions',
  'isVerifiedVendor',
  'managedVendorId',
  'managedVendorSlug',
  'managedVendorName',
  'requiresPasswordSetup',
];

export function readSessionHint() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!parsed?.user?.id || Date.now() - Number(parsed.savedAt || 0) > MAX_AGE_MS) return null;
    return parsed.user;
  } catch {
    return null;
  }
}

export function saveSessionHint(user) {
  if (!user?.id) return;
  try {
    const display = {};
    for (const field of DISPLAY_FIELDS) {
      if (user[field] !== undefined) display[field] = user[field];
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ user: display, savedAt: Date.now() }));
  } catch {
    // Storage unavailable: the app simply waits for verification as before
  }
}

export function clearSessionHint() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage unavailability
  }
}
