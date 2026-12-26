import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authService } from '../services/api/authService';
import {
  clearAccessToken,
  registerAuthFailureHandler,
  setVendorScopeHeaders,
} from '../services/api/apiClient';

const AuthContext = createContext(null);

// Module-level single-flight map to protect one-time SSO exchange under React StrictMode double-mounts
const ssoExchangeInFlight = new Map();

function extractSsoTokenFromHash() {
  if (typeof window === 'undefined' || !window.location?.hash) return null;
  const rawHash = window.location.hash.replace(/^#/, '');
  if (!rawHash) return null;
  const params = new URLSearchParams(rawHash);
  const token = params.get('sso_token');
  if (!token) return null;

  // Strip fragment immediately before making any network call
  params.delete('sso_token');
  const nextHash = params.toString();
  const cleanUrl = `${window.location.pathname}${window.location.search}${nextHash ? `#${nextHash}` : ''}`;
  window.history.replaceState(null, '', cleanUrl);
  return token;
}

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [ssoTargetVendorId, setSsoTargetVendorId] = useState(null);
  const extractedSsoTokenRef = useRef(null);

  const clearSessionState = useCallback(() => {
    clearAccessToken();
    setVendorScopeHeaders({ vendorId: null, branchId: null });
    setUser(null);
    setSsoTargetVendorId(null);
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    registerAuthFailureHandler(() => {
      clearSessionState();
    });
    return () => registerAuthFailureHandler(null);
  }, [clearSessionState]);

  const refreshProfile = useCallback(async () => {
    const me = await authService.getMe();
    setUser(me);
    return me;
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      setIsBootstrapping(true);
      setAuthError(null);

      try {
        const freshlyExtracted = extractSsoTokenFromHash();
        if (freshlyExtracted) {
          extractedSsoTokenRef.current = freshlyExtracted;
        }
        const ssoToken = freshlyExtracted || extractedSsoTokenRef.current;

        if (ssoToken) {
          let exchangePromise = ssoExchangeInFlight.get(ssoToken);
          if (!exchangePromise) {
            exchangePromise = authService.exchangeSsoToken(ssoToken, 'VENDOR').then(async (exchanged) => {
              const me = await authService.getMe();
              return { exchanged, me };
            });
            ssoExchangeInFlight.set(ssoToken, exchangePromise);
            setTimeout(() => ssoExchangeInFlight.delete(ssoToken), 5000);
          }

          const { exchanged, me } = await exchangePromise;
          if (!active) return;

          extractedSsoTokenRef.current = null;
          if (exchanged?.activeVendorId) {
            setSsoTargetVendorId(exchanged.activeVendorId);
          }
          setUser(me);
          return;
        }

        // Defer silent refresh when landing on OAuth/email confirmation callback with active params
        // so AuthCallbackPage owns token bootstrap cleanly without competing 401 token wipes.
        const isActiveAuthCallback =
          typeof window !== 'undefined' &&
          window.location?.pathname === '/auth/callback' &&
          Boolean(
            window.location?.search?.includes('code=') ||
              window.location?.search?.includes('token_hash=') ||
              window.location?.hash?.includes('access_token=')
          );
        if (isActiveAuthCallback) {
          return;
        }

        // Silent cookie-backed session restore
        const refreshed = await authService.refreshSession().catch(() => null);
        if (!active) return;
        if (refreshed?.token) {
          // The refresh response already carries the full profile; only ask again if it is missing
          const me = refreshed.user?.id ? refreshed.user : await authService.getMe().catch(() => null);
          if (!active) return;
          if (me) {
            setUser(me);
            return;
          }
        }
        setUser(null);
      } catch (err) {
        if (!active) return;
        extractedSsoTokenRef.current = null;
        clearAccessToken();
        setUser(null);
        setAuthError(err?.message || 'Unable to sign in with portal handoff.');
      } finally {
        if (active) {
          setIsBootstrapping(false);
        }
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const loginWithPassword = useCallback(async ({ email, password }) => {
    setAuthError(null);
    await authService.loginWithPassword({ email, password });
    const me = await authService.getMe();
    setUser(me);
    return me;
  }, []);

  const signupWithPassword = useCallback(async ({ email, password, displayName, phoneNumber }) => {
    setAuthError(null);
    const res = await authService.signupWithPassword({ email, password, displayName, phoneNumber });
    if (res?.token) {
      const me = await authService.getMe();
      setUser(me);
      return { ...res, user: me };
    }
    return res;
  }, []);

  const sendOtp = useCallback(async ({ identifier, type = 'EMAIL', purpose = 'LOGIN', existingAccountOnly = false }) => {
    setAuthError(null);
    return authService.sendOtp({ identifier, type, purpose, existingAccountOnly });
  }, []);

  const verifyOtp = useCallback(async ({ identifier, type = 'EMAIL', otp, purpose = 'LOGIN', displayName, existingAccountOnly = false }) => {
    setAuthError(null);
    const res = await authService.verifyOtp({ identifier, type, otp, purpose, displayName, existingAccountOnly });
    if (res?.token) {
      const me = await authService.getMe();
      setUser(me);
      return { ...res, user: me };
    }
    return res;
  }, []);

  const signInWithGoogle = useCallback(async (options = {}) => {
    setAuthError(null);
    return authService.signInWithGoogle(options);
  }, []);

  const handleOAuthCallback = useCallback(async (code) => {
    setAuthError(null);
    await authService.exchangeOAuthCode(code);
    const me = await authService.getMe();
    setUser(me);
    return me;
  }, []);

  const handleEmailConfirmationCallback = useCallback(async ({ tokenHash, type = 'signup', accessToken = null }) => {
    setAuthError(null);
    if (accessToken) {
      await authService.bootstrapSession(accessToken);
    } else {
      await authService.verifyEmailConfirmationToken({ tokenHash, type });
    }
    const me = await authService.getMe();
    setUser(me);
    return me;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } finally {
      clearSessionState();
    }
  }, [clearSessionState]);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user?.id),
      isBootstrapping,
      authError,
      setAuthError,
      ssoTargetVendorId,
      loginWithPassword,
      signupWithPassword,
      sendOtp,
      verifyOtp,
      signInWithGoogle,
      handleOAuthCallback,
      handleEmailConfirmationCallback,
      refreshProfile,
      logout,
    }),
    [
      user,
      isBootstrapping,
      authError,
      ssoTargetVendorId,
      loginWithPassword,
      signupWithPassword,
      sendOtp,
      verifyOtp,
      signInWithGoogle,
      handleOAuthCallback,
      handleEmailConfirmationCallback,
      refreshProfile,
      logout,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
