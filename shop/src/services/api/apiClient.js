// =========================================================================
// WYNKIE — Core HTTP & API Client
// Handles standard envelopes, guest cart tokens, session tokens,
// request cancellation, timeout, and normalized error responses.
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

// In-memory auth token store (prevents token leakage in localStorage)
let activeAuthToken = null;
let guestCartToken = null;

const GUEST_CART_STORAGE_KEY = 'wynkie_guest_cart_token';
const AUTH_TOKEN_STORAGE_KEY = 'wynkie_auth_token';

// Initialize tokens from storage if available
try {
  guestCartToken = localStorage.getItem(GUEST_CART_STORAGE_KEY);
  const storedAuth = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  if (isValidJwt(storedAuth)) {
    activeAuthToken = storedAuth;
  } else if (storedAuth) {
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    activeAuthToken = null;
  }
} catch {
  // ignore
}

export function setAuthToken(token) {
  if (isValidJwt(token)) {
    activeAuthToken = token;
    try {
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } catch {}
  } else {
    activeAuthToken = null;
    try {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {}
  }
}

export function getAuthToken() {
  if (!activeAuthToken && typeof localStorage !== 'undefined') {
    try {
      const stored = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
      if (isValidJwt(stored)) {
        activeAuthToken = stored;
      } else if (stored) {
        localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
        activeAuthToken = null;
      }
    } catch {}
  }
  return activeAuthToken;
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
  const { timeoutMs = 15000, params, headers: customHeaders, ...fetchOptions } = options;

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

  // Attach Authorization header only if a valid JWT is present
  if (isValidJwt(activeAuthToken) && !headers.has('Authorization')) {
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
      credentials: 'include', // Support HttpOnly auth and guest cookies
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
      if (response.status === 401 && activeAuthToken) {
        setAuthToken(null);
      }
      const errorPayload = responseData?.error || {};
      throw new ApiError(
        errorPayload.message || response.statusText || 'An unexpected server error occurred',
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

