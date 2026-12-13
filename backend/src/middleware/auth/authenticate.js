// =========================================================================
// ONE KEEP — Authentication Middleware
// Token verification, canonical user resolution, session validation, and context freezing
// =========================================================================

const { verifyToken } = require('../../infrastructure/auth/supabaseAuth');
const UserRepository = require('../../repositories/UserRepository');
const SessionService = require('../../modules/auth/session.service');
const { supabaseAnon } = require('../../config/supabase');
const { getPrismaClient } = require('../../infrastructure/prisma/client');
const { sseTicketStore } = require('../../infrastructure/realtime/sseTicketStore');
const { logger } = require('../../infrastructure/logger/logger');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const { setTimingMetric, hrMsSince } = require('../timing/serverTiming');

const dynamicPrisma = new Proxy({}, {
  get(target, prop) {
    const client = getPrismaClient();
    const val = client[prop];
    if (typeof val === 'function') return val.bind(client);
    return val;
  },
});
const userRepo = new UserRepository(dynamicPrisma);
const sessionService = new SessionService(dynamicPrisma);

/**
 * Extract Bearer token from Authorization header
 * 
 * @param {import('express').Request} req
 * @returns {string|null}
 */
function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') {
    return null;
  }
  const parts = authHeader.split(' ');
  if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
    return parts[1];
  }
  return null;
}

/**
 * Express middleware to authenticate request, resolve user/roles/scopes, and attach frozen req.auth
 * 
 * @param {Object} [options]
 * @param {boolean} [options.optional=false] - If true, does not fail if token is missing
 */
function createAuthMiddleware(options = { optional: false, allowSseTicket: false }) {
  const verifyTokenFn = options.verifyToken || verifyToken;
  const supabaseAnonClient = options.supabaseAnon || supabaseAnon;
  const userRepoInstance = options.userRepo || userRepo;
  return async function authenticate(req, res, next) {
    const authStartNs = process.hrtime.bigint();
    try {
      const token = extractBearerToken(req);
      let authId = null;
      let tokenPayload = null;
      let sessionIdFromTicket = null;
      let aalFromTicket = null;

      if (!token && options.allowSseTicket && req.query?.ticket) {
        const ticketData = await sseTicketStore.verifyTicket(req.query.ticket);
        if (!ticketData || !ticketData.userId) {
          throw new AppError('Authentication required: Invalid or expired SSE ticket', 401, ErrorCodes.AUTH_REQUIRED);
        }
        authId = ticketData.userId;
        sessionIdFromTicket = ticketData.sessionId || null;
        aalFromTicket = ticketData.aal || 'aal1';
      } else if (!token) {
        if (options.optional) {
          req.auth = null;
          req.user = null;
          setTimingMetric('authTotalMs', hrMsSince(authStartNs));
          return next();
        }
        throw new AppError('Authentication required: Bearer token missing', 401, ErrorCodes.AUTH_REQUIRED);
      } else {
        // 1. Verify token signature, issuer, audience, and expiry
        const jwtStartNs = process.hrtime.bigint();
        try {
          tokenPayload = await verifyTokenFn(token);
        } catch (tokenErr) {
          setTimingMetric('jwtVerifyMs', hrMsSince(jwtStartNs));
          if (options.optional) {
            req.auth = null;
            req.user = null;
            setTimingMetric('authTotalMs', hrMsSince(authStartNs));
            return next();
          }
          throw tokenErr;
        }
        setTimingMetric('jwtVerifyMs', hrMsSince(jwtStartNs));
        authId = tokenPayload.userId;
      }

      // 2. Resolve canonical internal user + pre-fetch session in parallel when provider/client session ID is available
      const providerSessionId = tokenPayload?.sessionId || null;
      const clientSessionId = req.headers['x-session-id'] || req.headers['x-onekeep-session'] || null;

      const rbacStartNs = process.hrtime.bigint();
      let rbacDurationMs = 0;
      const userPromise = userRepo.findUserWithRolesAndPermissions(authId).finally(() => {
        rbacDurationMs = hrMsSince(rbacStartNs);
      });

      const sessionStartNs = process.hrtime.bigint();
      let sessionDurationMs = 0;
      const prefetchedSessionPromise = providerSessionId && typeof sessionService.findByProviderSession === 'function'
        ? sessionService.findByProviderSession(providerSessionId).finally(() => {
            sessionDurationMs = hrMsSince(sessionStartNs);
          })
        : Promise.resolve(null);

      let [userContext, prefetchedProviderSession] = await Promise.all([
        userPromise,
        prefetchedSessionPromise,
      ]);

      // If user does not exist in ONE KEEP database yet, bootstrap idempotently (Bearer JWT only)
      if (!userContext && tokenPayload) {
        const rawPayload = tokenPayload.rawPayload || {};
        const normalizedEmail = tokenPayload.email ? String(tokenPayload.email).trim().toLowerCase() : null;
        const authProvider = String(tokenPayload.appMetadata?.provider || 'google').toLowerCase();

        // Helper: evaluate strict verification requirements on an authoritative GoTrue User record
        const evaluateAuthoritativeUser = (userRecord) => {
          if (!userRecord || typeof userRecord !== 'object') return false;

          // 1. Require verifiedUser.id === tokenPayload.userId (sub)
          if (userRecord.id !== authId) {
            return false;
          }

          // 2. Require authoritative user email to match incoming normalized email
          const recordEmail = userRecord.email ? String(userRecord.email).trim().toLowerCase() : null;
          if (!recordEmail || (normalizedEmail && recordEmail !== normalizedEmail)) {
            return false;
          }

          // 3. Accept verification only through:
          // a. Populated email_confirmed_at or confirmed_at
          if (
            (typeof userRecord.email_confirmed_at === 'string' && userRecord.email_confirmed_at.trim().length > 0) ||
            userRecord.email_confirmed_at instanceof Date ||
            (typeof userRecord.confirmed_at === 'string' && userRecord.confirmed_at.trim().length > 0)
          ) {
            return true;
          }

          // b. Matching Google identity with identity_data.email_verified === true
          if (Array.isArray(userRecord.identities)) {
            const matchingId = userRecord.identities.find((id) => {
              if (!id || typeof id !== 'object') return false;
              const idProvider = String(id.provider || '').toLowerCase();
              if (idProvider !== authProvider && idProvider !== 'google') return false;
              const idEmail = id.identity_data?.email ? String(id.identity_data.email).trim().toLowerCase() : null;
              if (normalizedEmail && idEmail && idEmail !== normalizedEmail) return false;
              return id.identity_data?.email_verified === true || id.identity_data?.email_verified === 'true';
            });
            if (matchingId) {
              return true;
            }
          }

          return false;
        };

        let isAuthoritativeVerified = false;
        let isAuthoritativePhoneVerified = false;
        if (token && typeof supabaseAnonClient?.auth?.getUser === 'function') {
          try {
            const { data, error } = await supabaseAnonClient.auth.getUser(token);
            if (!error && data?.user) {
              isAuthoritativeVerified = evaluateAuthoritativeUser(data.user);
              isAuthoritativePhoneVerified = Boolean(
                (typeof data.user.phone_confirmed_at === 'string' && data.user.phone_confirmed_at.trim().length > 0) ||
                data.user.phone_confirmed_at instanceof Date
              );
            }
          } catch {
            // fail closed on exception
          }
        }

        // Strict test-only compatibility for unit tests where email_confirmed_at or identities
        // was explicitly supplied directly on the verified JWT mock payload.
        // NEVER permitted in production or staging.
        const isStrictTestEnv = process.env.NODE_ENV === 'test';
        let isTestPayloadVerified = false;
        if (isStrictTestEnv && !isAuthoritativeVerified && rawPayload) {
          const hasConfirmedAt = Boolean(
            (typeof rawPayload.email_confirmed_at === 'string' && rawPayload.email_confirmed_at.trim().length > 0) ||
            rawPayload.email_confirmed_at instanceof Date ||
            (typeof rawPayload.confirmed_at === 'string' && rawPayload.confirmed_at.trim().length > 0)
          );

          let isIdentityEmailVerified = false;
          if (Array.isArray(rawPayload.identities)) {
            const matchingIdentity = rawPayload.identities.find((id) => {
              if (!id || typeof id !== 'object') return false;
              const idProvider = String(id.provider || '').toLowerCase();
              if (idProvider !== authProvider && idProvider !== 'google') return false;
              const idEmail = id.identity_data?.email ? String(id.identity_data.email).trim().toLowerCase() : null;
              if (normalizedEmail && idEmail && idEmail !== normalizedEmail) return false;
              return id.identity_data?.email_verified === true || id.identity_data?.email_verified === 'true';
            });
            if (matchingIdentity) {
              isIdentityEmailVerified = true;
            }
          }

          isTestPayloadVerified = Boolean(hasConfirmedAt || isIdentityEmailVerified);
        }

        // Security Invariant: Only trust server-authoritative verification data in production/staging.
        const isEmailVerified = Boolean(isAuthoritativeVerified || (isStrictTestEnv && isTestPayloadVerified));
        const isPhoneVerified = Boolean(
          isAuthoritativePhoneVerified ||
          (isStrictTestEnv &&
            ((typeof rawPayload.phone_confirmed_at === 'string' && rawPayload.phone_confirmed_at.trim().length > 0) ||
              rawPayload.phone_confirmed_at instanceof Date))
        );

        const bootstrappedUser = await userRepoInstance.bootstrapUserFromAuth({
          authId,
          email: tokenPayload.email,
          phoneNumber: tokenPayload.phoneNumber,
          displayName: tokenPayload.userMetadata?.display_name || tokenPayload.userMetadata?.full_name,
          provider: tokenPayload.appMetadata?.provider || 'email',
          isEmailVerified,
          isPhoneVerified,
        });
        userContext = await userRepoInstance.findUserWithRolesAndPermissions(bootstrappedUser?.id || authId);
      }

      if (!userContext) {
        setTimingMetric('rbacLookupMs', rbacDurationMs || hrMsSince(rbacStartNs));
        throw new AppError('User identity could not be resolved', 401, ErrorCodes.AUTH_REQUIRED);
      }
      setTimingMetric('rbacLookupMs', rbacDurationMs || hrMsSince(rbacStartNs));

      // 3. Check account lifecycle status
      if (userContext.isActive === false) {
        throw new AppError('Account is inactive', 403, ErrorCodes.FORBIDDEN);
      }

      if (userContext.isSuspended === true) {
        const reason = userContext.suspensionReason ? `: ${userContext.suspensionReason}` : '';
        throw new AppError(`Account is suspended${reason}`, 403, ErrorCodes.FORBIDDEN);
      }

      // 4. Resolve and validate ONE KEEP application session
      let session = null;

      if (providerSessionId) {
        if (prefetchedProviderSession && typeof sessionService.validateExistingProviderSession === 'function') {
          session = sessionService.validateExistingProviderSession(prefetchedProviderSession, {
            userId: userContext.user.id,
            deviceType: req.headers['x-device-type'] || 'UNKNOWN',
            deviceLabel: req.headers['x-device-label'] || null,
          });
        } else {
          // Map verified Supabase JWT session_id to ONE KEEP application session (first-time creation)
          const createSessStartNs = process.hrtime.bigint();
          session = await sessionService.findOrCreateByProviderSession({
            userId: userContext.user.id,
            providerSessionId,
            userAgent: req.headers['user-agent'] || null,
            ipAddress: req.ip || req.headers['x-forwarded-for'] || null,
            deviceType: req.headers['x-device-type'] || 'UNKNOWN',
            deviceLabel: req.headers['x-device-label'] || null,
          });
          sessionDurationMs += hrMsSince(createSessStartNs);
        }
      } else if (clientSessionId) {
        const clientSessStartNs = process.hrtime.bigint();
        session = await sessionService.validateSession(clientSessionId);
        sessionDurationMs = hrMsSince(clientSessStartNs);
        if (session.userId !== userContext.user.id && session.userId !== authId) {
          throw new AppError('Session does not belong to authenticated user', 401, ErrorCodes.TOKEN_INVALID);
        }
      }
      setTimingMetric('sessionLookupMs', sessionDurationMs);

      // 5. Construct and freeze trusted authentication context
      const roles = userContext.platformRoles || [];
      const permissions = userContext.permissions || [];
      const isCoreAdmin = roles.includes('CORE_ADMIN');
      const isDistrictAdmin = roles.includes('DISTRICT_ADMIN');

      req.auth = Object.freeze({
        userId: userContext.user.id,
        user: userContext.user,
        roles,
        permissions,
        districtCode: userContext.districtJurisdictionCode || null,
        vendorScopes: userContext.vendorScopes || [],
        sessionId: session ? session.id : sessionIdFromTicket,
        session,
        aal: tokenPayload?.aal || aalFromTicket || 'aal1',
        isCoreAdmin,
        isDistrictAdmin,
        rawTokenPayload: tokenPayload,
      });

      // Attach req.user for Express controllers and services
      req.user = Object.freeze({
        ...userContext.user,
        roles,
        permissions,
        vendorScopes: userContext.vendorScopes || [],
        vendorId: userContext.vendorScopes?.[0]?.vendorId || null,
        isCoreAdmin,
        isDistrictAdmin,
      });

      setTimingMetric('authTotalMs', hrMsSince(authStartNs));
      return next();
    } catch (err) {
      setTimingMetric('authTotalMs', hrMsSince(authStartNs));
      if (options.optional) {
        req.auth = null;
        req.user = null;
        return next();
      }
      return next(err);
    }
  };
}

module.exports = {
  authenticate: createAuthMiddleware({ optional: false, allowSseTicket: false }),
  authenticateSse: createAuthMiddleware({ optional: false, allowSseTicket: true }),
  optionalAuth: createAuthMiddleware({ optional: true, allowSseTicket: false }),
  createAuthMiddleware,
  extractBearerToken,
};
