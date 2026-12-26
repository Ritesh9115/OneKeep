const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, { status = 500, code = 'UNKNOWN_ERROR', details = null } = {}) {
    super(message || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.isAuthError = status === 401;
    this.isForbidden = status === 403;
    this.isValidationError = status === 400 || status === 422;
    this.isTransient = status === 502 || status === 503 || status === 504 || code === 'SERVICE_UNAVAILABLE';
    this.isMfaRequired = code === 'MFA_REQUIRED';
  }
}

let inMemoryAccessToken = null;
let inMemoryVendorId = null;
let inMemoryBranchId = null;
let refreshInFlight = null;
let authFailureHandler = null;

export function setAccessToken(token) {
  inMemoryAccessToken = token || null;
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function clearAccessToken() {
  inMemoryAccessToken = null;
}

export function setVendorScopeHeaders({ vendorId = null, branchId = null } = {}) {
  inMemoryVendorId = vendorId || null;
  inMemoryBranchId = branchId || null;
}

export function getVendorScopeHeaders() {
  return {
    vendorId: inMemoryVendorId,
    branchId: inMemoryBranchId,
  };
}

export function registerAuthFailureHandler(handler) {
  authFailureHandler = typeof handler === 'function' ? handler : null;
}

export function buildApiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${cleanPath}`;
}

export async function refreshAccessToken() {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    const response = await fetch(buildApiUrl('/auth/refresh'), {
      method: 'POST',
      // Refresh tokens are single-use: let the browser finish rotation and store the cookie even if the tab closes
      keepalive: true,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({}),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const isTransientStatus =
        response.status === 409 || response.status === 502 || response.status === 503 || response.status === 504;
      if (!isTransientStatus) {
        clearAccessToken();
      }
      throw new ApiError(
        isTransientStatus
          ? payload?.message || payload?.error?.message || 'Service is waking up or temporarily unavailable. Please retry in a few seconds.'
          : payload?.message || payload?.error?.message || 'Session expired. Please sign in again.',
        {
          status: response.status,
          code: isTransientStatus
            ? 'SERVICE_UNAVAILABLE'
            : payload?.code || payload?.error?.code || 'SESSION_EXPIRED',
          details: payload?.details || null,
        }
      );
    }

    const data = payload?.data || payload;
    if (data?.token) {
      setAccessToken(data.token);
    }
    return data;
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

// Retry schedule for restoring a session while the backend is waking up or briefly unreachable
const RESTORE_RETRY_DELAYS_MS = [1200, 3000, 6000];

/**
 * Startup session restore. Only a definitive rejection should send the user to the login page, so
 * transient failures (network drop, 409 rotation race, 5xx during a cold start) are retried first.
 */
export async function restoreAccessToken() {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await refreshAccessToken();
    } catch (err) {
      const isTransient = !err?.status || err.status === 409 || err.status >= 502;
      if (!isTransient || attempt >= RESTORE_RETRY_DELAYS_MS.length) throw err;
      await new Promise((resolve) => setTimeout(resolve, RESTORE_RETRY_DELAYS_MS[attempt]));
    }
  }
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body = undefined,
    headers = {},
    signal = undefined,
    skipAuthRefresh = false,
    omitVendorScope = false,
    tokenOverride = null,
    idempotencyKey = null,
  } = options;

  const requestHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  let serializedBody = body;
  if (body !== undefined && body !== null && !(body instanceof FormData) && typeof body !== 'string') {
    requestHeaders['Content-Type'] = requestHeaders['Content-Type'] || 'application/json';
    serializedBody = JSON.stringify(body);
  }

  const tokenToUse = tokenOverride || inMemoryAccessToken;
  if (tokenToUse) {
    requestHeaders.Authorization = `Bearer ${tokenToUse}`;
  }

  if (!omitVendorScope) {
    if (inMemoryVendorId && !requestHeaders['x-vendor-id']) {
      requestHeaders['x-vendor-id'] = inMemoryVendorId;
    }
    if (inMemoryBranchId && !requestHeaders['x-branch-id']) {
      requestHeaders['x-branch-id'] = inMemoryBranchId;
    }
  }

  if (idempotencyKey) {
    requestHeaders['x-idempotency-key'] = idempotencyKey;
  }

  const doFetch = () =>
    fetch(buildApiUrl(path), {
      method,
      headers: requestHeaders,
      body: serializedBody,
      credentials: 'include',
      signal,
    });

  let response = await doFetch();

  if (
    response.status === 401 &&
    !skipAuthRefresh &&
    !tokenOverride &&
    !path.includes('/auth/refresh') &&
    !path.includes('/auth/login') &&
    !path.includes('/auth/sso-exchange')
  ) {
    try {
      const refreshed = await refreshAccessToken();
      if (refreshed?.token) {
        requestHeaders.Authorization = `Bearer ${refreshed.token}`;
        response = await doFetch();
      }
    } catch (refreshErr) {
      const isDefinitiveAuthError =
        refreshErr?.status === 401 ||
        refreshErr?.status === 403 ||
        refreshErr?.code === 'SESSION_EXPIRED' ||
        refreshErr?.code === 'SESSION_REVOKED';
      if (isDefinitiveAuthError && authFailureHandler) {
        authFailureHandler(refreshErr);
      }
      throw refreshErr;
    }
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => ({}))
    : await response.text().catch(() => '');

  if (!response.ok) {
    const isTransientStatus = response.status === 502 || response.status === 503 || response.status === 504;
    const errMessage =
      (typeof payload === 'object' && (payload?.message || payload?.error?.message)) ||
      (isTransientStatus
        ? `WYNKIE backend is waking up or temporarily unavailable (HTTP ${response.status}). Please retry in a few seconds.`
        : `Request failed with status ${response.status}`);
    const errCode =
      (typeof payload === 'object' && (payload?.code || payload?.error?.code)) ||
      (isTransientStatus
        ? 'SERVICE_UNAVAILABLE'
        : response.status === 401
          ? 'AUTH_REQUIRED'
          : response.status === 403
            ? 'FORBIDDEN'
            : 'API_ERROR');
    const errDetails = typeof payload === 'object' ? payload?.details || payload?.error?.details || null : null;

    throw new ApiError(errMessage, {
      status: response.status,
      code: errCode,
      details: errDetails,
    });
  }

  if (typeof payload === 'object' && payload !== null && 'data' in payload) {
    return payload;
  }
  return { status: 'success', data: payload };
}
