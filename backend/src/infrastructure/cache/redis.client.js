// =========================================================================
// ONE KEEP — Redis Distributed Infrastructure Client
// Connection management, reconnect backoff, TLS support, and offline resilience
// Built using ioredis
// =========================================================================

const Redis = require('ioredis');

class RedisClientManager {
  /**
   * @param {Object} [options]
   * @param {string} [options.url]
   * @param {string} [options.keyPrefix]
   */
  constructor(options = {}) {
    this.url = options.url || process.env.REDIS_URL || '';
    this.keyPrefix = options.keyPrefix || process.env.REDIS_KEY_PREFIX || 'onekeep:';
    this.tlsCaCert = options.tlsCaCert || process.env.REDIS_TLS_CA_CERT || '';
    this.client = null;
    this.isReady = false;
    this.hasLoggedOffline = false;
    this.connectionPromise = null;

    if (this.url && this.url.trim().length > 0) {
      this._initClient();
    }
  }

  _buildTlsOptions() {
    if (!this.url || !this.url.startsWith('rediss://')) {
      return undefined;
    }
    const tlsOptions = { rejectUnauthorized: true };
    if (this.tlsCaCert && this.tlsCaCert.trim().length > 0) {
      tlsOptions.ca = [this.tlsCaCert.replace(/\\n/g, '\n')];
    }
    return tlsOptions;
  }

  _initClient() {
    try {
      const tlsConfig = this._buildTlsOptions();
      this.client = new Redis(this.url, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        connectTimeout: 5000,
        enableOfflineQueue: false, // Fail fast when disconnected so cache fallbacks activate immediately
        retryStrategy: (times) => {
          // Never give up: login and session refresh fail closed without Redis, so abandoning
          // reconnection after an outage would lock every user out until the process restarts.
          if (times > 10 && !this.hasLoggedOffline) {
            console.warn('[Redis] Still offline after 10 attempts. Retrying every 30s in bypass mode.');
            this.hasLoggedOffline = true;
          }
          return times > 10 ? 30000 : Math.min(times * 300, 3000);
        },
        tls: tlsConfig,
      });

      this.client.on('connect', () => {
        this.isReady = false;
      });

      this.client.on('ready', () => {
        this.isReady = true;
        this.hasLoggedOffline = false;
      });

      this.client.on('error', (err) => {
        this.isReady = false;
        // Suppress unhandled noisy crash logs when Redis is simply unavailable
        if (!this.hasLoggedOffline) {
          console.warn(`[Redis] Connection warning: ${err.message || 'Offline'}. Resilient fallback active.`);
          this.hasLoggedOffline = true;
        }
      });

      this.client.on('close', () => {
        this.isReady = false;
      });

      // Defer background auto-connect under NODE_ENV=test so test imports never leave idle sockets open
      if (process.env.NODE_ENV !== 'test') {
        this.connect().catch(() => {});
      }
    } catch (err) {
      this.client = null;
      this.isReady = false;
      console.warn(`[Redis] Failed to initialize client: ${err.message}. Operating in bypass mode.`);
    }
  }

  /**
   * Returns whether Redis is configured and ready for commands
   * @returns {boolean}
   */
  isAvailable() {
    return Boolean(this.client && this.isReady);
  }

  /**
   * Attempts to establish connection using single-flight deduplication and status guards
   * @returns {Promise<boolean>}
   */
  async connect() {
    if (!this.client) return false;
    if (this.isReady && this.client.status === 'ready') return true;

    // Deduplicate concurrent connect calls into a shared single-flight promise
    if (this.connectionPromise) {
      try {
        await this.connectionPromise;
        return this.isReady;
      } catch {
        return false;
      }
    }

    // Status guard: if ioredis internal status is already 'connecting' or 'connect', await ready event
    const status = this.client.status;
    if (status === 'connecting' || status === 'connect') {
      this.connectionPromise = new Promise((resolve) => {
        const cleanup = () => {
          this.client?.off('ready', onReady);
          this.client?.off('error', onError);
          this.client?.off('close', onClose);
          this.connectionPromise = null;
        };
        const onReady = () => { cleanup(); resolve(true); };
        const onError = () => { cleanup(); resolve(false); };
        const onClose = () => { cleanup(); resolve(false); };
        this.client.once('ready', onReady);
        this.client.once('error', onError);
        this.client.once('close', onClose);
      });
      return await this.connectionPromise;
    }

    // Initiate single-flight connection when client is in 'wait' or disconnected
    this.connectionPromise = (async () => {
      try {
        await this.client.connect();
        if (this.client && this.client.status !== 'ready') {
          await new Promise((resolve) => {
            const cleanup = () => {
              this.client?.off('ready', onReady);
              this.client?.off('error', onError);
              this.client?.off('close', onClose);
            };
            const onReady = () => { cleanup(); resolve(); };
            const onError = () => { cleanup(); resolve(); };
            const onClose = () => { cleanup(); resolve(); };
            this.client.once('ready', onReady);
            this.client.once('error', onError);
            this.client.once('close', onClose);
          });
        }
        return this.isReady;
      } catch (err) {
        this.isReady = false;
        if (!this.hasLoggedOffline) {
          console.warn(`[Redis] Connection warning: ${err.message || 'Offline'}. Resilient fallback active.`);
          this.hasLoggedOffline = true;
        }
        return false;
      } finally {
        this.connectionPromise = null;
      }
    })();

    return await this.connectionPromise;
  }

  /**
   * Resolve true as soon as Redis is ready, or false once the timeout elapses.
   * @param {number} [timeoutMs]
   * @returns {Promise<boolean>}
   */
  async waitUntilReady(timeoutMs = 2000) {
    if (!this.client) return false;
    if (this.isAvailable()) return true;
    const client = this.client;
    return new Promise((resolve) => {
      const finish = (ready) => {
        clearTimeout(timer);
        client.off('ready', onReady);
        resolve(ready);
      };
      const onReady = () => finish(true);
      const timer = setTimeout(() => finish(this.isAvailable()), timeoutMs);
      client.once('ready', onReady);
    });
  }

  /**
   * Perform ping health check
   * @returns {Promise<{ ok: boolean, latencyMs?: number, error?: string }>}
   */
  async ping() {
    if (!this.isAvailable()) {
      return { ok: false, error: 'Redis client not connected or unconfigured' };
    }
    const start = Date.now();
    try {
      const pong = await this.client.ping();
      return { ok: pong === 'PONG', latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * Get raw ioredis instance
   * @returns {Redis|null}
   */
  getClient() {
    return this.client;
  }

  /**
   * Read a key via the canonical Redis facade
   * @param {string} key
   * @returns {Promise<string|null>}
   */
  async get(key) {
    if (!this.isAvailable()) return null;
    return this.client.get(key);
  }

  /**
   * Write a key via the canonical Redis facade (fails explicitly when unavailable)
   * @param {string} key
   * @param {string} value
   * @param {number|null} [ttlSeconds]
   */
  async set(key, value, ttlSeconds = null) {
    if (!this.isAvailable()) {
      throw new Error('Redis client is not connected or available');
    }
    if (ttlSeconds !== null && ttlSeconds !== undefined && Number(ttlSeconds) > 0) {
      return this.client.set(key, value, 'EX', Math.floor(Number(ttlSeconds)));
    }
    return this.client.set(key, value);
  }

  /**
   * Delete keys via the canonical Redis facade
   * @param {...string} keys
   * @returns {Promise<number>}
   */
  async del(...keys) {
    if (!this.isAvailable() || keys.length === 0) return 0;
    return this.client.del(...keys);
  }

  /**
   * Graceful shutdown of connection
   */
  async disconnect() {
    this.connectionPromise = null;
    if (this.client) {
      const client = this.client;
      try {
        await Promise.race([
          client.quit(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Redis quit timeout')), 1500).unref()),
        ]);
      } catch (err) {
        try {
          client.disconnect();
        } catch (_) {}
      } finally {
        this.client = null;
        this.isReady = false;
        this.connectionPromise = null;
      }
    }
  }
}

const defaultRedisManager = new RedisClientManager();

module.exports = {
  RedisClientManager,
  redisManager: defaultRedisManager,
};

