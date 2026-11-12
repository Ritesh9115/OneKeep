// =========================================================================
// ONE KEEP — Ephemeral SSE Stream Ticket Store
// Issues short-lived (60s), opaque cryptographic tickets for EventSource
// SSE connections so browser clients never transmit raw JWTs in query URLs.
// Backed by Redis when available, with resilient in-memory fallback.
// =========================================================================

const crypto = require('crypto');
const { redisManager } = require('../cache/redis.client');

const DEFAULT_TTL_SECONDS = 60;
const TICKET_KEY_PREFIX = 'sse:ticket:';

class SseTicketStore {
  constructor({ redis = redisManager, ttlSeconds = DEFAULT_TTL_SECONDS } = {}) {
    this.redis = redis;
    this.ttlSeconds = ttlSeconds;
    // Fallback Map<ticketHash, { payload, expiresAt }>
    this.localTickets = new Map();
  }

  _hashTicket(ticket) {
    return crypto.createHash('sha256').update(String(ticket)).digest('hex');
  }

  _pruneExpiredLocal() {
    const now = Date.now();
    for (const [hash, entry] of this.localTickets.entries()) {
      if (!entry || entry.expiresAt <= now) {
        this.localTickets.delete(hash);
      }
    }
  }

  /**
   * Issue a short-lived opaque ticket bound to an authenticated user identity.
   *
   * @param {Object} params
   * @param {string} params.userId
   * @param {string|null} [params.sessionId]
   * @param {string} [params.aal]
   * @returns {Promise<{ ticket: string, expiresInSeconds: number }>}
   */
  async issueTicket({ userId, sessionId = null, aal = 'aal1' } = {}) {
    if (!userId) {
      throw new Error('userId is required to issue SSE ticket');
    }

    const ticket = crypto.randomBytes(24).toString('base64url');
    const hash = this._hashTicket(ticket);
    const expiresAt = Date.now() + this.ttlSeconds * 1000;
    const payload = {
      userId: String(userId),
      sessionId: sessionId ? String(sessionId) : null,
      aal: aal || 'aal1',
      issuedAt: Date.now(),
      expiresAt,
    };

    // Always store in local memory for same-instance instant verification
    this._pruneExpiredLocal();
    this.localTickets.set(hash, { payload, expiresAt });

    // Also persist to Redis if available for multi-instance SSE routing
    if (this.redis && typeof this.redis.isAvailable === 'function' && this.redis.isAvailable()) {
      try {
        const client = this.redis.getClient();
        if (client && typeof client.set === 'function') {
          await client.set(`${TICKET_KEY_PREFIX}${hash}`, JSON.stringify(payload), 'EX', this.ttlSeconds);
        }
      } catch (_) {
        // Resilient local fallback already populated
      }
    }

    return {
      ticket,
      expiresInSeconds: this.ttlSeconds,
    };
  }

  /**
   * Verify a short-lived SSE stream ticket without leaking user tokens.
   *
   * @param {string} ticket
   * @returns {Promise<{ userId: string, sessionId: string|null, aal: string } | null>}
   */
  async verifyTicket(ticket) {
    if (!ticket || typeof ticket !== 'string' || ticket.length > 128 || !/^[A-Za-z0-9_-]+$/.test(ticket)) {
      return null;
    }

    const hash = this._hashTicket(ticket);
    const now = Date.now();

    const localEntry = this.localTickets.get(hash);
    if (localEntry) {
      if (localEntry.expiresAt > now) {
        return localEntry.payload;
      }
      this.localTickets.delete(hash);
      return null;
    }

    if (this.redis && typeof this.redis.isAvailable === 'function' && this.redis.isAvailable()) {
      try {
        const client = this.redis.getClient();
        if (client && typeof client.get === 'function') {
          const raw = await client.get(`${TICKET_KEY_PREFIX}${hash}`);
          if (!raw) return null;
          const parsed = JSON.parse(raw);
          if (parsed && parsed.expiresAt && parsed.expiresAt > now && parsed.userId) {
            return parsed;
          }
        }
      } catch (_) {
        return null;
      }
    }

    return null;
  }
}

const sseTicketStore = new SseTicketStore();

module.exports = {
  SseTicketStore,
  sseTicketStore,
};
