// =========================================================================
// WYNKIE — Core HTTP & API Client
// Handles standard envelopes, guest cart tokens, in-memory short-lived JWTs,
// single-flight refresh on 401 expiry, request cancellation, and errors.
// =========================================================================

export class ApiError extends Error {
  constructor(message, code = 'API_ERROR', statusCode = 500, details = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function isValidJwt(token) {
  if (!token || typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (trimmed === '' || trimmed === 'undefined' || trimmed === 'null' || trimmed.startsWith('demo_')) {
    return false;
  }
  const parts = trimmed.split('.');
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

// In-memory short-lived access JWT store (never persisted as custom long-lived credential)
let activeAuthToken = null;
let guestCartToken = null;
let sessionRefreshHandler = null;
let activeRefreshPromise = null;
let lastTokenUpdateAt = 0;

const GUEST_CART_STORAGE_KEY = 'wynkie_guest_cart_token';
const LEGACY_AUTH_TOKEN_STORAGE_KEY = 'wynkie_auth_token';
const AUTH_SYNC_CHANNEL_NAME = 'wynkie_auth_sync';
const AUTH_REFRESH_LOCK_NAME = 'wynkie_auth_refresh';

const authSyncListeners = new Set();
let authBroadcastChannel = null;

function scrubLegacyAuthStorage() {
  try {
    localStorage.removeItem(LEGACY_AUTH_TOKEN_STORAGE_KEY);
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key && /^sb-.*-auth-token(-user)?$/.test(key)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore storage unavailability
  }
}

function getAuthSyncChannel() {
  if (authBroadcastChannel) return authBroadcastChannel;
  if (typeof BroadcastChannel === 'function') {
    try {
      authBroadcastChannel = new BroadcastChannel(AUTH_SYNC_CHANNEL_NAME);
      authBroadcastChannel.onmessage = (event) => {
        const msg = event?.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'TOKEN_REFRESHED' && isValidJwt(msg.token)) {
          activeAuthToken = msg.token;
          lastTokenUpdateAt = Date.now();
        } else if (msg.type === 'LOGOUT') {
          activeAuthToken = null;
          lastTokenUpdateAt = Date.now();
        }
        for (const listener of authSyncListeners) {
          try {
            listener(msg);
          } catch {
            // ignore listener error
          }
        }
      };
    } catch {
      authBroadcastChannel = null;
    }
  }
  return authBroadcastChannel;
}

export function broadcastAuthSync(message) {
  const channel = getAuthSyncChannel();
  if (!channel) return;
  try {
    channel.postMessage(message);
  } catch {
    // ignore broadcast errors
  }
}

export function subscribeAuthSync(listener) {
  if (typeof listener !== 'function') return () => {};
  getAuthSyncChannel();
  authSyncListeners.add(listener);
  return () => {
    authSyncListeners.delete(listener);
  };
}

// Remove any legacy bearer token left over from earlier versions & hydrate guest token
try {
  guestCartToken = localStorage.getItem(GUEST_CART_STORAGE_KEY);
  scrubLegacyAuthStorage();
} catch {
  // ignore storage unavailability
}

export function setAuthToken(token) {
  if (isValidJwt(token)) {
    activeAuthToken = token;
    lastTokenUpdateAt = Date.now();
  } else {
    activeAuthToken = null;
    lastTokenUpdateAt = Date.now();
  }
  scrubLegacyAuthStorage();
}

export function getAuthToken() {
  return activeAuthToken;
}

/**
 * Registers the single-flight session refresh handler used when an access JWT expires.
 * Expected to return a fresh valid access JWT string or null.
 */
export function setSessionRefreshHandler(handler) {
  sessionRefreshHandler = typeof handler === 'function' ? handler : null;
}

async function runWithCrossTabRefreshLock(taskFn) {
  const locksApi = typeof navigator !== 'undefined' ? navigator?.locks : null;
  if (locksApi && typeof locksApi.request === 'function') {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 4000) : null;
    try {
      const options = controller ? { signal: controller.signal } : undefined;
      return await locksApi.request(AUTH_REFRESH_LOCK_NAME, options, () => taskFn());
    } catch (err) {
      if (err?.name === 'AbortError') {
        // Lock acquisition timed out; fall back to direct single-flight execution
        return taskFn();
      }
      throw err;
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
  return taskFn();
}

export async function runSerializedSessionRefresh(taskFn) {
  if (activeRefreshPromise) return activeRefreshPromise;

  const invokedAt = Date.now();
  const staleTokenAtStart = activeAuthToken;

  activeRefreshPromise = runWithCrossTabRefreshLock(async () => {
    // If another tab refreshed while we waited for the lock and pushed a newer token via BroadcastChannel,
    // adopt it immediately without firing a competing /auth/refresh rotation request.
    if (
      lastTokenUpdateAt > invokedAt &&
      isValidJwt(activeAuthToken) &&
      activeAuthToken !== staleTokenAtStart
    ) {
      return { token: activeAuthToken, adoptedFromPeerTab: true };
    }

    const result = await taskFn();
    return result;
  }).finally(() => {
    activeRefreshPromise = null;
  });

  return activeRefreshPromise;
}

async function attemptSingleFlightRefresh() {
  if (!sessionRefreshHandler) return null;
  try {
    const result = await sessionRefreshHandler();
    const newToken = typeof result === 'string' ? result : result?.token;
    if (isValidJwt(newToken)) {
      setAuthToken(newToken);
      return newToken;
    }
    return null;
  } catch {
    return null;
  }
}

// While a remembered session is being verified, pages are already mounted and requesting data.
// Holding those requests until the access token arrives avoids a burst of 401s and retries.
let sessionRestoreGate = null;

export function openSessionRestoreGate() {
  if (sessionRestoreGate) return;
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  sessionRestoreGate = { promise, release };
}

export function releaseSessionRestoreGate() {
  sessionRestoreGate?.release();
  sessionRestoreGate = null;
}

export function setGuestToken(token) {
  guestCartToken = token;
  if (token) {
    try {
      localStorage.setItem(GUEST_CART_STORAGE_KEY, token);
    } catch {}
  } else {
    try {
      localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    } catch {}
  }
}

export const setGuestCartToken = setGuestToken;

export function getGuestToken() {
  return guestCartToken;
}

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

export async function apiRequest(endpoint, options = {}) {
  const {
    timeoutMs = 15000,
    params,
    headers: customHeaders,
    skipAuthRefresh = false,
    _isRetry = false,
    ...fetchOptions
  } = options;

  if (sessionRestoreGate && !activeAuthToken && !String(endpoint).startsWith('/auth/')) {
    await sessionRestoreGate.promise;
  }

  let url = endpoint.startsWith('http') ? endpoint : `${API_BASE_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

  if (params) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.append(key, String(value));
      }
    }
    const queryString = searchParams.toString();
    if (queryString) {
      url += (url.includes('?') ? '&' : '?') + queryString;
    }
  }

  const headers = new Headers(customHeaders || {});
  if (!headers.has('Content-Type') && !(fetchOptions.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Attach Authorization header only if a valid short-lived JWT is in memory (never on refresh endpoint)
  if (isValidJwt(activeAuthToken) && !headers.has('Authorization') && !String(endpoint).includes('/auth/refresh')) {
    headers.set('Authorization', `Bearer ${activeAuthToken}`);
  }

  // Attach guest cart token header if available
  if (guestCartToken && !headers.has('X-Guest-Cart-Token')) {
    headers.set('X-Guest-Cart-Token', guestCartToken);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  // Link signal if already provided
  if (fetchOptions.signal) {
    if (fetchOptions.signal.aborted) {
      controller.abort();
    } else {
      fetchOptions.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
  }

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      headers,
      credentials: 'include', // Support HttpOnly rotating refresh & guest cookies
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    // Capture guest cart cookie or header returned by server
    const responseGuestToken = response.headers.get('x-guest-cart-token');
    if (responseGuestToken && responseGuestToken !== guestCartToken) {
      setGuestToken(responseGuestToken);
    }

    const contentType = response.headers.get('content-type') || '';
    let responseData = null;

    if (contentType.includes('application/json')) {
      responseData = await response.json();
    } else {
      const text = await response.text();
      responseData = { success: response.ok, data: text };
    }

    if (!response.ok) {
      // Single-flight transparent refresh on 401 when session cookie or Supabase refresh token exists
      if (
        response.status === 401 &&
        !skipAuthRefresh &&
        !_isRetry &&
        sessionRefreshHandler &&
        !String(endpoint).includes('/auth/refresh') &&
        !String(endpoint).includes('/auth/login')
      ) {
        const refreshedToken = await attemptSingleFlightRefresh();
        if (refreshedToken) {
          return apiRequest(endpoint, {
            ...options,
            headers: {
              ...(customHeaders || {}),
              Authorization: `Bearer ${refreshedToken}`,
            },
            _isRetry: true,
          });
        }
      }

      if (response.status === 401 && activeAuthToken) {
        setAuthToken(null);
      }
      const errorPayload = responseData?.error || {};
      throw new ApiError(
        errorPayload.message || response.statusText || 'Something went wrong. Please try again.',
        errorPayload.code || `HTTP_${response.status}`,
        response.status,
        errorPayload.details
      );
    }

    return responseData;
  } catch (err) {
    clearTimeout(timeoutId);

    if (err.name === 'AbortError') {
      if (fetchOptions.signal?.aborted) {
        throw err;
      }
      throw new ApiError('Request timed out or was cancelled', 'TIMEOUT', 408);
    }

    if (err instanceof ApiError) {
      throw err;
    }

    throw new ApiError(err.message || 'Network request failed', 'NETWORK_ERROR', 0);
  }
}
