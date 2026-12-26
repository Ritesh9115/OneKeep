// =========================================================================
// WYNKIE — Comprehensive Authentication Modal
// Supports Google OAuth (Supabase PKCE) and Email/Password + Recovery
// with full body-scroll isolation.
// =========================================================================

import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { X, Mail, Lock, KeyRound, ArrowRight, Loader2, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/api/authService';
import { Logo } from '../../components/common/Logo';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../components/ui/OverlayPortal';

export const AuthModal = () => {
  const { isAuthModalOpen, closeAuthModal, loginWithPassword, signInWithGoogle } = useAuth();
  const { zIndex } = useBodyScrollLock(Boolean(isAuthModalOpen), closeAuthModal, {
    minZIndex: 90,
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [emailStep, setEmailStep] = useState('ENTER_EMAIL'); // 'ENTER_EMAIL' | 'FORGOT_PASSWORD' | 'RESET_CONFIRM'
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [authProviders, setAuthProviders] = useState(null);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  useEffect(() => {
    if (!isAuthModalOpen) return;
    let active = true;
    authService.getAuthProviders().then((info) => {
      if (active && info) setAuthProviders(info);
    });
    return () => {
      active = false;
    };
  }, [isAuthModalOpen]);

  if (!isAuthModalOpen) return null;

  const handleGoogleLogin = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setNeedsEmailVerification(false);
    setIsGoogleLoading(true);
    try {
      const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      await signInWithGoogle({ returnTo, providerInfo: authProviders });
    } catch (err) {
      setErrorMessage(err.message || 'Google Sign-In is currently unavailable. Please continue with Email.');
      setIsGoogleLoading(false);
    }
  };

  const handleEmailPasswordLogin = async (e) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setErrorMessage('Please enter a valid email address');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    setNeedsEmailVerification(false);

    try {
      await loginWithPassword({
        email: trimmed,
        password,
        deviceType: 'WEB',
      });
      closeAuthModal();
    } catch (err) {
      if (err.code === 'EMAIL_NOT_VERIFIED' || /not confirmed|verify your email/i.test(err.message || '')) {
        setNeedsEmailVerification(true);
      }
      setErrorMessage(err.message || 'Invalid email or password.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await authService.resendVerificationEmail(trimmed);
      setSuccessMessage(res?.message || 'Verification email sent. Check your inbox.');
    } catch (err) {
      setErrorMessage(err.message || 'Unable to resend verification email.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestPasswordReset = async (e) => {
    e.preventDefault();
    if (!email || !email.includes('@')) {
      setErrorMessage('Please enter your account email address');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await authService.requestPasswordReset(email.trim());
      setSuccessMessage(res.message || 'Verification code sent if account exists.');
      setEmailStep('RESET_CONFIRM');
    } catch (err) {
      setErrorMessage(err.message || 'Could not send the reset code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmPasswordReset = async (e) => {
    e.preventDefault();
    if (!resetCode || !newPassword || newPassword.length < 8) {
      setErrorMessage('Code and new password (min 8 characters) are required');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await authService.confirmPasswordReset(email.trim(), resetCode, newPassword);
      setSuccessMessage(res.message || 'Password reset successful! Please sign in.');
      setEmailStep('ENTER_EMAIL');
      setResetCode('');
      setNewPassword('');
    } catch (err) {
      setErrorMessage(err.message || 'Failed to reset password. Please check your code.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in overflow-hidden"
        style={{ zIndex }}
        onClick={closeAuthModal}
        role="dialog"
        aria-modal="true"
        aria-label="Sign in to WYNKIE"
        data-lenis-prevent
      >
        <div
          className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto overscroll-contain bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={closeAuthModal}
            className="absolute top-5 right-5 p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
            aria-label="Close auth dialog"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="text-center space-y-1">
            <div className="flex justify-center mb-1">
              <Logo size="md" />
            </div>
            <h3 className="font-display font-bold text-xl sm:text-2xl text-[var(--text-main)]">
              Welcome to WYNKIE
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto">
              Your whole neighbourhood. One search. Sign in to access orders, cart, and local offers.
            </p>
          </div>

          {errorMessage && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 text-xs space-y-1.5">
              <div>{errorMessage}</div>
              {needsEmailVerification && (
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={isLoading}
                  className="text-[11px] font-bold text-[var(--brand-primary)] hover:underline"
                >
                  Resend confirmation email
                </button>
              )}
            </div>
          )}

          {successMessage && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs">
              {successMessage}
            </div>
          )}

          {emailStep === 'ENTER_EMAIL' && (
            <>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoading || isGoogleLoading}
                className="w-full py-2.5 px-4 rounded-2xl border border-[var(--border-line)] hover:border-[var(--text-muted)] bg-[var(--bg-secondary)] text-[var(--text-main)] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition-all disabled:opacity-60"
              >
                {isGoogleLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                )}
                <span>Continue with Google</span>
              </button>

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[var(--border-line)]" />
                <span className="shrink mx-3 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  or
                </span>
                <div className="flex-grow border-t border-[var(--border-line)]" />
              </div>

              <form onSubmit={handleEmailPasswordLogin} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-main)]">Email Address</label>
                  <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 focus-within:border-[var(--brand-primary)]">
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
                    />
                    <Mail className="w-4 h-4 text-[var(--text-muted)] ml-2" />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-[var(--text-main)]">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage(null);
                        setSuccessMessage(null);
                        setEmailStep('FORGOT_PASSWORD');
                      }}
                      className="text-[11px] text-[var(--brand-primary)] font-semibold hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 focus-within:border-[var(--brand-primary)]">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="text-[var(--text-muted)] ml-2"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || isGoogleLoading || !email.includes('@') || !password}
                  className="w-full py-3 rounded-2xl bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Continue with Email</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              <div className="text-center text-xs text-[var(--text-muted)]">
                New to WYNKIE?{' '}
                <Link
                  to="/signup"
                  onClick={closeAuthModal}
                  className="text-[var(--brand-primary)] font-bold hover:underline"
                >
                  Create Account
                </Link>
              </div>
            </>
          )}

          {emailStep === 'FORGOT_PASSWORD' && (
            <form onSubmit={handleRequestPasswordReset} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-main)]">
                  Enter your Registered Email
                </label>
                <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 focus-within:border-[var(--brand-primary)]">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
                  />
                  <KeyRound className="w-4 h-4 text-[var(--text-muted)] ml-2" />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading || !email.includes('@')}
                className="w-full py-3 rounded-2xl bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Send Reset Instructions</span>}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => setEmailStep('ENTER_EMAIL')}
                  className="text-[11px] text-[var(--brand-primary)] hover:underline"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          )}

          {emailStep === 'RESET_CONFIRM' && (
            <form onSubmit={handleConfirmPasswordReset} className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--text-main)]">
                  Enter Recovery Code &amp; New Password
                </label>
                <input
                  type="text"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit code"
                  className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                />
                <div className="relative flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 focus-within:border-[var(--brand-primary)]">
                  <Lock className="w-4 h-4 text-[var(--text-muted)] mr-2" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="w-full bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="text-[var(--text-muted)] ml-2"
                    aria-label="Toggle new password visibility"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading || resetCode.length < 4 || newPassword.length < 8}
                className="w-full py-3 rounded-2xl bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Update Password &amp; Return</span>}
              </button>
            </form>
          )}

          <div className="pt-2 border-t border-[var(--border-line)]">
            <p className="text-[10px] text-center text-[var(--text-muted)]">
              By proceeding, you agree to WYNKIE&apos;s Terms of Service and Privacy Policy.
            </p>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
};
