// =========================================================================
// WYNKIE — Rate-Limit Client Identity
// Decides WHO a request is counted against.
//
// In production every request reaches Render through Cloudflare, and portal
// traffic additionally passes through Vercel's /api rewrite. `req.ip` is then
// the address of a shared proxy, so limiting on it makes unrelated customers
// exhaust one common bucket. Prefer a cryptographically verified identity and
// fall back to the real client address.
// =========================================================================

const net = require('node:net');
const { verifyToken } = require('../../infrastructure/auth/supabaseAuth');
const { readRefreshCookie } = require('../../modules/auth/sessionCookie');

// Endpoints that test a secret must always be counted per address, never per caller-supplied identity.
const CREDENTIAL_PATH_RE = /^\/auth\/(login|signup|otp|employee|password|resend-verification)(\/|$)/;

function firstValidIp(headerValue) {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw || typeof raw !== 'string') return null;
  const candidate = raw.split(',')[0].trim();
  return net.isIP(candidate) ? candidate : null;
}

function isBehindCloudflare() {
  // Render sets RENDER=true on every service and only accepts traffic through Cloudflare,
  // which overwrites CF-Connecting-IP. Anywhere else the header is attacker-controlled.
  return process.env.RENDER === 'true' || process.env.TRUST_CLOUDFLARE_IP_HEADER === 'true';
}

/**
 * @returns {{ peerIp: string, clientIp: string, isClaimed: boolean }}
 * `peerIp` cannot be spoofed. `clientIp` may come from Vercel's forwarded header, which a caller
 * hitting the API directly could forge, so `isClaimed` tells the limiter to also cap `peerIp`.
 */
function resolveClientAddress(req) {
  const fallback = req.ip || req.socket?.remoteAddress || 'unknown';
  if (!isBehindCloudflare()) {
    return { peerIp: fallback, clientIp: fallback, isClaimed: false };
  }
  const peerIp = firstValidIp(req.headers?.['cf-connecting-ip']) || fallback;
  const claimed = firstValidIp(req.headers?.['x-vercel-forwarded-for']);
  if (claimed && claimed !== peerIp) {
    return { peerIp, clientIp: claimed, isClaimed: true };
  }
  return { peerIp, clientIp: peerIp, isClaimed: false };
}

/**
 * Attaches `req.rateLimitIdentity` when the caller proves who they are through a valid access
 * token signature or the authenticated-encrypted refresh cookie. Never rejects a request.
 */
async function attachRateLimitIdentity(req, res, next) {
  try {
    if (!CREDENTIAL_PATH_RE.test(req.path || '')) {
      const authHeader = req.headers?.authorization;
      if (typeof authHeader === 'string' && /^bearer /i.test(authHeader)) {
        const payload = await verifyToken(authHeader.slice(7).trim());
        if (payload?.userId) req.rateLimitIdentity = `user:${payload.userId}`;
      } else if (req.path === '/auth/refresh') {
        const cookie = readRefreshCookie(req);
        if (cookie?.sessionId) req.rateLimitIdentity = `session:${cookie.sessionId}`;
      }
    }
  } catch {
    // Invalid or expired token: count the request against the client address instead
  }
  return next();
}

module.exports = {
  attachRateLimitIdentity,
  resolveClientAddress,
};
