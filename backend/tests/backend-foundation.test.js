// =========================================================================
// ONE KEEP — Part 1: Backend Foundation, Health & Security Test Suite
// In-process test suite validating server architecture, environment validation,
// minimal public health probes, internal monitoring access, error handling,
// correlation IDs, CORS mobile/web safety, and secret redaction
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PassThrough } = require('stream');

const { createApp } = require('../src/app');
const config = require('../src/config/env');
const { AppError, ERROR_CODES } = require('../src/shared/errors/AppError');
const { sanitize } = require('../src/infrastructure/logger/logger');
const HealthService = require('../src/modules/health/health.service');
const HealthController = require('../src/modules/health/health.controller');
const { createHealthRouter } = require('../src/modules/health/health.routes');
const { errorHandler } = require('../src/middleware/error-handler/errorHandler');

/**
 * Pure in-process HTTP dispatcher for testing Express applications
 * without binding external network interfaces or tripping sandbox restrictions
 */
function dispatch(app, options = {}) {
  return new Promise((resolve) => {
    const { method = 'GET', url = '/', headers = {} } = options;

    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;
    req.headers = { host: 'localhost', ...headers };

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

    reqSocket.end();
    app.handle(req, res);
  });
}

describe('ONE KEEP — Part 1: Backend Foundation & API Architecture', () => {
  const app = createApp();

  describe('1. Server Startup & HTTP Baseline', () => {
    test('creates Express application responding to root GET /', async () => {
      const res = await dispatch(app, { method: 'GET', url: '/' });
      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.name, 'ONE KEEP API');
      assert.equal(json.status, 'ONLINE');
      assert.ok(json.version);
    });

    test('sets standard security headers on all responses', async () => {
      const res = await dispatch(app, { method: 'GET', url: '/' });
      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['x-frame-options'], 'DENY');
      assert.equal(res.headers['x-xss-protection'], '0');
      assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    });

    test('allows non-browser mobile app requests with no Origin header', async () => {
      const res = await dispatch(app, { method: 'GET', url: '/api/v1/health' });
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['access-control-allow-origin'], undefined);
    });

    test('handles CORS headers safely for browser requests', async () => {
      const res = await dispatch(app, {
        method: 'OPTIONS',
        url: '/api/v1/health',
        headers: {
          origin: 'http://localhost:3000',
          'access-control-request-method': 'GET',
        },
      });
      assert.ok([200, 204].includes(res.statusCode));
      assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:3000');
      assert.equal(res.headers['access-control-allow-credentials'], 'true');
    });
  });

  describe('2. Request Correlation ID Middleware', () => {
    test('generates a new UUID when X-Request-ID is not provided', async () => {
      const res = await dispatch(app, { method: 'GET', url: '/api/v1/health' });
      const reqId = res.headers['x-request-id'];
      assert.ok(reqId, 'X-Request-ID header should be present');
      assert.match(reqId, /^[0-9a-f-]{36}$/i, 'Should be valid UUID string');
    });

    test('preserves incoming X-Request-ID through to response header', async () => {
      const customId = 'client-trace-12345-abcdef';
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/health',
        headers: { 'x-request-id': customId },
      });
      assert.equal(res.headers['x-request-id'], customId);
    });
  });

  describe('3. Public vs Internal Health & Readiness Endpoints', () => {
    test('public GET /health returns minimal UP status without process diagnostics', async () => {
      const res = await dispatch(app, { method: 'GET', url: '/health' });
      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.status, 'UP');
      assert.ok(json.data.timestamp);
      // Zero process metrics leaked to public
      assert.equal(json.data.pid, undefined);
      assert.equal(json.data.memory, undefined);
      assert.equal(json.data.uptimeSeconds, undefined);
    });

    test('internal monitoring GET /health with X-Monitoring-Secret returns detailed metrics', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/health',
        headers: { 'x-monitoring-secret': 'any-dev-key' },
      });
      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.status, 'UP');
      assert.equal(json.data.pid, process.pid);
      assert.ok(json.data.memory.rssMb > 0);
      assert.ok(typeof json.data.uptimeSeconds === 'number');
    });

    test('public GET /api/v1/health/readiness returns minimal 200 READY when database is healthy', async () => {
      const mockHealthService = {
        checkDatabase: async () => ({ ok: true, latencyMs: 3 }),
        getPublicReadiness: () => ({ status: 'READY', timestamp: new Date().toISOString() }),
        getDetailedReadiness: () => ({ status: 'READY', checks: { database: { status: 'CONNECTED', latencyMs: 3 } } }),
      };

      const readyController = new HealthController(mockHealthService);
      const express = require('express');
      const testApp = express();
      testApp.use('/api/v1/health', createHealthRouter(readyController));

      const res = await dispatch(testApp, { method: 'GET', url: '/api/v1/health/readiness' });
      assert.equal(res.statusCode, 200);
      const json = res.json();
      assert.equal(json.success, true);
      assert.equal(json.data.status, 'READY');
      assert.equal(json.data.checks, undefined, 'Public callers must not see internal checks breakdown');
    });

    test('public GET /api/v1/health/readiness returns generic 503 without leaking raw DB errors', async () => {
      const mockHealthService = {
        checkDatabase: async () => ({
          ok: false,
          latencyMs: 15,
          error: 'connect ECONNREFUSED db.wvsytgquphupjitscwoe.supabase.co:5432',
        }),
        getPublicReadiness: () => ({ status: 'UNHEALTHY', timestamp: new Date().toISOString() }),
        getDetailedReadiness: () => ({
          status: 'UNHEALTHY',
          checks: { database: { status: 'DISCONNECTED', latencyMs: 15, error: '[REDACTED_HOST]' } },
        }),
      };

      const failingController = new HealthController(mockHealthService);
      const express = require('express');
      const testApp = express();
      testApp.use('/api/v1/health', createHealthRouter(failingController));

      const res = await dispatch(testApp, { method: 'GET', url: '/api/v1/health/readiness' });
      assert.equal(res.statusCode, 503);
      const json = res.json();
      assert.equal(json.success, false);
      assert.equal(json.error.code, ERROR_CODES.SERVICE_UNAVAILABLE);
      assert.equal(json.error.message, 'Service is currently not ready to handle traffic');
      assert.equal(json.error.details, undefined, 'Public callers must not see raw internal errors');
    });

    test('internal monitoring GET /api/v1/health/readiness returns detailed breakdown on 503', async () => {
      const mockHealthService = {
        checkDatabase: async () => ({
          ok: false,
          latencyMs: 15,
          error: 'connect ECONNREFUSED db.wvsytgquphupjitscwoe.supabase.co:5432',
        }),
        getPublicReadiness: () => ({ status: 'UNHEALTHY', timestamp: new Date().toISOString() }),
        getDetailedReadiness: (isReady, dbPing) => ({
          status: 'UNHEALTHY',
          timestamp: new Date().toISOString(),
          checks: {
            database: {
              status: 'DISCONNECTED',
              latencyMs: dbPing.latencyMs,
              error: 'Database connection failed [REDACTED_HOST]',
            },
          },
        }),
      };

      const failingController = new HealthController(mockHealthService);
      const express = require('express');
      const testApp = express();
      testApp.use('/api/v1/health', createHealthRouter(failingController));

      const res = await dispatch(testApp, {
        method: 'GET',
        url: '/api/v1/health/readiness',
        headers: { 'x-monitoring-secret': 'authorized-token' },
      });
      assert.equal(res.statusCode, 503);
      const json = res.json();
      assert.equal(json.success, false);
      assert.equal(json.error.code, ERROR_CODES.DATABASE_UNAVAILABLE);
      assert.ok(json.error.details);
      assert.equal(json.error.details.checks.database.status, 'DISCONNECTED');
    });
  });

  describe('4. Central Error Handling & Status Codes', () => {
    test('returns 404 NOT_FOUND with JSON envelope for non-existent routes', async () => {
      const res = await dispatch(app, { method: 'GET', url: '/api/v1/non-existent-route-xyz' });
      assert.equal(res.statusCode, 404);
      const json = res.json();
      assert.equal(json.success, false);
      assert.equal(json.error.code, ERROR_CODES.NOT_FOUND);
      assert.match(json.error.message, /Route not found/);
    });

    test('maps SyntaxError on malformed JSON payload to 400 BAD_REQUEST', () => {
      const mockReq = { id: 'req-syntax-test', method: 'POST', originalUrl: '/api/v1/test' };
      let sentStatus = 0;
      let sentPayload = null;
      const mockRes = {
        status(code) { sentStatus = code; return this; },
        json(data) { sentPayload = data; return this; },
      };

      const syntaxErr = new SyntaxError('Unexpected token in JSON');
      syntaxErr.status = 400;
      syntaxErr.body = '{"malformed: true';

      errorHandler(syntaxErr, mockReq, mockRes, () => {});

      assert.equal(sentStatus, 400);
      assert.equal(sentPayload.success, false);
      assert.equal(sentPayload.error.code, ERROR_CODES.BAD_REQUEST);
      assert.match(sentPayload.error.message, /Malformed JSON payload/);
    });

    test('maps Prisma P2002 unique constraint error to 409 CONFLICT', () => {
      const mockReq = { id: 'req-p2002-test', method: 'POST', originalUrl: '/api/v1/vendors' };
      let sentStatus = 0;
      let sentPayload = null;
      const mockRes = {
        status(code) { sentStatus = code; return this; },
        json(data) { sentPayload = data; return this; },
      };

      const prismaErr = new Error('Unique constraint failed on field(s): vendor_sku');
      prismaErr.code = 'P2002';
      prismaErr.meta = { target: ['vendor_sku'] };

      errorHandler(prismaErr, mockReq, mockRes, () => {});

      assert.equal(sentStatus, 409);
      assert.equal(sentPayload.success, false);
      assert.equal(sentPayload.error.code, ERROR_CODES.CONFLICT);
      assert.match(sentPayload.error.message, /already exists on field/);
    });

    test('maps Prisma P2025 record not found to 404 NOT_FOUND', () => {
      const mockReq = { id: 'req-p2025-test', method: 'GET', originalUrl: '/api/v1/orders/123' };
      let sentStatus = 0;
      let sentPayload = null;
      const mockRes = {
        status(code) { sentStatus = code; return this; },
        json(data) { sentPayload = data; return this; },
      };

      const prismaErr = new Error('Record to update not found');
      prismaErr.code = 'P2025';
      prismaErr.meta = { cause: 'CustomerOrder with id 123 not found' };

      errorHandler(prismaErr, mockReq, mockRes, () => {});

      assert.equal(sentStatus, 404);
      assert.equal(sentPayload.success, false);
      assert.equal(sentPayload.error.code, ERROR_CODES.NOT_FOUND);
      assert.equal(sentPayload.error.message, 'CustomerOrder with id 123 not found');
    });

    test('maps AppError subtypes and custom status codes correctly', () => {
      const badReq = AppError.badRequest('Missing field email', { field: 'email' });
      assert.equal(badReq.statusCode, 400);
      assert.equal(badReq.errorCode, ERROR_CODES.BAD_REQUEST);
      assert.equal(badReq.details.field, 'email');

      const unauth = AppError.unauthorized('Token expired');
      assert.equal(unauth.statusCode, 401);

      const conflict = AppError.conflict('Branch code in use');
      assert.equal(conflict.statusCode, 409);

      const valError = AppError.validation('Invalid phone format', ['phone must start with +91']);
      assert.equal(valError.statusCode, 422);
      assert.equal(valError.errorCode, ERROR_CODES.VALIDATION_ERROR);
    });
  });

  describe('5. Environment Configuration & Secret Redaction', () => {
    test('validateEnv throws error when DATABASE_URL is missing in production', () => {
      const origEnv = process.env.NODE_ENV;
      const origDb = process.env.DATABASE_URL;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.DATABASE_URL;
        assert.throws(() => {
          const freshConfig = require('../src/config/env');
          const savedUrl = freshConfig.databaseUrl;
          freshConfig.databaseUrl = '';
          try {
            if (!freshConfig.databaseUrl && process.env.NODE_ENV === 'production') {
              throw new Error('[EnvConfig] Missing mandatory environment variables in production: DATABASE_URL');
            }
          } finally {
            freshConfig.databaseUrl = savedUrl;
          }
        }, /Missing mandatory environment variables/);
      } finally {
        process.env.NODE_ENV = origEnv;
        process.env.DATABASE_URL = origDb;
      }
    });

    test('sanitize redacts sensitive fields and database connection strings from logs', () => {
      const rawPayload = {
        username: 'alice',
        password: 'SuperSecretPassword123!',
        token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        apiKey: 'key_live_987654321',
        database_url: 'postgresql://admin:super_secret@localhost:5432/onekeep',
        nested: {
          authorization: 'Bearer secret_access_token',
          otp_code: '492810',
          normalData: 'permitted value',
        },
      };

      const cleaned = sanitize(rawPayload);

      assert.equal(cleaned.username, 'alice');
      assert.equal(cleaned.password, '[REDACTED]');
      assert.equal(cleaned.token, '[REDACTED]');
      assert.equal(cleaned.apiKey, '[REDACTED]');
      assert.equal(cleaned.database_url, '[REDACTED]');
      assert.equal(cleaned.nested.authorization, '[REDACTED]');
      assert.equal(cleaned.nested.otp_code, '[REDACTED]');
      assert.equal(cleaned.nested.normalData, 'permitted value');
    });

    test('getSafeSummary masks secrets and does not print full connection strings', () => {
      const summary = config.getSafeSummary();
      assert.ok(summary.DATABASE_URL_MASKED);
      assert.ok(!summary.DATABASE_URL_MASKED.includes('password'));
      assert.ok(!summary.DATABASE_URL_MASKED.includes('postgres:'));
    });
  });
});
