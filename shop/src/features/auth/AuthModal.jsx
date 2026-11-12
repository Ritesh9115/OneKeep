// =========================================================================
// WYNKIE — Comprehensive Authentication Modal
// Real OTP (Phone / Email), Email/Password sign-in, Password Recovery,
// Google OAuth (/auth/callback), and full body-scroll isolation.
// =========================================================================

import React, { useState, useEffect } from 'react';
import { X, Phone, Mail, Lock, KeyRound, ArrowRight, Loader2, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/api/authService';
import { Logo } from '../../components/common/Logo';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../components/ui/OverlayPortal';

export const AuthModal = () => {
  const { isAuthModalOpen, closeAuthModal, loginWithOtp, loginWithPassword } = useAuth();
  const { zIndex } = useBodyScrollLock(Boolean(isAuthModalOpen), closeAuthModal, {
    minZIndex: 90,
  });

  const [activeTab, setActiveTab] = useState('PHONE'); // 'PHONE' | 'EMAIL'

  // Phone State
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneStep, setPhoneStep] = useState('ENTER_PHONE'); // 'ENTER_PHONE' | 'ENTER_OTP'
  const [phoneResendTimer, setPhoneResendTimer] = useState(0);
  const [devPhoneOtpHint, setDevPhoneOtpHint] = useState(null);

  // Email State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailOtp, setEmailOtp] = useState('');
  const [emailStep, setEmailStep] = useState('ENTER_EMAIL'); // 'ENTER_EMAIL' | 'ENTER_OTP' | 'FORGOT_PASSWORD' | 'RESET_CONFIRM'
  const [newPassword, setNewPassword] = useState('');
  const [emailResendTimer, setEmailResendTimer] = useState(0);
  const [devEmailOtpHint, setDevEmailOtpHint] = useState(null);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  useEffect(() => {
    let interval;
    if (phoneResendTimer > 0) {
      interval = setInterval(() => setPhoneResendTimer((prev) => prev - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [phoneResendTimer]);

  useEffect(() => {
    let interval;
    if (emailResendTimer > 0) {
      interval = setInterval(() => setEmailResendTimer((prev) => prev - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [emailResendTimer]);

  if (!isAuthModalOpen) return null;

  // --- PHONE OTP HANDLERS ---
  const handleSendPhoneOtp = async (e) => {
    if (e) e.preventDefault();
    const cleaned = phoneNumber.replace(/\D/g, '');
    if (cleaned.length < 10) {
      setErrorMessage('Please enter a valid 10-digit mobile number');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const formatted = cleaned.length === 10 ? `+91${cleaned}` : `+${cleaned}`;
      const res = await authService.sendOtp(formatted, 'PHONE', 'LOGIN');
      setPhoneStep('ENTER_OTP');
      setPhoneResendTimer(30);
      if (res.testOtpCode) {
        setDevPhoneOtpHint(res.testOtpCode);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to dispatch SMS OTP. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async (e) => {
    e.preventDefault();
    if (phoneOtp.length < 4) {
      setErrorMessage('Please enter the verification code');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const cleaned = phoneNumber.replace(/\D/g, '');
      const formatted = cleaned.length === 10 ? `+91${cleaned}` : `+${cleaned}`;
      await loginWithOtp({
        identifier: formatted,
        type: 'PHONE',
        otp: phoneOtp,
        purpose: 'LOGIN',
      });
      closeAuthModal();
    } catch (err) {
      setErrorMessage(err.message || 'Verification failed. Please check the code and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  // --- EMAIL PASSWORD & OTP HANDLERS ---
  const handleEmailPasswordLogin = async (e) => {
    e.preventDefault();
    if (!email || !email.includes('@')) {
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

    try {
      await loginWithPassword({
        email: email.trim(),
        password,
        deviceType: 'WEB',
      });
      closeAuthModal();
    } catch (err) {
      setErrorMessage(err.message || 'Invalid credentials. You can also sign in with a 1-time Email Code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendEmailOtp = async (e) => {
    if (e) e.preventDefault();
    if (!email || !email.includes('@')) {
      setErrorMessage('Please enter a valid email address');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const res = await authService.sendOtp(email.trim(), 'EMAIL', 'LOGIN');
      setEmailStep('ENTER_OTP');
      setEmailResendTimer(30);
      if (res.testOtpCode) {
        setDevEmailOtpHint(res.testOtpCode);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to send email verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e) => {
    e.preventDefault();
    if (emailOtp.length < 4) {
      setErrorMessage('Please enter the verification code');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      await loginWithOtp({
        identifier: email.trim(),
        type: 'EMAIL',
        otp: emailOtp,
        purpose: 'LOGIN',
      });
      closeAuthModal();
    } catch (err) {
      setErrorMessage(err.message || 'Verification failed. Please try again.');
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
      setErrorMessage(err.message || 'Failed to initiate password reset.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmPasswordReset = async (e) => {
    e.preventDefault();
    if (!emailOtp || !newPassword || newPassword.length < 8) {
      setErrorMessage('Code and new password (min 8 characters) are required');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await authService.confirmPasswordReset(email.trim(), emailOtp, newPassword);
      setSuccessMessage(res.message || 'Password reset successful! Please sign in.');
      setEmailStep('ENTER_EMAIL');
      setEmailOtp('');
      setNewPassword('');
    } catch (err) {
      setErrorMessage(err.message || 'Failed to reset password. Please check your code.');
    } finally {
      setIsLoading(false);
    }
  };

  const [authProviders, setAuthProviders] = useState(null);

  useEffect(() => {
    if (!isAuthModalOpen) return;
    let active = true;
    authService.getAuthProviders().then((info) => {
      if (active && info) setAuthProviders(info);
    });
    return () => { active = false; };
  }, [isAuthModalOpen]);

  const googleConfig = authService.resolveGoogleAuthorizeConfig(authProviders);
  const isGoogleAuthEnabled = googleConfig.enabled;

  const handleGoogleLogin = () => {
    if (!googleConfig.enabled || !googleConfig.authorizeUrlBase) {
      setErrorMessage('Google Sign-In is not enabled in the authentication provider yet. Please use Phone OTP or Email.');
      return;
    }
    setIsLoading(true);
    const returnTo = `${window.location.pathname}${window.location.search}`;
    const redirectUrl = `${window.location.origin}/auth/callback?returnTo=${encodeURIComponent(returnTo)}`;
    window.location.href = `${googleConfig.authorizeUrlBase}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectUrl)}`;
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

        {/* Tab Switcher */}
        <div className="flex bg-[var(--bg-secondary)] p-1 rounded-2xl">
          <button
            type="button"
            onClick={() => {
              setActiveTab('PHONE');
              setErrorMessage(null);
              setSuccessMessage(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all ${
              activeTab === 'PHONE'
                ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            Phone OTP
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('EMAIL');
              setErrorMessage(null);
              setSuccessMessage(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all ${
              activeTab === 'EMAIL'
                ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            Email
          </button>
        </div>

        {errorMessage && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 text-xs">
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs">
            {successMessage}
          </div>
        )}

        {/* 1. PHONE OTP TAB */}
        {activeTab === 'PHONE' && (
          <div>
            {phoneStep === 'ENTER_PHONE' ? (
              <form onSubmit={handleSendPhoneOtp} className="space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-main)]">
                    Mobile Number
                  </label>
                  <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 focus-within:border-[var(--brand-primary)]">
                    <span className="text-xs font-bold text-[var(--text-muted)] mr-2">+91</span>
                    <input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="98765 43210"
                      maxLength={10}
                      className="w-full bg-transparent text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
                    />
                    <Phone className="w-4 h-4 text-[var(--text-muted)] ml-2" />
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    We will send a 6-digit one-time password via SMS.
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || phoneNumber.length < 10}
                  className="w-full py-3 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Send OTP</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyPhoneOtp} className="space-y-4">
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-semibold text-[var(--text-main)]">
                      Enter 6-Digit OTP
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneStep('ENTER_PHONE');
                        setDevPhoneOtpHint(null);
                      }}
                      className="text-[11px] text-[var(--brand-primary)] hover:underline"
                    >
                      Change Number
                    </button>
                  </div>

                  <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 focus-within:border-[var(--brand-primary)]">
                    <input
                      type="text"
                      value={phoneOtp}
                      onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="• • • • • •"
                      className="w-full bg-transparent text-center font-mono tracking-widest text-lg font-bold text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
                    />
                    <Lock className="w-4 h-4 text-[var(--text-muted)] ml-2" />
                  </div>

                  {devPhoneOtpHint && (
                    <div className="text-[11px] font-mono text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2 py-1 rounded-lg text-center">
                      Test Code: <strong>{devPhoneOtpHint}</strong>
                    </div>
                  )}

                  <div className="flex justify-between items-center text-[11px] pt-1">
                    <span className="text-[var(--text-muted)]">Code sent to +91 {phoneNumber}</span>
                    {phoneResendTimer > 0 ? (
                      <span className="text-[var(--text-muted)]">Resend in {phoneResendTimer}s</span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendPhoneOtp}
                        className="text-[var(--brand-primary)] font-semibold hover:underline"
                      >
                        Resend OTP
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || phoneOtp.length < 4}
                  className="w-full py-3 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Verify &amp; Continue</span>
                      <CheckCircle2 className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        )}

        {/* 2. EMAIL PASSWORD & OTP TAB */}
        {activeTab === 'EMAIL' && (
          <div>
            {emailStep === 'ENTER_EMAIL' && (
              <form onSubmit={handleEmailPasswordLogin} className="space-y-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-main)]">
                    Email Address
                  </label>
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
                      onClick={() => setEmailStep('FORGOT_PASSWORD')}
                      className="text-[11px] text-[var(--brand-primary)] font-semibold hover:underline"
                    >
                      Forgot?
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
                  disabled={isLoading || !email.includes('@') || !password}
                  className="w-full py-3 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Sign In</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={handleSendEmailOtp}
                    disabled={isLoading || !email.includes('@')}
                    className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline disabled:opacity-50"
                  >
                    Or sign in with 1-time Email Code
                  </button>
                </div>
              </form>
            )}

            {emailStep === 'ENTER_OTP' && (
              <form onSubmit={handleVerifyEmailOtp} className="space-y-4">
                <div className="space-y-1">
                  <div className="flex justify-between items-center">
                    <label className="text-xs font-semibold text-[var(--text-main)]">
                      Enter Verification Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setEmailStep('ENTER_EMAIL');
                        setDevEmailOtpHint(null);
                      }}
                      className="text-[11px] text-[var(--brand-primary)] hover:underline"
                    >
                      Change Email
                    </button>
                  </div>

                  <div className="flex items-center bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 focus-within:border-[var(--brand-primary)]">
                    <input
                      type="text"
                      value={emailOtp}
                      onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="• • • • • •"
                      className="w-full bg-transparent text-center font-mono tracking-widest text-lg font-bold text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none"
                    />
                    <Lock className="w-4 h-4 text-[var(--text-muted)] ml-2" />
                  </div>

                  {devEmailOtpHint && (
                    <div className="text-[11px] font-mono text-[var(--brand-primary)] bg-[var(--brand-primary)]/10 px-2 py-1 rounded-lg text-center">
                      Test Code: <strong>{devEmailOtpHint}</strong>
                    </div>
                  )}

                  <div className="flex justify-between items-center text-[11px] pt-1">
                    <span className="text-[var(--text-muted)] truncate max-w-[180px]">Sent to {email}</span>
                    {emailResendTimer > 0 ? (
                      <span className="text-[var(--text-muted)]">Resend in {emailResendTimer}s</span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendEmailOtp}
                        className="text-[var(--brand-primary)] font-semibold hover:underline"
                      >
                        Resend Code
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || emailOtp.length < 4}
                  className="w-full py-3 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>Verify &amp; Sign In</span>
                      <CheckCircle2 className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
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
                  className="w-full py-3 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>Send Reset Instructions</span>
                  )}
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
                    Enter Verification Code &amp; New Password
                  </label>
                  <input
                    type="text"
                    value={emailOtp}
                    onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="6-digit code"
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                  />
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="w-full bg-[var(--bg-secondary)] border border-[var(--border-line)] rounded-2xl px-3.5 py-2.5 text-sm text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isLoading || emailOtp.length < 4 || newPassword.length < 8}
                  className="w-full py-3 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs sm:text-sm hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20 disabled:opacity-40 flex items-center justify-center gap-2 transition-all"
                >
                  {isLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>Update Password &amp; Return</span>
                  )}
                </button>
              </form>
            )}
          </div>
        )}

        {/* Google OAuth (Conditionally rendered when configured) */}
        {isGoogleAuthEnabled && (
          <div className="pt-2 border-t border-[var(--border-line)] space-y-3">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isLoading}
              className="w-full py-2.5 px-4 rounded-full border border-[var(--border-line)] hover:border-[var(--text-muted)] bg-[var(--bg-secondary)] text-[var(--text-main)] font-semibold text-xs flex items-center justify-center gap-2.5 transition-all"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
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
              <span>Continue with Google</span>
            </button>
          </div>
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
