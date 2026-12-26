import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { adminKycService } from '../services/api/adminKycService';
import { adminWorkforceService } from '../services/api/adminWorkforceService';
import { clearAccessToken } from '../services/api/apiClient';

const AdminAuthContext = createContext(null);

const WORKSPACE_ROUTE_MAP = {
  CORE_ADMIN: '/core/dashboard',
  REGIONAL_ADMIN: '/regional/dashboard',
  DISTRICT_ADMIN: '/district/dashboard',
  CUSTOMER_CARE_SUPERVISOR: '/support/supervisor',
  CUSTOMER_CARE_AGENT: '/support/agent',
};

export function AdminAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const refreshed = await adminKycService.refreshSession().catch(() => null);
        if (!active || !refreshed?.token) return;
        // The refresh response already carries the full profile; only ask again if it is missing
        const me = refreshed.user?.id ? refreshed.user : await adminKycService.getMe().catch(() => null);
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

  const sendEmployeeOtp = useCallback(async ({ employeeId }) => {
    return adminWorkforceService.sendEmployeeOtp({ employeeId });
  }, []);

  const verifyEmployeeOtp = useCallback(async ({ employeeId, otp }) => {
    const res = await adminWorkforceService.verifyEmployeeOtp({ employeeId, otp });
    if (res?.user) {
      setUser(res.user);
      return res.user;
    }
    const me = await adminKycService.getMe();
    setUser(me);
    return me;
  }, []);

  const refreshProfile = useCallback(async () => {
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

  const employeeWorkspace = user?.employeeWorkspace || null;
  const isCoreAdmin = Boolean(
    employeeWorkspace?.activeRole === 'CORE_ADMIN' ||
      user?.roles?.includes('CORE_ADMIN') ||
      user?.platformRoles?.includes('CORE_ADMIN')
  );
  const activeRole =
    employeeWorkspace?.activeRole ||
    (isCoreAdmin ? 'CORE_ADMIN' : null) ||
    (user?.roles?.find((r) => WORKSPACE_ROUTE_MAP[r]) || null);

  const workspaceRoute = employeeWorkspace?.workspaceRoute || WORKSPACE_ROUTE_MAP[activeRole] || '/core/dashboard';
  const hasAal2Mfa = user?.aal === 'aal2';

  const value = useMemo(
    () => ({
      user,
      employeeWorkspace,
      activeRole,
      workspaceRoute,
      isAuthenticated: Boolean(user?.id),
      isBootstrapping,
      isCoreAdmin,
      isRegionalAdmin: activeRole === 'REGIONAL_ADMIN',
      isDistrictAdmin: activeRole === 'DISTRICT_ADMIN',
      isSupportSupervisor: activeRole === 'CUSTOMER_CARE_SUPERVISOR',
      isSupportAgent: activeRole === 'CUSTOMER_CARE_AGENT',
      hasAal2Mfa,
      loginWithPassword,
      sendEmployeeOtp,
      verifyEmployeeOtp,
      refreshProfile,
      logout,
    }),
    [
      user,
      employeeWorkspace,
      activeRole,
      workspaceRoute,
      isBootstrapping,
      isCoreAdmin,
      hasAal2Mfa,
      loginWithPassword,
      sendEmployeeOtp,
      verifyEmployeeOtp,
      refreshProfile,
      logout,
    ]
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used within AdminAuthProvider');
  return ctx;
}
