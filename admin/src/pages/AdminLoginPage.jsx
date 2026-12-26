import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Shield, IdCard, KeyRound, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { Logo } from '../components/Logo';

export function AdminLoginPage() {
  const navigate = useNavigate();
  const { isAuthenticated, workspaceRoute, sendEmployeeOtp, verifyEmployeeOtp } = useAdminAuth();

  const [step, setStep] = useState('ID'); // 'ID' | 'OTP'
  const [employeeId, setEmployeeId] = useState('');
  const [otp, setOtp] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated) {
    return <Navigate to={workspaceRoute || '/core/dashboard'} replace />;
  }

  const handleSendOtp = async (e) => {
    e.preventDefault();
    setError('');
    setStatusMessage('');
    const cleaned = employeeId.trim();
    if (!/^\d{1,16}$/.test(cleaned)) {
      setError('Enter your valid numeric WYNKIE Employee ID (e.g. 01 or 00001).');
      return;
    }

    setSubmitting(true);
    try {
      const res = await sendEmployeeOtp({ employeeId: cleaned });
      setStatusMessage(
        res?.message ||
          'If this Employee ID is eligible for sign-in, a verification code has been sent to its registered email.'
      );
      setStep('OTP');
    } catch (err) {
      setError(err?.message || 'Unable to process Employee ID verification right now.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const me = await verifyEmployeeOtp({ employeeId: employeeId.trim(), otp: otp.trim() });
      const target = me?.employeeWorkspace?.workspaceRoute || '/core/dashboard';
      navigate(target, { replace: true });
    } catch (err) {
      setError(err?.message || 'Invalid Employee ID or verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4 py-10 relative overflow-hidden">
      <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[#FF5722]/15 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -left-24 w-72 h-72 rounded-full bg-[#FF8A65]/15 blur-3xl pointer-events-none" />

      <div className="relative w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex items-center gap-3.5">
          <Logo size="lg" />
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="font-display font-bold text-xl whitespace-nowrap">WYNKIE Admin</h1>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FF5722]/15 text-[#FF5722]">
                WORKFORCE
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              admin.wynkie.in • Employee Sign-In
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/70 border border-[var(--border-line)] flex items-start gap-2.5 text-xs text-[var(--text-muted)]">
          <Shield className="w-4 h-4 text-[#FF5722] shrink-0 mt-0.5" />
          <span>
            Enter your assigned numeric Employee ID. Your verification code will be sent privately to your registered WYNKIE email.
          </span>
        </div>

        {error && (
          <div role="alert" className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {statusMessage && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        {step === 'ID' ? (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div>
              <label htmlFor="admin-employee-id" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                WYNKIE Employee ID
              </label>
              <div className="relative">
                <IdCard className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <input
                  id="admin-employee-id"
                  type="text"
                  inputMode="numeric"
                  required
                  autoComplete="username"
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  placeholder="Enter your WYNKIE Employee ID"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-sm font-bold transition-colors disabled:opacity-50"
            >
              {submitting ? 'Sending Verification Code...' : 'Continue with Employee ID'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-muted)]">
                Employee ID: <strong className="font-mono text-[var(--text-main)]">{employeeId.trim()}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  setStep('ID');
                  setOtp('');
                  setError('');
                }}
                className="text-[#FF5722] font-bold inline-flex items-center gap-1 hover:underline"
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Change ID</span>
              </button>
            </div>

            <div>
              <label htmlFor="admin-employee-otp" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                One-Time Verification Code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-3" />
                <input
                  id="admin-employee-otp"
                  type="text"
                  inputMode="numeric"
                  required
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm font-mono tracking-widest"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-sm font-bold transition-colors disabled:opacity-50"
            >
              {submitting ? 'Verifying...' : 'Verify & Enter Workspace'}
            </button>
          </form>
        )}

        <div className="pt-2 border-t border-[var(--border-line)] flex items-center justify-between text-xs">
          <span className="text-[var(--text-muted)]">Your role is set automatically</span>
          <Link to="/forgot-password" className="shrink-0 font-semibold text-[#FF5722] hover:underline">
            Forgot Password?
          </Link>
        </div>
      </div>
    </div>
  );
}
