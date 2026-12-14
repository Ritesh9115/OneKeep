// =========================================================================
// ONE KEEP — Authorization Middleware & Scope Verification
// Role verification, permission checks, MFA enforcement, tenant scoping, and RLS context
// =========================================================================

const crypto = require('crypto');
const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');
const { getPrismaClient } = require('../../infrastructure/prisma/client');

// Canonical vendor role alias groups (strictly scoped to vendor memberships, never platform roles)
const VENDOR_ROLE_ALIASES = {
  VENDOR_OWNER: new Set(['VENDOR_OWNER', 'OWNER']),
  OWNER: new Set(['VENDOR_OWNER', 'OWNER']),
  VENDOR_MANAGER: new Set(['VENDOR_MANAGER', 'STORE_MANAGER', 'VENDOR_ADMIN']),
  STORE_MANAGER: new Set(['VENDOR_MANAGER', 'STORE_MANAGER', 'VENDOR_ADMIN']),
  VENDOR_ADMIN: new Set(['VENDOR_MANAGER', 'STORE_MANAGER', 'VENDOR_ADMIN']),
  VENDOR_STAFF: new Set(['VENDOR_STAFF', 'BRANCH_STAFF', 'INVENTORY_STAFF', 'CASHIER_POS', 'KITCHEN_STAFF']),
  BRANCH_STAFF: new Set(['VENDOR_STAFF', 'BRANCH_STAFF', 'INVENTORY_STAFF', 'CASHIER_POS', 'KITCHEN_STAFF']),
  INVENTORY_STAFF: new Set(['INVENTORY_STAFF', 'VENDOR_STAFF', 'BRANCH_STAFF']),
  CASHIER_POS: new Set(['CASHIER_POS', 'VENDOR_STAFF', 'BRANCH_STAFF']),
  KITCHEN_STAFF: new Set(['KITCHEN_STAFF', 'VENDOR_STAFF', 'BRANCH_STAFF']),
};

function matchesVendorRole(actualRole, allowedRoles) {
  if (!actualRole) return false;
  const upperActual = String(actualRole).trim().toUpperCase();
  return allowedRoles.some((allowed) => {
    const upperAllowed = String(allowed).trim().toUpperCase();
    if (upperActual === upperAllowed) return true;
    const aliasGroup = VENDOR_ROLE_ALIASES[upperAllowed];
    return aliasGroup ? aliasGroup.has(upperActual) : false;
  });
}

function constantTimeEquals(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Resolve and validate the target vendor scope from authenticated context.
 * Rejects client-supplied vendor IDs that are not present in req.auth.vendorScopes
 * unless the caller is CORE_ADMIN.
 */
function resolveVendorContext(
  req,
  {
    paramName = 'vendorId',
    allowImplicitSingleVendor = false,
    requireExplicitParam = false,
  } = {}
) {
  if (!req.auth || !req.auth.userId) {
    throw new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED);
  }

  const paramVal = paramName && req.params ? req.params[paramName] : undefined;
  const headerVal = req.headers?.['x-vendor-id'];
  const bodyVal = (paramName && req.body?.[paramName]) || req.body?.vendorId;
  const queryVal = (paramName && req.query?.[paramName]) || req.query?.vendorId;

  // Reject conflicting vendor selectors across path/header/body/query
  const explicitCandidates = [paramVal, headerVal, bodyVal, queryVal]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).trim());
  const uniqueExplicit = Array.from(new Set(explicitCandidates));
  if (uniqueExplicit.length > 1) {
    throw new AppError('Conflicting vendorId selectors in request', 403, ErrorCodes.FORBIDDEN);
  }

  const targetVendorId = uniqueExplicit[0] || null;
  const scopes = Array.isArray(req.auth.vendorScopes) ? req.auth.vendorScopes : [];

  if (req.auth.isCoreAdmin) {
    if (!targetVendorId && requireExplicitParam) {
      throw new AppError(`Missing required vendor ID parameter: ${paramName}`, 400, ErrorCodes.BAD_REQUEST);
    }
    return {
      vendorId: targetVendorId,
      vendorRole: 'CORE_ADMIN',
      isOwnerRole: false,
      isAllBranches: true,
      branchIds: [],
      permissions: Array.isArray(req.auth.permissions) ? req.auth.permissions : [],
      isCoreAdminOverride: true,
    };
  }

  if (targetVendorId) {
    const matchedScope = scopes.find((vs) => vs.vendorId === targetVendorId);
    if (!matchedScope) {
      throw new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN);
    }
    return matchedScope;
  }

  if (requireExplicitParam && !allowImplicitSingleVendor) {
    throw new AppError(`Missing required vendor ID parameter: ${paramName}`, 400, ErrorCodes.BAD_REQUEST);
  }

  if (scopes.length === 0) {
    throw new AppError('Unauthorized: active vendor membership required', 403, ErrorCodes.FORBIDDEN);
  }

  if (allowImplicitSingleVendor) {
    if (scopes.length === 1) {
      return scopes[0];
    }
    throw new AppError(
      'Multiple vendor memberships found: explicitly specify vendorId or x-vendor-id header',
      400,
      ErrorCodes.BAD_REQUEST
    );
  }

  throw new AppError(`Missing required vendor ID parameter: ${paramName}`, 400, ErrorCodes.BAD_REQUEST);
}

/**
 * Look up branch vendor ownership using the active Prisma client if available.
 */
async function lookupBranchOwnership(branchId) {
  try {
    const prisma = getPrismaClient();
    if (!prisma || !prisma.vendorBranch) return null;
    if (typeof prisma.vendorBranch.findUnique === 'function') {
      return await prisma.vendorBranch.findUnique({
        where: { id: branchId },
        select: { id: true, vendorId: true, isActive: true },
      });
    }
    if (typeof prisma.vendorBranch.findFirst === 'function') {
      return await prisma.vendorBranch.findFirst({
        where: { id: branchId },
        select: { id: true, vendorId: true, isActive: true },
      });
    }
    return null;
  } catch (err) {
    return { lookupError: true, errorMessage: err?.message || 'Database branch lookup failed' };
  }
}

/**
 * Ensure the request has a valid authenticated context
 */
function requireAuth(req, res, next) {
  if (!req.auth || !req.auth.userId) {
    return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
  }
  return next();
}

/**
 * Ensure the authenticated user is active and not suspended
 */
function requireActiveUser(req, res, next) {
  if (!req.auth || !req.auth.user) {
    return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
  }
  if (req.auth.user.isActive === false) {
    return next(new AppError('User account is inactive', 403, ErrorCodes.FORBIDDEN));
  }
  if (req.auth.user.isSuspended === true) {
    return next(new AppError('User account is suspended', 403, ErrorCodes.FORBIDDEN));
  }
  return next();
}

/**
 * Ensure the user possesses at least one of the required platform roles
 * (Strictly checks platformRoles on req.auth.roles; never treats vendor memberships as platform roles)
 * 
 * @param {...string} allowedRoles
 */
function requireRole(...allowedRoles) {
  const flatRoles = allowedRoles.flat().filter(Boolean);
  return function (req, res, next) {
    if (!req.auth || !req.auth.userId) {
      return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
    }

    const userRoles = Array.isArray(req.auth.roles) ? req.auth.roles : [];
    const hasRole = flatRoles.some(r => userRoles.includes(r));

    if (!hasRole) {
      return next(new AppError(`Access denied: required role (${flatRoles.join(' or ')}) not present`, 403, ErrorCodes.FORBIDDEN));
    }

    return next();
  };
}

/**
 * Ensure the user possesses all specified permissions
 * 
 * @param {...string} requiredPermissions
 */
function requirePermission(...requiredPermissions) {
  return function (req, res, next) {
    if (!req.auth || !req.auth.userId) {
      return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
    }

    // Core Admin bypasses explicit fine-grained permission checks
    if (req.auth.isCoreAdmin) {
      return next();
    }

    const userPermissions = req.auth.permissions || [];
    const missing = requiredPermissions.filter(p => !userPermissions.includes(p));

    if (missing.length > 0) {
      return next(new AppError(`Missing required permission(s): ${missing.join(', ')}`, 403, ErrorCodes.FORBIDDEN));
    }

    return next();
  };
}

/**
 * Enforce TOTP MFA assurance level (AAL2) for privileged operations
 */
function requireMfa(req, res, next) {
  if (!req.auth || !req.auth.userId) {
    return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
  }

  if (req.auth.aal !== 'aal2') {
    return next(new AppError('Privileged operation requires multi-factor authentication (AAL2 assurance)', 403, ErrorCodes.MFA_REQUIRED));
  }

  return next();
}

/**
 * Enforce single-use, action-bound, user-bound Phase 6B step-up verification proof
 * supplied via `x-step-up-proof` header or `req.body.stepUpProof`.
 *
 * @param {string} action
 * @param {string|null} [targetParam]
 */
function requireStepUp(action, targetParamOrOptions = null) {
  const opts = typeof targetParamOrOptions === 'string'
    ? { targetParam: targetParamOrOptions }
    : (targetParamOrOptions || {});
  const targetParam = opts.targetParam || null;
  const allowRecentAuthWhenLowRisk = Boolean(opts.allowRecentAuthWhenLowRisk);
  const allowAal2 = Boolean(opts.allowAal2);

  return async function (req, res, next) {
    try {
      if (!req.auth || !req.auth.userId) {
        return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
      }

      if (allowAal2 && req.auth.aal === 'aal2') {
        return next();
      }

      const proofToken = req.headers['x-step-up-proof'] || req.body?.stepUpProof || null;
      const targetId = targetParam ? (req.params?.[targetParam] || req.body?.[targetParam] || null) : null;
      const { getPrismaClient } = require('../../infrastructure/prisma/client');
      const { RiskStepUpService } = require('../../modules/auth/riskStepUp.service');
      const stepUpService = new RiskStepUpService({ prisma: getPrismaClient() });

      if (allowRecentAuthWhenLowRisk && !proofToken) {
        const evaluation = await stepUpService.evaluateRiskSignals({
          userId: req.auth.userId,
          session: req.auth.session || null,
          aal: req.auth.aal || 'aal1',
          roles: req.auth.roles || [],
          action,
        });
        if (evaluation.requiredLevel === 'RECENT_AUTH' && !evaluation.elevated) {
          return next();
        }
      }

      await stepUpService.consumeProof({
        userId: req.auth.userId,
        sessionId: req.auth.sessionId || null,
        action,
        targetId,
        proofToken,
      });

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Ensure the user has active membership with the targeted vendor
 * 
 * @param {string} [paramName='vendorId']
 * @param {Object} [options]
 * @param {boolean} [options.allowImplicitSingleVendor=false]
 */
function requireVendorScope(paramName = 'vendorId', options = {}) {
  const allowImplicitSingleVendor = Boolean(options.allowImplicitSingleVendor);
  return function (req, res, next) {
    try {
      const vendorScope = resolveVendorContext(req, {
        paramName,
        allowImplicitSingleVendor,
        requireExplicitParam: !allowImplicitSingleVendor,
      });

      req.vendorScope = vendorScope;
      req.vendorScopeId = vendorScope.vendorId;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Ensure the user holds at least one of the allowed vendor membership roles
 * for the selected vendor (or is CORE_ADMIN).
 *
 * @param {...string} allowedRoles
 */
function requireVendorRole(...allowedRoles) {
  const flatRoles = allowedRoles.flat().filter(Boolean);
  return function (req, res, next) {
    try {
      if (!req.auth || !req.auth.userId) {
        return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
      }

      if (req.auth.isCoreAdmin) {
        if (!req.vendorScope) {
          req.vendorScope = resolveVendorContext(req, { allowImplicitSingleVendor: true });
          req.vendorScopeId = req.vendorScope.vendorId;
        }
        return next();
      }

      const vendorScope = req.vendorScope && !req.vendorScope.isCoreAdminOverride
        ? req.vendorScope
        : resolveVendorContext(req, { allowImplicitSingleVendor: true });

      if (!matchesVendorRole(vendorScope.vendorRole, flatRoles)) {
        return next(
          new AppError(
            `Access denied: required vendor role (${flatRoles.join(' or ')}) not present`,
            403,
            ErrorCodes.FORBIDDEN
          )
        );
      }

      req.vendorScope = vendorScope;
      req.vendorScopeId = vendorScope.vendorId;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Ensure the user possesses all specified permissions within the selected vendor scope.
 * VENDOR_OWNER / OWNER memberships implicitly hold full vendor tenant permissions.
 *
 * @param {...string} requiredPermissions
 */
function requireVendorPermission(...requiredPermissions) {
  const flatPermissions = requiredPermissions.flat().filter(Boolean);
  return function (req, res, next) {
    try {
      if (!req.auth || !req.auth.userId) {
        return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
      }

      if (req.auth.isCoreAdmin) {
        return next();
      }

      const vendorScope = req.vendorScope && !req.vendorScope.isCoreAdminOverride
        ? req.vendorScope
        : resolveVendorContext(req, { allowImplicitSingleVendor: true });

      const isOwner = matchesVendorRole(vendorScope.vendorRole, ['VENDOR_OWNER']);
      if (!isOwner && !vendorScope.isOwnerRole) {
        const scopedPermissions = Array.isArray(vendorScope.permissions) ? vendorScope.permissions : [];
        const missing = flatPermissions.filter((p) => !scopedPermissions.includes(p));
        if (missing.length > 0) {
          return next(
            new AppError(
              `Missing required vendor permission(s): ${missing.join(', ')}`,
              403,
              ErrorCodes.FORBIDDEN
            )
          );
        }
      }

      req.vendorScope = vendorScope;
      req.vendorScopeId = vendorScope.vendorId;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Ensure the user is authorized to manage the targeted branch.
 * Verifies branch -> vendor ownership when database access is active so an
 * isAllBranches scope for Vendor A never grants access to a branch of Vendor B.
 * 
 * @param {string} [branchParam='branchId']
 * @param {string} [vendorParam='vendorId']
 */
function requireBranchScope(branchParam = 'branchId', vendorParam = 'vendorId') {
  return function (req, res, next) {
    try {
      if (!req.auth || !req.auth.userId) {
        return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
      }

      const targetBranchId =
        req.params?.[branchParam] ||
        req.headers?.['x-branch-id'] ||
        req.body?.[branchParam] ||
        req.query?.[branchParam];
      if (!targetBranchId) {
        return next(new AppError(`Missing required branch ID parameter: ${branchParam}`, 400, ErrorCodes.BAD_REQUEST));
      }

      // Core Admin is granted global branch access
      if (req.auth.isCoreAdmin) {
        req.branchScopeId = targetBranchId;
        return next();
      }

      const explicitVendorId =
        req.params?.[vendorParam] ||
        req.headers?.['x-vendor-id'] ||
        req.body?.[vendorParam] ||
        req.query?.[vendorParam] ||
        null;

      const scopes = Array.isArray(req.auth.vendorScopes) ? req.auth.vendorScopes : [];
      if (scopes.length === 0) {
        return next(new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN));
      }

      const requiresOwnershipLookup =
        Boolean(explicitVendorId) || scopes.some((vs) => Boolean(vs.isAllBranches));

      // Fast synchronous path when no explicit vendor selector or ALL_BRANCHES wildcard is involved
      if (!requiresOwnershipLookup) {
        const directMatch = scopes.find(
          (vs) => Array.isArray(vs.branchIds) && vs.branchIds.includes(targetBranchId)
        );
        if (!directMatch) {
          return next(new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN));
        }
        req.vendorScope = directMatch;
        req.vendorScopeId = directMatch.vendorId;
        req.branchScopeId = targetBranchId;
        return next();
      }

      lookupBranchOwnership(targetBranchId)
        .then((branchRecord) => {
          if (branchRecord?.lookupError) {
            return next(new AppError('Branch authorization verification unavailable', 503, ErrorCodes.SERVICE_UNAVAILABLE));
          }

          if (branchRecord && branchRecord.vendorId) {
            if (explicitVendorId && branchRecord.vendorId !== explicitVendorId) {
              return next(new AppError('Unauthorized: branch does not belong to selected vendor', 403, ErrorCodes.FORBIDDEN));
            }

            const matchedScope = scopes.find(
              (vs) =>
                vs.vendorId === branchRecord.vendorId &&
                (vs.isAllBranches || (vs.branchIds && vs.branchIds.includes(targetBranchId)))
            );

            if (!matchedScope) {
              return next(new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN));
            }

            req.vendorScope = matchedScope;
            req.vendorScopeId = matchedScope.vendorId;
            req.branchScopeId = targetBranchId;
            return next();
          }

          // In production/staging, missing branch record MUST fail closed — never fall back to isAllBranches
          if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging') {
            return next(new AppError('Unauthorized: branch not found or not within user authorized scope', 403, ErrorCodes.FORBIDDEN));
          }

          // Fallback strictly for unit tests without database branch records:
          const candidateScopes = explicitVendorId
            ? scopes.filter((vs) => vs.vendorId === explicitVendorId)
            : scopes;

          const matchedScope = candidateScopes.find((vs) => {
            if (vs.branchIds && vs.branchIds.includes(targetBranchId)) return true;
            return Boolean(vs.isAllBranches && candidateScopes.length === 1);
          });

          if (!matchedScope) {
            return next(new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN));
          }

          req.vendorScope = matchedScope;
          req.vendorScopeId = matchedScope.vendorId;
          req.branchScopeId = targetBranchId;
          return next();
        })
        .catch(next);
    } catch (err) {
      return next(err);
    }
  };
}

/**
 * Restrict internal/system maintenance endpoints to verified internal worker
 * credentials (X-Internal-System-Key / X-Monitoring-Secret) or CORE_ADMIN / SYSTEM roles.
 */
function requireInternalOrAdmin(req, res, next) {
  const internalSecret = process.env.INTERNAL_SYSTEM_KEY || process.env.INTERNAL_MONITORING_SECRET;
  const incoming = req.headers?.['x-internal-system-key'] || req.headers?.['x-monitoring-secret'];

  if (internalSecret && typeof incoming === 'string' && constantTimeEquals(incoming.trim(), internalSecret.trim())) {
    req.auth = req.auth || { userId: 'system-worker', roles: ['SYSTEM'], isCoreAdmin: false };
    return next();
  }

  if (!req.auth || !req.auth.userId) {
    return next(
      new AppError(
        'Authentication required: internal system token or admin credentials',
        401,
        ErrorCodes.AUTH_REQUIRED
      )
    );
  }

  const userRoles = Array.isArray(req.auth.roles) ? req.auth.roles : [];
  if (req.auth.isCoreAdmin || userRoles.includes('CORE_ADMIN') || userRoles.includes('SYSTEM')) {
    return next();
  }

  return next(
    new AppError(
      'Access denied: restricted to authorized internal/system or CORE_ADMIN execution',
      403,
      ErrorCodes.FORBIDDEN
    )
  );
}

/**
 * Ensure District Admin is restricted strictly to assigned jurisdiction
 * 
 * @param {string} [paramName='districtCode']
 */
function requireDistrictScope(paramName = 'districtCode') {
  return function (req, res, next) {
    if (!req.auth || !req.auth.userId) {
      return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
    }

    const targetDistrictCode = req.params[paramName] || req.body[paramName] || req.query[paramName];
    if (!targetDistrictCode) {
      return next(new AppError(`Missing required district code parameter: ${paramName}`, 400, ErrorCodes.BAD_REQUEST));
    }

    // Core Admin has nationwide jurisdiction
    if (req.auth.isCoreAdmin) {
      return next();
    }

    // District Admin must exactly match assigned district
    if (!req.auth.isDistrictAdmin || req.auth.districtCode !== targetDistrictCode) {
      return next(new AppError('Unauthorized: district not within administrator jurisdiction', 403, ErrorCodes.FORBIDDEN));
    }

    return next();
  };
}

/**
 * Execute database queries inside a transaction-local RLS security context
 * Parameterized with is_local = true to prevent connection pool leakage
 * 
 * @param {import('pg').PoolClient} client
 * @param {Object} context
 * @param {string} [context.userId]
 * @param {string} [context.vendorId]
 * @param {string} [context.branchId]
 * @param {string} [context.userRole]
 * @param {string} [context.districtCode]
 * @param {string} [context.addressAccessPurpose]
 * @param {string} [context.addressTargetUserId]
 * @param {Function} callback
 * @returns {Promise<any>}
 */
/**
 * Middleware factory enforcing an approved/active vertical capability for a vendor.
 * Allows CORE_ADMIN bypass. Checks VendorVerticalCapability + legacy Vendor.businessType.
 */
function requireVerticalCapability(vertical, capabilityService = null) {
  return async (req, res, next) => {
    try {
      if (req.auth?.isCoreAdmin) return next();

      const vendorId =
        req.vendorScopeId ||
        req.params?.vendorId ||
        req.body?.vendorId ||
        req.query?.vendorId ||
        req.headers?.['x-vendor-id'] ||
        null;

      if (!vendorId) {
        return next(new AppError('Vendor context is required for vertical capability verification', 403, ErrorCodes.FORBIDDEN));
      }

      const branchId = req.params?.branchId || req.body?.branchId || req.query?.branchId || null;
      const VendorCapabilityService = require('../../services/VendorCapabilityService');
      const service = capabilityService || new VendorCapabilityService();
      req.verticalCapability = await service.assertVendorHasVerticalCapability(vendorId, vertical, branchId);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

async function withRlsContext(client, context, callback) {
  try {
    await client.query('BEGIN');

    // Apply transaction-local parameters (is_local = true)
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [context.userId || '']);
    await client.query("SELECT set_config('app.current_vendor_id', $1, true)", [context.vendorId || '']);
    await client.query("SELECT set_config('app.current_branch_id', $1, true)", [context.branchId || '']);
    await client.query("SELECT set_config('app.current_user_role', $1, true)", [context.userRole || '']);
    await client.query("SELECT set_config('app.current_district_code', $1, true)", [context.districtCode || '']);
    await client.query("SELECT set_config('app.address_access_purpose', $1, true)", [context.addressAccessPurpose || '']);
    await client.query("SELECT set_config('app.address_target_user_id', $1, true)", [context.addressTargetUserId || '']);
    await client.query("SELECT set_config('app.is_core_admin', $1, true)", [context.isCoreAdmin ? 'true' : (context.userRole === 'CORE_ADMIN' ? 'true' : '')]);

    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

module.exports = {
  requireAuth,
  requireActiveUser,
  requireRole,
  requirePermission,
  requireMfa,
  requireStepUp,
  requireVendorScope,
  requireVendorRole,
  requireVendorPermission,
  requireBranchScope,
  requireDistrictScope,
  requireInternalOrAdmin,
  requireVerticalCapability,
  withRlsContext,
  resolveVendorContext,
  matchesVendorRole,
};

