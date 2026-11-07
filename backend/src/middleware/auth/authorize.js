// =========================================================================
// ONE KEEP — Authorization Middleware & Scope Verification
// Role verification, permission checks, MFA enforcement, tenant scoping, and RLS context
// =========================================================================

const AppError = require('../../shared/errors/AppError');
const { ErrorCodes } = require('../../shared/errors/constants');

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
 * 
 * @param {...string} allowedRoles
 */
function requireRole(...allowedRoles) {
  return function (req, res, next) {
    if (!req.auth || !req.auth.userId) {
      return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
    }

    const userRoles = req.auth.roles || [];
    const hasRole = allowedRoles.some(r => userRoles.includes(r));

    if (!hasRole) {
      return next(new AppError(`Access denied: required role (${allowedRoles.join(' or ')}) not present`, 403, ErrorCodes.FORBIDDEN));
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
 * Ensure the user has active membership with the targeted vendor
 * 
 * @param {string} [paramName='vendorId']
 */
function requireVendorScope(paramName = 'vendorId') {
  return function (req, res, next) {
    if (!req.auth || !req.auth.userId) {
      return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
    }

    const targetVendorId = req.params[paramName] || req.body[paramName] || req.query[paramName];
    if (!targetVendorId) {
      return next(new AppError(`Missing required vendor ID parameter: ${paramName}`, 400, ErrorCodes.BAD_REQUEST));
    }

    // Core Admin is granted global cross-vendor oversight
    if (req.auth.isCoreAdmin) {
      return next();
    }

    const vendorScope = req.auth.vendorScopes.find(vs => vs.vendorId === targetVendorId);
    if (!vendorScope) {
      return next(new AppError('Unauthorized: not a member of the requested vendor', 403, ErrorCodes.FORBIDDEN));
    }

    req.vendorScope = vendorScope;
    return next();
  };
}

/**
 * Ensure the user is authorized to manage the targeted branch
 * 
 * @param {string} [branchParam='branchId']
 * @param {string} [vendorParam='vendorId']
 */
function requireBranchScope(branchParam = 'branchId', vendorParam = 'vendorId') {
  return function (req, res, next) {
    if (!req.auth || !req.auth.userId) {
      return next(new AppError('Authentication required', 401, ErrorCodes.AUTH_REQUIRED));
    }

    const targetBranchId = req.params[branchParam] || req.body[branchParam] || req.query[branchParam];
    if (!targetBranchId) {
      return next(new AppError(`Missing required branch ID parameter: ${branchParam}`, 400, ErrorCodes.BAD_REQUEST));
    }

    // Core Admin is granted global branch access
    if (req.auth.isCoreAdmin) {
      return next();
    }

    // Find vendor scope that encompasses this branch
    const hasBranchAccess = req.auth.vendorScopes.some(vs => {
      if (vs.isAllBranches) return true;
      return vs.branchIds && vs.branchIds.includes(targetBranchId);
    });

    if (!hasBranchAccess) {
      return next(new AppError('Unauthorized: branch not within user authorized scope', 403, ErrorCodes.FORBIDDEN));
    }

    return next();
  };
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
  requireVendorScope,
  requireBranchScope,
  requireDistrictScope,
  withRlsContext,
};

