import React, { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Mail, Lock, KeyRound, ArrowRight, AlertCircle, Store, Sparkles } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabaseClient';

export function LoginPage() {
  const location = useLocation();
  const {
    isAuthenticated,
    isBootstrapping,
    authError,
    loginWithPassword,
    signupWithPassword,
    sendOtp,
    verifyOtp,
    signInWithGoogle,
  } = useAuth();

  const [mode, setMode] = useState('PASSWORD'); // PASSWORD | SIGNUP | OTP
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  const fromPath = location.state?.from?.pathname || '/';

  if (!isBootstrapping && isAuthenticated) {
    return <Navigate to={fromPath === '/login' ? '/' : fromPath} replace />;
  }

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setSubmitting(true);
    try {
      if (mode === 'SIGNUP') {
        const res = await signupWithPassword({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
          phoneNumber: phoneNumber.trim() || null,
        });
        if (!res?.token) {
          setInfoMessage(res?.message || 'Account created. Please check your email to verify and sign in.');
          setMode('PASSWORD');
        }
      } else {
        await loginWithPassword({ email: email.trim(), password });
      }
    } catch (err) {
      setError(err?.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setSubmitting(true);
    try {
      await sendOtp({ identifier: email.trim(), type: 'EMAIL', purpose: 'LOGIN' });
      setOtpSent(true);
      setInfoMessage('A 6-digit verification code was sent to your email.');
    } catch (err) {
      setError(err?.message || 'Unable to send verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await verifyOtp({ identifier: email.trim(), type: 'EMAIL', otp: otp.trim(), purpose: 'LOGIN' });
    } catch (err) {
      setError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err?.message || 'Unable to launch Google Sign-In.');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Logo size="md" />
            <div>
              <h1 className="font-display font-bold text-xl text-[var(--text-main)]">WYNKIE Vendor Hub</h1>
              <p className="text-xs text-[var(--text-muted)]">Shared WYNKIE merchant account</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-[#FF5722]/10 text-[#FF5722] border border-[#FF5722]/20">
            <Store className="w-3 h-3" />
            PARTNER
          </span>
        </div>

        {(error || authError) && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-medium"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error || authError}</span>
          </div>
        )}

        {infoMessage && (
          <div className="mt-5 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-xs font-medium">
            {infoMessage}
          </div>
        )}

        {/* Mode Tabs */}
        <div className="mt-6 grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
          {[
            { id: 'PASSWORD', label: 'Sign In' },
            { id: 'OTP', label: 'Email OTP' },
            { id: 'SIGNUP', label: 'Register' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setError('');
                setInfoMessage('');
              }}
              className={`py-2 rounded-xl text-xs font-bold transition-all ${
                mode === tab.id
                  ? 'bg-[var(--bg-card)] text-[#FF5722] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {mode === 'OTP' ? (
          <form onSubmit={otpSent ? handleVerifyOtp : handleSendOtp} className="mt-5 space-y-4">
            <div>
              <label htmlFor="otp-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <input
                  id="otp-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="merchant@store.in"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                />
              </div>
            </div>

            {otpSent && (
              <div>
                <label htmlFor="otp-code" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  6-Digit Verification Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                  <input
                    id="otp-code"
                    type="text"
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="123456"
                    className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50"
            >
              <span>{submitting ? 'Please wait...' : otpSent ? 'Verify & Continue' : 'Send Email Code'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <form onSubmit={handlePasswordSubmit} className="mt-5 space-y-4">
            {mode === 'SIGNUP' && (
              <>
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ramesh Gupta"
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                  />
                </div>
                <div>
                  <label htmlFor="auth-phone" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Phone Number (Optional)
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="merchant@store.in"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="auth-password" className="block text-xs font-bold text-[var(--text-muted)]">
                  Password
                </label>
                {mode === 'PASSWORD' && (
                  <Link to="/forgot-password" className="text-xs font-bold text-[#FF5722] hover:underline">
                    Forgot Password?
                  </Link>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50"
            >
              <span>{submitting ? 'Signing in...' : mode === 'SIGNUP' ? 'Create WYNKIE Account' : 'Sign In to Vendor Hub'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {isSupabaseConfigured() && (
          <div className="mt-5 pt-5 border-t border-[var(--border-line)]">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-secondary)]/80 text-sm font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-[#FF5722]" />
              <span>Continue with Google</span>
            </button>
          </div>
        )}

        <p className="mt-5 text-[11px] text-center text-[var(--text-muted)] leading-relaxed">
          Use your existing WYNKIE Shop account. Phone SMS OTP is currently unavailable; use Google, Email & Password, or Email OTP.
        </p>
      </div>
    </div>
  );
}
