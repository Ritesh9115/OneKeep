import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, ArrowLeft, AlertCircle, CheckCircle2, Store } from 'lucide-react';
import { Logo } from '../components/Logo';
import { authService } from '../services/api/authService';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await authService.requestPasswordReset({ email: trimmed });
      setConfirmation(
        res?.message ||
          'If an account exists with this email, a verification code and recovery link have been sent.'
      );
      setCooldown(30);
    } catch (err) {
      if (err?.status === 429) {
        setError('Too many recovery attempts. Please wait a moment before trying again.');
      } else {
        setError(err?.message || 'Unable to process password recovery request.');
      }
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

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Logo size="md" />
            <div>
              <h1 className="font-display font-bold text-xl">Reset Password</h1>
              <p className="text-xs text-[var(--text-muted)]">WYNKIE Vendor Hub</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-[#FF5722]/10 text-[#FF5722]">
            <Store className="w-3 h-3" />
            PARTNER
          </span>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Enter your registered email address and we will send a single-use recovery link and 6-digit verification code.
        </p>

        {error && (
          <div role="alert" className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {confirmation && (
          <div role="status" className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold space-y-2">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{confirmation}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/reset-password?email=${encodeURIComponent(email.trim())}`)}
              className="text-[#FF5722] underline font-bold"
            >
              Enter verification code now
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="vendor-forgot-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
              Registered Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3.5" />
              <input
                id="vendor-forgot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="merchant@example.com"
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || cooldown > 0}
            className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold text-sm disabled:opacity-50"
          >
            {submitting
              ? 'Sending recovery instructions...'
              : cooldown > 0
              ? `Resend available in ${cooldown}s`
              : 'Send Recovery Link & Code'}
          </button>
        </form>
      </div>
    </div>
  );
}
