import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { WynkieLoader } from '../ui';

export const ProtectedRoute = ({ children }) => {
  const { isAuthenticated, isLoading, openAuthModal } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <WynkieLoader size="sm" message="Verifying session..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    // Open auth modal if available or redirect with return path
    if (typeof openAuthModal === 'function') {
      openAuthModal();
    }
    return <Navigate to="/discover" state={{ from: location.pathname }} replace />;
  }

  return children;
};

export default ProtectedRoute;

