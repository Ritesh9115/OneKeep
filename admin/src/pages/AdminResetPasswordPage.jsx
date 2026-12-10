import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, ArrowLeft, AlertCircle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { Logo } from '../components/Logo';
import { adminKycService } from '../services/api/adminKycService';

export function AdminResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const linkToken = searchParams.get('token') || '';
  const initialEmail = searchParams.get('email') || '';

  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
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
      const res = await adminKycService.confirmPasswordReset({
        email: email.trim(),
        otp: otp.trim() || null,
        token: linkToken || null,
        newPassword,
      });
      setSuccess(res?.warning || res?.message || 'Admin password updated. Redirecting to sign in...');
      setTimeout(() => navigate('/login', { replace: true }), 1500);
    } catch (err) {
      setError(err?.message || 'Invalid or expired recovery token.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 shadow-xl space-y-5">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)] hover:text-[#FF5722]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Admin Sign In</span>
        </Link>

        <div className="flex items-center gap-3">
          <Logo size="md" />
          <div>
            <h1 className="font-display font-bold text-xl">Set New Admin Password</h1>
            <p className="text-xs text-[var(--text-muted)]">AAL2 MFA remains required after password reset</p>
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
                <label htmlFor="admin-reset-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                  Admin Email
                </label>
                <input
                  id="admin-reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <div>
                <label htmlFor="admin-reset-otp" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                  6-Digit Recovery Code
                </label>
                <input
                  id="admin-reset-otp"
                  type="text"
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm tracking-widest font-bold"
                />
              </div>
            </>
          )}

          <div>
            <label htmlFor="admin-new-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              New Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              <input
                id="admin-new-password"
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
                title={showNewPassword ? 'Hide password' : 'Show password'}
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
            <label htmlFor="admin-confirm-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
              Confirm Password
            </label>
            <div className="relative">
              <input
                id="admin-confirm-password"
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
            {submitting ? 'Updating Password...' : 'Reset Admin Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
