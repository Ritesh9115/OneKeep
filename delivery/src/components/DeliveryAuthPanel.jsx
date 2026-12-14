import React, { useEffect, useState } from 'react';
import { User, Mail, Lock, AlertCircle, CheckCircle2, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { deliveryApi } from '../services/api/deliveryApi';

export function DeliveryAuthPanel({ onAuthenticated, onRetryBootstrap }) {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const linkToken = params.get('token') || '';
  const initialEmail = params.get('email') || '';
  const initialView =
    linkToken || pathname.includes('reset-password')
      ? 'RESET'
      : pathname.includes('forgot-password')
      ? 'FORGOT'
      : 'LOGIN';

  const [view, setView] = useState(initialView); // LOGIN | SIGNUP | FORGOT | RESET
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const policyValid =
    newPassword.length >= 8 &&
    /[A-Z]/.test(newPassword) &&
    /[a-z]/.test(newPassword) &&
    /[0-9]/.test(newPassword);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      await deliveryApi.loginWithPassword({ email: email.trim(), password });
      await onAuthenticated();
    } catch (err) {
      setError(err?.message || 'Invalid rider credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignup = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!fullName.trim() || fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password || password.length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Password must be at least 8 characters with uppercase, lowercase, and a number.');
      return;
    }
    setSubmitting(true);
    try {
      const data = await deliveryApi.signupWithPassword({
        fullName: fullName.trim(),
        phoneNumber: phoneNumber.trim(),
        email: email.trim(),
        password,
      });
      if (data?.token) {
        await onAuthenticated();
        return;
      }
      setMessage(
        data?.message ||
          'Account registration submitted. Please check your email to verify your account, then sign in to complete Delivery Partner KYC.'
      );
      setView('LOGIN');
      setPassword('');
    } catch (err) {
      setError(err?.message || 'Unable to register delivery partner account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await deliveryApi.requestPasswordReset({ email: email.trim() });
      setMessage(
        res?.message ||
          'If an account exists with this email, a verification code and recovery link have been sent.'
      );
      setCooldown(30);
    } catch (err) {
      if (err?.status === 429) {
        setError('Too many recovery attempts. Please wait before trying again.');
      } else {
        setError(err?.message || 'Unable to process recovery request.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (!policyValid) {
      setError('Password must be at least 8 characters with uppercase, lowercase, and a number.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!linkToken && (!email.trim() || !otp.trim())) {
      setError('Email and 6-digit recovery code are required.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await deliveryApi.confirmPasswordReset({
        email: email.trim(),
        otp: otp.trim() || null,
        token: linkToken || null,
        newPassword,
      });
      setMessage(res?.warning || res?.message || 'Password reset successfully. Sign in with your new password.');
      setView('LOGIN');
      setPassword('');
    } catch (err) {
      setError(err?.message || 'Invalid or expired recovery token.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] flex items-center justify-center p-6">
      <div className="max-w-sm w-full rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-6 space-y-4">
        {view !== 'LOGIN' && (
          <button
            type="button"
            onClick={() => {
              setError('');
              setMessage('');
              setView('LOGIN');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)] hover:text-[#FF5722]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Rider Sign In</span>
          </button>
        )}

        <div className="text-center space-y-1">
          <div className="w-10 h-10 rounded-full bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center mx-auto">
            <User className="w-5 h-5" />
          </div>
          <h1 className="text-base font-extrabold">
            {view === 'SIGNUP'
              ? 'Create Delivery Partner Account'
              : view === 'FORGOT'
              ? 'Reset Rider Password'
              : view === 'RESET'
              ? 'Set New Rider Password'
              : 'Delivery Partner Sign-In Required'}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            {view === 'LOGIN'
              ? 'Sign in with your WYNKIE credentials to access Rider Ops or complete Partner KYC.'
              : view === 'SIGNUP'
              ? 'Register your WYNKIE Partner account, then complete KYC & vehicle verification.'
              : 'Password recovery does not grant rider assignment.'}
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div role="status" className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}

        {view === 'LOGIN' && (
          <form onSubmit={handleLogin} className="space-y-3">
            <div>
              <label htmlFor="delivery-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <input
                  id="delivery-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="delivery-password" className="block text-xs font-bold text-[var(--text-muted)]">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMessage('');
                    setView('FORGOT');
                  }}
                  className="text-xs font-bold text-[#FF5722] hover:underline"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <input
                  id="delivery-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-10 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Hide field' : 'Show field'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50"
            >
              {submitting ? 'Signing in...' : 'Sign In to Rider Ops'}
            </button>
            <button
              type="button"
              onClick={onRetryBootstrap}
              className="w-full py-2 px-4 rounded-xl border border-[var(--border-color)] text-xs font-bold"
            >
              Retry Session Verification
            </button>
            <div className="pt-2 border-t border-[var(--border-color)] text-center">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMessage('');
                  setView('SIGNUP');
                }}
                className="text-xs font-bold text-[#FF5722] hover:underline"
              >
                New Delivery Partner? Create Account
              </button>
            </div>
          </form>
        )}

        {view === 'SIGNUP' && (
          <form onSubmit={handleSignup} className="space-y-3">
            <div>
              <label htmlFor="delivery-signup-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Full Name
              </label>
              <input
                id="delivery-signup-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Ravi Kumar"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
              />
            </div>
            <div>
              <label htmlFor="delivery-signup-phone" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Mobile Number
              </label>
              <input
                id="delivery-signup-phone"
                type="tel"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
              />
            </div>
            <div>
              <label htmlFor="delivery-signup-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Email
              </label>
              <input
                id="delivery-signup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="partner@example.com"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
              />
            </div>
            <div>
              <label htmlFor="delivery-signup-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  id="delivery-signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 pr-10 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                Min 8 chars with uppercase, lowercase, and a number.
              </p>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50"
            >
              {submitting ? 'Creating Account...' : 'Create Partner Account'}
            </button>
          </form>
        )}

        {view === 'FORGOT' && (
          <form onSubmit={handleForgot} className="space-y-3">
            <div>
              <label htmlFor="delivery-forgot-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Registered Email
              </label>
              <input
                id="delivery-forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submitting || cooldown > 0}
              className="w-full py-2.5 px-4 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50"
            >
              {submitting ? 'Sending...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Send Recovery Link & Code'}
            </button>
            {message && (
              <button
                type="button"
                onClick={() => setView('RESET')}
                className="w-full py-2 px-4 rounded-xl border border-[var(--border-color)] text-xs font-bold"
              >
                Enter Verification Code
              </button>
            )}
          </form>
        )}

        {view === 'RESET' && (
          <form onSubmit={handleReset} className="space-y-3">
            {!linkToken && (
              <>
                <div>
                  <label htmlFor="delivery-reset-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                    Email
                  </label>
                  <input
                    id="delivery-reset-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="delivery-reset-otp" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                    6-Digit Code
                  </label>
                  <input
                    id="delivery-reset-otp"
                    type="text"
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                  />
                </div>
              </>
            )}
            <div>
              <label htmlFor="delivery-new-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                New Password
              </label>
              <div className="relative">
                <input
                  id="delivery-new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 pr-10 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((p) => !p)}
                  aria-label={showNewPassword ? 'Hide field' : 'Show field'}
                  title={showNewPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute right-2.5 top-2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className={`mt-1 text-[11px] ${policyValid ? 'text-emerald-600' : 'text-[var(--text-muted)]'}`}>
                Min 8 chars with uppercase, lowercase, and a number.
              </p>
            </div>
            <div>
              <label htmlFor="delivery-confirm-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  id="delivery-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 pr-10 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((p) => !p)}
                  aria-label={showConfirmPassword ? 'Hide confirm field' : 'Show confirm field'}
                  title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-2.5 top-2 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50"
            >
              {submitting ? 'Updating...' : 'Reset Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
