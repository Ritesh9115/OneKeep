import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useVendor } from '../context/VendorContext';
import { VendorCenteredLoader } from './VendorCenteredLoader';

export function ProtectedRoute({
  children,
  requireVerifiedVendor = false,
  requiredVertical = null,
  blockWhenUnderReview = false,
  allowWithoutPassword = false,
}) {
  const location = useLocation();
  const { user, isAuthenticated, isBootstrapping } = useAuth();
  const { verifiedVendorScopes, isApplicationsLoading, isUnderReviewOnly, canAccessVertical } = useVendor();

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

  if (!allowWithoutPassword && user?.requiresPasswordSetup) {
    return <Navigate to="/setup-password" state={{ from: location }} replace />;
  }

  if (blockWhenUnderReview && !isApplicationsLoading && isUnderReviewOnly) {
    return <Navigate to="/" replace />;
  }

  if (requireVerifiedVendor && !isApplicationsLoading && verifiedVendorScopes.length === 0) {
    return <Navigate to="/onboarding" replace />;
  }

  if (requiredVertical && !isApplicationsLoading && typeof canAccessVertical === 'function' && !canAccessVertical(requiredVertical)) {
    return <Navigate to="/" replace />;
  }

  return children;
}
