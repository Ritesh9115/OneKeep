import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Lock, ShieldCheck, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/api/authService';
import { sanitizeVendorReturnTo } from '../lib/vendorRegistrationDraft';

export function PasswordSetupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, refreshProfile } = useAuth();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const returnTo = sanitizeVendorReturnTo(location.state?.from?.pathname, '/');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await authService.setupInitialPassword({ newPassword, confirmPassword });
      await refreshProfile();
      navigate(returnTo, { replace: true });
    } catch (err) {
      setError(err?.message || 'Unable to set password. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 shadow-xl space-y-6">
        <div className="flex items-center gap-3">
          <Logo size="lg" />
          <div>
            <h1 className="font-display font-bold text-xl">Set Your WYNKIE Password</h1>
            <p className="text-xs text-[var(--text-muted)]">
              {user?.email ? `Signed in as ${user.email}` : 'Complete one-time account security setup'}
            </p>
          </div>
        </div>

        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          Because you signed up with Google, please create a WYNKIE password to secure your account across all portals.
        </p>

        {error && (
          <div role="alert" className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="setup-new-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
              New Password (min 8 characters)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              <input
                id="setup-new-password"
                type={showNewPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full pl-10 pr-11 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                placeholder="Create a strong password"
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
          </div>

          <div>
            <label htmlFor="setup-confirm-password" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
              Confirm Password
            </label>
            <div className="relative">
              <ShieldCheck className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
              <input
                id="setup-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full pl-10 pr-11 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                placeholder="Re-enter your password"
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
            className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-sm font-bold disabled:opacity-50"
          >
            {submitting ? 'Saving Password...' : 'Save Password & Continue'}
          </button>
        </form>
      </div>
    </div>
  );
}
