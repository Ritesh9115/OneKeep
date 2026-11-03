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
    this.client = null;
    this.isReady = false;
    this.hasLoggedOffline = false;

    if (this.url && this.url.trim().length > 0) {
      this._initClient();
    }
  }

  _initClient() {
    try {
      const isTls = this.url.startsWith('rediss://');
      this.client = new Redis(this.url, {
        lazyConnect: true,
        maxRetriesPerRequest: 2,
        connectTimeout: 5000,
        enableOfflineQueue: false, // Fail fast when disconnected so cache fallbacks activate immediately
        retryStrategy: (times) => {
          if (times > 10) {
            if (!this.hasLoggedOffline) {
              console.warn('[Redis] Max connection retries reached. Operating in resilient bypass mode.');
              this.hasLoggedOffline = true;
            }
            return null; // Stop reconnecting after 10 attempts
          }
          return Math.min(times * 300, 3000);
        },
        tls: isTls ? { rejectUnauthorized: false } : undefined,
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
   * Attempts to establish connection if not already connected
   */
  async connect() {
    if (!this.client) return false;
    if (this.isReady) return true;
    try {
      await this.client.connect();
      return true;
    } catch (err) {
      this.isReady = false;
      return false;
    }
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
   * Graceful shutdown of connection
   */
  async disconnect() {
    if (this.client) {
      try {
        await this.client.quit();
      } catch (err) {
        this.client.disconnect();
      } finally {
        this.client = null;
        this.isReady = false;
      }
    }
  }
}

const defaultRedisManager = new RedisClientManager();

module.exports = {
  RedisClientManager,
  redisManager: defaultRedisManager,
};

