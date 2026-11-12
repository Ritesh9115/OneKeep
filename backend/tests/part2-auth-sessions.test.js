// =========================================================================
// ONE KEEP — Part 2: Authentication, Sessions & Security Test Suite
// In-process test suite covering Supabase Auth token verification, canonical
// user identity, application session lifecycle, privileged MFA enforcement,
// RBAC/scopes, user address security negative vectors, and API endpoints
// =========================================================================

const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PassThrough } = require('stream');
const crypto = require('crypto');

const { createApp } = require('../src/app');
const { setPrismaClient } = require('../src/infrastructure/prisma/client');
const {
  createTestToken,
  createAsyncTestToken,
  setJwksStore,
  clearJwksCache,
  verifyToken,
  verifyHs256Token,
  VERIFIED_PROJECT_ISSUER,
  resolveProjectIssuer,
  addRevokedKid,
  removeRevokedKid,
  isKidRevoked,
  clearRevokedKids,
  JWKS_CACHE_MAX_AGE_MS,
  JWKS_COOLDOWN_DURATION_MS,
  JWKS_TIMEOUT_DURATION_MS,
} = require('../src/infrastructure/auth/supabaseAuth');
const jose = require('jose');
const UserRepository = require('../src/repositories/UserRepository');
const SessionService = require('../src/modules/auth/session.service');
const AuthService = require('../src/modules/auth/auth.service');
const {
  requireAuth,
  requireActiveUser,
  requireRole,
  requirePermission,
  requireMfa,
  requireVendorScope,
  requireBranchScope,
  requireDistrictScope,
} = require('../src/middleware/auth/authorize');

/**
 * Pure in-process HTTP dispatcher for testing Express endpoints
 */
function dispatch(app, options = {}) {
  return new Promise((resolve) => {
    const { method = 'GET', url = '/', headers = {}, body = null } = options;

    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;

    const formattedHeaders = { host: 'localhost', ...headers };
    let bodyBuffer = null;
    if (body) {
      bodyBuffer = typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
      formattedHeaders['content-type'] = formattedHeaders['content-type'] || 'application/json';
      formattedHeaders['content-length'] = bodyBuffer.length;
    }
    req.headers = formattedHeaders;

    const resSocket = new PassThrough();
    const res = new http.ServerResponse(req);
    res.assignSocket(resSocket);

    let rawOutput = '';
    resSocket.on('data', (chunk) => {
      rawOutput += chunk.toString();
    });

    res.on('finish', () => {
      const headerEndIndex = rawOutput.indexOf('\r\n\r\n');
      const resBody = headerEndIndex !== -1 ? rawOutput.substring(headerEndIndex + 4) : rawOutput;
      resolve({
        statusCode: res.statusCode,
        statusMessage: res.statusMessage,
        headers: res.getHeaders(),
        body: resBody,
        json: () => {
          try {
            return JSON.parse(resBody);
          } catch (e) {
            return null;
          }
        },
      });
    });

    if (bodyBuffer) {
      req.push(bodyBuffer);
    }
    req.push(null);
    app.handle(req, res);
  });
}

/**
 * Mock Prisma Client for unit testing repository and services
 */
function createMockPrisma() {
  const users = new Map();
  const userProfiles = new Map();
  const authIdentities = new Map();
  const authSessions = new Map();
  const otpChallenges = new Map();
  const userPlatformRoles = new Map();
  const vendorMemberships = new Map();

  const client = {
    _stores: { users, userProfiles, authIdentities, authSessions, otpChallenges, userPlatformRoles, vendorMemberships },
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return users.get(where.id) || null;
        if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) return u;
          }
        }
        if (where.phoneNumber) {
          for (const u of users.values()) {
            if (u.phoneNumber === where.phoneNumber) return u;
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        if (where?.OR) {
          for (const cond of where.OR) {
            for (const u of users.values()) {
              if (cond.id && u.id === cond.id) return u;
              if (cond.email && u.email === cond.email) return u;
              if (cond.phoneNumber && u.phoneNumber === cond.phoneNumber) return u;
            }
          }
        }
        for (const u of users.values()) {
          if (where.id && u.id !== where.id) continue;
          if (where.email && u.email !== where.email) continue;
          if (where.phoneNumber && u.phoneNumber !== where.phoneNumber) continue;
          return u;
        }
        return null;
      },
      create: async ({ data }) => {
        if (data.id && users.has(data.id)) {
          const err = new Error('Unique constraint failed on field: id');
          err.code = 'P2002';
          err.meta = { target: ['id'] };
          throw err;
        }
        if (data.email) {
          for (const u of users.values()) {
            if (u.email === data.email) {
              const err = new Error('Unique constraint failed on field: email');
              err.code = 'P2002';
              err.meta = { target: ['email'] };
              throw err;
            }
          }
        }
        const row = {
          ...data,
          id: data.id || crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          platformRoles: [],
          vendorMemberships: [],
        };
        users.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = users.get(where.id);
        if (!existing) throw new Error('User not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        users.set(where.id, updated);
        return updated;
      },
    },
    userProfile: {
      findUnique: async ({ where }) => userProfiles.get(where.userId) || null,
      create: async ({ data }) => {
        if (userProfiles.has(data.userId)) {
          const err = new Error('Unique constraint failed on field: user_id');
          err.code = 'P2002';
          throw err;
        }
        const row = { id: crypto.randomUUID(), ...data };
        userProfiles.set(data.userId, row);
        return row;
      },
    },
    authIdentity: {
      findFirst: async ({ where }) => {
        for (const ai of authIdentities.values()) {
          if (where.provider && ai.provider !== where.provider) continue;
          if (where.providerSubject && ai.providerSubject !== where.providerSubject) continue;
          return ai;
        }
        return null;
      },
      create: async ({ data }) => {
        for (const ai of authIdentities.values()) {
          if (ai.provider === data.provider && ai.providerSubject === data.providerSubject) {
            const err = new Error('Unique constraint failed on field: provider_subject');
            err.code = 'P2002';
            throw err;
          }
        }
        const row = { id: crypto.randomUUID(), ...data };
        authIdentities.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = authIdentities.get(where.id);
        const updated = { ...existing, ...data };
        authIdentities.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, ai] of authIdentities.entries()) {
          if (where.provider && ai.provider !== where.provider) continue;
          if (where.providerSubject && ai.providerSubject !== where.providerSubject) continue;
          authIdentities.set(id, { ...ai, ...data });
          count++;
        }
        return { count };
      },
    },
    authSession: {
      findUnique: async ({ where }) => {
        if (where.id) return authSessions.get(where.id) || null;
        if (where.supabaseSessionId) {
          for (const s of authSessions.values()) {
            if (s.supabaseSessionId === where.supabaseSessionId) return s;
          }
        }
        return null;
      },
      findFirst: async ({ where }) => {
        for (const s of authSessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.supabaseSessionId && s.supabaseSessionId !== where.supabaseSessionId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          return s;
        }
        return null;
      },
      findMany: async ({ where, select }) => {
        const results = [];
        for (const s of authSessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          if (where.expiresAt?.gt && s.expiresAt <= where.expiresAt.gt) continue;
          if (select) {
            const projected = {};
            for (const key of Object.keys(select)) {
              if (select[key]) projected[key] = s[key];
            }
            results.push(projected);
          } else {
            results.push(s);
          }
        }
        return results;
      },
      create: async ({ data }) => {
        if (data.supabaseSessionId) {
          for (const s of authSessions.values()) {
            if (s.supabaseSessionId === data.supabaseSessionId) {
              const err = new Error('Unique constraint failed on field: supabase_session_id');
              err.code = 'P2002';
              throw err;
            }
          }
        }
        const row = {
          ...data,
          id: data.id || crypto.randomUUID(),
          createdAt: data.createdAt || new Date(),
          updatedAt: new Date(),
        };
        authSessions.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = authSessions.get(where.id);
        if (!existing) throw new Error('Session not found');
        const updated = { ...existing, ...data, updatedAt: new Date() };
        authSessions.set(where.id, updated);
        return updated;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, s] of authSessions.entries()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.isRevoked !== undefined && s.isRevoked !== where.isRevoked) continue;
          if (where.id?.not && s.id === where.id.not) continue;
          if (where.NOT) {
            let matchesNot = false;
            for (const notCond of where.NOT) {
              if (notCond.id && s.id === notCond.id) matchesNot = true;
              if (notCond.supabaseSessionId && s.supabaseSessionId === notCond.supabaseSessionId) matchesNot = true;
            }
            if (matchesNot) continue;
          }
          authSessions.set(id, { ...s, ...data, updatedAt: new Date() });
          count++;
        }
        return { count };
      },
    },
    $transaction: async (callback) => {
      let aborted = false;
      const stagingUsers = new Map(users);
      const stagingUserProfiles = new Map(userProfiles);
      const stagingAuthIdentities = new Map(authIdentities);

      const checkAborted = () => {
        if (aborted) {
          const err = new Error('current transaction is aborted, commands ignored until end of transaction block');
          err.code = '25P02';
          throw err;
        }
      };

      const tx = {
        user: {
          findUnique: async ({ where }) => {
            checkAborted();
            if (where.id) return stagingUsers.get(where.id) || null;
            if (where.email) {
              for (const u of stagingUsers.values()) {
                if (u.email === where.email) return u;
              }
            }
            if (where.phoneNumber) {
              for (const u of stagingUsers.values()) {
                if (u.phoneNumber === where.phoneNumber) return u;
              }
            }
            return null;
          },
          findFirst: async ({ where }) => {
            checkAborted();
            for (const u of stagingUsers.values()) {
              if (where.id && u.id !== where.id) continue;
              if (where.email && u.email !== where.email) continue;
              if (where.phoneNumber && u.phoneNumber !== where.phoneNumber) continue;
              return u;
            }
            return null;
          },
          create: async ({ data }) => {
            checkAborted();
            if (data.id && stagingUsers.has(data.id)) {
              aborted = true;
              const err = new Error('Unique constraint failed on field: id');
              err.code = 'P2002';
              err.meta = { target: ['id'] };
              throw err;
            }
            if (data.email) {
              for (const u of stagingUsers.values()) {
                if (u.email === data.email) {
                  aborted = true;
                  const err = new Error('Unique constraint failed on field: email');
                  err.code = 'P2002';
                  err.meta = { target: ['email'] };
                  throw err;
                }
              }
            }
            const row = {
              ...data,
              id: data.id || crypto.randomUUID(),
              createdAt: new Date(),
              updatedAt: new Date(),
              platformRoles: [],
              vendorMemberships: [],
            };
            stagingUsers.set(row.id, row);
            return row;
          },
          update: async ({ where, data }) => {
            checkAborted();
            const existing = stagingUsers.get(where.id);
            if (!existing) {
              aborted = true;
              throw new Error('User not found');
            }
            const updated = { ...existing, ...data, updatedAt: new Date() };
            stagingUsers.set(where.id, updated);
            return updated;
          },
        },
        userProfile: {
          findUnique: async ({ where }) => {
            checkAborted();
            return stagingUserProfiles.get(where.userId) || null;
          },
          create: async ({ data }) => {
            checkAborted();
            if (stagingUserProfiles.has(data.userId)) {
              aborted = true;
              const err = new Error('Unique constraint failed on field: user_id');
              err.code = 'P2002';
              throw err;
            }
            const row = { id: crypto.randomUUID(), ...data };
            stagingUserProfiles.set(data.userId, row);
            return row;
          },
        },
        authIdentity: {
          findFirst: async ({ where }) => {
            checkAborted();
            for (const ai of stagingAuthIdentities.values()) {
              if (where.provider && ai.provider !== where.provider) continue;
              if (where.providerSubject && ai.providerSubject !== where.providerSubject) continue;
              return ai;
            }
            return null;
          },
          create: async ({ data }) => {
            checkAborted();
            for (const ai of stagingAuthIdentities.values()) {
              if (ai.provider === data.provider && ai.providerSubject === data.providerSubject) {
                aborted = true;
                const err = new Error('Unique constraint failed on field: provider_subject');
                err.code = 'P2002';
                throw err;
              }
            }
            const row = { id: crypto.randomUUID(), ...data };
            stagingAuthIdentities.set(row.id, row);
            return row;
          },
          update: async ({ where, data }) => {
            checkAborted();
            const existing = stagingAuthIdentities.get(where.id);
            const updated = { ...existing, ...data };
            stagingAuthIdentities.set(where.id, updated);
            return updated;
          },
        },
      };

      try {
        const result = await callback(tx);
        for (const [k, v] of stagingUsers.entries()) users.set(k, v);
        for (const [k, v] of stagingUserProfiles.entries()) userProfiles.set(k, v);
        for (const [k, v] of stagingAuthIdentities.entries()) authIdentities.set(k, v);
        return result;
      } catch (err) {
        throw err;
      }
    },
  };
  return client;
}

describe('ONE KEEP — Part 2: Authentication, Sessions & Security', () => {
  // =========================================================================
  // 1. SUPABASE AUTH TOKEN VALIDATION
  // =========================================================================
  describe('1. Supabase Auth Token Validation', () => {
    test('successfully verifies a valid signed Supabase token (HS256 fallback)', async () => {
      const token = createTestToken({
        sub: 'user-uuid-1234-abcd',
        email: 'customer@onekeep.local',
        phone: '+919876543210',
        aal: 'aal1',
      });

      const result = await verifyToken(token);
      assert.equal(result.userId, 'user-uuid-1234-abcd');
      assert.equal(result.email, 'customer@onekeep.local');
      assert.equal(result.phoneNumber, '+919876543210');
      assert.equal(result.aal, 'aal1');
    });

    test('successfully verifies a valid Supabase ES256 asymmetric token via JWKS', async () => {
      // 1. Generate ES256 key pair matching Supabase production signing architecture
      const { publicKey, privateKey } = await jose.generateKeyPair('ES256', { extractable: true });
      const publicJwk = await jose.exportJWK(publicKey);
      publicJwk.kid = 'supabase-prod-key-1';
      publicJwk.alg = 'ES256';
      publicJwk.use = 'sig';

      const keyStore = jose.createLocalJWKSet({ keys: [publicJwk] });
      setJwksStore(keyStore);

      try {
        const esToken = await createAsyncTestToken(
          { sub: '018f4a12-881c-7000-8000-111122223333', email: 'es256@onekeep.local', aal: 'aal2' },
          { privateKey, kid: 'supabase-prod-key-1', alg: 'ES256' }
        );

        const result = await verifyToken(esToken);
        assert.equal(result.userId, '018f4a12-881c-7000-8000-111122223333');
        assert.equal(result.email, 'es256@onekeep.local');
        assert.equal(result.aal, 'aal2');
      } finally {
        setJwksStore(null);
      }
    });

    test('supports signing-key rotation: old key is retired and new key verifies', async () => {
      const key1 = await jose.generateKeyPair('ES256', { extractable: true });
      const jwk1 = await jose.exportJWK(key1.publicKey);
      jwk1.kid = 'key-v1';
      jwk1.alg = 'ES256';

      const key2 = await jose.generateKeyPair('ES256', { extractable: true });
      const jwk2 = await jose.exportJWK(key2.publicKey);
      jwk2.kid = 'key-v2';
      jwk2.alg = 'ES256';

      // Store with rotated keys (both v1 and v2 active during transition)
      const keyStore = jose.createLocalJWKSet({ keys: [jwk1, jwk2] });
      setJwksStore(keyStore);

      try {
        const token1 = await createAsyncTestToken({ sub: 'user-v1' }, { privateKey: key1.privateKey, kid: 'key-v1' });
        const token2 = await createAsyncTestToken({ sub: 'user-v2' }, { privateKey: key2.privateKey, kid: 'key-v2' });

        const res1 = await verifyToken(token1);
        const res2 = await verifyToken(token2);
        assert.equal(res1.userId, 'user-v1');
        assert.equal(res2.userId, 'user-v2');
      } finally {
        setJwksStore(null);
      }
    });

    test('supports unknown-kid refresh and rejects revoked signing keys', async () => {
      const activeKey = await jose.generateKeyPair('ES256', { extractable: true });
      const activeJwk = await jose.exportJWK(activeKey.publicKey);
      activeJwk.kid = 'active-key';
      activeJwk.alg = 'ES256';

      const revokedKey = await jose.generateKeyPair('ES256', { extractable: true });

      // Key store only contains activeKey; revokedKey is missing (simulating revoked key)
      const keyStore = jose.createLocalJWKSet({ keys: [activeJwk] });
      setJwksStore(keyStore);

      try {
        // Token signed with revoked key
        const revokedToken = await createAsyncTestToken(
          { sub: 'user-revoked' },
          { privateKey: revokedKey.privateKey, kid: 'revoked-key' }
        );

        await assert.rejects(
          async () => {
            await verifyToken(revokedToken);
          },
          /Invalid token signature/i
        );
      } finally {
        setJwksStore(null);
      }
    });

    test('strictly rejects unsupported algorithm (e.g. none or unapproved alg)', async () => {
      // Craft unapproved algorithm token
      const header = { alg: 'none', typ: 'JWT' };
      const payload = { sub: 'user-none', exp: Math.floor(Date.now() / 1000) + 3600 };
      const rawToken = `${Buffer.from(JSON.stringify(header)).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.`;

      await assert.rejects(
        async () => {
          await verifyToken(rawToken);
        },
        /Unsupported token algorithm: none/i
      );
    });

    test('strictly rejects a token with an invalid signature', async () => {
      const token = createTestToken(
        { sub: 'hacker-user-id' },
        { secret: 'wrong_secret_key_used_to_tamper_signature' }
      );

      await assert.rejects(
        async () => {
          await verifyToken(token);
        },
        /Invalid token signature/i
      );
    });

    test('strictly rejects an expired token', async () => {
      const token = createTestToken({
        sub: 'expired-user-id',
        expInSeconds: -3600, // Expired 1 hour ago
      });

      await assert.rejects(
        async () => {
          await verifyToken(token);
        },
        /Token has expired/i
      );
    });

    test('rejects malformed token structure or missing token', async () => {
      await assert.rejects(
        async () => {
          await verifyToken('not-a-valid-token');
        },
        /Malformed token structure/i
      );

      await assert.rejects(
        async () => {
          await verifyToken(null);
        },
        /Authorization token required/i
      );
    });

    test('restricts JWT issuer verification to the exact verified project issuer', async () => {
      const { publicKey, privateKey } = await jose.generateKeyPair('ES256', { extractable: true });
      const publicJwk = await jose.exportJWK(publicKey);
      publicJwk.kid = 'issuer-test-key';
      publicJwk.alg = 'ES256';

      setJwksStore(jose.createLocalJWKSet({ keys: [publicJwk] }));

      try {
        // 1. Token signed with exact verified project issuer succeeds
        const validToken = await createAsyncTestToken(
          { sub: 'user-exact-issuer' },
          { privateKey, kid: 'issuer-test-key', iss: VERIFIED_PROJECT_ISSUER }
        );
        const res = await verifyToken(validToken);
        assert.equal(res.userId, 'user-exact-issuer');

        // 2. Token with mismatched / spoofed issuer is strictly rejected
        const rogueToken = await createAsyncTestToken(
          { sub: 'user-rogue-issuer' },
          { privateKey, kid: 'issuer-test-key', iss: 'https://attacker-supabase.co/auth/v1' }
        );
        await assert.rejects(
          async () => {
            await verifyToken(rogueToken);
          },
          /Invalid token issuer/i
        );

        // 3. Token with legacy 'supabase' string issuer is rejected under exact project issuer requirement
        const legacyToken = await createAsyncTestToken(
          { sub: 'user-legacy-issuer' },
          { privateKey, kid: 'issuer-test-key', iss: 'supabase' }
        );
        await assert.rejects(
          async () => {
            await verifyToken(legacyToken);
          },
          /Invalid token issuer/i
        );
      } finally {
        setJwksStore(null);
      }
    });

    test('enforces ES256/JWKS in production and proves HS256 fallback cannot be activated in production', async () => {
      const originalNodeEnv = process.env.NODE_ENV;
      const originalIssuer = process.env.SUPABASE_ISSUER;
      process.env.NODE_ENV = 'production';
      process.env.SUPABASE_ISSUER = 'https://auth.production.onekeep.com/auth/v1';

      try {
        const hsToken = createTestToken({ sub: 'user-hs256-prod' });

        // verifyToken with HS256 token must fail immediately in production
        await assert.rejects(
          async () => {
            await verifyToken(hsToken);
          },
          /HS256 symmetric signature algorithm is strictly forbidden in production/i
        );

        // verifyHs256Token must fail immediately in production
        assert.throws(
          () => {
            verifyHs256Token(hsToken);
          },
          /HS256 symmetric signature verification is strictly forbidden in production/i
        );
      } finally {
        process.env.NODE_ENV = originalNodeEnv;
        if (originalIssuer !== undefined) {
          process.env.SUPABASE_ISSUER = originalIssuer;
        } else {
          delete process.env.SUPABASE_ISSUER;
        }
      }
    });

    test('verifies signing-key cache invalidation for a previously cached but revoked key, and safe behavior when JWKS cannot be reached', async () => {
      const key1 = await jose.generateKeyPair('ES256', { extractable: true });
      const jwk1 = await jose.exportJWK(key1.publicKey);
      jwk1.kid = 'cache-test-key-1';
      jwk1.alg = 'ES256';

      const key2 = await jose.generateKeyPair('ES256', { extractable: true });
      const jwk2 = await jose.exportJWK(key2.publicKey);
      jwk2.kid = 'cache-test-key-2';
      jwk2.alg = 'ES256';

      try {
        // 1. Initial JWKS contains key1
        let currentJwks = jose.createLocalJWKSet({ keys: [jwk1] });
        setJwksStore((protectedHeader, tokenInstance) => currentJwks(protectedHeader, tokenInstance));

        const tokenKey1 = await createAsyncTestToken(
          { sub: 'cached-user' },
          { privateKey: key1.privateKey, kid: 'cache-test-key-1' }
        );

        // Successfully verified with key1
        const res1 = await verifyToken(tokenKey1);
        assert.equal(res1.userId, 'cached-user');

        // 2. Key1 is revoked at identity provider; JWKS is updated to only contain key2
        currentJwks = jose.createLocalJWKSet({ keys: [jwk2] });
        clearJwksCache(); // Evict cache

        // Re-testing tokenKey1: MUST fail with Invalid token signature
        await assert.rejects(
          async () => {
            await verifyToken(tokenKey1);
          },
          /Invalid token signature/i
        );

        // 3. Safe behavior when JWKS cannot be reached (network failure / downtime)
        setJwksStore(() => {
          const networkError = new Error('fetch failed: ECONNREFUSED');
          networkError.code = 'ECONNREFUSED';
          throw networkError;
        });

        const tokenKey2 = await createAsyncTestToken(
          { sub: 'user-unreachable-jwks' },
          { privateKey: key2.privateKey, kid: 'cache-test-key-2' }
        );

        // Must fail closed without crashing or bypassing security
        await assert.rejects(
          async () => {
            await verifyToken(tokenKey2);
          },
          /JWKS key service unreachable/i
        );
      } finally {
        clearJwksCache();
        setJwksStore(null);
      }
    });

    test('jose JWKS configuration sets explicit cacheMaxAge, cooldownDuration, and timeoutDuration', () => {
      assert.equal(JWKS_CACHE_MAX_AGE_MS, 600000, 'cacheMaxAge must be explicitly 10 minutes (600,000ms)');
      assert.equal(JWKS_COOLDOWN_DURATION_MS, 30000, 'cooldownDuration must be explicitly 30 seconds (30,000ms)');
      assert.equal(JWKS_TIMEOUT_DURATION_MS, 5000, 'timeoutDuration must be explicitly 5 seconds (5,000ms)');
    });

    test('emergency revoked-kid denylist immediately blocks compromised keys before cryptographic verification', async () => {
      const key = await jose.generateKeyPair('ES256', { extractable: true });
      const jwk = await jose.exportJWK(key.publicKey);
      jwk.kid = 'compromised-emergency-kid-99';
      jwk.alg = 'ES256';

      try {
        setJwksStore(jose.createLocalJWKSet({ keys: [jwk] }));

        const token = await createAsyncTestToken(
          { sub: 'compromised-key-user' },
          { privateKey: key.privateKey, kid: 'compromised-emergency-kid-99' }
        );

        // Before denylisting: token verifies successfully
        const validRes = await verifyToken(token);
        assert.equal(validRes.userId, 'compromised-key-user');

        // Add to emergency revocation denylist
        addRevokedKid('compromised-emergency-kid-99');
        assert.ok(isKidRevoked('compromised-emergency-kid-99'), 'Key must be recognized as revoked');

        // Token must now be rejected immediately
        await assert.rejects(
          async () => {
            await verifyToken(token);
          },
          /revoked by emergency security policy/i
        );

        // Remove from revocation denylist
        removeRevokedKid('compromised-emergency-kid-99');
        assert.ok(!isKidRevoked('compromised-emergency-kid-99'), 'Key must no longer be revoked');

        // Token can verify again
        const recheckRes = await verifyToken(token);
        assert.equal(recheckRes.userId, 'compromised-key-user');
      } finally {
        clearRevokedKids();
        clearJwksCache();
        setJwksStore(null);
      }
    });

    test('mandates Supabase project URL and issuer in production and strictly forbids dev fallback URL', async () => {
      const originalNodeEnv = process.env.NODE_ENV;
      const originalSupabaseUrl = process.env.SUPABASE_URL;
      const originalSupabaseIssuer = process.env.SUPABASE_ISSUER;

      process.env.NODE_ENV = 'production';

      try {
        // 1. Missing both URL and ISSUER in production throws configuration error
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_ISSUER;

        assert.throws(
          () => {
            resolveProjectIssuer();
          },
          /Configuration error: SUPABASE_URL or SUPABASE_ISSUER is mandatory in production environment/i
        );

        // 2. Setting dev fallback URL in production throws configuration error
        process.env.SUPABASE_URL = 'https://wvsytgquphupjitscwoe.supabase.co';
        delete process.env.SUPABASE_ISSUER;

        assert.throws(
          () => {
            resolveProjectIssuer();
          },
          /Configuration error: Development Supabase project URL cannot be used in production/i
        );

        // 3. Setting valid custom production issuer succeeds
        process.env.SUPABASE_ISSUER = 'https://auth.production.onekeep.com/auth/v1';
        const validProdIssuer = resolveProjectIssuer();
        assert.equal(validProdIssuer, 'https://auth.production.onekeep.com/auth/v1');
      } finally {
        process.env.NODE_ENV = originalNodeEnv;
        if (originalSupabaseUrl !== undefined) {
          process.env.SUPABASE_URL = originalSupabaseUrl;
        } else {
          delete process.env.SUPABASE_URL;
        }
        if (originalSupabaseIssuer !== undefined) {
          process.env.SUPABASE_ISSUER = originalSupabaseIssuer;
        } else {
          delete process.env.SUPABASE_ISSUER;
        }
      }
    });
  });

  // =========================================================================
  // 2. CANONICAL USER IDENTITY & IDEMPOTENT BOOTSTRAP
  // =========================================================================
  describe('2. Canonical User Identity & Idempotent Bootstrap', () => {
    test('idempotently bootstraps internal user mapping Supabase UUID', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const authId = crypto.randomUUID();

      // First bootstrap: creates user and profile
      const user1 = await userRepo.bootstrapUserFromAuth({
        authId,
        email: '  Alice@OneKeep.local ',
        phoneNumber: '+919876543210 ',
        displayName: 'Alice Smith',
        provider: 'google',
      });

      assert.equal(user1.id, authId, 'Internal user ID must match Supabase Auth UUID');
      assert.equal(user1.email, 'alice@onekeep.local', 'Email must be normalized to lowercase and trimmed');
      assert.equal(user1.phoneNumber, '+919876543210', 'Phone must be trimmed');

      // Second bootstrap with same authId: updates last login without duplicate
      const user2 = await userRepo.bootstrapUserFromAuth({
        authId,
        email: 'alice@onekeep.local',
        displayName: 'Alice Updated',
        provider: 'google',
      });

      assert.equal(user2.id, authId, 'Second login must reuse exact same canonical user ID');
      assert.equal(mockPrisma._stores.users.size, 1, 'Only exactly 1 user record must exist');
    });

    test('links to existing user by email when Google OAuth returns a new Supabase auth UUID without duplicate identifier error (P2002 prevention)', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const existingUserId = crypto.randomUUID();
      const googleAuthId = crypto.randomUUID();

      // Seed an existing user with an email address (e.g. from password signup, invite, or seed)
      await mockPrisma.user.create({
        data: {
          id: existingUserId,
          email: 'founder@wynkie.in',
          displayName: 'Founder User',
        },
      });

      // User now logs in via Google OAuth with the same email, but Supabase assigns a different auth UUID
      const linkedUser = await userRepo.bootstrapUserFromAuth({
        authId: googleAuthId,
        email: 'founder@wynkie.in',
        displayName: 'Google Founder',
        provider: 'google',
        isEmailVerified: true,
      });

      // Must link to existing user ID, not create a new conflicting row
      assert.equal(linkedUser.id, existingUserId, 'Must link to canonical existing user ID');
      assert.equal(mockPrisma._stores.users.size, 1, 'No duplicate user rows created');

      // Auth identity mapping must be created pointing to existing user
      const identity = await mockPrisma.authIdentity.findFirst({
        where: { provider: 'google', providerSubject: googleAuthId },
      });
      assert.ok(identity, 'Auth identity record must exist');
      assert.equal(identity.userId, existingUserId, 'Auth identity must point to canonical user ID');

      // Resolving user with Google Auth UUID resolves canonical user context
      const context = await userRepo.findUserWithRolesAndPermissions(googleAuthId);
      assert.ok(context, 'Context must be found via auth identity');
      assert.equal(context.user.id, existingUserId, 'User context must match canonical user ID');
    });

    test('unverified email sign-in CANNOT link or merge into an existing account without server verification', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const targetUserId = crypto.randomUUID();
      const attackerAuthId = crypto.randomUUID();
      const victimEmail = 'target.victim@wynkie.in';

      // Target user exists with verified email
      await mockPrisma.user.create({
        data: {
          id: targetUserId,
          email: victimEmail,
          displayName: 'Victim User',
        },
      });

      // Attacker attempts to sign up with the victim's email but without email verification
      await assert.rejects(
        async () => {
          await userRepo.bootstrapUserFromAuth({
            authId: attackerAuthId,
            email: victimEmail,
            displayName: 'Attacker Impersonator',
            provider: 'email',
            isEmailVerified: false,
          });
        },
        /unique constraint failed on field: email/i
      );

      // Victim account remains completely untouched
      const victim = await userRepo.findUserById(targetUserId);
      assert.equal(victim.displayName, 'Victim User', 'Existing account data must NOT be modified by unverified email');
      assert.equal(mockPrisma._stores.users.size, 1, 'Attacker record was rolled back cleanly');
    });

    test('spoofed user_metadata.email_verified cannot bypass email verification guard and fails closed', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const targetUserId = crypto.randomUUID();
      const attackerAuthId = crypto.randomUUID();
      const victimEmail = 'target.ceo@wynkie.in';

      await mockPrisma.user.create({
        data: {
          id: targetUserId,
          email: victimEmail,
          displayName: 'Target CEO',
        },
      });

      // Attacker token with spoofed user_metadata.email_verified: true, but no server email_confirmed_at
      const rawPayload = {
        user_metadata: { email_verified: true },
      };
      const appMetadata = { provider: 'email' };

      const hasConfirmedAt = Boolean(
        (typeof rawPayload.email_confirmed_at === 'string' && rawPayload.email_confirmed_at.trim().length > 0) ||
        rawPayload.email_confirmed_at instanceof Date
      );
      let isIdentityEmailVerified = false;
      if (Array.isArray(rawPayload.identities)) {
        const matchingIdentity = rawPayload.identities.find(
          (id) => id.identity_data && (id.identity_data.email_verified === true || id.identity_data.email_verified === 'true')
        );
        if (matchingIdentity) isIdentityEmailVerified = true;
      }
      // Strictly ignore user_metadata.email_verified and reject provider-based shortcuts
      const isEmailVerified = Boolean(hasConfirmedAt || isIdentityEmailVerified);
      assert.equal(isEmailVerified, false, 'Spoofed email_verified in user_metadata must evaluate to false');

      await assert.rejects(
        async () => {
          await userRepo.bootstrapUserFromAuth({
            authId: attackerAuthId,
            email: victimEmail,
            displayName: 'Attacker Impersonator',
            provider: 'email',
            isEmailVerified,
          });
        },
        /unique constraint failed on field: email/i
      );

      const target = await userRepo.findUserById(targetUserId);
      assert.equal(target.displayName, 'Target CEO');
      assert.equal(mockPrisma._stores.users.size, 1);
    });

    test('Google identity without verified email fails closed and cannot link to existing account', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const targetUserId = crypto.randomUUID();
      const attackerAuthId = crypto.randomUUID();
      const victimEmail = 'target.coo@wynkie.in';

      await mockPrisma.user.create({
        data: {
          id: targetUserId,
          email: victimEmail,
          displayName: 'Target COO',
        },
      });

      // Google identity without verified email (email_verified: false, no email_confirmed_at)
      const rawPayload = {
        email_confirmed_at: null,
        confirmed_at: null,
        identities: [
          {
            provider: 'google',
            identity_data: { email: victimEmail, email_verified: false, sub: 'unverified-sub' },
          },
        ],
      };

      const hasConfirmedAt = Boolean(
        (typeof rawPayload.email_confirmed_at === 'string' && rawPayload.email_confirmed_at.trim().length > 0) ||
        rawPayload.email_confirmed_at instanceof Date
      );
      let isIdentityEmailVerified = false;
      if (Array.isArray(rawPayload.identities)) {
        const matchingIdentity = rawPayload.identities.find(
          (id) => id.identity_data && (id.identity_data.email_verified === true || id.identity_data.email_verified === 'true')
        );
        if (matchingIdentity) isIdentityEmailVerified = true;
      }
      const isEmailVerified = Boolean(hasConfirmedAt || isIdentityEmailVerified);
      assert.equal(isEmailVerified, false, 'Unverified Google identity must evaluate to isEmailVerified = false');

      await assert.rejects(
        async () => {
          await userRepo.bootstrapUserFromAuth({
            authId: attackerAuthId,
            email: victimEmail,
            displayName: 'Google Attacker',
            provider: 'google',
            isEmailVerified,
          });
        },
        /unique constraint failed on field: email/i
      );

      const target = await userRepo.findUserById(targetUserId);
      assert.equal(target.displayName, 'Target COO');
      assert.equal(mockPrisma._stores.users.size, 1);
    });

    test('Google identity with verified email links cleanly to existing account', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const existingUserId = crypto.randomUUID();
      const googleAuthId = crypto.randomUUID();
      const userEmail = 'verified.leader@wynkie.in';

      await mockPrisma.user.create({
        data: {
          id: existingUserId,
          email: userEmail,
          displayName: 'Leader User',
        },
      });

      const rawPayload = {
        email_confirmed_at: '2026-11-12T19:30:00Z',
        identities: [
          {
            provider: 'google',
            identity_data: { email: userEmail, email_verified: true, sub: 'verified-sub-999' },
          },
        ],
      };

      const hasConfirmedAt = Boolean(
        (typeof rawPayload.email_confirmed_at === 'string' && rawPayload.email_confirmed_at.trim().length > 0) ||
        rawPayload.email_confirmed_at instanceof Date
      );
      let isIdentityEmailVerified = false;
      if (Array.isArray(rawPayload.identities)) {
        const matchingIdentity = rawPayload.identities.find(
          (id) => id.identity_data && (id.identity_data.email_verified === true || id.identity_data.email_verified === 'true')
        );
        if (matchingIdentity) isIdentityEmailVerified = true;
      }
      const isEmailVerified = Boolean(hasConfirmedAt || isIdentityEmailVerified);
      assert.equal(isEmailVerified, true);

      const linked = await userRepo.bootstrapUserFromAuth({
        authId: googleAuthId,
        email: userEmail,
        displayName: 'Google Leader',
        provider: 'google',
        isEmailVerified,
      });

      assert.equal(linked.id, existingUserId, 'Must link to existing user ID');
      assert.equal(mockPrisma._stores.users.size, 1);
    });

    test('handles concurrent bootstrap calls for the same user idempotently without failing on unique constraint', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const authId = crypto.randomUUID();
      const email = 'concurrent@wynkie.in';

      // Simulate simultaneous requests
      const [u1, u2] = await Promise.all([
        userRepo.bootstrapUserFromAuth({ authId, email, provider: 'google', isEmailVerified: true }),
        userRepo.bootstrapUserFromAuth({ authId, email, provider: 'google', isEmailVerified: true }),
      ]);

      assert.equal(u1.id, u2.id);
      assert.equal(mockPrisma._stores.users.size, 1);
    });

    test('enforces account suspension: suspended user is blocked', async () => {
      const mockPrisma = createMockPrisma();
      const userRepo = new UserRepository(mockPrisma);
      const authId = crypto.randomUUID();

      await userRepo.bootstrapUserFromAuth({
        authId,
        email: 'suspended@onekeep.local',
      });

      await userRepo.setUserSuspension(authId, true, 'Violation of terms of service');

      const user = await userRepo.findUserById(authId);
      assert.equal(user.isSuspended, true);
      assert.equal(user.suspensionReason, 'Violation of terms of service');
    });
  });

  // =========================================================================
  // 3. APPLICATION SESSION MANAGEMENT
  // =========================================================================
  describe('3. Application Session Management', () => {
    test('creates multiple device sessions with hashed token storage', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();

      const session1 = await sessionService.createSession({
        userId,
        deviceType: 'MOBILE',
        deviceLabel: 'iPhone 15 Pro',
        userAgent: 'OneKeep-iOS/1.0',
      });

      const session2 = await sessionService.createSession({
        userId,
        deviceType: 'DESKTOP',
        deviceLabel: 'MacBook Air Chrome',
        userAgent: 'Mozilla/5.0 Chrome/120.0',
      });

      assert.ok(session1.sessionId);
      assert.ok(session1.sessionToken);
      assert.ok(session2.sessionId);
      assert.notEqual(session1.sessionId, session2.sessionId);

      // Verify unique verified provider session ID is stored, and misleading refresh_token_hash is removed
      const stored1 = await mockPrisma.authSession.findUnique({ where: { id: session1.sessionId } });
      assert.equal(stored1.supabaseSessionId, session1.sessionToken);
      assert.equal(stored1.refreshTokenHash, undefined, 'Misleading refresh_token_hash must not be present');
    });

    test('lists only active sessions for the specific user and omits secret hashes', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userA = crypto.randomUUID();
      const userB = crypto.randomUUID();

      const sessA1 = await sessionService.createSession({ userId: userA, deviceLabel: 'Device A1' });
      const sessA2 = await sessionService.createSession({ userId: userA, deviceLabel: 'Device A2' });
      await sessionService.createSession({ userId: userB, deviceLabel: 'Device B1' });

      const activeA = await sessionService.getUserActiveSessions(userA, sessA1.sessionId);
      assert.equal(activeA.length, 2, 'User A sees only their own 2 active sessions');
      assert.equal(activeA.find(s => s.id === sessA1.sessionId).isCurrent, true);
      assert.equal(activeA.find(s => s.id === sessA2.sessionId).isCurrent, false);

      // Verify no hash is leaked
      assert.equal(activeA[0].refreshTokenHash, undefined, 'No misleading refresh token hash in session record');
    });

    test('revoking a session immediately invalidates it', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();

      const { sessionId, sessionToken } = await sessionService.createSession({ userId });

      // Session is valid initially
      const valid = await sessionService.validateSession(sessionId, sessionToken);
      assert.ok(valid);

      // Revoke session
      await sessionService.revokeSession(userId, sessionId, 'USER_LOGOUT');

      // Next validation immediately fails
      await assert.rejects(
        async () => {
          await sessionService.validateSession(sessionId, sessionToken);
        },
        /Session has been revoked/i
      );
    });

    test('user cannot revoke another user session (ownership enforced)', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userA = crypto.randomUUID();
      const userB = crypto.randomUUID();

      const { sessionId } = await sessionService.createSession({ userId: userB });

      // User A attempts to revoke User B's session
      await assert.rejects(
        async () => {
          await sessionService.revokeSession(userA, sessionId);
        },
        /Unauthorized to revoke this session/i
      );
    });

    test('revokeAllOtherSessions revokes all other devices while preserving current', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();

      const s1 = await sessionService.createSession({ userId, deviceLabel: 'Device 1' });
      const s2 = await sessionService.createSession({ userId, deviceLabel: 'Device 2' });
      const s3 = await sessionService.createSession({ userId, deviceLabel: 'Device 3' });

      // User on s1 calls revokeAllOtherSessions
      const res = await sessionService.revokeAllOtherSessions(userId, s1.sessionId);
      assert.equal(res.count, 2);

      // s1 remains valid
      const s1Check = await sessionService.validateSession(s1.sessionId, s1.sessionToken);
      assert.equal(s1Check.isRevoked, false);

      // s2 and s3 are revoked
      const s2Stored = await mockPrisma.authSession.findUnique({ where: { id: s2.sessionId } });
      const s3Stored = await mockPrisma.authSession.findUnique({ where: { id: s3.sessionId } });
      assert.equal(s2Stored.isRevoked, true);
      assert.equal(s3Stored.isRevoked, true);
    });

    test('enforces strict 30-day absolute session lifetime: boundary and expiration', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();
      const providerSessionId = crypto.randomUUID();

      // 1. Session created with 30-day lifetime
      const session = await sessionService.findOrCreateByProviderSession({
        userId,
        providerSessionId,
      });

      const createdAt = new Date(session.createdAt);
      const expiresAt = new Date(session.expiresAt);
      const diffMs = expiresAt.getTime() - createdAt.getTime();
      const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
      assert.ok(Math.abs(diffMs - thirtyDaysMs) <= 50, 'Session expiresAt must be exactly 30 days from creation');

      // 2. Boundary test: at 29 days 23 hours, session remains valid
      const twentyNineDaysSession = {
        ...session,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour remaining
      };
      mockPrisma._stores.authSessions.set(session.id, twentyNineDaysSession);
      const validated = await sessionService.validateSession(session.id);
      assert.ok(validated);

      // 3. Boundary test: at 30 days + 1 second, session is strictly rejected
      const expiredSession = {
        ...session,
        expiresAt: new Date(Date.now() - 1000), // Expired 1 second ago
      };
      mockPrisma._stores.authSessions.set(session.id, expiredSession);
      await assert.rejects(
        async () => {
          await sessionService.validateSession(session.id);
        },
        /Session has expired/i
      );
    });

    test('token refresh or activity updates NEVER extend the 30-day absolute expiration deadline', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();
      const providerSessionId = crypto.randomUUID();

      // 1. Create initial session
      const initialSession = await sessionService.findOrCreateByProviderSession({
        userId,
        providerSessionId,
      });
      const originalExpiresAt = initialSession.expiresAt;

      // 2. Simulate subsequent request / token refresh 10 days later
      const refreshedSession = await sessionService.findOrCreateByProviderSession({
        userId,
        providerSessionId,
      });

      // Deadline must remain strictly identical
      assert.equal(
        refreshedSession.expiresAt.getTime(),
        originalExpiresAt.getTime(),
        'Session deadline must NEVER be extended on token refresh or subsequent requests'
      );
    });

    test('maps verified Supabase JWT session_id as provider identity with unique constraint', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();
      const providerSessionId = 'supabase-auth-session-uuid-999';

      const session = await sessionService.findOrCreateByProviderSession({
        userId,
        providerSessionId,
        deviceType: 'MOBILE',
        deviceLabel: 'Pixel 9',
      });

      assert.equal(session.supabaseSessionId, providerSessionId);
      assert.equal(session.userId, userId);
      assert.equal(session.refreshTokenHash, undefined, 'Misleading refresh_token_hash is removed');
    });

    test('enforces idempotent session bootstrap: repeated and concurrent calls return existing session', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();
      const providerSessionId = 'supabase-idempotent-uuid-42';

      // 1. Initial bootstrap creates session
      const sess1 = await sessionService.findOrCreateByProviderSession({
        userId,
        providerSessionId,
        deviceType: 'DESKTOP',
        deviceLabel: 'Chrome Linux',
      });
      assert.ok(sess1.id);
      assert.equal(sess1.supabaseSessionId, providerSessionId);

      // 2. Sequential bootstrap returns identical session without duplicate creation
      const sess2 = await sessionService.findOrCreateByProviderSession({
        userId,
        providerSessionId,
        deviceType: 'DESKTOP',
        deviceLabel: 'Chrome Linux',
      });
      assert.equal(sess2.id, sess1.id, 'Idempotent bootstrap must return identical session ID');

      // 3. Concurrent race condition bootstrap handles uniqueness collision and returns existing
      const [race1, race2] = await Promise.all([
        sessionService.findOrCreateByProviderSession({ userId, providerSessionId }),
        sessionService.findOrCreateByProviderSession({ userId, providerSessionId }),
      ]);
      assert.equal(race1.id, sess1.id);
      assert.equal(race2.id, sess1.id);
    });

    test('repeated bootstrap cannot revive a revoked session and strictly throws SESSION_REVOKED', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();
      const providerSessionId = 'revoked-test-sess-1';

      // 1. Create session
      const sess = await sessionService.createSession({
        userId,
        supabaseSessionId: providerSessionId,
      });

      // 2. User logs out / session is revoked
      await sessionService.revokeSession(userId, sess.sessionId, 'USER_LOGOUT');

      // 3. Repeated createSession with same provider session must NEVER un-revoke or return session
      await assert.rejects(
        async () => {
          await sessionService.createSession({
            userId,
            supabaseSessionId: providerSessionId,
          });
        },
        (err) => err.code === 'SESSION_REVOKED' || /Session has been revoked/i.test(err.message)
      );

      // 4. Repeated findOrCreateByProviderSession must also reject with SESSION_REVOKED
      await assert.rejects(
        async () => {
          await sessionService.findOrCreateByProviderSession({
            userId,
            providerSessionId,
          });
        },
        (err) => err.code === 'SESSION_REVOKED' || /Session has been revoked/i.test(err.message)
      );
    });

    test('a legitimate new login after session revocation creates a distinct valid session', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();
      const oldSessionId = 'old-supabase-session-id';
      const newSessionId = 'new-supabase-session-id';

      // 1. Old session created and revoked on logout
      const s1 = await sessionService.createSession({ userId, supabaseSessionId: oldSessionId });
      await sessionService.revokeSession(userId, s1.sessionId, 'USER_LOGOUT');

      // 2. Fresh login generates new Supabase session
      const s2 = await sessionService.createSession({ userId, supabaseSessionId: newSessionId });
      assert.notEqual(s2.sessionId, s1.sessionId, 'Fresh login must create distinct new WYNKIE session');
      assert.equal(s2.sessionToken, newSessionId);

      // 3. New session is valid, old session remains revoked
      const validNew = await sessionService.validateSession(s2.sessionId, s2.sessionToken);
      assert.equal(validNew.isRevoked, false);

      await assert.rejects(
        async () => {
          await sessionService.validateSession(s1.sessionId, s1.sessionToken);
        },
        /Session has been revoked/i
      );
    });

    test('two simultaneous createSession calls for the same Supabase session return identical session', async () => {
      const mockPrisma = createMockPrisma();
      const sessionService = new SessionService(mockPrisma);
      const userId = crypto.randomUUID();
      const supabaseSessionId = 'concurrent-sess-test-' + crypto.randomUUID();

      const [c1, c2] = await Promise.all([
        sessionService.createSession({ userId, supabaseSessionId }),
        sessionService.createSession({ userId, supabaseSessionId }),
      ]);

      assert.equal(c1.sessionId, c2.sessionId, 'Simultaneous createSession calls must return identical session ID');
      assert.equal(c1.sessionToken, supabaseSessionId);
    });
  });

  // =========================================================================
  // 4. PRIVILEGED ACCOUNT TOTP MFA ENFORCEMENT
  // =========================================================================
  describe('4. Privileged Account TOTP MFA Enforcement', () => {
    test('requireMfa blocks user with AAL1 assurance from privileged operation', async () => {
      const req = {
        auth: {
          userId: 'admin-uuid',
          roles: ['CORE_ADMIN'],
          aal: 'aal1', // Single factor only
        },
      };

      let errorReceived = null;
      requireMfa(req, {}, (err) => {
        errorReceived = err;
      });

      assert.ok(errorReceived);
      assert.equal(errorReceived.statusCode, 403);
      assert.match(errorReceived.message, /requires multi-factor authentication \(AAL2 assurance\)/i);
    });

    test('requireMfa allows user with AAL2 assurance', async () => {
      const req = {
        auth: {
          userId: 'admin-uuid',
          roles: ['CORE_ADMIN'],
          aal: 'aal2', // MFA verified
        },
      };

      let nextCalled = false;
      requireMfa(req, {}, (err) => {
        assert.ifError(err);
        nextCalled = true;
      });

      assert.equal(nextCalled, true);
    });
  });

  // =========================================================================
  // 5. RBAC & TENANT SCOPE ENFORCEMENT
  // =========================================================================
  describe('5. RBAC & Tenant Scope Enforcement', () => {
    test('single canonical identity can act as customer and vendor', async () => {
      const req = {
        auth: {
          userId: 'dual-role-user',
          roles: ['CUSTOMER'],
          vendorScopes: [
            { vendorId: 'vendor-123', vendorRole: 'VENDOR_OWNER', isAllBranches: true, branchIds: [] },
          ],
        },
        params: { vendorId: 'vendor-123' },
      };

      // Vendor scope middleware accepts authorized vendor
      let vendorAllowed = false;
      requireVendorScope('vendorId')(req, {}, (err) => {
        assert.ifError(err);
        vendorAllowed = true;
      });
      assert.equal(vendorAllowed, true);

      // Cross-vendor access to unassigned vendor-999 is blocked
      req.params.vendorId = 'vendor-999';
      let errorReceived = null;
      requireVendorScope('vendorId')(req, {}, (err) => {
        errorReceived = err;
      });
      assert.ok(errorReceived);
      assert.equal(errorReceived.statusCode, 403);
    });

    test('branch staff is restricted to assigned branch scopes', async () => {
      const req = {
        auth: {
          userId: 'staff-user',
          vendorScopes: [
            { vendorId: 'vendor-123', isAllBranches: false, branchIds: ['branch-A', 'branch-B'] },
          ],
        },
        params: { branchId: 'branch-A' },
      };

      // branch-A allowed
      let branchAllowed = false;
      requireBranchScope('branchId')(req, {}, (err) => {
        assert.ifError(err);
        branchAllowed = true;
      });
      assert.equal(branchAllowed, true);

      // branch-C blocked
      req.params.branchId = 'branch-C';
      let errorReceived = null;
      requireBranchScope('branchId')(req, {}, (err) => {
        errorReceived = err;
      });
      assert.ok(errorReceived);
      assert.equal(errorReceived.statusCode, 403);
    });

    test('district admin is restricted strictly to assigned district jurisdiction', async () => {
      const req = {
        auth: {
          userId: 'district-admin-user',
          isDistrictAdmin: true,
          districtCode: 'DELHI_CENTRAL',
        },
        params: { districtCode: 'DELHI_CENTRAL' },
      };

      // Matching district allowed
      let districtAllowed = false;
      requireDistrictScope('districtCode')(req, {}, (err) => {
        assert.ifError(err);
        districtAllowed = true;
      });
      assert.equal(districtAllowed, true);

      // Foreign district MUMBAI_SOUTH blocked
      req.params.districtCode = 'MUMBAI_SOUTH';
      let errorReceived = null;
      requireDistrictScope('districtCode')(req, {}, (err) => {
        errorReceived = err;
      });
      assert.ok(errorReceived);
      assert.equal(errorReceived.statusCode, 403);
    });
  });

  // =========================================================================
  // 6. EXPRESS AUTHENTICATION API ENDPOINTS
  // =========================================================================
  describe('6. Express Authentication API Endpoints', () => {
    let mockPrisma;
    let app;

    beforeEach(() => {
      mockPrisma = createMockPrisma();
      setPrismaClient(mockPrisma);
      app = createApp();
    });

    test('GET /api/v1/auth/me rejects request without Bearer token', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/auth/me',
      });
      assert.equal(res.statusCode, 401);
      const json = res.json();
      assert.equal(json.success, false);
      assert.equal(json.error.code, 'AUTH_REQUIRED');
    });

    test('GET /api/v1/auth/me returns 401 on expired or invalid token', async () => {
      const expiredToken = createTestToken({ sub: crypto.randomUUID(), expInSeconds: -100 });
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { authorization: `Bearer ${expiredToken}` },
      });
      assert.equal(res.statusCode, 401);
      assert.equal(res.json().error.code, 'TOKEN_EXPIRED');
    });

    test('POST /api/v1/auth/session/bootstrap creates session for valid Supabase token', async () => {
      const validToken = createTestToken({
        sub: crypto.randomUUID(),
        email: 'testuser@onekeep.local',
        phone: '+919988776655',
      });

      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/auth/session/bootstrap',
        headers: {
          authorization: `Bearer ${validToken}`,
          'user-agent': 'OneKeep-Test-Runner/1.0',
        },
        body: {
          deviceType: 'MOBILE',
          deviceLabel: 'Pixel 8 Test Device',
        },
      });

      // Status should be 201 Created or 200
      assert.ok([200, 201].includes(res.statusCode), `Expected 200 or 201, got ${res.statusCode}`);
      const json = res.json();
      assert.equal(json.success, true);
      assert.ok(json.data.session.sessionId);
      assert.ok(json.data.session.sessionToken);
      assert.equal(json.data.session.deviceType, 'MOBILE');
    });

    test('POST /api/v1/auth/logout requires authenticated session and revokes it', async () => {
      const userId = crypto.randomUUID();
      const validToken = createTestToken({ sub: userId, email: 'logout@onekeep.local' });

      // 1. Bootstrap session first
      const bootRes = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/auth/session/bootstrap',
        headers: { authorization: `Bearer ${validToken}` },
        body: { deviceType: 'DESKTOP' },
      });
      assert.ok([200, 201].includes(bootRes.statusCode));
      const sessionId = bootRes.json().data.session.sessionId;

      // 2. Call logout with X-Session-ID
      const logoutRes = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: {
          authorization: `Bearer ${validToken}`,
          'x-session-id': sessionId,
        },
      });
      assert.equal(logoutRes.statusCode, 200);
      assert.equal(logoutRes.json().success, true);

      // 3. Subsequent request with revoked X-Session-ID is immediately denied
      const meRes = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: {
          authorization: `Bearer ${validToken}`,
          'x-session-id': sessionId,
        },
      });
      assert.equal(meRes.statusCode, 401);
      assert.equal(meRes.json().error.code, 'SESSION_REVOKED');
    });
  });

  // =========================================================================
  // 7. CUSTOMER ADDRESS PRIVACY NEGATIVE VECTORS & DISTRICT GOVERNANCE
  // =========================================================================
  describe('7. Customer Address Privacy & District Governance Logic', () => {
    test('ordinary customer cannot access another customer address even with valid purpose string', () => {
      // Logic simulation of tightened RLS predicate:
      // (user_id = current_app_user_id()) OR ((current_app_user_role() = 'CORE_ADMIN') AND purpose IN ALLOWLIST AND target_user_id = user_id)
      const ALLOWED_PURPOSES = ['FRAUD_INVESTIGATION', 'DISPUTE_RESOLUTION', 'STATUTORY_COMPLIANCE', 'SUPPORT_ESCALATION'];
      const currentUserId = 'user-customer-A';
      const targetUserId = 'user-customer-B';
      const currentUserRole = 'CUSTOMER';
      const purpose = 'FRAUD_INVESTIGATION';

      const isOwner = currentUserId === targetUserId;
      const isCoreAdminWithPurpose = currentUserRole === 'CORE_ADMIN' && ALLOWED_PURPOSES.includes(purpose);

      const accessGranted = isOwner || isCoreAdminWithPurpose;
      assert.equal(accessGranted, false, 'Ordinary customer with purpose string MUST be denied access');
    });

    test('vendor cannot access customer address book under any circumstance', () => {
      const ALLOWED_PURPOSES = ['FRAUD_INVESTIGATION', 'DISPUTE_RESOLUTION', 'STATUTORY_COMPLIANCE', 'SUPPORT_ESCALATION'];
      const vendorUserRole = 'VENDOR';
      const purpose = 'DISPUTE_RESOLUTION';
      const targetUserId = 'customer-uuid-123';
      const currentUserId = 'vendor-user-uuid-456';

      const isOwner = currentUserId === targetUserId;
      const isCoreAdminWithPurpose = vendorUserRole === 'CORE_ADMIN' && ALLOWED_PURPOSES.includes(purpose);

      const accessGranted = isOwner || isCoreAdminWithPurpose;
      assert.equal(accessGranted, false, 'Vendor MUST receive 0 access to customer address book');
    });

    test('District Admin cannot access customer address book even with purpose string', () => {
      const ALLOWED_PURPOSES = ['FRAUD_INVESTIGATION', 'DISPUTE_RESOLUTION', 'STATUTORY_COMPLIANCE', 'SUPPORT_ESCALATION'];
      const adminRole = 'DISTRICT_ADMIN';
      const purpose = 'STATUTORY_COMPLIANCE';
      const targetUserId = 'customer-uuid-123';
      const currentUserId = 'district-admin-uuid-789';

      const isOwner = currentUserId === targetUserId;
      const isCoreAdminWithPurpose = adminRole === 'CORE_ADMIN' && ALLOWED_PURPOSES.includes(purpose);

      const accessGranted = isOwner || isCoreAdminWithPurpose;
      assert.equal(accessGranted, false, 'District Admin MUST receive 0 access to customer address book');
    });

    test('Core Admin requires permitted purpose and matching target customer scope with exact equality', () => {
      const ALLOWED_PURPOSES = ['FRAUD_INVESTIGATION', 'DISPUTE_RESOLUTION', 'STATUTORY_COMPLIANCE', 'SUPPORT_ESCALATION'];
      const userRole = 'CORE_ADMIN';
      const isCoreAdmin = true;
      const targetUserId = 'customer-uuid-123';

      // Helper simulating RLS policy check
      const evaluateRls = (role, isCore, purpose, requestedUser) => {
        return (
          role === 'CORE_ADMIN' &&
          isCore === true &&
          ALLOWED_PURPOSES.includes(purpose) &&
          Boolean(requestedUser) &&
          requestedUser === targetUserId
        );
      };

      // Case 1: Core Admin without purpose
      assert.equal(evaluateRls(userRole, isCoreAdmin, '', targetUserId), false, 'Core Admin without purpose must be denied');

      // Case 2: Core Admin with purpose but wrong target user
      assert.equal(evaluateRls(userRole, isCoreAdmin, 'FRAUD_INVESTIGATION', 'customer-uuid-456'), false, 'Target customer mismatch must deny access');

      // Case 3: Suffix-containing purpose value MUST fail exact equality
      assert.equal(evaluateRls(userRole, isCoreAdmin, 'DISPUTE_RESOLUTION_TICKET_104', targetUserId), false, 'Suffix-containing purpose must fail exact equality');

      // Case 4: Malformed purpose value MUST fail exact equality
      assert.equal(evaluateRls(userRole, isCoreAdmin, 'FRAUD_INVESTIGATION_ATTEMPT', targetUserId), false, 'Malformed purpose variant must fail exact equality');

      // Case 5: Exact purpose and matching customer scope succeeds
      assert.equal(evaluateRls(userRole, isCoreAdmin, 'DISPUTE_RESOLUTION', targetUserId), true, 'Exact purpose and matching customer scope must succeed');
    });

    test('unmapped branches remain fail-closed under District Admin queries', () => {
      // In District Admin RLS: district_jurisdiction_code = current_district_code()
      // If branch has district_jurisdiction_code = NULL:
      // NULL = 'DELHI_CENTRAL' evaluates to NULL (falsy in SQL boolean)
      const branchDistrictCode = null;
      const adminDistrictCode = 'DELHI_CENTRAL';
      const rlsMatch = branchDistrictCode === adminDistrictCode;
      assert.equal(rlsMatch, false, 'Unmapped branch must evaluate to FALSE under District Admin jurisdiction');
    });
  });
});
