import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  Mail,
  Lock,
  KeyRound,
  ArrowRight,
  AlertCircle,
  Store,
  Sparkles,
  UserCheck,
  ClipboardPaste,
  Eye,
  EyeOff,
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { CANONICAL_BUSINESS_TYPES } from '../constants/businessTypes';
import { vendorService } from '../services/api/vendorService';
import {
  clearPendingVendorRegistrationDraft,
  readPendingVendorRegistrationDraft,
  savePendingVendorRegistrationDraft,
} from '../lib/vendorRegistrationDraft';

function isExistingAccountError(err) {
  if (!err) return false;
  if (err.status === 409 || err.code === 'CONFLICT' || err.code === 'ACCOUNT_ALREADY_EXISTS') {
    return true;
  }
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('already exists') || msg.includes('already registered');
}

export function LoginPage({ initialMode = 'PASSWORD' }) {
  const location = useLocation();
  const navigate = useNavigate();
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

  const [mode, setMode] = useState(initialMode); // PASSWORD | SIGNUP | OTP
  const [existingAccountPrompt, setExistingAccountPrompt] = useState(false);
  const [existingVendorNotice, setExistingVendorNotice] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [transientRetryable, setTransientRetryable] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [businessType, setBusinessType] = useState('RETAIL');
  const [legalName, setLegalName] = useState('');
  const [tradeName, setTradeName] = useState('');
  const [city, setCity] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [pasteFeedback, setPasteFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  const fromPath = location.state?.from?.pathname || '/';

  if (!isBootstrapping && isAuthenticated && !submitting && !existingVendorNotice) {
    const defaultTarget = fromPath === '/login' || fromPath === '/register' ? '/' : fromPath;
    return <Navigate to={defaultTarget} replace />;
  }

  const persistNonSensitiveDraft = () => {
    savePendingVendorRegistrationDraft({
      businessType,
      legalName,
      tradeName,
      primaryContactName: displayName,
      primaryContactEmail: email,
      primaryContactPhone: phoneNumber,
      addressLine1,
      city,
    });
  };

  const resolveAuthenticatedVendorNavigation = async ({ fromRegistration = false } = {}) => {
    const apps = await vendorService.listMyApplications().catch(() => []);
    if (Array.isArray(apps) && apps.length > 0) {
      const approved = apps.find((app) => app.isApproved || (app.status === 'ACTIVE' && app.isVerified));
      const underReview = apps.find(
        (app) =>
          !app.isApproved &&
          (app.status === 'PENDING_VERIFICATION' ||
            app.isUnderReview ||
            ['SUBMITTED', 'UNDER_REVIEW'].includes(String(app.verificationStatus || '').toUpperCase()))
      );
      const changesRequested = apps.find((app) => app.status === 'CHANGES_REQUESTED' || app.isChangesRequested);
      const incomplete = apps.find((app) => app.status === 'DRAFT');

      if (approved || underReview) {
        clearPendingVendorRegistrationDraft();
      }

      const targetPath =
        approved || underReview
          ? '/'
          : changesRequested
            ? `/onboarding/${changesRequested.id}`
            : incomplete
              ? `/onboarding/${incomplete.id}`
              : '/';

      if (fromRegistration) {
        setExistingVendorNotice({
          message: underReview
            ? 'Your KYC application has already been submitted and is waiting for verification.'
            : 'A Vendor account already exists for this WYNKIE account. Please sign in to continue.',
          targetPath,
          actionLabel: underReview
            ? 'View KYC Status'
            : targetPath.startsWith('/onboarding')
              ? 'Resume Vendor Application'
              : 'Go to Vendor Dashboard',
        });
        return;
      }
      navigate(targetPath, { replace: true });
      return;
    }

    if (fromRegistration || readPendingVendorRegistrationDraft()) {
      navigate('/onboarding', { replace: true });
      return;
    }

    navigate(fromPath === '/login' || fromPath === '/register' ? '/' : fromPath, { replace: true });
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setExistingVendorNotice(null);
    setSubmitting(true);
    try {
      if (mode === 'SIGNUP' && !existingAccountPrompt) {
        persistNonSensitiveDraft();
        const res = await signupWithPassword({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
          phoneNumber: phoneNumber.trim() || null,
        });
        if (!res?.token) {
          persistNonSensitiveDraft();
          setExistingAccountPrompt(true);
          setPassword('');
          setInfoMessage(
            res?.message ||
              'If this email is eligible for registration, follow the instructions in your inbox. If you already have a WYNKIE account, sign in or reset your password to continue.'
          );
        } else {
          await resolveAuthenticatedVendorNavigation({ fromRegistration: true });
        }
      } else {
        const shouldContinueRegistration = mode === 'SIGNUP' || existingAccountPrompt;
        if (shouldContinueRegistration) {
          persistNonSensitiveDraft();
        }
        await loginWithPassword({ email: email.trim(), password });
        await resolveAuthenticatedVendorNavigation({ fromRegistration: shouldContinueRegistration });
      }
    } catch (err) {
      if (mode === 'SIGNUP' && !existingAccountPrompt && isExistingAccountError(err)) {
        persistNonSensitiveDraft();
        setExistingAccountPrompt(true);
        setPassword('');
        setInfoMessage(
          'If you already have a WYNKIE account, sign in below to continue your Vendor registration.'
        );
      } else {
        setTransientRetryable(Boolean(err?.isTransient || err?.status === 503 || err?.code === 'SERVICE_UNAVAILABLE'));
        setError(err?.message || 'Authentication failed. Please check your credentials.');
      }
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
      await sendOtp({
        identifier: email.trim(),
        type: 'EMAIL',
        purpose: 'LOGIN',
        existingAccountOnly: existingAccountPrompt,
      });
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
      await verifyOtp({
        identifier: email.trim(),
        type: 'EMAIL',
        otp: otp.trim(),
        purpose: 'LOGIN',
        existingAccountOnly: existingAccountPrompt,
      });
      await resolveAuthenticatedVendorNavigation({
        fromRegistration: Boolean(readPendingVendorRegistrationDraft()) || existingAccountPrompt,
      });
    } catch (err) {
      setError(err?.message || 'Invalid or expired verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    try {
      const isVendorRegistration = mode === 'SIGNUP' || existingAccountPrompt;
      if (isVendorRegistration) {
        persistNonSensitiveDraft();
      }
      await signInWithGoogle(
        isVendorRegistration
          ? { returnTo: '/onboarding', flow: 'VENDOR_REGISTER' }
          : { returnTo: '/', flow: 'SIGNIN' }
      );
    } catch (err) {
      setError(err?.message || 'Unable to launch Google Sign-In.');
    }
  };

  const handleContinueWithExistingAccount = () => {
    persistNonSensitiveDraft();
    setError('');
    setExistingAccountPrompt(true);
    setInfoMessage('You already have a WYNKIE account. Sign in to continue your Vendor registration.');
  };

  const handlePasteOtp = async () => {
    setPasteFeedback('');
    try {
      const text = await navigator.clipboard?.readText?.();
      const digits = String(text || '').replace(/\D/g, '').slice(0, 6);
      if (digits.length >= 4) {
        setOtp(digits);
        setPasteFeedback('Code pasted.');
      } else {
        setPasteFeedback('No 6-digit code found in clipboard. Please paste manually.');
      }
    } catch {
      setPasteFeedback('Clipboard access blocked. Please paste the code manually.');
    }
  };

  const isRegistrationSignupForm = mode === 'SIGNUP' && !existingAccountPrompt;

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
          <div
            role="status"
            className="mt-5 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-xs font-medium"
          >
            {infoMessage}
          </div>
        )}

        {existingVendorNotice && (
          <div className="mt-5 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-3">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
              {existingVendorNotice.message}
            </p>
            <button
              type="button"
              onClick={() => navigate(existingVendorNotice.targetPath, { replace: true })}
              className="w-full py-2.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold flex items-center justify-center gap-2"
            >
              <span>{existingVendorNotice.actionLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Mode Tabs */}
        <div className="mt-6 grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
          {[
            { id: 'PASSWORD', label: 'Sign In' },
            { id: 'OTP', label: 'Email OTP' },
            { id: 'SIGNUP', label: 'Register as Vendor' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMode(tab.id);
                setExistingAccountPrompt(false);
                setExistingVendorNotice(null);
                setError('');
                setInfoMessage('');
              }}
              className={`py-2 px-1 rounded-xl text-xs font-bold transition-all ${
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
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="otp-code" className="block text-xs font-bold text-[var(--text-muted)]">
                    6-Digit Verification Code
                  </label>
                  <button
                    type="button"
                    onClick={handlePasteOtp}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FF5722] hover:underline"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Paste Code</span>
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="123456"
                    className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                  />
                </div>
                {pasteFeedback && (
                  <p className="mt-1 text-[11px] font-medium text-[var(--text-muted)]" role="status">
                    {pasteFeedback}
                  </p>
                )}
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
            {existingAccountPrompt && (
              <div className="p-3.5 rounded-2xl bg-[#FF5722]/10 border border-[#FF5722]/25 space-y-2.5">
                <p className="text-xs font-bold text-[var(--text-main)]">
                  Signed up with Google on WYNKIE Shop? No password needed.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {isSupabaseConfigured() && (
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      className="py-2 px-3 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Continue with Google</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      persistNonSensitiveDraft();
                      setMode('OTP');
                      setError('');
                    }}
                    className="py-2 px-3 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] hover:bg-[var(--bg-secondary)] text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#FF5722]" />
                    <span>Use Email Code</span>
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Or sign in with your password below if you have one.
                </p>
              </div>
            )}
            {isRegistrationSignupForm && (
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
                    Phone Number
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
                <div>
                  <label htmlFor="reg-business-type" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Business Vertical
                  </label>
                  <select
                    id="reg-business-type"
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                  >
                    {CANONICAL_BUSINESS_TYPES.map((vt) => (
                      <option key={vt.code} value={vt.code}>
                        {vt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-legal-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                      Legal Business Name
                    </label>
                    <input
                      id="reg-legal-name"
                      type="text"
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder="Gupta Retail Pvt Ltd"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-trade-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                      Store Trade Name
                    </label>
                    <input
                      id="reg-trade-name"
                      type="text"
                      value={tradeName}
                      onChange={(e) => setTradeName(e.target.value)}
                      placeholder="Gupta Fresh Mart"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="reg-address" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                      Store Street Address
                    </label>
                    <input
                      id="reg-address"
                      type="text"
                      value={addressLine1}
                      onChange={(e) => setAddressLine1(e.target.value)}
                      placeholder="Shop 14, Sector 62"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-city" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                      City
                    </label>
                    <input
                      id="reg-city"
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Noida"
                      className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                    />
                  </div>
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
                {(mode === 'PASSWORD' || existingAccountPrompt) && (
                  <Link to="/forgot-password" className="text-xs font-bold text-[#FF5722] hover:underline">
                    Forgot Password?
                  </Link>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete={mode === 'SIGNUP' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full pl-10 pr-11 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm focus:outline-none focus:ring-2 focus:ring-[#FF5722]/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide field' : 'Show field'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-2.5 p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {transientRetryable && (
                <p className="mt-1.5 text-[11px] font-medium text-amber-500">
                  Temporary service interruption detected. Your credentials were not rejected — click Sign In to retry.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50"
            >
              <span>
                {submitting
                  ? 'Please wait...'
                  : existingAccountPrompt
                    ? 'Sign In & Continue Vendor Registration'
                    : mode === 'SIGNUP'
                      ? 'Create WYNKIE Vendor Account'
                      : 'Sign In to Vendor Hub'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {isRegistrationSignupForm && (
              <button
                type="button"
                onClick={handleContinueWithExistingAccount}
                className="w-full py-2.5 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-secondary)]/80 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <UserCheck className="w-4 h-4 text-[#FF5722]" />
                <span>Continue with existing WYNKIE account</span>
              </button>
            )}

            {existingAccountPrompt && (
              <button
                type="button"
                onClick={() => {
                  setExistingAccountPrompt(false);
                  setInfoMessage('');
                  setError('');
                }}
                className="w-full text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                Use a different email address
              </button>
            )}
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
