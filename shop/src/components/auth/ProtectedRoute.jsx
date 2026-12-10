import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { WynkieLoader } from '../ui';

export const ProtectedRoute = ({ children, allowWithoutPassword = false }) => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <WynkieLoader size="md" message="Verifying session..." />
      </div>
    );
  }

  if (!isAuthenticated) {
    // Redirect unauthenticated user directly to the full-screen Login page, preserving full intended path + query
    const fullTarget = `${location.pathname || '/'}${location.search || ''}${location.hash || ''}`;
    return <Navigate to="/login" state={{ from: fullTarget }} replace />;
  }

  if (!allowWithoutPassword && user?.requiresPasswordSetup) {
    const fullTarget = `${location.pathname || '/'}${location.search || ''}${location.hash || ''}`;
    return <Navigate to="/setup-password" state={{ from: fullTarget }} replace />;
  }

  return children;
};

export default ProtectedRoute;

