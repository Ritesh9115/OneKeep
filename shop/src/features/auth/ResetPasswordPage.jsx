import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Loader2, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { authService } from '../../services/api/authService';
import { getSupabaseClient } from '../../lib/supabaseClient';
import { Logo } from '../../components/common/Logo';

export const ResetPasswordPage = () => {
  const [searchParams] = useSearchParams();
  const initialEmail = searchParams.get('email') || '';
  const recoveryLinkToken = searchParams.get('token') || '';
  const initialMode = searchParams.get('mode') === 'recovery';

  const [isLinkRecoveryMode, setIsLinkRecoveryMode] = useState(initialMode);
  const [email, setEmail] = useState(initialEmail);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();
    if (!supabase) return () => {};

    const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    const recoveryCode = searchParams.get('code');
    const hasRecoveryType =
      initialMode ||
      searchParams.get('type') === 'recovery' ||
      hashParams.get('type') === 'recovery';

    if (recoveryCode && hasRecoveryType) {
      supabase.auth
        .exchangeCodeForSession(recoveryCode)
        .then(({ data }) => {
          if (active && data?.session) {
            setIsLinkRecoveryMode(true);
          }
        })
        .catch(() => {});
    } else if (hasRecoveryType) {
      supabase.auth.getSession().then(({ data }) => {
        if (active && data?.session) {
          setIsLinkRecoveryMode(true);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [initialMode, searchParams]);

  const handleConfirmReset = async (e) => {
    if (e) e.preventDefault();

    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setErrorMessage('New password must be at least 8 characters and include uppercase, lowercase, and a number');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match');
      return;
    }

    if (!isLinkRecoveryMode && !recoveryLinkToken && (!email || !otpCode)) {
      setErrorMessage('Please enter your email address and 6-digit recovery code');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = isLinkRecoveryMode
        ? await authService.completeSupabasePasswordRecovery(newPassword)
        : await authService.confirmPasswordReset(email.trim(), otpCode.trim() || null, newPassword, recoveryLinkToken || null);

      setSuccessMessage(res.message || 'Password reset successfully! Redirecting to login...');
      setTimeout(() => {
        navigate('/login', { replace: true });
      }, 1500);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to reset password. Please check your recovery details.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg-main)] dark:bg-black text-[var(--text-main)] dark:text-white flex flex-col justify-center items-center p-4 relative overflow-hidden">
      <div className="w-full max-w-md bg-[var(--bg-card)] dark:bg-neutral-900 border border-[var(--border-line)] dark:border-neutral-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 space-y-6">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)] dark:text-neutral-400 hover:text-[var(--brand-primary)] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Sign In</span>
        </Link>

        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <Logo size="lg" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight mt-2">Create New Password</h1>
          <p className="text-sm text-[var(--text-muted)] dark:text-neutral-400">
            {isLinkRecoveryMode
              ? 'Choose a strong new password for your WYNKIE account'
              : 'Enter your recovery code and choose a secure new password'}
          </p>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 shadow-sm">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2.5 shadow-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleConfirmReset} className="space-y-3.5">
          {!isLinkRecoveryMode && !recoveryLinkToken && (
            <>
              <div className="space-y-1">
                <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-12 px-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                  6-Digit Recovery Code
                </label>
                <input
                  type="text"
                  placeholder="e.g. 123456"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  maxLength={6}
                  className="w-full h-12 px-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-center tracking-widest text-lg font-bold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  required
                />
              </div>
            </>
          )}

          <div className="space-y-1">
            <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
              New Password (min 8 chars)
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-12 px-4 pr-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] dark:text-neutral-400"
                aria-label="Toggle new password visibility"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
              Confirm New Password
            </label>
            <div className="relative">
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-12 px-4 pr-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                required
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] dark:text-neutral-400"
                aria-label="Toggle confirm password visibility"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full mt-2 h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Update Password</span>}
          </button>
        </form>
      </div>
    </div>
  );
};

export default ResetPasswordPage;
