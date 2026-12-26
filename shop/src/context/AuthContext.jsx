import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/api/authService';
import {
  setAuthToken,
  getAuthToken,
  setSessionRefreshHandler,
  subscribeAuthSync,
  openSessionRestoreGate,
  releaseSessionRestoreGate,
} from '../services/api/apiClient';
import { clearViewerQueryCache } from '../lib/queryClient';
import { readSessionHint, saveSessionHint, clearSessionHint } from '../lib/sessionHint';

// Retry schedule while a remembered session cannot be verified because the server is unreachable
const RESTORE_RETRY_DELAYS_MS = [1500, 4000, 8000];

export const AuthContext = createContext(undefined);

export function AuthProvider({ children }) {
  // Start from the remembered user so returning customers see the app instead of a "verifying" screen.
  // OAuth callbacks establish a new session, so they never start from the previous one.
  const [initialHint] = useState(() => {
    if (window.location?.pathname?.startsWith('/auth/callback')) return null;
    const hint = readSessionHint();
    if (hint && !getAuthToken()) openSessionRestoreGate();
    return hint;
  });
  const [user, setUser] = useState(initialHint);
  const [isLoading, setIsLoading] = useState(!initialHint);
  const [isVerified, setIsVerified] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  const refreshSessionToken = useCallback(async () => {
    const refreshed = await authService.refreshSession();
    if (refreshed?.user) {
      setUser(refreshed.user);
    }
    return refreshed?.token || null;
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const profile = await authService.getMe(); // null only when the session was rejected
      setUser(profile);
      return profile;
    } catch {
      // Network or server hiccup: keep the signed-in user rather than bouncing them to login
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setSessionRefreshHandler(refreshSessionToken);
    return () => setSessionRefreshHandler(null);
  }, [refreshSessionToken]);

  useEffect(() => {
    let isMounted = true;

    const isExplicitAuthRejection = (err) => {
      const status = err?.statusCode ?? err?.status;
      return status === 401 || status === 403;
    };

    const runRestoreTask = async () => {
      let profile = null;
      let authRejected = false;
      let transientFailure = false;

      // 1. Check /auth/me when an in-memory access JWT is already active
      if (getAuthToken()) {
        try {
          const me = await authService.getMe();
          if (me) {
            profile = me;
          }
        } catch (err) {
          if (!isExplicitAuthRejection(err)) {
            transientFailure = true;
          }
        }
      }

      // 2. Restore via authoritative rotating backend HttpOnly cookie (`wynkie_rt`)
      let shouldRunLegacyMockFallback = false;
      if (!profile && !transientFailure) {
        if (typeof authService.refreshSession !== 'function') {
          shouldRunLegacyMockFallback = true;
        } else {
          try {
            const refreshed = await authService.refreshSession();
            if (refreshed?.user) {
              profile = refreshed.user;
            } else {
              authRejected = true;
            }
          } catch (err) {
            if (isExplicitAuthRejection(err)) {
              authRejected = true;
              setAuthToken(null);
            } else {
              // Transient network error (TypeError) or 5xx: never fall back to unauthenticated getMe()
              // and never discard an existing authenticated user state.
              transientFailure = true;
            }
          }
        }
      }

      // 3. Test harness compatibility: only when authService.refreshSession is absent in legacy mocks
      if (!profile && shouldRunLegacyMockFallback) {
        try {
          profile = await authService.getMe(undefined, { skipAuthRefresh: true });
          if (!profile) {
            authRejected = true;
          }
        } catch (err) {
          if (isExplicitAuthRejection(err)) {
            authRejected = true;
          } else {
            transientFailure = true;
          }
        }
      }

      return { profile, authRejected, transientFailure };
    };

    const restoreSession = async () => {
      try {
        for (let attempt = 0; ; attempt += 1) {
          if (!AuthContext._activeRestorePromise) {
            AuthContext._activeRestorePromise = runRestoreTask().finally(() => {
              AuthContext._activeRestorePromise = null;
            });
          }

          const { profile, authRejected, transientFailure } = await AuthContext._activeRestorePromise;
          if (!isMounted) return;

          if (transientFailure && initialHint && attempt < RESTORE_RETRY_DELAYS_MS.length) {
            await new Promise((resolve) => setTimeout(resolve, RESTORE_RETRY_DELAYS_MS[attempt]));
            if (!isMounted) return;
            continue;
          }

          if (profile) {
            if (initialHint && initialHint.id !== profile.id) clearViewerQueryCache();
            setUser(profile);
          } else if (authRejected || (!transientFailure && !getAuthToken())) {
            if (initialHint) clearViewerQueryCache();
            setUser(null);
          }
          setIsVerified(!transientFailure);
          break;
        }
      } catch {
        // Unexpected failure: fall through and stop blocking the UI
      } finally {
        if (isMounted) {
          setIsLoading(false);
          releaseSessionRestoreGate();
        }
      }
    };

    restoreSession();

    // Synchronize auth state cleanly across open tabs without persisting tokens in localStorage
    const unsubscribeSync = subscribeAuthSync((msg) => {
      if (!isMounted || !msg) return;
      if (msg.type === 'LOGOUT') {
        setAuthToken(null);
        clearViewerQueryCache();
        setUser(null);
        setIsLoading(false);
      } else if (msg.type === 'TOKEN_REFRESHED' && msg.user) {
        setUser(msg.user);
        setIsLoading(false);
      }
    });

    return () => {
      isMounted = false;
      unsubscribeSync();
    };
  }, [initialHint]);

  // Remember only users confirmed by the server, and forget them as soon as they sign out
  useEffect(() => {
    if (user) {
      if (isVerified) saveSessionHint(user);
    } else if (!isLoading) {
      clearSessionHint();
    }
  }, [user, isVerified, isLoading]);

  // Keep global auth context avatar/name/privacy synchronized when profile mutates
  useEffect(() => {
    const handleProfileUpdated = () => {
      refreshUser().catch(() => {});
    };
    window.addEventListener('wynkie:profile-updated', handleProfileUpdated);
    return () => window.removeEventListener('wynkie:profile-updated', handleProfileUpdated);
  }, [refreshUser]);

  const loginWithToken = async (token, refreshToken = null) => {
    setIsLoading(true);
    try {
      clearViewerQueryCache();
      const bootstrapped = await authService.bootstrapSession(token, refreshToken);
      let fullProfile = bootstrapped?.user || bootstrapped;
      if (!fullProfile?.id) {
        try {
          const me = await authService.getMe();
          if (me) fullProfile = me;
        } catch {
          // fallback to bootstrapped user summary if /auth/me fails transiently
        }
      }
      setIsVerified(true);
      setUser(fullProfile);
      setIsAuthModalOpen(false);
      return fullProfile;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithPassword = async (params) => {
    setIsLoading(true);
    try {
      clearViewerQueryCache();
      const result = await authService.loginWithPassword(params);
      setIsVerified(true);
      setUser(result.user);
      setIsAuthModalOpen(false);
      return result;
    } finally {
      setIsLoading(false);
    }
  };

  const signupWithPassword = async (params) => {
    setIsLoading(true);
    try {
      clearViewerQueryCache();
      const result = await authService.signupWithPassword(params);
      if (result?.user && result?.token) {
        setIsVerified(true);
        setUser(result.user);
        setIsAuthModalOpen(false);
      }
      return result;
    } finally {
      setIsLoading(false);
    }
  };

  const signInWithGoogle = async (options) => {
    return authService.signInWithGoogle(options);
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await authService.logout();
      clearViewerQueryCache();
      setUser(null);
      try {
        localStorage.removeItem('wynkie_liked_reels');
        localStorage.removeItem('wynkie_saved_reels');
        localStorage.removeItem('wynkie_followed_creators');
      } catch {}
    } finally {
      setIsLoading(false);
    }
  };

  const logoutAll = async () => {
    setIsLoading(true);
    try {
      await authService.logoutAll();
      clearViewerQueryCache();
      setUser(null);
      try {
        localStorage.removeItem('wynkie_liked_reels');
        localStorage.removeItem('wynkie_saved_reels');
        localStorage.removeItem('wynkie_followed_creators');
      } catch {}
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        isLoading,
        isAuthModalOpen,
        login: loginWithToken,
        loginWithPassword,
        signupWithPassword,
        signInWithGoogle,
        refreshSession: refreshSessionToken,
        refreshUser,
        setUser,
        logout,
        logoutAll,
        openAuthModal: () => setIsAuthModalOpen(true),
        closeAuthModal: () => setIsAuthModalOpen(false),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
