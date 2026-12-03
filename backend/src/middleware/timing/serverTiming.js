// =========================================================================
// ONE KEEP — Request Timing & Sanitized Server-Timing Instrumentation
// Tracks per-request auth, session, RBAC, DB query count/duration,
// controller logic, JSON serialization, and total request latency via
// AsyncLocalStorage without exposing PII, SQL text, or credentials.
// =========================================================================

const { AsyncLocalStorage } = require('node:async_hooks');

const timingStorage = new AsyncLocalStorage();

function hrMsSince(startNs) {
  return Number(process.hrtime.bigint() - startNs) / 1e6;
}

function getRequestTimingStore() {
  return timingStorage.getStore() || null;
}

function recordDbQuery(durationMs) {
  const store = timingStorage.getStore();
  if (!store) return;
  store.dbQueryCount += 1;
  store.dbTotalMs += Number.isFinite(durationMs) ? durationMs : 0;
}

function addTimingMetric(key, durationMs) {
  const store = timingStorage.getStore();
  if (!store || !Number.isFinite(durationMs)) return;
  store[key] = (store[key] || 0) + durationMs;
}

function setTimingMetric(key, durationMs) {
  const store = timingStorage.getStore();
  if (!store || !Number.isFinite(durationMs)) return;
  store[key] = durationMs;
}

function isServerTimingEnabled() {
  if (process.env.ENABLE_SERVER_TIMING === 'false') return false;
  if (process.env.ENABLE_SERVER_TIMING === 'true') return true;
  return process.env.NODE_ENV !== 'production';
}

function buildServerTimingHeader(store, serializeMs = 0) {
  const totalMs = hrMsSince(store.startedAtNs);
  const authMs = store.authTotalMs || 0;
  const appMs = Math.max(0, totalMs - authMs - serializeMs);

  const entries = [
    `auth;dur=${authMs.toFixed(2)}`,
    `jwt;dur=${(store.jwtVerifyMs || 0).toFixed(2)}`,
    `session;dur=${(store.sessionLookupMs || 0).toFixed(2)}`,
    `rbac;dur=${(store.rbacLookupMs || 0).toFixed(2)}`,
    `db;dur=${(store.dbTotalMs || 0).toFixed(2)};desc="q=${store.dbQueryCount || 0}"`,
    `app;dur=${appMs.toFixed(2)}`,
    `ser;dur=${serializeMs.toFixed(2)}`,
    `total;dur=${totalMs.toFixed(2)}`,
  ];

  return entries.join(', ');
}

/**
 * Wraps a Prisma 7 DriverAdapterFactory so every queryRaw/executeRaw/transaction query
 * records sanitized count and duration into the active request AsyncLocalStorage store.
 */
function instrumentDriverAdapterFactory(adapterFactory) {
  if (!adapterFactory || typeof adapterFactory.connect !== 'function') {
    return adapterFactory;
  }

  const wrapQueryable = (queryable) => {
    if (!queryable || queryable.__wynkieInstrumented) return queryable;

    const origQueryRaw = typeof queryable.queryRaw === 'function' ? queryable.queryRaw.bind(queryable) : null;
    const origExecuteRaw = typeof queryable.executeRaw === 'function' ? queryable.executeRaw.bind(queryable) : null;
    const origStartTx = typeof queryable.startTransaction === 'function' ? queryable.startTransaction.bind(queryable) : null;

    if (origQueryRaw) {
      queryable.queryRaw = async (...args) => {
        const startNs = process.hrtime.bigint();
        try {
          return await origQueryRaw(...args);
        } finally {
          recordDbQuery(hrMsSince(startNs));
        }
      };
    }

    if (origExecuteRaw) {
      queryable.executeRaw = async (...args) => {
        const startNs = process.hrtime.bigint();
        try {
          return await origExecuteRaw(...args);
        } finally {
          recordDbQuery(hrMsSince(startNs));
        }
      };
    }

    if (origStartTx) {
      queryable.startTransaction = async (...args) => {
        const tx = await origStartTx(...args);
        return wrapQueryable(tx);
      };
    }

    Object.defineProperty(queryable, '__wynkieInstrumented', { value: true });
    return queryable;
  };

  const origConnect = adapterFactory.connect.bind(adapterFactory);
  return new Proxy(adapterFactory, {
    get(target, prop, receiver) {
      if (prop === 'connect') {
        return async (...args) => {
          const conn = await origConnect(...args);
          return wrapQueryable(conn);
        };
      }
      if (prop === 'startTransaction' && typeof target.startTransaction === 'function') {
        return async (...args) => {
          const tx = await target.startTransaction(...args);
          return wrapQueryable(tx);
        };
      }
      const val = Reflect.get(target, prop, receiver);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

function serverTimingMiddleware(req, res, next) {
  const store = {
    startedAtNs: process.hrtime.bigint(),
    authTotalMs: 0,
    jwtVerifyMs: 0,
    sessionLookupMs: 0,
    rbacLookupMs: 0,
    dbQueryCount: 0,
    dbTotalMs: 0,
    serializeMs: 0,
  };

  const emitTiming = (serializeMs = store.serializeMs || 0) => {
    if (!isServerTimingEnabled() || res.headersSent) return;
    const contentType = String(res.getHeader('Content-Type') || '');
    if (contentType.includes('text/event-stream')) return;
    res.setHeader('Server-Timing', buildServerTimingHeader(store, serializeMs));
  };

  const origJson = res.json.bind(res);
  res.json = function timedJson(body) {
    if (isServerTimingEnabled() && !res.headersSent) {
      const serStartNs = process.hrtime.bigint();
      let serialized;
      try {
        serialized = JSON.stringify(body);
      } catch {
        return origJson(body);
      }
      const serMs = hrMsSince(serStartNs);
      store.serializeMs = serMs;
      emitTiming(serMs);
      if (!res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      return res.send(serialized);
    }
    return origJson(body);
  };

  const origEnd = res.end.bind(res);
  res.end = function timedEnd(...args) {
    emitTiming(store.serializeMs || 0);
    return origEnd(...args);
  };

  return timingStorage.run(store, () => next());
}

module.exports = {
  serverTimingMiddleware,
  instrumentDriverAdapterFactory,
  getRequestTimingStore,
  recordDbQuery,
  addTimingMetric,
  setTimingMetric,
  isServerTimingEnabled,
  hrMsSince,
};
