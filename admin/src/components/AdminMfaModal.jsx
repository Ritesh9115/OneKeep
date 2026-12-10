import React, { useEffect, useState } from 'react';
import { ShieldCheck, KeyRound, X, AlertCircle, CheckCircle2, Copy } from 'lucide-react';
import { adminWorkforceService } from '../services/api/adminWorkforceService';
import { setAccessToken } from '../services/api/apiClient';
import { useAdminAuth } from '../context/AdminAuthContext';

export function AdminMfaModal({ open, onClose }) {
  const { refreshProfile, hasAal2Mfa } = useAdminAuth();
  const [status, setStatus] = useState(null);
  const [enrollData, setEnrollData] = useState(null);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const [statusLoading, setStatusLoading] = useState(false);

  const loadStatus = () => {
    setError('');
    setStatusLoading(true);
    adminWorkforceService
      .getMfaStatus()
      .then((res) => setStatus(res))
      .catch((err) => setError(err?.message || 'Unable to check MFA status.'))
      .finally(() => setStatusLoading(false));
  };

  useEffect(() => {
    if (!open) return;
    setCode('');
    setEnrollData(null);
    setStatus(null);
    loadStatus();
  }, [open]);

  if (!open) return null;

  const handleEnroll = async () => {
    setError('');
    setLoading(true);
    try {
      const data = await adminWorkforceService.enrollTotpMfa();
      setEnrollData(data);
    } catch (err) {
      setError(err?.message || 'Unable to start authenticator enrollment.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await adminWorkforceService.verifyTotpMfa({ code: code.trim() });
      if (res?.token) {
        setAccessToken(res.token);
      }
      if (typeof refreshProfile === 'function') {
        await refreshProfile();
      }
      onClose();
    } catch (err) {
      setError(err?.message || 'Invalid 6-digit authenticator code.');
    } finally {
      setLoading(false);
    }
  };

  const needsEnroll = status && !status.mfaEnrolled && !enrollData && !status.hasPendingEnrollment;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Admin MFA Verification">
      <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#FF5722]" />
            <h2 className="font-display font-bold text-base">
              {hasAal2Mfa ? 'AAL2 MFA Active' : 'Verify Admin MFA (AAL2)'}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close MFA modal" className="p-1.5 rounded-lg hover:bg-[var(--bg-secondary)]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Privileged operations (KYC approvals, hiring, commissions, payouts, and platform config) require AAL2 Authenticator verification. Setup is one-time only — once linked, future sessions only need your 6-digit OTP code.
        </p>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {hasAal2Mfa ? (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Your current session is verified at AAL2 assurance.</span>
          </div>
        ) : statusLoading && !status ? (
          <div className="p-3.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-muted)]">
            Checking authenticator status...
          </div>
        ) : !status && !enrollData ? (
          <button
            type="button"
            onClick={loadStatus}
            className="w-full py-2.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold"
          >
            Retry MFA Status Check
          </button>
        ) : needsEnroll ? (
          <button
            type="button"
            onClick={handleEnroll}
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold disabled:opacity-50"
          >
            {loading ? 'Generating Key...' : 'Setup Authenticator App (TOTP)'}
          </button>
        ) : (
          <form onSubmit={handleVerify} className="space-y-3">
            {enrollData?.secretBase32 && (
              <div className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-2 text-xs">
                <p className="font-bold">Add this key in Google Authenticator / Microsoft Authenticator / Authy:</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Open Authenticator app → Tap <strong>+</strong> → <strong>Enter a setup key</strong> → Paste this key (Time-based), then enter the 6-digit code below.
                </p>
                <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--bg-main)] font-mono text-[11px] break-all">
                  <span>{enrollData.secretBase32}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText?.(enrollData.secretBase32);
                      setCopied(true);
                    }}
                    aria-label="Copy setup key"
                    className="p-1 text-[#FF5722] shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                {copied && <span className="text-[11px] text-emerald-500">Setup key copied!</span>}
              </div>
            )}

            {( (status?.hasPendingEnrollment && !enrollData?.secretBase32) || /decrypt|re-enroll/i.test(error) ) && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-2">
                <p className="text-[var(--text-main)]">
                  Enter the 6-digit code from your Authenticator app, or generate a fresh setup key if you haven&apos;t linked this key yet.
                </p>
                <button
                  type="button"
                  onClick={handleEnroll}
                  disabled={loading}
                  className="text-[#FF5722] font-bold hover:underline disabled:opacity-50"
                >
                  {loading ? 'Generating Key...' : 'Show / Regenerate Setup Key'}
                </button>
              </div>
            )}

            <div>
              <label htmlFor="admin-totp-code" className="block text-xs font-bold text-[var(--text-muted)] mb-1">
                6-Digit Authenticator Code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <input
                  id="admin-totp-code"
                  type="text"
                  inputMode="numeric"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm tracking-widest font-bold"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || code.trim().length !== 6}
              className="w-full py-2.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold disabled:opacity-50"
            >
              {loading ? 'Verifying...' : 'Verify & Upgrade to AAL2'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
