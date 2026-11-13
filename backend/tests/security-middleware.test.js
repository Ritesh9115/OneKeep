// =========================================================================
// ONE KEEP — Backend Security Middleware Hardening & Verification Suite
// Validates Helmet headers, CORS policies, Zod request validation,
// Rate Limiting, HPP, Payload size limits, and error confidentiality.
// =========================================================================

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PassThrough } = require('stream');
const { z } = require('zod');

const { createApp } = require('../src/app');
const { validateRequest } = require('../src/middleware/validation/validate');
const { createRateLimiter } = require('../src/middleware/rate-limit/rateLimiter');
const { errorHandler } = require('../src/middleware/error-handler/errorHandler');
const EmbeddingProvider = require('../src/infrastructure/ai/embedding-provider');
const config = require('../src/config/env');

function dispatch(app, options = {}) {
  return new Promise((resolve) => {
    const { method = 'GET', url = '/', headers = {}, body = null } = options;

    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;

    const formattedHeaders = {
      host: 'localhost',
      'x-forwarded-for': options.headers?.['x-forwarded-for'] || `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}`,
      ...headers,
    };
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

describe('ONE KEEP — Backend Security Middleware Hardening', () => {
  const app = createApp();

  // 1. Zod Request Validation
  describe('1. Zod Request Validation', () => {
    test('1.1 Rejects search query with out-of-bounds limit (> 100) with 400 VALIDATION_ERROR', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/search?q=tea&limit=500',
      });
      assert.equal(res.statusCode, 400);
      const json = res.json();
      assert.equal(json.error.code, 'VALIDATION_ERROR');
      assert.ok(json.error.message.includes('Limit cannot exceed 100'));
    });

    test('1.2 Rejects search query with invalid latitude (> 90) with 400 VALIDATION_ERROR', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/search?q=coffee&lat=125.4',
      });
      assert.equal(res.statusCode, 400);
      const json = res.json();
      assert.equal(json.error.code, 'VALIDATION_ERROR');
      assert.ok(json.error.message.includes('Latitude must be between -90 and 90'));
    });

    test('1.3 Rejects empty query on autocomplete endpoint with 400 VALIDATION_ERROR', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/search/autocomplete?q=',
      });
      assert.equal(res.statusCode, 400);
      const json = res.json();
      assert.equal(json.error.code, 'VALIDATION_ERROR');
    });

    test('1.4 Custom schema validation safely strips unexpected body fields', async () => {
      const customSchema = z.object({
        name: z.string(),
      });
      const mw = validateRequest({ body: customSchema });
      const req = { body: { name: 'Valid', maliciousField: 'DROP TABLE users;' } };
      let calledNext = false;
      await mw(req, {}, (err) => {
        assert.ifError(err);
        calledNext = true;
      });
      assert.equal(calledNext, true);
      assert.equal(req.body.name, 'Valid');
      assert.equal(req.body.maliciousField, undefined, 'Zod must strip unexpected unmodeled fields');
    });
  });

  // 2. HTTP Security Headers (Helmet)
  describe('2. HTTP Security Headers (Helmet)', () => {
    test('2.1 Sets CSP, Frame-Options, Content-Type-Options and Referrer-Policy headers', async () => {
      const res = await dispatch(app, { method: 'GET', url: '/' });
      assert.equal(res.statusCode, 200);

      assert.equal(res.headers['x-content-type-options'], 'nosniff');
      assert.equal(res.headers['x-frame-options'], 'DENY');
      assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
      assert.ok(res.headers['content-security-policy'], 'Content-Security-Policy header must be present');
      assert.ok(res.headers['content-security-policy'].includes("default-src 'self'"));
    });
  });

  // 3. CORS Hardening
  describe('3. CORS Policy Hardening', () => {
    test('3.1 Permits allowed browser origin with credentials header', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/health',
        headers: { origin: 'http://localhost:3000' },
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:3000');
      assert.equal(res.headers['access-control-allow-credentials'], 'true');
    });

    test('3.2 Permits native mobile client requests without Origin header', async () => {
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/health',
      });
      assert.equal(res.statusCode, 200);
      assert.equal(res.headers['access-control-allow-origin'], undefined);
    });

    test('3.3 Production CORS strictly enforces explicit trusted origin whitelist', async () => {
      const corsMiddleware = require('../src/config/cors');
      const originFn = corsMiddleware.corsOptions.origin;
      const originalIsProd = config.isProduction;

      try {
        config.isProduction = true;

        // Helper to test origin evaluation
        const testOrigin = (origin) =>
          new Promise((resolve) => originFn(origin, (err, allow) => resolve(allow)));

        // Trusted production origins MUST be allowed
        assert.equal(await testOrigin('https://wynkie.in'), true);
        assert.equal(await testOrigin('https://www.wynkie.in'), true);
        assert.equal(await testOrigin('https://shop.wynkie.in'), true);
        assert.equal(await testOrigin('https://vendor.wynkie.in'), true);
        assert.equal(await testOrigin('https://admin.wynkie.in'), true);
        assert.equal(await testOrigin('https://delivery.wynkie.in'), true);
        assert.equal(await testOrigin('https://api.wynkie.in'), true);

        // Arbitrary single-label subdomains MUST be rejected
        assert.equal(await testOrigin('https://arbitrary.wynkie.in'), false);
        assert.equal(await testOrigin('https://attacker.wynkie.in'), false);
        assert.equal(await testOrigin('https://qa.wynkie.in'), false);

        // Nested subdomains MUST be rejected
        assert.equal(await testOrigin('https://sub.shop.wynkie.in'), false);
        assert.equal(await testOrigin('https://evil.attacker.wynkie.in'), false);

        // Malicious domain spoofing / suffix attacks MUST be rejected
        assert.equal(await testOrigin('https://evil-wynkie.in'), false);
        assert.equal(await testOrigin('https://wynkie.in.evil.com'), false);
        assert.equal(await testOrigin('https://notwynkie.in'), false);
        assert.equal(await testOrigin('https://wynkie.in.attacker.org'), false);

        // Native mobile requests (null/undefined origin) MUST be allowed
        assert.equal(await testOrigin(null), true);
        assert.equal(await testOrigin(undefined), true);
      } finally {
        config.isProduction = originalIsProd;
      }
    });
  });

  // 4. Rate Limiting
  describe('4. Rate Limiting Protection', () => {
    test('4.1 Rate limiter triggers 429 when max request threshold is exceeded', async () => {
      const express = require('express');
      const testApp = express();
      const limiter = createRateLimiter({
        windowMs: 60000,
        maxRequests: 3,
        message: 'Rate limit exceeded for test',
      });
      testApp.use(limiter);
      testApp.get('/test-rate', (req, res) => res.json({ ok: true }));
      testApp.use(errorHandler);

      // Request 1, 2, 3 should succeed
      for (let i = 0; i < 3; i++) {
        const res = await dispatch(testApp, {
          method: 'GET',
          url: '/test-rate',
          headers: { 'x-forwarded-for': '203.0.113.195' },
        });
        assert.equal(res.statusCode, 200);
      }

      // Request 4 should be throttled
      const throttledRes = await dispatch(testApp, {
        method: 'GET',
        url: '/test-rate',
        headers: { 'x-forwarded-for': '203.0.113.195' },
      });
      assert.equal(throttledRes.statusCode, 429);
      assert.ok(throttledRes.headers['retry-after']);
      const json = throttledRes.json();
      assert.equal(json.error.code, 'RATE_LIMIT_EXCEEDED');
    });
  });

  // 5. HTTP Parameter Pollution (HPP) & Duplicate Parameter Protection
  describe('5. HTTP Parameter Pollution (HPP) & Duplicate Parameter Protection', () => {
    test('5.1 Strictly rejects duplicate scalar query parameters with 400 VALIDATION_ERROR', async () => {
      // Search with duplicate 'q' query parameters
      const res = await dispatch(app, {
        method: 'GET',
        url: '/api/v1/search?q=tea&q=coffee',
      });
      assert.equal(res.statusCode, 400);
      const json = res.json();
      assert.equal(json.error.code, 'VALIDATION_ERROR');
      assert.ok(json.error.message.toLowerCase().includes("duplicate scalar query parameter 'q'"));
    });
  });

  // 6. Payload Limits & Error Confidentiality
  describe('6. Payload Limits & Error Confidentiality', () => {
    test('6.1 Rejects malformed JSON body with 400 BAD_REQUEST', async () => {
      const res = await dispatch(app, {
        method: 'POST',
        url: '/api/v1/categories',
        headers: { 'content-type': 'application/json' },
        body: '{"invalidJson: true',
      });
      assert.equal(res.statusCode, 400);
      const json = res.json();
      assert.equal(json.error.code, 'BAD_REQUEST');
      assert.ok(json.error.message.includes('Malformed JSON payload'));
    });

    test('6.2 Production error handler strictly conceals stack traces and secrets', () => {
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        const { errorHandler } = require('../src/middleware/error-handler/errorHandler');

        let resStatus = null;
        let sentJson = null;
        const mockRes = {
          status: (code) => { resStatus = code; return mockRes; },
          json: (data) => { sentJson = data; return mockRes; },
        };

        const secretError = new Error('Database password is super-secret-12345 in file /secret/path.js');
        errorHandler(secretError, { method: 'GET', originalUrl: '/test', id: 'req-1' }, mockRes, () => {});

        assert.equal(resStatus, 500);
        assert.equal(sentJson.success, false);
        assert.equal(sentJson.error.message, 'An unexpected internal error occurred');
        assert.equal(sentJson.error.details, undefined, 'Stack traces and internal details must be omitted in production');
        assert.ok(!JSON.stringify(sentJson).includes('super-secret-12345'));
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    test('6.3 Secret redaction protects OpenAI and Gemini keys in diagnostics and logs', () => {
      const logText = 'API key AIzaSyA1234567890abcdef and secret sk-proj-1234567890abcdef failed';
      const redacted = EmbeddingProvider.redactSecret(logText);
      assert.ok(!redacted.includes('AIzaSyA1234567890'));
      assert.ok(redacted.includes('AIza***REDACTED***'));
      assert.ok(!redacted.includes('sk-proj-1234567890'));
      assert.ok(redacted.includes('sk-***REDACTED***'));
    });
  });
});
