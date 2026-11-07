// =========================================================================
// ONE KEEP — Distributed Cache Service
// Read-through caching, cache-aside helper, and domain invalidation
//
// STRICT ARCHITECTURAL INVARIANT:
// PostgreSQL is the ONLY authoritative source of truth for transactional state.
// Caching inventory balances, stock reservations, orders, checkout locks,
// or financial ledgers in Redis is STRICTLY FORBIDDEN.
// =========================================================================

const { redisManager } = require('./redis.client');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

const FORBIDDEN_CACHE_PATTERNS = [
  'inventory',
  'balance',
  'reservation',
  'order',
  'payment',
  'ledger',
  'wallet',
  'transfer',
];

class CacheService {
  /**
   * @param {Object} [options]
   * @param {import('./redis.client').RedisClientManager} [options.redis]
   * @param {number} [options.defaultTtl]
   * @param {string} [options.prefix]
   */
  constructor(options = {}) {
    this.redis = options.redis || redisManager;
    this.defaultTtl = options.defaultTtl || parseInt(process.env.REDIS_TTL_DEFAULT || '300', 10);
    this.prefix = options.prefix || process.env.REDIS_KEY_PREFIX || 'onekeep:';
    
    // In-memory fallback map for unconfigured/test environments
    this.memoryFallback = new Map();
  }

  _formatKey(key) {
    return `${this.prefix}${key}`;
  }

  /**
   * Enforces strict architectural invariant against caching critical transactional domains
   */
  _assertAllowedKey(key) {
    const lower = key.toLowerCase();
    for (const forbidden of FORBIDDEN_CACHE_PATTERNS) {
      if (lower.includes(forbidden)) {
        throw new AppError(
          `Architectural Invariant Violation: Caching transactional domain "${forbidden}" in Redis is strictly prohibited. PostgreSQL is the authoritative ledger.`,
          500,
          ErrorCodes.INTERNAL_ERROR
        );
      }
    }
  }

  /**
   * Retrieve cached value by key
   * Returns null on cache miss or when cache is offline
   */
  async get(key) {
    this._assertAllowedKey(key);
    const fullKey = this._formatKey(key);

    if (this.redis.isAvailable()) {
      try {
        const raw = await this.redis.getClient().get(fullKey);
        if (!raw) return null;
        return JSON.parse(raw);
      } catch (err) {
        // Resilient fail-open: return null so caller falls back to DB
        return null;
      }
    }

    // In-memory fallback for test environments
    const item = this.memoryFallback.get(fullKey);
    if (!item) return null;
    if (item.expiresAt && item.expiresAt < Date.now()) {
      this.memoryFallback.delete(fullKey);
      return null;
    }
    return item.value;
  }

  /**
   * Set cached value with TTL in seconds
   */
  async set(key, value, ttlSeconds = this.defaultTtl) {
    this._assertAllowedKey(key);
    const fullKey = this._formatKey(key);

    if (this.redis.isAvailable()) {
      try {
        const raw = JSON.stringify(value);
        if (ttlSeconds > 0) {
          await this.redis.getClient().set(fullKey, raw, 'EX', ttlSeconds);
        } else {
          await this.redis.getClient().set(fullKey, raw);
        }
        return true;
      } catch (err) {
        return false;
      }
    }

    // In-memory fallback
    this.memoryFallback.set(fullKey, {
      value,
      expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
    });
    return true;
  }

  /**
   * Delete cached key
   */
  async del(key) {
    const fullKey = this._formatKey(key);
    if (this.redis.isAvailable()) {
      try {
        await this.redis.getClient().del(fullKey);
        return true;
      } catch (err) {
        return false;
      }
    }
    this.memoryFallback.delete(fullKey);
    return true;
  }

  /**
   * Delete keys matching a pattern using SCAN to avoid blocking Redis
   */
  async delByPattern(pattern) {
    const fullPattern = this._formatKey(pattern);

    if (this.redis.isAvailable()) {
      try {
        const client = this.redis.getClient();
        let cursor = '0';
        do {
          const [nextCursor, keys] = await client.scan(cursor, 'MATCH', fullPattern, 'COUNT', 100);
          cursor = nextCursor;
          if (keys && keys.length > 0) {
            await client.del(...keys);
          }
        } while (cursor !== '0');
        return true;
      } catch (err) {
        return false;
      }
    }

    // In-memory pattern deletion
    const regex = new RegExp(`^${fullPattern.replace(/\*/g, '.*')}$`);
    for (const key of this.memoryFallback.keys()) {
      if (regex.test(key)) {
        this.memoryFallback.delete(key);
      }
    }
    return true;
  }

  /**
   * Standard Cache-Aside wrapper.
   * If value is in cache, return it. Otherwise execute fetchFn, store in cache, and return.
   * Resilient: If Redis is down, executes fetchFn and returns without error.
   */
  async wrap(key, fetchFn, ttlSeconds = this.defaultTtl) {
    const cached = await this.get(key);
    if (cached !== null) {
      return cached;
    }

    const fresh = await fetchFn();
    if (fresh !== null && fresh !== undefined) {
      await this.set(key, fresh, ttlSeconds);
    }
    return fresh;
  }

  // =========================================================================
  // DOMAIN-SPECIFIC INVALIDATION HELPERS
  // =========================================================================

  async invalidateCategory(categoryId = null) {
    if (categoryId) {
      await this.del(`categories:${categoryId}`);
    }
    await this.del('categories:tree');
    await this.del('categories:all');
  }

  async invalidateCatalogProduct(productId = null) {
    if (productId) {
      await this.del(`catalog:product:${productId}`);
    }
    await this.delByPattern('catalog:list:*');
    await this.delByPattern('search:*');
  }

  async invalidateVendor(vendorId) {
    if (vendorId) {
      await this.del(`vendor:profile:${vendorId}`);
      await this.delByPattern(`vendor:${vendorId}:*`);
    }
  }

  async invalidateSearch() {
    await this.delByPattern('search:*');
  }

  clearMemoryFallback() {
    this.memoryFallback.clear();
  }
}

const defaultCacheService = new CacheService();

module.exports = {
  CacheService,
  cacheService: defaultCacheService,
  FORBIDDEN_CACHE_PATTERNS,
};

