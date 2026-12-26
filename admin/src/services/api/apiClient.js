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
    this.isMfaRequired = code === 'MFA_REQUIRED';
  }
}

let inMemoryAccessToken = null;
let refreshInFlight = null;

export function setAccessToken(token) {
  inMemoryAccessToken = token || null;
}

export function clearAccessToken() {
  inMemoryAccessToken = null;
}

export function buildApiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${cleanPath}`;
}

export async function refreshAccessToken() {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    let response;
    try {
      response = await fetch(buildApiUrl('/auth/refresh'), {
        method: 'POST',
        // Refresh tokens are single-use: let the browser finish rotation and store the cookie even if the tab closes
        keepalive: true,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({}),
      });
    } catch {
      throw new ApiError('Unable to reach WYNKIE Admin server while refreshing session. Please retry.', {
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
      });
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const isTransient = response.status === 409 || response.status === 502 || response.status === 503 || response.status === 504;
      if (!isTransient) {
        clearAccessToken();
      }
      throw new ApiError(
        isTransient
          ? payload?.message || 'Admin backend is temporarily busy or waking up. Please retry.'
          : payload?.message || 'Admin session expired.',
        {
          status: response.status,
          code: isTransient ? 'SERVICE_UNAVAILABLE' : payload?.code || 'SESSION_EXPIRED',
        }
      );
    }
    const data = payload?.data || payload;
    if (data?.token) setAccessToken(data.token);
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
  const { method = 'GET', body, headers = {}, signal, skipAuthRefresh = false } = options;

  const requestHeaders = { Accept: 'application/json', ...headers };
  let serializedBody = body;
  if (body !== undefined && body !== null && typeof body !== 'string') {
    requestHeaders['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(body);
  }
  if (inMemoryAccessToken) {
    requestHeaders.Authorization = `Bearer ${inMemoryAccessToken}`;
  }

  const doFetch = async () => {
    try {
      return await fetch(buildApiUrl(path), {
        method,
        headers: requestHeaders,
        body: serializedBody,
        credentials: 'include',
        signal,
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw new ApiError(
        'Unable to reach WYNKIE Admin server. If an update is deploying, please wait a few seconds and click Retry.',
        { status: 503, code: 'SERVICE_UNAVAILABLE' }
      );
    }
  };

  let response;
  try {
    response = await doFetch();
  } catch (err) {
    if (String(method).toUpperCase() === 'GET' && err?.status === 503) {
      await new Promise((r) => setTimeout(r, 900));
      response = await doFetch();
    } else {
      throw err;
    }
  }

  if (String(method).toUpperCase() === 'GET' && [502, 503, 504].includes(response.status)) {
    await new Promise((r) => setTimeout(r, 900));
    response = await doFetch();
  }

  if (response.status === 401 && !skipAuthRefresh && !path.includes('/auth/refresh') && !path.includes('/auth/login')) {
    const refreshed = await refreshAccessToken();
    if (refreshed?.token) {
      requestHeaders.Authorization = `Bearer ${refreshed.token}`;
      response = await doFetch();
    }
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(payload?.message || payload?.error?.message || `Request failed (${response.status})`, {
      status: response.status,
      code: payload?.code || payload?.error?.code || 'API_ERROR',
      details: payload?.details || null,
    });
  }

  return 'data' in payload ? payload : { status: 'success', data: payload };
}
