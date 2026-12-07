// =========================================================================
// ONE KEEP — Application Session Management Service
// Device-level session registry, provider-session mapping, and 30-day absolute expiry
// =========================================================================

const crypto = require('crypto');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const { logger } = require('../../infrastructure/logger/logger');

// Strict 30-day absolute application session lifetime (720 hours >= 7-day minimum requirement)
// lastActivityAt is informational/sorting metadata only and NEVER extends expiresAt.
const MIN_PERSISTENT_SESSION_DAYS = 7;
const ABSOLUTE_SESSION_LIFETIME_HOURS = 720;
const ABSOLUTE_SESSION_LIFETIME_MS = ABSOLUTE_SESSION_LIFETIME_HOURS * 60 * 60 * 1000;
const LAST_ACTIVITY_DEBOUNCE_MS = 5 * 60 * 1000;

class SessionService {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  _shouldTouchLastActivity(session, now = new Date()) {
    if (!session?.lastActivityAt) return true;
    const lastMs = new Date(session.lastActivityAt).getTime();
    if (!Number.isFinite(lastMs)) return true;
    return now.getTime() - lastMs >= LAST_ACTIVITY_DEBOUNCE_MS;
  }

  _touchSessionAsync(sessionId, data) {
    if (!data || Object.keys(data).length === 0) return;
    if (typeof this.prisma?.authSession?.update !== 'function') return;
    this.prisma.authSession.update({
      where: { id: sessionId },
      data,
    }).catch((err) => {
      logger.warn('Non-blocking AuthSession activity update failed', {
        sessionId,
        error: err?.message,
      });
    });
  }

  /**
   * Lookup an existing session mapped to a Supabase provider session ID (read-only).
   */
  async findByProviderSession(providerSessionId) {
    if (!providerSessionId) return null;
    return this.prisma.authSession.findFirst({
      where: {
        supabaseSessionId: providerSessionId,
      },
    });
  }

  /**
   * Validate an already-fetched provider session and apply debounced metadata/activity touch.
   */
  validateExistingProviderSession(existing, {
    userId = null,
    deviceType = 'UNKNOWN',
    deviceLabel = null,
  } = {}) {
    if (!existing) return null;

    if (existing.isRevoked) {
      throw new AppError('Session has been revoked', 401, ErrorCodes.SESSION_REVOKED);
    }

    // Enforce 30-day absolute ceiling: NEVER extend expiresAt upon token refresh or activity
    const now = new Date();
    if (existing.expiresAt <= now) {
      throw new AppError('Session has expired', 401, ErrorCodes.SESSION_EXPIRED);
    }

    if (userId && existing.userId && existing.userId !== userId) {
      throw new AppError('Session does not belong to authenticated user', 401, ErrorCodes.TOKEN_INVALID);
    }

    const updates = {};
    if (this._shouldTouchLastActivity(existing, now)) {
      updates.lastActivityAt = now;
    }
    if (deviceType && deviceType !== 'UNKNOWN' && existing.deviceType === 'UNKNOWN') {
      updates.deviceType = deviceType;
      existing.deviceType = deviceType;
    }
    if (deviceLabel && !existing.deviceLabel) {
      updates.deviceLabel = deviceLabel;
      existing.deviceLabel = deviceLabel;
    }

    this._touchSessionAsync(existing.id, updates);

    return existing;
  }

  /**
   * Cryptographically hashes a string with SHA-256 (utility method)
   * 
   * @param {string} value
   * @returns {string}
   */
  hashToken(value) {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  /**
   * Find an existing active application session for a verified provider session,
   * or provision a new ONE KEEP application session mapped 1:1 to it.
   * 
   * Enforces idempotent session bootstrap and the approved 30-day absolute session ceiling.
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} params.providerSessionId - The verified Supabase JWT session_id
   * @param {string} [params.userAgent]
   * @param {string} [params.ipAddress]
   * @param {string} [params.deviceType='UNKNOWN']
   * @param {string} [params.deviceLabel]
   * @returns {Promise<Object>}
   */
  _maskIpAddress(ip) {
    if (!ip || typeof ip !== 'string') return null;
    const trimmed = ip.split(',')[0].trim();
    if (trimmed.includes('.')) {
      const parts = trimmed.split('.');
      if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.***`;
    }
    if (trimmed.includes(':')) {
      const parts = trimmed.split(':').filter(Boolean);
      return `${parts.slice(0, 2).join(':')}::***`;
    }
    return '***';
  }

  _summarizeUserAgent(ua) {
    if (!ua || typeof ua !== 'string') return 'Unknown client';
    const lower = ua.toLowerCase();
    const browser = lower.includes('edg/') ? 'Edge'
      : lower.includes('chrome/') && !lower.includes('edg/') ? 'Chrome'
      : lower.includes('firefox/') ? 'Firefox'
      : lower.includes('safari/') && !lower.includes('chrome/') ? 'Safari'
      : lower.includes('okhttp') || lower.includes('dart') ? 'Mobile App'
      : 'Browser';
    const os = lower.includes('iphone') || lower.includes('ipad') ? 'iOS'
      : lower.includes('android') ? 'Android'
      : lower.includes('mac os') || lower.includes('macintosh') ? 'macOS'
      : lower.includes('windows') ? 'Windows'
      : lower.includes('linux') ? 'Linux'
      : 'Device';
    return `${browser} on ${os}`;
  }

  async findOrCreateByProviderSession({
    userId,
    providerSessionId,
    portal = 'SHOP',
    refreshTokenHash = null,
    userAgent = null,
    ipAddress = null,
    deviceType = 'UNKNOWN',
    deviceLabel = null,
  }) {
    if (!userId || !providerSessionId) {
      throw new AppError('userId and providerSessionId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    // 1. Check for existing session mapped to this provider session (unique on supabaseSessionId)
    const existing = await this.findByProviderSession(providerSessionId);

    if (existing) {
      return this.validateExistingProviderSession(existing, {
        userId,
        deviceType,
        deviceLabel,
      });
    }

    // 2. Create new application session with fixed 30-day absolute lifetime
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ABSOLUTE_SESSION_LIFETIME_MS);
    const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();

    try {
      const newSession = await this.prisma.authSession.create({
        data: {
          userId,
          supabaseSessionId: providerSessionId,
          portal: normalizedPortal,
          deviceType,
          deviceLabel: deviceLabel || this._summarizeUserAgent(userAgent),
          userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
          ipAddress: this._maskIpAddress(ipAddress),
          tokenFamilyId: crypto.randomUUID(),
          tokenGeneration: 1,
          ...(refreshTokenHash ? { refreshTokenHash } : {}),
          isRevoked: false,
          expiresAt,
          lastActivityAt: now,
        },
      });

      return newSession;
    } catch (err) {
      // Handle concurrent race condition idempotently
      if (err.code === 'P2002' || (err.message && err.message.includes('unique constraint'))) {
        const raceExisting = await this.prisma.authSession.findFirst({
          where: { supabaseSessionId: providerSessionId },
        });
        if (raceExisting) {
          if (raceExisting.isRevoked) {
            throw new AppError('Session has been revoked', 401, ErrorCodes.SESSION_REVOKED);
          }
          if (raceExisting.expiresAt <= new Date()) {
            throw new AppError('Session has expired', 401, ErrorCodes.SESSION_EXPIRED);
          }
          return raceExisting;
        }
      }
      throw err;
    }
  }

  /**
   * Create an application device session directly (e.g. bootstrap endpoint)
   * 
   * @param {Object} params
   * @param {string} params.userId
   * @param {string} [params.supabaseSessionId]
   * @param {string} [params.userAgent]
   * @param {string} [params.ipAddress]
   * @param {string} [params.deviceType='UNKNOWN']
   * @param {string} [params.deviceLabel]
   * @param {number} [params.ttlHours=720] - Default 30 days
   * @returns {Promise<{ sessionId: string, sessionToken: string, expiresAt: Date, deviceType: string, deviceLabel: string|null }>}
   */
  async createSession({
    userId,
    supabaseSessionId = null,
    portal = 'SHOP',
    refreshTokenHash = null,
    userAgent = null,
    ipAddress = null,
    deviceType = 'UNKNOWN',
    deviceLabel = null,
    ttlHours = ABSOLUTE_SESSION_LIFETIME_HOURS,
  }) {
    if (!userId) {
      throw new AppError('userId is required to create a session', 400, ErrorCodes.BAD_REQUEST);
    }

    const providerSessionId = supabaseSessionId || crypto.randomUUID();
    const now = new Date();
    // Strict 30-day ceiling: cannot exceed 30 days
    const effectiveTtlMs = Math.min(ttlHours * 60 * 60 * 1000, ABSOLUTE_SESSION_LIFETIME_MS);
    const expiresAt = new Date(now.getTime() + effectiveTtlMs);

    // Fast idempotent path: If supabaseSessionId was provided, pre-check if the session already exists
    // to avoid triggering PostgreSQL unique constraint violation (P2002) and false-alarm log noise
    if (supabaseSessionId) {
      const existing = await this.prisma.authSession.findFirst({
        where: { supabaseSessionId },
      });
      if (existing) {
        if (existing.isRevoked) {
          throw new AppError('Session has been revoked', 401, ErrorCodes.SESSION_REVOKED);
        }
        if (existing.expiresAt <= now) {
          throw new AppError('Session has expired', 401, ErrorCodes.SESSION_EXPIRED);
        }
        if (existing.userId !== userId) {
          throw new AppError('Session does not belong to authenticated user', 401, ErrorCodes.TOKEN_INVALID);
        }

        const updates = { lastActivityAt: now };
        if (deviceType && deviceType !== 'UNKNOWN' && existing.deviceType === 'UNKNOWN') {
          updates.deviceType = deviceType;
        }
        if (refreshTokenHash && !existing.refreshTokenHash) {
          updates.refreshTokenHash = refreshTokenHash;
        }
        const updated = await this.prisma.authSession.update({
          where: { id: existing.id },
          data: updates,
        }).catch(() => existing);

        return {
          sessionId: updated.id,
          sessionToken: updated.supabaseSessionId,
          expiresAt: updated.expiresAt,
          deviceType: updated.deviceType,
          deviceLabel: updated.deviceLabel,
        };
      }
    }

    try {
      const normalizedPortal = String(portal || 'SHOP').trim().toUpperCase();
      const session = await this.prisma.authSession.create({
        data: {
          userId,
          supabaseSessionId: providerSessionId,
          portal: normalizedPortal,
          deviceType,
          deviceLabel: deviceLabel || this._summarizeUserAgent(userAgent),
          userAgent: userAgent ? String(userAgent).slice(0, 255) : null,
          ipAddress: this._maskIpAddress(ipAddress),
          tokenFamilyId: crypto.randomUUID(),
          tokenGeneration: 1,
          ...(refreshTokenHash ? { refreshTokenHash } : {}),
          isRevoked: false,
          expiresAt,
          lastActivityAt: now,
        },
      });

      return {
        sessionId: session.id,
        sessionToken: providerSessionId,
        expiresAt: session.expiresAt,
        deviceType: session.deviceType,
        deviceLabel: session.deviceLabel,
      };
    } catch (err) {
      if (err.code === 'P2002' || (err.message && err.message.includes('unique constraint'))) {
        const existing = await this.prisma.authSession.findFirst({
          where: { supabaseSessionId: providerSessionId },
        });
        if (existing) {
          // Security Invariant 1: Revoked sessions must NEVER be reactivated merely because their session ID appears again
          if (existing.isRevoked) {
            throw new AppError('Session has been revoked', 401, ErrorCodes.SESSION_REVOKED);
          }
          // Security Invariant 2: Expired sessions must NOT be silently revived
          if (existing.expiresAt <= now) {
            throw new AppError('Session has expired', 401, ErrorCodes.SESSION_EXPIRED);
          }
          // Security Invariant 3: Session must belong to authenticated user
          if (existing.userId !== userId) {
            throw new AppError('Session does not belong to authenticated user', 401, ErrorCodes.TOKEN_INVALID);
          }

          // Active, non-expired, unrevoked session reused idempotently (e.g. concurrent bootstrap or multi-tab)
          const updates = { lastActivityAt: now };
          if (deviceType && deviceType !== 'UNKNOWN' && existing.deviceType === 'UNKNOWN') {
            updates.deviceType = deviceType;
          }
          const updated = await this.prisma.authSession.update({
            where: { id: existing.id },
            data: updates,
          }).catch(() => existing);

          return {
            sessionId: updated.id,
            sessionToken: updated.supabaseSessionId,
            expiresAt: updated.expiresAt,
            deviceType: updated.deviceType,
            deviceLabel: updated.deviceLabel,
          };
        }

        if (!existing && !supabaseSessionId) {
          return this.createSession({
            userId,
            supabaseSessionId: crypto.randomUUID(),
            userAgent,
            ipAddress,
            deviceType,
            deviceLabel,
            ttlHours,
          });
        }
      }
      throw err;
    }
  }

  /**
   * Validate an active session using its ID and/or provider session ID
   * Enforces immediate revocation check and strict 30-day absolute expiration
   * 
   * @param {string} sessionId
   * @param {string} [providerSessionId]
   * @returns {Promise<Object>}
   */
  async validateSession(sessionId, providerSessionId = null) {
    if (!sessionId && !providerSessionId) {
      throw new AppError('Session identifier required', 401, ErrorCodes.AUTH_REQUIRED);
    }

    let session = null;
    if (sessionId) {
      session = await this.prisma.authSession.findUnique({
        where: { id: sessionId },
      });
    }

    if (!session && providerSessionId) {
      session = await this.prisma.authSession.findFirst({
        where: { supabaseSessionId: providerSessionId },
      });
    }

    if (!session) {
      throw new AppError('Session not found', 401, ErrorCodes.AUTH_REQUIRED);
    }

    // 1. Immediate invalidation check
    if (session.isRevoked) {
      throw new AppError('Session has been revoked', 401, ErrorCodes.SESSION_REVOKED);
    }

    // 2. Strict 30-day absolute expiry check
    const now = new Date();
    if (session.expiresAt <= now) {
      throw new AppError('Session has expired', 401, ErrorCodes.SESSION_EXPIRED);
    }

    // 3. Debounced non-blocking activity timestamp update without extending expiresAt
    if (this._shouldTouchLastActivity(session, now)) {
      this._touchSessionAsync(session.id, { lastActivityAt: now });
    }

    return session;
  }

  /**
   * List all active, non-revoked sessions for a specific user
   * Sanitizes output to strictly omit raw token hashes
   * 
   * @param {string} userId
   * @param {string} [currentSessionId]
   * @returns {Promise<Array<Object>>}
   */
  async getUserActiveSessions(userId, currentSessionId = null) {
    if (!userId) {
      throw new AppError('userId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const sessions = await this.prisma.authSession.findMany({
      where: {
        userId,
        isRevoked: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { lastActivityAt: 'desc' },
      select: {
        id: true,
        userId: true,
        supabaseSessionId: true,
        portal: true,
        deviceType: true,
        deviceLabel: true,
        userAgent: true,
        ipAddress: true,
        isRevoked: true,
        lastActivityAt: true,
        lastRotatedAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });

    return sessions.map((s) => {
      const isCurrent = currentSessionId
        ? (s.id === currentSessionId || s.supabaseSessionId === currentSessionId)
        : false;
      return {
        id: s.id,
        userId: s.userId,
        portal: s.portal || 'SHOP',
        deviceType: s.deviceType,
        deviceLabel: s.deviceLabel || this._summarizeUserAgent(s.userAgent),
        browserSummary: this._summarizeUserAgent(s.userAgent),
        maskedIp: this._maskIpAddress(s.ipAddress),
        isRevoked: Boolean(s.isRevoked),
        lastActivityAt: s.lastActivityAt,
        lastRotatedAt: s.lastRotatedAt || null,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        isCurrent,
      };
    });
  }

  /**
   * Atomically acquire a durable PostgreSQL refresh-operation reservation with fencing UUID.
   * Ensures only one backend instance can initiate a Supabase refresh at a time even when Redis is offline.
   */
  async acquireRefreshReservation(sessionId, { expectedGeneration = null, leaseMs = 15000 } = {}) {
    if (!sessionId) return { acquired: false, lockId: null };
    if (typeof this.prisma?.authSession?.updateMany !== 'function') {
      return { acquired: true, lockId: null };
    }
    const now = new Date();
    const lockId = crypto.randomUUID();
    const res = await this.prisma.authSession.updateMany({
      where: {
        id: sessionId,
        isRevoked: false,
        ...(expectedGeneration !== null && expectedGeneration !== undefined
          ? { tokenGeneration: expectedGeneration }
          : {}),
        OR: [{ refreshLockExpiresAt: null }, { refreshLockExpiresAt: { lt: now } }],
      },
      data: {
        refreshLockId: lockId,
        refreshLockExpiresAt: new Date(now.getTime() + leaseMs),
        ...(expectedGeneration !== null && expectedGeneration !== undefined
          ? { refreshLockGeneration: expectedGeneration }
          : {}),
      },
    });
    return { acquired: res.count === 1, lockId: res.count === 1 ? lockId : null };
  }

  async renewRefreshReservation(sessionId, lockId, { leaseMs = 15000 } = {}) {
    if (!sessionId || !lockId || typeof this.prisma?.authSession?.updateMany !== 'function') {
      return { renewed: false };
    }
    const now = new Date();
    const res = await this.prisma.authSession.updateMany({
      where: { id: sessionId, refreshLockId: lockId, isRevoked: false },
      data: { refreshLockExpiresAt: new Date(now.getTime() + leaseMs) },
    });
    return { renewed: res.count === 1 };
  }

  async releaseRefreshReservation(sessionId, lockId) {
    if (!sessionId || !lockId || typeof this.prisma?.authSession?.updateMany !== 'function') {
      return { released: false };
    }
    const res = await this.prisma.authSession.updateMany({
      where: { id: sessionId, refreshLockId: lockId },
      data: { refreshLockId: null, refreshLockExpiresAt: null, refreshLockGeneration: null },
    });
    return { released: res.count === 1 };
  }

  /**
   * Atomically rotate refresh-token generation in PostgreSQL using compare-and-swap
   * on tokenGeneration (and fencing refreshLockId when acquired) so stale holders
   * can never overwrite a newer generation.
   */
  async rotateSessionRefreshToken(
    sessionId,
    { expectedGeneration = null, expectedLockId = null, incomingHash = null, newHash }
  ) {
    if (!sessionId || !newHash) return { rotated: false };
    if (typeof this.prisma?.authSession?.updateMany === 'function') {
      const where = {
        id: sessionId,
        isRevoked: false,
        ...(expectedGeneration !== null && expectedGeneration !== undefined
          ? { tokenGeneration: expectedGeneration }
          : {}),
        ...(expectedLockId ? { refreshLockId: expectedLockId } : {}),
      };
      const res = await this.prisma.authSession.updateMany({
        where,
        data: {
          ...(incomingHash ? { previousRefreshTokenHash: incomingHash } : {}),
          refreshTokenHash: newHash,
          tokenGeneration: { increment: 1 },
          lastRotatedAt: new Date(),
          refreshLockId: null,
          refreshLockExpiresAt: null,
          refreshLockGeneration: null,
        },
      });
      return { rotated: res.count === 1 };
    }
    return { rotated: false };
  }

  /**
   * Revoke a single session belonging to a user (immediate API access termination)
   * 
   * @param {string} userId
   * @param {string} sessionId
   * @param {string} [reason='USER_REVOCATION']
   * @returns {Promise<Object>}
   */
  async revokeSession(userId, sessionId, reason = 'USER_REVOCATION') {
    if (!userId || !sessionId) {
      throw new AppError('userId and sessionId are required', 400, ErrorCodes.BAD_REQUEST);
    }

    let session = await this.prisma.authSession.findUnique({
      where: { id: sessionId },
    });

    // Also allow finding by supabaseSessionId
    if (!session) {
      session = await this.prisma.authSession.findFirst({
        where: { supabaseSessionId: sessionId, userId },
      });
    }

    if (!session) {
      throw new AppError('Session not found', 404, ErrorCodes.NOT_FOUND);
    }

    // Server-side ownership enforcement: user cannot revoke another user's session
    if (session.userId !== userId) {
      throw new AppError('Unauthorized to revoke this session', 403, ErrorCodes.FORBIDDEN);
    }

    if (session.isRevoked) {
      return { success: true, message: 'Session already revoked' };
    }

    return this.prisma.authSession.update({
      where: { id: session.id },
      data: {
        isRevoked: true,
        revokedAt: new Date(),
        revocationReason: reason,
      },
      select: {
        id: true,
        isRevoked: true,
        revokedAt: true,
        revocationReason: true,
      },
    });
  }

  /**
   * Revoke all other active sessions for a user (logout other devices)
   * 
   * @param {string} userId
   * @param {string} currentSessionId
   * @param {string} [reason='LOGOUT_OTHER_DEVICES']
   * @returns {Promise<{ count: number }>}
   */
  async revokeAllOtherSessions(userId, currentSessionId, reason = 'LOGOUT_OTHER_DEVICES') {
    if (!userId) {
      throw new AppError('userId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const where = {
      userId,
      isRevoked: false,
    };

    if (currentSessionId) {
      where.NOT = [
        { id: currentSessionId },
        { supabaseSessionId: currentSessionId },
      ];
    }

    const result = await this.prisma.authSession.updateMany({
      where,
      data: {
        isRevoked: true,
        revokedAt: new Date(),
        revocationReason: reason,
      },
    });

    return { count: result.count };
  }

  /**
   * Revoke all active sessions for a user
   * 
   * @param {string} userId
   * @param {string} [reason='USER_LOGOUT_ALL']
   * @returns {Promise<{ count: number }>}
   */
  async revokeAllUserSessions(userId, reason = 'USER_LOGOUT_ALL', tx = null) {
    if (!userId) {
      throw new AppError('userId is required', 400, ErrorCodes.BAD_REQUEST);
    }

    const client = tx || this.prisma;
    const result = await client.authSession.updateMany({
      where: {
        userId,
        isRevoked: false,
      },
      data: {
        isRevoked: true,
        revokedAt: new Date(),
        revocationReason: reason,
      },
    });

    return { count: result.count };
  }
}

module.exports = SessionService;
module.exports.MIN_PERSISTENT_SESSION_DAYS = MIN_PERSISTENT_SESSION_DAYS;
module.exports.ABSOLUTE_SESSION_LIFETIME_HOURS = ABSOLUTE_SESSION_LIFETIME_HOURS;
module.exports.ABSOLUTE_SESSION_LIFETIME_MS = ABSOLUTE_SESSION_LIFETIME_MS;
module.exports.LAST_ACTIVITY_DEBOUNCE_MS = LAST_ACTIVITY_DEBOUNCE_MS;
