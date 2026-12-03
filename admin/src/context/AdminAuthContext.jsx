import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { adminKycService } from '../services/api/adminKycService';
import { clearAccessToken } from '../services/api/apiClient';

const AdminAuthContext = createContext(null);

export function AdminAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    let active = true;

    async function bootstrap() {
      try {
        const refreshed = await adminKycService.refreshSession().catch(() => null);
        if (!active || !refreshed?.token) return;
        const me = await adminKycService.getMe().catch(() => null);
        if (active && me) setUser(me);
      } finally {
        if (active) setIsBootstrapping(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, []);

  const loginWithPassword = useCallback(async ({ email, password }) => {
    await adminKycService.loginWithPassword({ email, password });
    const me = await adminKycService.getMe();
    setUser(me);
    return me;
  }, []);

  const logout = useCallback(async () => {
    try {
      await adminKycService.logout();
    } finally {
      clearAccessToken();
      setUser(null);
    }
  }, []);

  const isCoreAdmin = Boolean(
    user?.roles?.includes('CORE_ADMIN') || user?.platformRoles?.includes('CORE_ADMIN')
  );
  const hasAal2Mfa = user?.aal === 'aal2';

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user?.id),
      isBootstrapping,
      isCoreAdmin,
      hasAal2Mfa,
      loginWithPassword,
      logout,
    }),
    [user, isBootstrapping, isCoreAdmin, hasAal2Mfa, loginWithPassword, logout]
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used within AdminAuthProvider');
  return ctx;
}
