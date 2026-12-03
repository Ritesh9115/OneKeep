import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useVendor } from '../context/VendorContext';
import { Logo } from './Logo';

export function ProtectedRoute({ children, requireVerifiedVendor = false }) {
  const location = useLocation();
  const { isAuthenticated, isBootstrapping } = useAuth();
  const { verifiedVendorScopes, isApplicationsLoading } = useVendor();

  if (isBootstrapping) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--bg-main)] gap-4">
        <Logo size="lg" />
        <div className="w-48 h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
          <div className="h-full w-1/2 bg-[#FF5722] rounded-full animate-pulse" />
        </div>
        <p className="text-xs font-medium text-[var(--text-muted)]">Verifying vendor session...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requireVerifiedVendor && !isApplicationsLoading && verifiedVendorScopes.length === 0) {
    return <Navigate to="/onboarding" replace />;
  }

  return children;
}
