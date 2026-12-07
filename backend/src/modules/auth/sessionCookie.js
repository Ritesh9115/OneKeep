// =========================================================================
// ONE KEEP — Encrypted HttpOnly Refresh Session Cookie Helper
// Seals Supabase rotating refresh tokens + PostgreSQL session IDs into
// HttpOnly/SameSite/Secure cookies so no long-lived token sits in localStorage.
// =========================================================================

const crypto = require('crypto');
const { SUPABASE_JWT_SECRET } = require('../../config/supabase');

const REFRESH_COOKIE_NAME = 'wynkie_rt';
const REFRESH_COOKIE_PATH = '/api/v1/auth';
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function deriveCookieKey() {
  const configured =
    process.env.SESSION_COOKIE_SECRET ||
    process.env.INTERNAL_SYSTEM_KEY ||
    SUPABASE_JWT_SECRET;
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_COOKIE_SECRET or INTERNAL_SYSTEM_KEY must be configured in production');
  }
  const secret = configured || 'onekeep_dev_cookie_fallback_secret';
  return crypto
    .createHash('sha256')
    .update(`wynkie-refresh-cookie-v1:${secret}`)
    .digest();
}

function parseCookies(cookieHeader) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return {};
  return cookieHeader.split(';').reduce((acc, part) => {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) return acc;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) return acc;
    try {
      acc[key] = decodeURIComponent(val);
    } catch {
      acc[key] = val;
    }
    return acc;
  }, {});
}

function encryptRefreshPayload({ sessionId, refreshToken, userId, accessToken = null, aad = null }) {
  if (!sessionId || !refreshToken || !userId) return null;
  const key = deriveCookieKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  }
  const plaintext = JSON.stringify({
    sid: sessionId,
    rt: refreshToken,
    uid: userId,
    ...(accessToken ? { at: accessToken } : {}),
  });
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptRefreshPayload(rawValue, { aad = null } = {}) {
  if (!rawValue || typeof rawValue !== 'string') return null;
  const parts = rawValue.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
      return null;
    }
    const key = deriveCookieKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    if (aad) {
      decipher.setAAD(Buffer.from(String(aad), 'utf8'));
    }
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted);
    if (!parsed?.sid || !parsed?.rt || !parsed?.uid) return null;
    return {
      sessionId: parsed.sid,
      refreshToken: parsed.rt,
      userId: parsed.uid,
      ...(parsed.at ? { accessToken: parsed.at } : {}),
    };
  } catch {
    return null;
  }
}

function isSecureCookieRequest(req) {
  const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = String(req?.headers?.origin || '').trim().toLowerCase();
  if (req?.secure || forwardedProto === 'https' || origin.startsWith('https://')) {
    return true;
  }
  const isLocalHttp =
    origin.startsWith('http://localhost') ||
    origin.startsWith('http://127.0.0.1') ||
    String(req?.headers?.host || '').startsWith('localhost') ||
    String(req?.headers?.host || '').startsWith('127.0.0.1');
  return process.env.NODE_ENV === 'production' && !isLocalHttp;
}

function buildRefreshCookieOptions(req, expiresAt = null) {
  const secure = isSecureCookieRequest(req);
  const ttlMs = expiresAt
    ? Math.max(0, new Date(expiresAt).getTime() - Date.now())
    : THIRTY_DAYS_MS;

  const cookieDomain = process.env.COOKIE_DOMAIN || undefined;

  return {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: REFRESH_COOKIE_PATH,
    maxAge: Math.min(ttlMs || THIRTY_DAYS_MS, THIRTY_DAYS_MS),
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  };
}

function setRefreshCookie(req, res, { sessionId, refreshToken, userId, expiresAt = null }) {
  if (!res || typeof res.cookie !== 'function') return;
  const sealed = encryptRefreshPayload({ sessionId, refreshToken, userId });
  if (!sealed) return;
  res.cookie(REFRESH_COOKIE_NAME, sealed, buildRefreshCookieOptions(req, expiresAt));
}

function readRefreshCookie(req) {
  const cookies = req?.cookies || parseCookies(req?.headers?.cookie);
  const raw = cookies[REFRESH_COOKIE_NAME];
  return decryptRefreshPayload(raw);
}

function clearRefreshCookie(req, res) {
  if (!res || typeof res.clearCookie !== 'function') return;
  const secure = isSecureCookieRequest(req);
  const cookieDomain = process.env.COOKIE_DOMAIN || undefined;
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: REFRESH_COOKIE_PATH,
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  });
}

module.exports = {
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
  parseCookies,
  encryptRefreshPayload,
  decryptRefreshPayload,
  setRefreshCookie,
  readRefreshCookie,
  clearRefreshCookie,
  buildRefreshCookieOptions,
};
