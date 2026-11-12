import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/api/authService';
import { clearViewerQueryCache } from '../lib/queryClient';

export const AuthContext = createContext(undefined);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const profile = await authService.getMe();
      setUser(profile);
      return profile;
    } catch {
      setUser(null);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    authService
      .getMe()
      .then((profile) => {
        if (isMounted) {
          setUser(profile);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          setUser(null);
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Keep global auth context avatar/name/privacy synchronized when profile mutates
  useEffect(() => {
    const handleProfileUpdated = () => {
      refreshUser().catch(() => {});
    };
    window.addEventListener('wynkie:profile-updated', handleProfileUpdated);
    return () => window.removeEventListener('wynkie:profile-updated', handleProfileUpdated);
  }, [refreshUser]);

  const loginWithToken = async (token) => {
    setIsLoading(true);
    try {
      clearViewerQueryCache();
      const bootstrapped = await authService.bootstrapSession(token);
      let fullProfile = bootstrapped?.user || bootstrapped;
      try {
        const me = await authService.getMe();
        if (me) fullProfile = me;
      } catch {
        // fallback to bootstrapped user summary if /auth/me fails transiently
      }
      setUser(fullProfile);
      setIsAuthModalOpen(false);
      return fullProfile;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithOtp = async (params) => {
    setIsLoading(true);
    try {
      clearViewerQueryCache();
      const result = await authService.verifyOtp(params);
      setUser(result.user);
      setIsAuthModalOpen(false);
      return result;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithPassword = async (params) => {
    setIsLoading(true);
    try {
      clearViewerQueryCache();
      const result = await authService.loginWithPassword(params);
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
        setUser(result.user);
        setIsAuthModalOpen(false);
      }
      return result;
    } finally {
      setIsLoading(false);
    }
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
        loginWithOtp,
        loginWithPassword,
        signupWithPassword,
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
