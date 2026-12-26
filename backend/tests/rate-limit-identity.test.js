// Rate limits must count people, not the shared Cloudflare/Vercel proxies in front of the API.
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { attachRateLimitIdentity, resolveClientAddress } = require('../src/middleware/rate-limit/clientIdentity');
const { createDistributedRateLimiter } = require('../src/middleware/rate-limit/redisRateLimiter');
const { RedisClientManager } = require('../src/infrastructure/cache/redis.client');
const { AuthService } = (() => {
  const mod = require('../src/modules/auth/auth.service');
  return { AuthService: mod.AuthService || mod };
})();

const offlineRedis = { isAvailable: () => false, getClient: () => null };
const PROXY = '162.158.1.1';

function request(headers = {}, extra = {}) {
  return { ip: PROXY, path: '/products', headers, ...extra };
}

async function hit(limiter, req) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; } };
  let error;
  await limiter(req, res, (err) => { error = err; });
  return error ? error.statusCode : 200;
}

describe('rate-limit client identity', () => {
  const saved = {};
  beforeEach(() => {
    for (const k of ['RENDER', 'TRUST_CLOUDFLARE_IP_HEADER']) { saved[k] = process.env[k]; delete process.env[k]; }
  });
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });

  test('forwarded headers are ignored unless the API is known to sit behind Cloudflare', () => {
    const req = request({ 'cf-connecting-ip': '1.2.3.4', 'x-vercel-forwarded-for': '5.6.7.8' });
    assert.deepEqual(resolveClientAddress(req), { peerIp: PROXY, clientIp: PROXY, isClaimed: false });
    process.env.RENDER = 'true';
    assert.deepEqual(resolveClientAddress(req), { peerIp: '1.2.3.4', clientIp: '5.6.7.8', isClaimed: true });
  });

  test('malformed forwarded addresses fall back to the proxy address', () => {
    process.env.RENDER = 'true';
    const req = request({ 'cf-connecting-ip': 'not-an-ip', 'x-vercel-forwarded-for': 'x'.repeat(500) });
    assert.equal(resolveClientAddress(req).clientIp, PROXY);
  });

  test('an unverifiable bearer token never becomes an identity and never rejects the request', async () => {
    const req = request({ authorization: 'Bearer forged.token.value' });
    let called = 0;
    await attachRateLimitIdentity(req, {}, () => { called += 1; });
    assert.equal(called, 1);
    assert.equal(req.rateLimitIdentity, undefined);
  });

  test('two customers behind one proxy do not use up each other’s allowance', async () => {
    process.env.RENDER = 'true';
    const limiter = createDistributedRateLimiter({ name: 't1', maxRequests: 2, redis: offlineRedis });
    const from = (ip) => request({ 'cf-connecting-ip': '1.2.3.4', 'x-vercel-forwarded-for': ip });
    assert.deepEqual([await hit(limiter, from('9.9.9.1')), await hit(limiter, from('9.9.9.1')), await hit(limiter, from('9.9.9.1'))], [200, 200, 429]);
    assert.equal(await hit(limiter, from('9.9.9.2')), 200);
  });

  test('rotating a forged address is still capped for the real sender', async () => {
    process.env.RENDER = 'true';
    const limiter = createDistributedRateLimiter({ name: 't2', maxRequests: 2, redis: offlineRedis });
    const statuses = [];
    for (let i = 0; i < 25; i += 1) {
      statuses.push(await hit(limiter, request({ 'cf-connecting-ip': '1.2.3.4', 'x-vercel-forwarded-for': `9.9.9.${i}` })));
    }
    assert.equal(statuses.filter((s) => s === 200).length, 20);
  });

  test('verified callers get the higher limit', async () => {
    const limiter = createDistributedRateLimiter({ name: 't3', maxRequests: 1, identifiedMaxRequests: 3, redis: offlineRedis });
    const user = () => request({}, { rateLimitIdentity: 'user:u1' });
    assert.deepEqual([await hit(limiter, user()), await hit(limiter, user()), await hit(limiter, user()), await hit(limiter, user())], [200, 200, 200, 429]);
  });

  test('deferred limits answer without waiting for Redis, then honour its shared count', async () => {
    let release;
    const chain = { zremrangebyscore: () => chain, zadd: () => chain, zcard: () => chain, pexpire: () => chain, exec: () => new Promise((r) => { release = () => r([[null, 0], [null, 1], [null, 99], [null, 1]]); }) };
    const redis = { isAvailable: () => true, getClient: () => ({ multi: () => chain }) };
    const limiter = createDistributedRateLimiter({ name: 't4', maxRequests: 5, deferRedis: true, redis });
    assert.equal(await hit(limiter, request()), 200);
    release();
    await new Promise((r) => setImmediate(r));
    assert.equal(await hit(limiter, request()), 429);
  });

  test('sensitive limits wait for a reconnecting Redis but still fail closed', async () => {
    const waits = [];
    const redis = { ...offlineRedis, waitUntilReady: async (ms) => { waits.push(ms); return false; } };
    const limiter = createDistributedRateLimiter({ name: 't5', failClosed: true, enforceFailClosedInTest: true, redis });
    assert.equal(await hit(limiter, request()), 503);
    assert.equal(waits.length, 1);
  });
});

describe('Redis readiness wait', () => {
  test('resolves on ready, times out otherwise, and leaves no listener behind', async () => {
    const manager = new RedisClientManager({ url: '' });
    assert.equal(await manager.waitUntilReady(5), false);
    manager.client = new EventEmitter();
    manager.isReady = false;
    const waiting = manager.waitUntilReady(1000);
    manager.client.emit('ready');
    assert.equal(await waiting, true);
    assert.equal(await manager.waitUntilReady(5), false);
    assert.equal(manager.client.listenerCount('ready'), 0);
  });
});

describe('employee workspace on session restore', () => {
  const attach = (prisma, profile, opts) => AuthService.prototype.attachEmployeeWorkspace.call({ prisma }, profile, 'u1', opts);
  const employee = { id: 'e1', employeeId: '100', primaryRole: 'DISTRICT_ADMIN', assignments: [{ isPrimary: true, roleCode: 'DISTRICT_ADMIN', districtId: 'd1', regionId: 'r1' }] };

  test('staff keep their district; customers cost no extra query', async () => {
    let queries = 0;
    const prisma = { employee: { findUnique: async () => { queries += 1; return employee; } } };
    const staff = await attach(prisma, { roles: ['DISTRICT_ADMIN'] });
    assert.equal(staff.employeeWorkspace.districtId, 'd1');
    const customer = await attach(prisma, { roles: ['CUSTOMER'] });
    assert.equal(customer.employeeWorkspace, undefined);
    assert.equal(queries, 1);
  });
});
