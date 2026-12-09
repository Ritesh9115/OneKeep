const VENDOR_REGISTRATION_DRAFT_KEY = 'wynkie_vendor_registration_draft';
const VENDOR_OAUTH_INTENT_KEY = 'wynkie_vendor_oauth_intent';
const FORBIDDEN_RETURN_PREFIXES = ['/login', '/register', '/auth/callback', '/forgot-password', '/reset-password'];

const NON_SENSITIVE_DRAFT_FIELDS = [
  'businessType',
  'legalName',
  'tradeName',
  'slug',
  'primaryContactName',
  'primaryContactEmail',
  'primaryContactPhone',
  'branchName',
  'addressLine1',
  'city',
  'state',
  'postalCode',
];

export function sanitizeVendorReturnTo(rawPath, fallback = '/') {
  if (typeof rawPath !== 'string') return fallback;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  const lower = trimmed.toLowerCase();
  if (FORBIDDEN_RETURN_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`) || lower.startsWith(`${prefix}?`))) {
    return fallback;
  }
  return trimmed;
}

export function savePendingVendorRegistrationDraft(draft) {
  if (!draft || typeof draft !== 'object') return;
  const sanitized = {};
  for (const field of NON_SENSITIVE_DRAFT_FIELDS) {
    if (draft[field] != null && String(draft[field]).trim() !== '') {
      sanitized[field] = String(draft[field]).trim();
    }
  }
  if (Object.keys(sanitized).length === 0) return;
  try {
    window.sessionStorage?.setItem(VENDOR_REGISTRATION_DRAFT_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export function readPendingVendorRegistrationDraft() {
  try {
    const raw = window.sessionStorage?.getItem(VENDOR_REGISTRATION_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const sanitized = {};
    for (const field of NON_SENSITIVE_DRAFT_FIELDS) {
      if (parsed[field] != null && String(parsed[field]).trim() !== '') {
        sanitized[field] = String(parsed[field]).trim();
      }
    }
    return Object.keys(sanitized).length > 0 ? sanitized : null;
  } catch {
    return null;
  }
}

export function clearPendingVendorRegistrationDraft() {
  try {
    window.sessionStorage?.removeItem(VENDOR_REGISTRATION_DRAFT_KEY);
  } catch {
    // Ignore
  }
}

export function savePendingOAuthIntent({ returnTo = '/', flow = 'SIGNIN' } = {}) {
  const safeReturnTo = sanitizeVendorReturnTo(returnTo, '/');
  const safeFlow = flow === 'VENDOR_REGISTER' ? 'VENDOR_REGISTER' : 'SIGNIN';
  try {
    window.sessionStorage?.setItem(
      VENDOR_OAUTH_INTENT_KEY,
      JSON.stringify({ returnTo: safeReturnTo, flow: safeFlow })
    );
  } catch {
    // Ignore
  }
}

export function peekPendingOAuthIntent() {
  try {
    const raw = window.sessionStorage?.getItem(VENDOR_OAUTH_INTENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      returnTo: sanitizeVendorReturnTo(parsed?.returnTo, '/'),
      flow: parsed?.flow === 'VENDOR_REGISTER' ? 'VENDOR_REGISTER' : 'SIGNIN',
    };
  } catch {
    return null;
  }
}

export function consumePendingOAuthIntent() {
  const intent = peekPendingOAuthIntent();
  try {
    window.sessionStorage?.removeItem(VENDOR_OAUTH_INTENT_KEY);
  } catch {
    // Ignore
  }
  return intent;
}
