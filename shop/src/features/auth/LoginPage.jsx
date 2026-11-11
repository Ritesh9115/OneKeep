import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Phone, Mail, Lock, KeyRound, ArrowRight, Loader2, Sparkles, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/api/authService';
import { Logo } from '../../components/common/Logo';

export const LoginPage = () => {
  const { isAuthenticated, login, loginWithOtp } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Redirect target
  const from = location.state?.from || '/';

  // If already authenticated, redirect immediately
  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  const [authMode, setAuthMode] = useState('PHONE'); // 'PHONE' | 'EMAIL'
  const isProduction = Boolean(import.meta.env.PROD);

  // Phone State
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneStep, setPhoneStep] = useState('ENTER_PHONE'); // 'ENTER_PHONE' | 'ENTER_OTP'
  const [phoneResendTimer, setPhoneResendTimer] = useState(0);
  const [devPhoneOtpHint, setDevPhoneOtpHint] = useState(null);

  // Email State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [isOtpLogin, setIsOtpLogin] = useState(false);
  const [emailStep, setEmailStep] = useState('CREDENTIALS'); // 'CREDENTIALS' | 'ENTER_OTP'
  const [showPassword, setShowPassword] = useState(false);
  const [emailResendTimer, setEmailResendTimer] = useState(0);
  const [devEmailOtpHint, setDevEmailOtpHint] = useState(null);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  // Countdown timers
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

  // Google OAuth
  const isGoogleAuthEnabled = Boolean(
    import.meta.env.VITE_ENABLE_GOOGLE_AUTH === 'true' ||
    import.meta.env.VITE_GOOGLE_CLIENT_ID
  );

  const handleGoogleLogin = () => {
    if (!isGoogleAuthEnabled) {
      setErrorMessage('Google OAuth is currently being enabled for this environment. Please sign in via Phone OTP or Email.');
      return;
    }
    setIsLoading(true);
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    if (!supabaseUrl) {
      setErrorMessage('Google OAuth provider is not configured. Please use Phone OTP or Email.');
      setIsLoading(false);
      return;
    }
    const redirectUrl = `${window.location.origin}/auth/callback?returnTo=${encodeURIComponent(from)}`;
    window.location.href = `${supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectUrl)}`;
  };

  // Phone OTP Flow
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
      setErrorMessage(err.message || 'Failed to send OTP code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async (e) => {
    if (e) e.preventDefault();
    if (phoneOtp.length < 4) {
      setErrorMessage('Please enter the 6-digit verification code');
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
      navigate(from, { replace: true });
    } catch (err) {
      setErrorMessage(err.message || 'Verification failed. Please check the code.');
    } finally {
      setIsLoading(false);
    }
  };

  // Email Flow
  const handleEmailPasswordLogin = async (e) => {
    if (e) e.preventDefault();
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

    try {
      // Use OTP flow or session bootstrap for email login
      const res = await authService.verifyOtp({
        identifier: email.trim(),
        type: 'EMAIL',
        otp: password, // Supports password or OTP code verification
        purpose: 'LOGIN',
      });
      await login(res.token);
      navigate(from, { replace: true });
    } catch (err) {
      setErrorMessage(err.message || 'Invalid credentials. You can also sign in via Email OTP.');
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

    try {
      const res = await authService.sendOtp(email.trim(), 'EMAIL', 'LOGIN');
      setEmailStep('ENTER_OTP');
      setEmailResendTimer(30);
      if (res.testOtpCode) {
        setDevEmailOtpHint(res.testOtpCode);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to send verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e) => {
    if (e) e.preventDefault();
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
      navigate(from, { replace: true });
    } catch (err) {
      setErrorMessage(err.message || 'Verification failed. Please check the code.');
    } finally {
      setIsLoading(false);
    }
  };

  // Dev Quick Login (Hidden in production)
  const handleQuickDemoLogin = async (role) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const demoToken = role === 'VENDOR' ? 'demo_vendor_sharma_electronics' : 'demo_customer_pooja_verma';
      await login(demoToken);
      navigate(from, { replace: true });
    } catch (err) {
      setErrorMessage(err.message || 'Demo session bootstrap failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg-main)] dark:bg-black text-[var(--text-main)] dark:text-white flex flex-col justify-center items-center p-4 relative overflow-hidden">
      {/* Ambient background glows */}
      <div className="absolute top-1/4 -left-20 w-80 h-80 rounded-full bg-[var(--brand-primary)]/10 blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -right-20 w-80 h-80 rounded-full bg-[var(--brand-secondary)]/10 blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-[var(--bg-card)] dark:bg-neutral-900 border border-[var(--border-line)] dark:border-neutral-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <Logo size="lg" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight mt-2">Welcome to WYNKIE</h1>
          <p className="text-sm text-[var(--text-muted)] dark:text-neutral-400">
            Sign in to access your local social shopping experience
          </p>
        </div>

        {/* Error / Success Notifications */}
        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 shadow-sm">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2.5 shadow-sm">
            <Sparkles className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{successMessage}</span>
          </div>
        )}

        {/* Google OAuth Button */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={isLoading}
          className="w-full py-3 px-4 rounded-2xl border border-[var(--border-line)] dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-750 font-bold text-sm text-[var(--text-main)] dark:text-white flex items-center justify-center gap-3 transition-all active:scale-[0.98] shadow-sm disabled:opacity-50"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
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

        <div className="relative flex items-center justify-center">
          <div className="border-t border-[var(--border-line)] dark:border-neutral-800 w-full" />
          <span className="bg-[var(--bg-card)] dark:bg-neutral-900 px-3 text-xs uppercase tracking-wider text-[var(--text-muted)] dark:text-neutral-500 font-bold">
            or continue with
          </span>
        </div>

        {/* Tab Selection: Phone OTP vs Email */}
        <div className="flex rounded-2xl bg-neutral-100 dark:bg-neutral-800 p-1 border border-neutral-200 dark:border-neutral-700">
          <button
            type="button"
            onClick={() => {
              setAuthMode('PHONE');
              setErrorMessage(null);
            }}
            className={`flex-1 py-2 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              authMode === 'PHONE'
                ? 'bg-white dark:bg-neutral-900 text-[var(--text-main)] dark:text-white shadow-sm'
                : 'text-[var(--text-muted)] dark:text-neutral-400 hover:text-[var(--text-main)] dark:hover:text-white'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Phone OTP</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('EMAIL');
              setErrorMessage(null);
            }}
            className={`flex-1 py-2 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              authMode === 'EMAIL'
                ? 'bg-white dark:bg-neutral-900 text-[var(--text-main)] dark:text-white shadow-sm'
                : 'text-[var(--text-muted)] dark:text-neutral-400 hover:text-[var(--text-main)] dark:hover:text-white'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Email</span>
          </button>
        </div>

        {/* PHONE TAB */}
        {authMode === 'PHONE' && (
          <form onSubmit={phoneStep === 'ENTER_PHONE' ? handleSendPhoneOtp : handleVerifyPhoneOtp} className="space-y-4">
            {phoneStep === 'ENTER_PHONE' ? (
              <div className="space-y-2">
                <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                  Mobile Number
                </label>
                <div className="flex items-center gap-2">
                  <div className="h-12 px-3.5 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 flex items-center justify-center text-xs font-bold shrink-0">
                    🇮🇳 +91
                  </div>
                  <input
                    type="tel"
                    placeholder="98765 43210"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    maxLength={10}
                    className="flex-1 h-12 px-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full mt-2 h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Send OTP Code</span>}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)] dark:text-neutral-400">
                    Code sent to +91 {phoneNumber}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPhoneStep('ENTER_PHONE')}
                    className="text-[var(--brand-primary)] font-bold hover:underline"
                  >
                    Change
                  </button>
                </div>

                {devPhoneOtpHint && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between">
                    <span>Dev OTP hint: <b>{devPhoneOtpHint}</b></span>
                    <button
                      type="button"
                      onClick={() => setPhoneOtp(devPhoneOtpHint)}
                      className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-200 font-bold"
                    >
                      Fill
                    </button>
                  </div>
                )}

                <input
                  type="text"
                  placeholder="Enter 6-digit OTP"
                  value={phoneOtp}
                  onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  maxLength={6}
                  className="w-full h-12 px-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-center tracking-widest text-lg font-bold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  required
                  autoFocus
                />

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Verify & Continue</span>}
                </button>

                <div className="text-center pt-1">
                  {phoneResendTimer > 0 ? (
                    <span className="text-xs text-[var(--text-muted)] dark:text-neutral-500">
                      Resend code in {phoneResendTimer}s
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendPhoneOtp}
                      className="text-xs text-[var(--brand-primary)] font-bold hover:underline"
                    >
                      Resend OTP Code
                    </button>
                  )}
                </div>
              </div>
            )}
          </form>
        )}

        {/* EMAIL TAB */}
        {authMode === 'EMAIL' && (
          <div className="space-y-4">
            {emailStep === 'CREDENTIALS' ? (
              <form onSubmit={handleEmailPasswordLogin} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                    Email Address
                  </label>
                  <input
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-12 px-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                      Password
                    </label>
                    <Link
                      to="/forgot-password"
                      className="text-xs text-[var(--brand-primary)] font-bold hover:underline"
                    >
                      Forgot?
                    </Link>
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full h-12 px-4 pr-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] dark:text-neutral-400 hover:text-white"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full mt-2 h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Sign In</span>}
                </button>

                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={handleSendEmailOtp}
                    className="text-xs text-[var(--brand-primary)] font-bold hover:underline"
                  >
                    Or sign in with 1-time Email Code
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleVerifyEmailOtp} className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--text-muted)] dark:text-neutral-400">
                    Code sent to {email}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEmailStep('CREDENTIALS')}
                    className="text-[var(--brand-primary)] font-bold hover:underline"
                  >
                    Change
                  </button>
                </div>

                {devEmailOtpHint && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between">
                    <span>Dev OTP hint: <b>{devEmailOtpHint}</b></span>
                    <button
                      type="button"
                      onClick={() => setEmailOtp(devEmailOtpHint)}
                      className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-200 font-bold"
                    >
                      Fill
                    </button>
                  </div>
                )}

                <input
                  type="text"
                  placeholder="Enter verification code"
                  value={emailOtp}
                  onChange={(e) => setEmailOtp(e.target.value.slice(0, 6))}
                  className="w-full h-12 px-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-center tracking-widest text-lg font-bold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  required
                  autoFocus
                />

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Verify & Continue</span>}
                </button>

                <div className="text-center pt-1">
                  {emailResendTimer > 0 ? (
                    <span className="text-xs text-[var(--text-muted)] dark:text-neutral-500">
                      Resend code in {emailResendTimer}s
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSendEmailOtp}
                      className="text-xs text-[var(--brand-primary)] font-bold hover:underline"
                    >
                      Resend Email Code
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        )}

        {/* Footer: Signup Link */}
        <div className="text-center text-xs text-[var(--text-muted)] dark:text-neutral-400">
          Don&apos;t have an account?{' '}
          <Link to="/signup" className="text-[var(--brand-primary)] font-bold hover:underline">
            Sign Up
          </Link>
        </div>

        {/* DEV ONLY QUICK LOGIN (Hidden in production) */}
        {!isProduction && (
          <div className="pt-3 border-t border-[var(--border-line)] dark:border-neutral-800 space-y-2">
            <span className="text-[10px] uppercase tracking-wider font-extrabold text-amber-500 block text-center">
              Development Quick Sign-In
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickDemoLogin('CUSTOMER')}
                disabled={isLoading}
                className="py-2 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-750 text-xs font-bold transition-all text-center"
              >
                Pooja (Customer)
              </button>
              <button
                type="button"
                onClick={() => handleQuickDemoLogin('VENDOR')}
                disabled={isLoading}
                className="py-2 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-750 text-xs font-bold transition-all text-center"
              >
                Sharma Electronics (Vendor)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default LoginPage;

