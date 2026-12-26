// =========================================================================
// ONE KEEP — Supabase Auth Verification & Identity Provider Infrastructure
// Handles JWKS / ES256 / HS256 JWT signature verification, key rotation,
// claim validations (issuer, audience, expiry, algorithm), emergency key revocation,
// and session mapping
// =========================================================================

const crypto = require('crypto');
const jose = require('jose');
const { SUPABASE_URL, SUPABASE_JWT_SECRET, supabaseAdmin } = require('../../config/supabase');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

/**
 * Upstream Supabase JWKS Cache Limitations & Mitigation Architecture:
 * 
 * 1. Upstream Cache Behavior:
 *    Supabase GoTrue serves `/.well-known/jwks.json` through Cloudflare CDN
 *    edge infrastructure with upstream HTTP caching headers (e.g. Cache-Control: max-age=3600).
 *    When a signing key is rotated or invalidated upstream in Supabase, intermediate
 *    CDN caches, proxies, and client-side resolvers (like jose createRemoteJWKSet)
 *    may continue to serve and trust the old public keys until the TTL expires.
 * 
 * 2. Vulnerability Window:
 *    In the event of an emergency signing-key compromise, relying solely on
 *    upstream cache expiration leaves an unacceptably wide window of vulnerability
 *    where compromised tokens could continue to verify.
 * 
 * 3. Defense-in-Depth Mitigation:
 *    ONE KEEP implements three interlocking layers of protection:
 *    a) Explicit Client Caching Options:
 *       `cacheMaxAge` set to 10 minutes (600,000ms), `cooldownDuration` set to 30 seconds (30,000ms),
 *       and `timeoutDuration` set to 5 seconds (5,000ms) in `jose.createRemoteJWKSet`.
 *    b) Dynamic Local Cache Invalidation:
 *       `clearJwksCache()` forces an immediate local in-memory eviction and re-fetch.
 *    c) Emergency Revoked-KID Denylist:
 *       `isKidRevoked(kid)` and `REVOKED_JWKS_KIDS` environment variable provide
 *       instant, zero-latency rejection of compromised keys at the header inspection
 *       stage BEFORE cryptographic signature or remote JWKS resolution is executed.
 */

// Explicit remote JWKS caching and network limits
const JWKS_CACHE_MAX_AGE_MS = 600000;    // 10 minutes maximum age of cached keys
const JWKS_COOLDOWN_DURATION_MS = 30000; // 30 seconds cooldown between unknown-kid fetches
const JWKS_TIMEOUT_DURATION_MS = 5000;   // 5 seconds network timeout for JWKS fetch

const DEV_FALLBACK_URL = 'https://wvsytgquphupjitscwoe.supabase.co';
const ALLOWED_ALGORITHMS = ['ES256', 'RS256', 'HS256'];
const FIRST_PARTY_ISSUER = 'wynkie-first-party';
const FIRST_PARTY_KID = 'wynkie-es256-1';
const P256_ORDER = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const firstPartyKeyCache = new Map();

function getFirstPartySigningKeys() {
  const seed =
    process.env.FIRST_PARTY_JWT_SECRET ||
    process.env.SUPABASE_JWT_SECRET ||
    process.env.COOKIE_SECRET ||
    process.env.JWT_SECRET ||
    SUPABASE_JWT_SECRET;
  const isProduction = process.env.NODE_ENV === 'production';
  if (!seed && isProduction) {
    throw new AppError(
      'Configuration error: FIRST_PARTY_JWT_SECRET, SUPABASE_JWT_SECRET, or COOKIE_SECRET is required in production.',
      500,
      ErrorCodes.CONFIG_ERROR
    );
  }
  const effectiveSeed = seed || 'wynkie-local-dev-es256-seed';
  if (firstPartyKeyCache.has(effectiveSeed)) {
    return firstPartyKeyCache.get(effectiveSeed);
  }
  const digest = crypto.createHash('sha256').update(`wynkie-es256-p256:${effectiveSeed}`).digest();
  const dVal = (BigInt('0x' + digest.toString('hex')) % (P256_ORDER - 1n)) + 1n;
  const dBuf = Buffer.from(dVal.toString(16).padStart(64, '0'), 'hex');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(dBuf);
  const pubUncompressed = ecdh.getPublicKey();
  const xB64 = pubUncompressed.subarray(1, 33).toString('base64url');
  const yB64 = pubUncompressed.subarray(33, 65).toString('base64url');
  const dB64 = dBuf.toString('base64url');
  const privateKey = crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', x: xB64, y: yB64, d: dB64, kid: FIRST_PARTY_KID, alg: 'ES256' },
    format: 'jwk',
  });
  const publicKey = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: xB64, y: yB64, kid: FIRST_PARTY_KID, alg: 'ES256' },
    format: 'jwk',
  });
  const entry = { privateKey, publicKey, kid: FIRST_PARTY_KID };
  firstPartyKeyCache.set(effectiveSeed, entry);
  return entry;
}

/**
 * Sign a production-safe first-party WYNKIE ES256 asymmetric JWT.
 * Used for employee OTP login, AAL2 TOTP upgrades, and first-party OTP sessions.
 */
function signFirstPartyToken(payload, options = {}) {
  const { privateKey, kid } = getFirstPartySigningKeys();
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = payload.exp || (nowSec + (payload.expInSeconds !== undefined ? payload.expInSeconds : 3600));

  const header = {
    alg: 'ES256',
    typ: 'JWT',
    kid: options.kid || kid,
  };

  const fullPayload = {
    iss: options.iss || FIRST_PARTY_ISSUER,
    aud: options.aud || 'authenticated',
    iat: nowSec,
    exp: expSec,
    sub: payload.sub || crypto.randomUUID(),
    session_id: payload.session_id || payload.sessionId || crypto.randomUUID(),
    aal: payload.aal || 'aal1',
    amr: payload.amr || [{ method: 'otp', timestamp: nowSec }],
    ...payload,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(fullPayload))}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput, 'utf8'), {
    key: privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${sig.toString('base64url')}`;
}

// Emergency revoked key ID denylist initialized from environment or managed at runtime
const revokedKeyIds = new Set(
  (process.env.REVOKED_JWKS_KIDS || '')
    .split(',')
    .map(k => k.trim())
    .filter(Boolean)
);

/**
 * Register a key ID (kid) in the emergency revocation denylist.
 * Tokens signed with this kid will be immediately rejected without remote verification.
 * 
 * @param {string} kid
 */
function addRevokedKid(kid) {
  if (kid && typeof kid === 'string') {
    revokedKeyIds.add(kid.trim());
  }
}

/**
 * Remove a key ID from the emergency revocation denylist.
 * 
 * @param {string} kid
 */
function removeRevokedKid(kid) {
  if (kid && typeof kid === 'string') {
    revokedKeyIds.delete(kid.trim());
  }
}

/**
 * Check whether a key ID is revoked
 * 
 * @param {string} kid
 * @returns {boolean}
 */
function isKidRevoked(kid) {
  if (!kid || typeof kid !== 'string') return false;
  return revokedKeyIds.has(kid.trim());
}

/**
 * Get all currently revoked key IDs
 * 
 * @returns {string[]}
 */
function getRevokedKids() {
  return Array.from(revokedKeyIds);
}

/**
 * Clear all revoked key IDs (primarily for testing)
 */
function clearRevokedKids() {
  revokedKeyIds.clear();
}

/**
 * Resolves the authorized Supabase project issuer URL.
 * In production, SUPABASE_URL or SUPABASE_ISSUER is strictly mandatory and
 * falling back to the development URL is forbidden.
 * 
 * @returns {string} The normalized issuer URL
 */
function resolveProjectIssuer() {
  const isProduction = process.env.NODE_ENV === 'production';
  const customIssuer = process.env.SUPABASE_ISSUER;
  const projectUrl = process.env.SUPABASE_URL;

  if (isProduction) {
    if (!customIssuer && !projectUrl) {
      throw new AppError(
        'Configuration error: SUPABASE_URL or SUPABASE_ISSUER is mandatory in production environment.',
        500,
        ErrorCodes.CONFIG_ERROR
      );
    }
    const resolved = customIssuer || projectUrl;
    if (resolved.includes('wvsytgquphupjitscwoe.supabase.co')) {
      throw new AppError(
        'Configuration error: Development Supabase project URL cannot be used in production.',
        500,
        ErrorCodes.CONFIG_ERROR
      );
    }
  }

  if (customIssuer) {
    return customIssuer.replace(/\/+$/, '');
  }
  const baseUrl = (projectUrl || DEV_FALLBACK_URL).replace(/\/+$/, '');
  return `${baseUrl}/auth/v1`;
}

/**
 * Resolves the JWKS URI for the active project
 * 
 * @returns {string}
 */
function getJwksUri() {
  return `${resolveProjectIssuer()}/.well-known/jwks.json`;
}

let remoteJwks = null;
let customKeyStore = null;

/**
 * Configure or override JWKS store (used for offline tests or key rotation simulation)
 * 
 * @param {Function|Object|null} store
 */
function setJwksStore(store) {
  customKeyStore = store;
}

/**
 * Invalidate and clear cached remote JWKS store (forcing fresh fetch on next verification)
 */
function clearJwksCache() {
  remoteJwks = null;
}

/**
 * Returns the active JWKS / Key resolver with explicit cache and timeout configurations
 */
function getKeyStore() {
  if (customKeyStore) {
    return customKeyStore;
  }
  if (!remoteJwks) {
    const jwksUri = getJwksUri();
    remoteJwks = jose.createRemoteJWKSet(new URL(jwksUri), {
      cacheMaxAge: JWKS_CACHE_MAX_AGE_MS,
      cooldownDuration: JWKS_COOLDOWN_DURATION_MS,
      timeoutDuration: JWKS_TIMEOUT_DURATION_MS,
    });
  }
  return remoteJwks;
}

/**
 * Fetch signing keys ahead of the first request so it does not pay for the JWKS round trip.
 * Best effort: verification still fetches keys on demand if this fails.
 */
async function prewarmJwks() {
  try {
    const store = getKeyStore();
    if (typeof store?.reload === 'function') await store.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Base64 URL decoding
 */
function base64UrlDecode(str) {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  return Buffer.from(base64, 'base64').toString('utf8');
}

/**
 * Base64 URL encoding
 */
function base64UrlEncode(str) {
  return Buffer.from(str)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Create a signed test JWT for testing.
 * Supports ES256 (default) or HS256 with customizable claims and signing key.
 * 
 * @param {Object} payload
 * @param {Object} [options]
 * @param {string} [options.alg='HS256']
 * @param {string} [options.secret]
 * @param {jose.KeyLike} [options.privateKey]
 * @param {string} [options.kid]
 * @param {string} [options.iss]
 * @param {string} [options.aud='authenticated']
 * @returns {string}
 */
function createTestToken(payload, options = {}) {
  const secret = options.secret || SUPABASE_JWT_SECRET;
  const alg = options.alg || 'HS256';
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = payload.exp || (nowSec + (payload.expInSeconds !== undefined ? payload.expInSeconds : 3600));

  const header = {
    alg,
    typ: 'JWT',
    ...(options.kid ? { kid: options.kid } : {}),
  };

  const fullPayload = {
    iss: options.iss || resolveProjectIssuer(),
    aud: options.aud || 'authenticated',
    iat: nowSec,
    exp: expSec,
    sub: payload.sub || crypto.randomUUID(),
    session_id: payload.session_id || payload.sessionId || crypto.randomUUID(),
    aal: payload.aal || 'aal1',
    amr: payload.amr || [{ method: 'otp', timestamp: nowSec }],
    ...payload,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const data = `${encodedHeader}.${encodedPayload}`;

  if (alg === 'HS256') {
    const signature = crypto.createHmac('sha256', secret).update(data).digest();
    return `${data}.${base64UrlEncode(signature)}`;
  }

  throw new AppError(`createTestToken sync helper requires HS256 or use createAsyncTestToken for ES256`, 500);
}

/**
 * Async test token generator for ES256 / RS256 using jose
 */
async function createAsyncTestToken(payload, { privateKey, kid = 'test-key-1', alg = 'ES256', iss, aud = 'authenticated', expInSeconds = 3600 } = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const targetIssuer = iss || resolveProjectIssuer();
  const jwt = new jose.SignJWT({
    sub: payload.sub || crypto.randomUUID(),
    session_id: payload.session_id || payload.sessionId || crypto.randomUUID(),
    email: payload.email,
    phone: payload.phone || payload.phoneNumber,
    aal: payload.aal || 'aal1',
    amr: payload.amr || [{ method: 'otp', timestamp: nowSec }],
    ...payload,
  })
    .setProtectedHeader({ alg, kid })
    .setIssuer(targetIssuer)
    .setAudience(aud)
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + (payload.expInSeconds !== undefined ? payload.expInSeconds : expInSeconds));

  return jwt.sign(privateKey);
}

/**
 * Verify JWT signature and claims using supported Supabase algorithms (ES256, RS256, HS256)
 * Validates signature, algorithm, emergency revocation, issuer, audience, and expiry.
 * 
 * @param {string} token
 * @param {Object} [options]
 * @param {string} [options.expectedIssuer]
 * @param {string} [options.expectedAudience='authenticated']
 * @returns {Promise<{ userId: string, sessionId: string|null, email: string|null, phoneNumber: string|null, aal: string, amr: Array, userMetadata: Object, appMetadata: Object, rawPayload: Object }>}
 */
async function verifyToken(token, options = {}) {
  if (!token || typeof token !== 'string') {
    throw new AppError('Authorization token required', 401, ErrorCodes.AUTH_REQUIRED);
  }

  // 1. Decode protected header without verification to inspect algorithm and kid
  let header;
  try {
    header = jose.decodeProtectedHeader(token);
  } catch (err) {
    throw new AppError('Malformed token structure', 401, ErrorCodes.TOKEN_INVALID);
  }

  const isProduction = process.env.NODE_ENV === 'production';
  const allowedAlgorithms = isProduction ? ['ES256'] : ['ES256', 'RS256', 'HS256'];

  // In production, HS256 is strictly prohibited; only asymmetric ES256/JWKS is allowed
  if (isProduction && header.alg === 'HS256') {
    throw new AppError('HS256 symmetric signature algorithm is strictly forbidden in production. ES256 asymmetric JWKS verification is required.', 401, ErrorCodes.TOKEN_INVALID);
  }

  if (!header.alg || !allowedAlgorithms.includes(header.alg)) {
    throw new AppError(`Unsupported token algorithm: ${header.alg}`, 401, ErrorCodes.TOKEN_INVALID);
  }

  // Emergency revoked-kid check: Reject immediately before cryptographic verification
  if (header.kid && isKidRevoked(header.kid)) {
    throw new AppError(
      `Signing key (kid: "${header.kid}") has been revoked by emergency security policy.`,
      401,
      ErrorCodes.TOKEN_INVALID
    );
  }

  // Exact verified project issuer verification (no loose arrays or unverified fallback domains)
  let isFirstPartyToken = false;
  if (!options.expectedIssuer && !customKeyStore && header.alg === 'ES256' && header.kid === FIRST_PARTY_KID) {
    try {
      const payloadSegment = token.split('.')[1];
      if (payloadSegment) {
        const unverified = JSON.parse(base64UrlDecode(payloadSegment));
        if (unverified?.iss === FIRST_PARTY_ISSUER) {
          isFirstPartyToken = true;
        }
      }
    } catch {
      // ignore decode error; jose will reject invalid token cleanly
    }
  }

  const expectedIssuer = isFirstPartyToken ? FIRST_PARTY_ISSUER : (options.expectedIssuer || resolveProjectIssuer());
  if (isProduction && expectedIssuer.includes('wvsytgquphupjitscwoe.supabase.co')) {
    throw new AppError(
      'Configuration error: Development Supabase project URL cannot be used in production.',
      500,
      ErrorCodes.CONFIG_ERROR
    );
  }
  const expectedAudience = options.expectedAudience || 'authenticated';

  // 2. Resolve key: if customKeyStore is defined, use it; otherwise handle first-party ES256, HS256 (dev/test), or Supabase JWKS
  let verifiedResult;
  try {
    const keyResolver = async (protectedHeader, tokenInstance) => {
      if (isFirstPartyToken) {
        if (protectedHeader.alg !== 'ES256') {
          throw new AppError('First-party tokens require ES256 signature.', 401, ErrorCodes.TOKEN_INVALID);
        }
        return getFirstPartySigningKeys().publicKey;
      }

      if (customKeyStore) {
        if (typeof customKeyStore === 'function') {
          return customKeyStore(protectedHeader, tokenInstance);
        }
        return customKeyStore;
      }

      // If token uses HS256 symmetric secret, verify against SUPABASE_JWT_SECRET (non-production only)
      if (protectedHeader.alg === 'HS256') {
        if (isProduction) {
          throw new AppError('HS256 fallback cannot be activated in production', 401, ErrorCodes.TOKEN_INVALID);
        }
        return new TextEncoder().encode(SUPABASE_JWT_SECRET);
      }

      // Otherwise, resolve asymmetric key via JWKS
      const jwks = getKeyStore();
      return jwks(protectedHeader, tokenInstance);
    };

    verifiedResult = await jose.jwtVerify(token, keyResolver, {
      issuer: expectedIssuer, // Exact match on verified project issuer
      audience: expectedAudience,
      algorithms: allowedAlgorithms,
    });
  } catch (err) {
    if (err.errorCode === ErrorCodes.CONFIG_ERROR || err.message?.includes('Configuration error')) {
      throw err;
    }
    if (err.code === 'ERR_JWT_EXPIRED') {
      throw new AppError('Token has expired', 401, ErrorCodes.TOKEN_EXPIRED);
    }
    if (
      err.code === 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' ||
      err.code === 'ERR_JWKS_NO_MATCHING_KEY' ||
      err.code === 'ERR_JWS_INVALID'
    ) {
      throw new AppError('Invalid token signature', 401, ErrorCodes.TOKEN_INVALID);
    }
    if (
      err.name === 'JWKSClientError' ||
      err.name === 'JWKSTimeout' ||
      err.code === 'ERR_JWKS_TIMEOUT' ||
      err.code === 'ECONNREFUSED' ||
      err.code === 'ENOTFOUND' ||
      (err.message && (err.message.includes('fetch failed') || err.message.includes('ECONNREFUSED') || err.message.includes('ENOTFOUND')))
    ) {
      throw new AppError('JWKS key service unreachable. Token verification failed safely.', 401, ErrorCodes.TOKEN_INVALID);
    }
    if (err.code === 'ERR_JWT_CLAIM_VALIDATION_FAILED') {
      if (err.claim === 'iss') {
        throw new AppError('Invalid token issuer', 401, ErrorCodes.TOKEN_INVALID);
      }
      if (err.claim === 'aud') {
        throw new AppError('Invalid token audience', 401, ErrorCodes.TOKEN_INVALID);
      }
      throw new AppError(`Token claim validation failed for ${err.claim}`, 401, ErrorCodes.TOKEN_INVALID);
    }
    throw new AppError(err.message || 'Token verification failed', 401, ErrorCodes.TOKEN_INVALID);
  }

  const payload = verifiedResult.payload;
  const userId = payload.sub;
  if (!userId) {
    throw new AppError('Token subject (sub) missing', 401, ErrorCodes.TOKEN_INVALID);
  }

  return {
    userId,
    sessionId: payload.session_id || payload.sessionId || null,
    email: payload.email || null,
    phoneNumber: payload.phone || payload.phone_number || null,
    aal: payload.aal || 'aal1',
    amr: payload.amr || [],
    userMetadata: payload.user_metadata || {},
    appMetadata: payload.app_metadata || {},
    rawPayload: payload,
  };
}

/**
 * Backward compatibility synchronous HS256 token verification (strictly forbidden in production)
 */
function verifyHs256Token(token, secret = SUPABASE_JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    throw new AppError('HS256 symmetric signature verification is strictly forbidden in production. ES256 asymmetric JWKS verification is required.', 401, ErrorCodes.TOKEN_INVALID);
  }

  if (!token || typeof token !== 'string') {
    throw new AppError('Token is missing or not a string', 401, ErrorCodes.AUTH_REQUIRED);
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AppError('Malformed token structure', 401, ErrorCodes.TOKEN_INVALID);
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const data = `${encodedHeader}.${encodedPayload}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(data).digest();
  const actualSig = Buffer.from(encodedSignature.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    throw new AppError('Invalid token signature', 401, ErrorCodes.TOKEN_INVALID);
  }

  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch (err) {
    throw new AppError('Invalid token JSON payload', 401, ErrorCodes.TOKEN_INVALID);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < nowSec) {
    throw new AppError('Token has expired', 401, ErrorCodes.TOKEN_EXPIRED);
  }

  if (payload.iss && payload.iss !== 'supabase' && !payload.iss.includes('supabase.co')) {
    throw new AppError('Invalid token issuer', 401, ErrorCodes.TOKEN_INVALID);
  }

  return payload;
}

module.exports = {
  prewarmJwks,
  verifyToken,
  verifyHs256Token,
  signFirstPartyToken,
  FIRST_PARTY_ISSUER,
  FIRST_PARTY_KID,
  createTestToken,
  createAsyncTestToken,
  setJwksStore,
  clearJwksCache,
  base64UrlDecode,
  base64UrlEncode,
  resolveProjectIssuer,
  getJwksUri,
  addRevokedKid,
  removeRevokedKid,
  isKidRevoked,
  getRevokedKids,
  clearRevokedKids,
  JWKS_CACHE_MAX_AGE_MS,
  JWKS_COOLDOWN_DURATION_MS,
  JWKS_TIMEOUT_DURATION_MS,
  ALLOWED_ALGORITHMS,
};

// Backwards-compatible getter properties on module.exports
Object.defineProperty(module.exports, 'VERIFIED_PROJECT_ISSUER', {
  get: () => resolveProjectIssuer(),
  enumerable: true,
  configurable: true,
});
Object.defineProperty(module.exports, 'DEFAULT_ISSUER', {
  get: () => resolveProjectIssuer(),
  enumerable: true,
  configurable: true,
});
Object.defineProperty(module.exports, 'DEFAULT_JWKS_URI', {
  get: () => getJwksUri(),
  enumerable: true,
  configurable: true,
});
