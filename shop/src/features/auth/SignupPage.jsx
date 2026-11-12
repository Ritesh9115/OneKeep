import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { User, Phone, Mail, Lock, Loader2, AlertCircle, Eye, EyeOff, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/api/authService';
import { Logo } from '../../components/common/Logo';

export const SignupPage = () => {
  const { isAuthenticated, loginWithOtp, signupWithPassword } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const rawFrom = location.state?.from;
  const from =
    typeof rawFrom === 'string' && rawFrom.startsWith('/')
      ? rawFrom
      : rawFrom?.pathname
      ? `${rawFrom.pathname}${rawFrom.search || ''}${rawFrom.hash || ''}`
      : '/';

  useEffect(() => {
    if (isAuthenticated) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, from]);

  const [signupMethod, setSignupMethod] = useState('PHONE'); // 'PHONE' | 'EMAIL'
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);

  const [step, setStep] = useState('DETAILS'); // 'DETAILS' | 'VERIFY_OTP' | 'EMAIL_CONFIRM'
  const [otpCode, setOtpCode] = useState('');
  const [devOtpHint, setDevOtpHint] = useState(null);
  const [resendTimer, setResendTimer] = useState(0);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [infoMessage, setInfoMessage] = useState(null);

  useEffect(() => {
    let interval;
    if (resendTimer > 0) {
      interval = setInterval(() => setResendTimer((prev) => prev - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [resendTimer]);

  const handleSendSignupOtp = async (e) => {
    if (e) e.preventDefault();
    if (!fullName.trim()) {
      setErrorMessage('Please enter your full name');
      return;
    }
    const cleaned = phoneNumber.replace(/\D/g, '');
    if (cleaned.length < 10) {
      setErrorMessage('Please enter a valid 10-digit phone number');
      return;
    }
    if (!agreedToTerms) {
      setErrorMessage('Please agree to the Terms of Service and Privacy Policy to continue');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      const formatted = cleaned.length === 10 ? `+91${cleaned}` : `+${cleaned}`;
      const res = await authService.sendOtp(formatted, 'PHONE', 'LOGIN');
      setStep('VERIFY_OTP');
      setResendTimer(30);
      if (res.testOtpCode) {
        setDevOtpHint(res.testOtpCode);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to dispatch verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmailPasswordSignup = async (e) => {
    if (e) e.preventDefault();
    if (!fullName.trim()) {
      setErrorMessage('Please enter your full name');
      return;
    }
    if (!email || !email.includes('@')) {
      setErrorMessage('Please enter a valid email address');
      return;
    }
    if (!password || password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long');
      return;
    }
    if (!agreedToTerms) {
      setErrorMessage('Please agree to the Terms of Service and Privacy Policy to continue');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      const cleaned = phoneNumber.replace(/\D/g, '');
      const formattedPhone = cleaned.length >= 10
        ? (cleaned.length === 10 ? `+91${cleaned}` : `+${cleaned}`)
        : null;
      const res = await signupWithPassword({
        email: email.trim(),
        password,
        displayName: fullName.trim(),
        phoneNumber: formattedPhone,
        deviceType: 'WEB',
      });
      if (res?.requiresEmailVerification) {
        setInfoMessage(res.message || 'Check your email inbox to confirm your account before signing in.');
        setStep('EMAIL_CONFIRM');
      } else {
        navigate(from, { replace: true });
      }
    } catch (err) {
      setErrorMessage(err.message || 'Account creation failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifySignupOtp = async (e) => {
    if (e) e.preventDefault();
    if (otpCode.length < 4) {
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
        otp: otpCode,
        purpose: 'LOGIN',
        displayName: fullName.trim(),
      });
      navigate(from, { replace: true });
    } catch (err) {
      setErrorMessage(err.message || 'Account verification failed. Please check the code.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[var(--bg-main)] dark:bg-black text-[var(--text-main)] dark:text-white flex flex-col justify-center items-center p-4 relative overflow-hidden">
      <div className="absolute top-1/4 -right-20 w-80 h-80 rounded-full bg-[var(--brand-primary)]/10 blur-3xl pointer-events-none" />

      <div className="w-full max-w-md bg-[var(--bg-card)] dark:bg-neutral-900 border border-[var(--border-line)] dark:border-neutral-800 rounded-3xl p-6 sm:p-8 shadow-2xl relative z-10 space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center">
            <Logo size="lg" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight mt-2">Create Your Account</h1>
          <p className="text-sm text-[var(--text-muted)] dark:text-neutral-400">
            Join WYNKIE to explore local shops, creators & fast deliveries
          </p>
        </div>

        {step === 'DETAILS' && (
          <div className="flex rounded-2xl bg-neutral-100 dark:bg-neutral-800 p-1 border border-neutral-200 dark:border-neutral-700">
            <button
              type="button"
              onClick={() => {
                setSignupMethod('PHONE');
                setErrorMessage(null);
              }}
              className={`flex-1 py-2 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                signupMethod === 'PHONE'
                  ? 'bg-white dark:bg-neutral-900 text-[var(--text-main)] dark:text-white shadow-sm'
                  : 'text-[var(--text-muted)] dark:text-neutral-400'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Mobile OTP</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSignupMethod('EMAIL');
                setErrorMessage(null);
              }}
              className={`flex-1 py-2 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all ${
                signupMethod === 'EMAIL'
                  ? 'bg-white dark:bg-neutral-900 text-[var(--text-main)] dark:text-white shadow-sm'
                  : 'text-[var(--text-muted)] dark:text-neutral-400'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Email &amp; Password</span>
            </button>
          </div>
        )}

        {errorMessage && (
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 shadow-sm">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{errorMessage}</span>
          </div>
        )}

        {infoMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2.5 shadow-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{infoMessage}</span>
          </div>
        )}

        {step === 'EMAIL_CONFIRM' ? (
          <div className="space-y-4 text-center">
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Once you verify your inbox link, return to Sign In with your email and password.
            </p>
            <Link
              to="/login"
              className="w-full h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center"
            >
              Go to Sign In
            </Link>
          </div>
        ) : step === 'DETAILS' ? (
          <form
            onSubmit={signupMethod === 'PHONE' ? handleSendSignupOtp : handleEmailPasswordSignup}
            className="space-y-3.5"
          >
            <div className="space-y-1">
              <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                Full Name
              </label>
              <div className="relative">
                <input
                  type="text"
                  placeholder="e.g. Rahul Sharma"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-12 pl-11 pr-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  required
                />
                <User className="w-4 h-4 text-[var(--text-muted)] dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {signupMethod === 'PHONE' ? (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                    Mobile Number
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="h-12 px-3.5 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 flex items-center justify-center text-xs font-bold shrink-0">
                      +91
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
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                    Email Address <span className="text-[10px] font-normal text-[var(--text-muted)]">(Optional)</span>
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full h-12 pl-11 pr-4 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                    />
                    <Mail className="w-4 h-4 text-[var(--text-muted)] dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                    Email Address
                  </label>
                  <div className="relative">
                    <input
                      type="email"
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
                  <label className="text-xs font-bold text-[var(--text-main)] dark:text-neutral-300 block">
                    Create Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Min 8 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full h-12 pl-11 pr-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 border border-[var(--border-line)] dark:border-neutral-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                      required
                    />
                    <Lock className="w-4 h-4 text-[var(--text-muted)] dark:text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            <div className="flex items-start gap-2.5 pt-1">
              <input
                type="checkbox"
                id="terms"
                checked={agreedToTerms}
                onChange={(e) => setAgreedToTerms(e.target.checked)}
                className="mt-1 rounded border-neutral-300 text-[var(--brand-primary)] focus:ring-[var(--brand-primary)]"
                required
              />
              <label htmlFor="terms" className="text-xs text-[var(--text-muted)] dark:text-neutral-400 leading-snug">
                I agree to WYNKIE&apos;s Terms of Service and Privacy Policy
              </label>
            </div>

            <button
              type="submit"
              disabled={isLoading || !agreedToTerms}
              className="w-full mt-2 h-12 rounded-2xl bg-[var(--brand-primary)] text-white font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20 disabled:opacity-50"
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <span>{signupMethod === 'PHONE' ? 'Continue with Mobile OTP' : 'Create Account'}</span>
              )}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifySignupOtp} className="space-y-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)] dark:text-neutral-400">
                Verification code sent to +91 {phoneNumber}
              </span>
              <button
                type="button"
                onClick={() => setStep('DETAILS')}
                className="text-[var(--brand-primary)] font-bold hover:underline"
              >
                Edit info
              </button>
            </div>

            {devOtpHint && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 text-xs flex items-center justify-between">
                <span>Dev OTP hint: <b>{devOtpHint}</b></span>
                <button
                  type="button"
                  onClick={() => setOtpCode(devOtpHint)}
                  className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-200 font-bold"
                >
                  Fill
                </button>
              </div>
            )}

            <input
              type="text"
              placeholder="Enter 6-digit OTP"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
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
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>Verify &amp; Create Account</span>}
            </button>

            <div className="text-center pt-1">
              {resendTimer > 0 ? (
                <span className="text-xs text-[var(--text-muted)] dark:text-neutral-500">
                  Resend code in {resendTimer}s
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleSendSignupOtp}
                  className="text-xs text-[var(--brand-primary)] font-bold hover:underline"
                >
                  Resend OTP Code
                </button>
              )}
            </div>
          </form>
        )}

        <div className="text-center text-xs text-[var(--text-muted)] dark:text-neutral-400">
          Already have an account?{' '}
          <Link to="/login" state={location.state} className="text-[var(--brand-primary)] font-bold hover:underline">
            Sign In
          </Link>
        </div>
      </div>
    </div>
  );
};

export default SignupPage;
