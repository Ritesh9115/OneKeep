import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, ArrowLeft, AlertCircle, CheckCircle2, ClipboardPaste, Eye, EyeOff } from 'lucide-react';
import { Logo } from '../components/Logo';
import { authService } from '../services/api/authService';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const linkToken = searchParams.get('token') || '';
  const initialEmail = searchParams.get('email') || '';

  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const policyValid =
    newPassword.length >= 8 &&
    /[A-Z]/.test(newPassword) &&
    /[a-z]/.test(newPassword) &&
    /[0-9]/.test(newPassword);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!policyValid) {
      setError('Password must be at least 8 characters and include uppercase, lowercase, and a number.');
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
      const res = await authService.confirmPasswordReset({
        email: email.trim(),
        otp: otp.trim() || null,
        token: linkToken || null,
        newPassword,
      });
      setSuccess(res?.warning || res?.message || 'Password updated. Redirecting to Vendor Sign In...');
      setTimeout(() => navigate('/login', { replace: true }), 1500);
    } catch (err) {
      setError(err?.message || 'Invalid or expired recovery token.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-xl space-y-5">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)] hover:text-[#FF5722]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Vendor Sign In</span>
        </Link>

        <div className="flex items-center gap-3">
          <Logo size="md" />
          <div>
            <h1 className="font-display font-bold text-xl">Set New Password</h1>
            <p className="text-xs text-[var(--text-muted)]">WYNKIE Vendor Hub</p>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div role="status" className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!linkToken && (
            <>
              <div>
                <label htmlFor="vendor-reset-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                  Account Email
                </label>
                <input
                  id="vendor-reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="vendor-reset-otp" className="block text-xs font-bold text-[var(--text-muted)]">
                    6-Digit Recovery Code
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      setPasteFeedback('');
                      try {
                        const txt = await navigator.clipboard?.readText?.();
                        const digits = String(txt || '').replace(/\D/g, '').slice(0, 6);
                        if (digits.length >= 4) {
                          setOtp(digits);
                          setPasteFeedback('Code pasted.');
                        } else {
                          setPasteFeedback('No 6-digit code in clipboard.');
                        }
                      } catch {
                        setPasteFeedback('Clipboard blocked; please paste manually.');
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FF5722] hover:underline"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Paste Code</span>
                  </button>
                </div>
                <input
                  id="vendor-reset-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm tracking-widest font-bold"
                />
                {pasteFeedback && (
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]" role="status">
                    {pasteFeedback}
                  </p>
                )}
              </div>
            </>
          )}

          <div>
            <label htmlFor="vendor-new-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              New Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3.5" />
              <input
                id="vendor-new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full pl-10 pr-11 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((p) => !p)}
                aria-label={showNewPassword ? 'Hide field' : 'Show field'}
                title={showNewPassword ? 'Hide new password' : 'Show new password'}
                className="absolute right-3 top-2.5 p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className={`mt-1 text-[11px] ${policyValid ? 'text-emerald-600' : 'text-[var(--text-muted)]'}`}>
              Minimum 8 characters with uppercase, lowercase, and a number.
            </p>
          </div>

          <div>
            <label htmlFor="vendor-confirm-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              Confirm Password
            </label>
            <div className="relative">
              <input
                id="vendor-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-4 pr-11 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((p) => !p)}
                aria-label={showConfirmPassword ? 'Hide confirm field' : 'Show confirm field'}
                title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-3 top-2.5 p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold text-sm disabled:opacity-50"
          >
            {submitting ? 'Updating Password...' : 'Reset Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
