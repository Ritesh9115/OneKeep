import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useVendor } from '../context/VendorContext';
import { VendorCenteredLoader } from './VendorCenteredLoader';

export function ProtectedRoute({ children, requireVerifiedVendor = false }) {
  const location = useLocation();
  const { isAuthenticated, isBootstrapping } = useAuth();
  const { verifiedVendorScopes, isApplicationsLoading } = useVendor();

  if (isBootstrapping) {
    return (
      <VendorCenteredLoader
        title="Verifying vendor session..."
        subtitle="Preparing your WYNKIE Vendor workspace."
        fullscreen
      />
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
