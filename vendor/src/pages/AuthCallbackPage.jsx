import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { handleOAuthCallback, isAuthenticated } = useAuth();
  const [error, setError] = useState(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/', { replace: true });
      return;
    }

    if (startedRef.current) return;
    startedRef.current = true;

    const code = searchParams.get('code');
    const errorDescription = searchParams.get('error_description') || searchParams.get('error');

    if (errorDescription) {
      setError(errorDescription);
      return;
    }

    if (!code) {
      setError('Missing authorization code in callback URL.');
      return;
    }

    handleOAuthCallback(code)
      .then(() => {
        navigate('/', { replace: true });
      })
      .catch((err) => {
        setError(err?.message || 'Failed to complete sign-in.');
      });
  }, [searchParams, handleOAuthCallback, isAuthenticated, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center shadow-lg">
        <div className="flex justify-center">
          <Logo size="lg" />
        </div>
        {error ? (
          <div className="mt-5 space-y-4">
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center justify-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#FF5722] text-white text-sm font-bold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Sign In</span>
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-2">
            <h1 className="font-display font-bold text-lg">Completing Sign-In...</h1>
            <p className="text-xs text-[var(--text-muted)]">Verifying your WYNKIE session securely.</p>
          </div>
        )}
      </div>
    </div>
  );
}
