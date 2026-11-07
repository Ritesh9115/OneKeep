import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/api/authService';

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

  const loginWithToken = async (token) => {
    setIsLoading(true);
    try {
      const profile = await authService.bootstrapSession(token);
      setUser(profile);
      setIsAuthModalOpen(false);
      return profile;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithOtp = async (params) => {
    setIsLoading(true);
    try {
      const result = await authService.verifyOtp(params);
      setUser(result.user);
      setIsAuthModalOpen(false);
      return result;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    setIsLoading(true);
    try {
      await authService.logout();
      setUser(null);
      // Clean up legacy or guest social state on logout to prevent cross-account stale state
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
        refreshUser,
        setUser,
        logout,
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
