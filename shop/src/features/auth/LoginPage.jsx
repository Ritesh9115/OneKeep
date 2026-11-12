import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Mail, Lock, Loader2, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authService, sanitizeReturnTo } from '../../services/api/authService';
import { Logo } from '../../components/common/Logo';

export const LoginPage = () => {
  const { isAuthenticated, loginWithPassword, signInWithGoogle } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = sanitizeReturnTo(location.state?.from, '/');

  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [authProviders, setAuthProviders] = useState(null);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);

  useEffect(() => {
    let active = true;
    authService.getAuthProviders().then((info) => {
      if (active && info) setAuthProviders(info);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleLogin = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    setNeedsEmailVerification(false);
    setIsGoogleLoading(true);

    try {
      await signInWithGoogle({ returnTo: from, providerInfo: authProviders });
    } catch (err) {
      setErrorMessage(err.message || 'Google Sign-In is currently unavailable. Please continue with Email.');
      setIsGoogleLoading(false);
    }
  };

  const handleEmailPasswordLogin = async (e) => {
    if (e) e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    setNeedsEmailVerification(false);

    try {
      await loginWithPassword({
        email: trimmedEmail,
        password,
        deviceType: 'WEB',
      });
      navigate(from, { replace: true });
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
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) return;

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await authService.resendVerificationEmail(trimmedEmail);
      setSuccessMessage(res?.message || 'Verification email sent. Check your inbox and spam folder.');
    } catch (err) {
      setErrorMessage(err.message || 'Unable to resend verification email right now.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg-main)] dark:bg-black text-[var(--text-main)] dark:text-white flex flex-col justify-center items-center p-4 relative overflow-hidden">
      <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[var(--brand-primary)]/15 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-orange-500/10 blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-[var(--bg-card)] dark:bg-neutral-900 border border-[var(--border-line)] dark:border-neutral-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 space-y-5">
        <div className="text-center space-y-1.5">
          <div className="flex justify-center">
            <Logo size="lg" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight pt-1">Welcome to WYNKIE</h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] dark:text-neutral-400">
            Your whole neighbourhood. One search.
          </p>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex flex-col gap-2 shadow-sm">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed font-medium">{errorMessage}</span>
            </div>
            {needsEmailVerification && (
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={isLoading}
                className="self-start ml-6 text-[11px] font-bold text-[var(--brand-primary)] hover:underline disabled:opacity-50"
              >
                Resend confirmation email
              </button>
            )}
          </div>
        )}

        {successMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2.5 shadow-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{successMessage}</span>
          </div>
        )}

        {/* Primary OAuth: Continue with Google */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={isLoading || isGoogleLoading}
          className="w-full h-12 rounded-2xl bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white font-bold text-sm flex items-center justify-center gap-3 hover:bg-neutral-50 dark:hover:bg-neutral-700/80 transition-colors shadow-sm disabled:opacity-60"
        >
          {isGoogleLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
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

        <div className="relative flex items-center py-0.5">
          <div className="flex-grow border-t border-[var(--border-line)] dark:border-neutral-800" />
          <span className="shrink mx-3 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] dark:text-neutral-500">
            or
          </span>
          <div className="flex-grow border-t border-[var(--border-line)] dark:border-neutral-800" />
        </div>

        {/* Email + Password Primary Sign-In */}
        <form onSubmit={handleEmailPasswordLogin} className="space-y-3.5">
          <div className="space-y-1">
            <label htmlFor="login-email" className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
              Email Address
            </label>
            <div className="relative">
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-12 pl-11 pr-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                required
              />
              <Mail className="w-4 h-4 text-[var(--text-muted)] dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300">
                Password
              </label>
              <Link
                to="/forgot-password"
                className="text-xs font-bold text-[var(--brand-primary)] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-12 pl-11 pr-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                required
              />
              <Lock className="w-4 h-4 text-[var(--text-muted)] dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] dark:text-neutral-400 hover:text-[var(--text-main)]"
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading || isGoogleLoading}
            className="w-full h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Continue with Email</span>}
          </button>
        </form>

        <div className="text-center text-xs text-[var(--text-muted)] dark:text-neutral-400 pt-1">
          New to WYNKIE?{' '}
          <Link to="/signup" state={location.state} className="text-[var(--brand-primary)] font-bold hover:underline">
            Create Account
          </Link>
        </div>

        <p className="text-[10px] text-center text-[var(--text-muted)] dark:text-neutral-500">
          By continuing, you agree to WYNKIE&apos;s Terms of Service and Privacy Policy.
        </p>
      </div>
    </div>
  );
};

export default LoginPage;
