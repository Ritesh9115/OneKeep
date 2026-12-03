const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const http = require('node:http');
const { PassThrough } = require('stream');

const { app } = require('../src/app');

function dispatchHttp(targetApp, { method = 'GET', url = '/', headers = {} } = {}) {
  return new Promise((resolve) => {
    const reqSocket = new PassThrough();
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;
    req.headers = { host: 'localhost', ...headers };

    const resSocket = new PassThrough();
    const res = new http.ServerResponse(req);
    res.assignSocket(resSocket);

    const chunks = [];
    resSocket.on('data', (chunk) => chunks.push(chunk));
    res.on('finish', () => {
      const raw = Buffer.concat(chunks);
      const marker = Buffer.from('\r\n\r\n');
      const idx = raw.indexOf(marker);
      const bodyBuf = idx !== -1 ? raw.subarray(idx + 4) : raw;
      resolve({
        status: res.statusCode,
        headers: res.getHeaders(),
        bodyBuf,
      });
    });

    targetApp.handle(req, res);
  });
}

test('Phase 6 — Response Compression & Header Safety', async (t) => {
  await t.test('1. Compresses large JSON error/payloads (>= 1024 bytes) when client sends Accept-Encoding: gzip', async () => {
    // Unknown long route produces a structured JSON response; test direct middleware + Express integration
    const express = require('express');
    const { serverTimingMiddleware } = require('../src/middleware/timing/serverTiming');
    const { responseCompressionMiddleware } = require('../src/middleware/http/responseCompression');

    const testApp = express();
    testApp.use(serverTimingMiddleware);
    testApp.use(responseCompressionMiddleware);
    testApp.get('/big', (req, res) => {
      res.status(200).json({
        items: Array.from({ length: 40 }, (_, i) => ({
          id: i,
          title: 'Organic Artisanal Arabica Coffee Beans — Roast Batch Reserve',
        })),
      });
    });
    testApp.get('/small', (req, res) => {
      res.status(200).json({ unreadCount: 2 });
    });

    const bigCompressed = await dispatchHttp(testApp, {
      url: '/big',
      headers: { 'accept-encoding': 'gzip, deflate, br' },
    });
    assert.equal(bigCompressed.status, 200);
    assert.equal(bigCompressed.headers['content-encoding'], 'gzip');
    assert.ok(String(bigCompressed.headers.vary || '').toLowerCase().includes('accept-encoding'));
    const gunzipped = JSON.parse(zlib.gunzipSync(bigCompressed.bodyBuf).toString('utf8'));
    assert.equal(gunzipped.items.length, 40);
    assert.ok(bigCompressed.bodyBuf.length < 500, `Compressed size (${bigCompressed.bodyBuf.length}B) should be << raw`);

    const smallRes = await dispatchHttp(testApp, {
      url: '/small',
      headers: { 'accept-encoding': 'gzip' },
    });
    assert.equal(smallRes.status, 200);
    assert.equal(smallRes.headers['content-encoding'], undefined, 'Responses < 1024B must not be gzipped');
  });

  await t.test('2. Full Express app emits Vary: Accept-Encoding cleanly without altering plain JSON callers', async () => {
    const res = await dispatchHttp(app, { url: '/api/v1/health' });
    assert.equal(res.status, 200);
    assert.ok(String(res.headers.vary || '').toLowerCase().includes('accept-encoding'));
    assert.equal(res.headers['content-encoding'], undefined);
  });
});
