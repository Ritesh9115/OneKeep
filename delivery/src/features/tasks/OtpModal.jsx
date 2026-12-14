import React, { useState } from 'react';
import { KeyRound, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { deliveryApi } from '../../services/api/deliveryApi';

export function OtpModal({ task, onClose, onVerifyOtp, onVerifySuccess }) {
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isVerifying) return;
    const trimmed = otp.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Please enter a valid 6-digit numeric customer handover OTP');
      return;
    }

    setIsVerifying(true);
    setError('');

    try {
      const verifier = onVerifyOtp || ((id, code) => deliveryApi.verifyOtp(id, code));
      const result = await verifier(task.id, trimmed);
      if (!result || result.success !== true) {
        const remaining =
          typeof result?.attemptsRemaining === 'number'
            ? ` (${result.attemptsRemaining} attempts remaining)`
            : '';
        setError(result?.reason || result?.message || `Invalid OTP. Ask ${task.customer?.name || 'the customer'} for the 6-digit code.${remaining}`);
        return;
      }
      if (onVerifySuccess) {
        onVerifySuccess(task.id, result);
      }
      onClose();
    } catch (err) {
      setError(err?.message || 'Unable to verify customer OTP with backend.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-sm rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 shadow-2xl text-[var(--text-main)]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm leading-tight">Verify Handover OTP</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Order:{' '}
                {task.vendorOrderNumber ||
                  task.shipment?.vendorOrder?.vendorOrderNumber ||
                  task.shipment?.vendorOrder?.orderNumber ||
                  task.taskNumber}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Customer Context */}
        <div className="my-3 p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs">
          <div className="flex justify-between items-center mb-1">
            <span className="text-[var(--text-muted)] font-medium">Customer:</span>
            <span className="font-bold">
              {task.customer?.name ||
                task.dropAddressSnapshot?.recipientName ||
                task.dropAddressSnapshot?.name ||
                'Customer'}
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-[var(--text-muted)] font-medium">Recipient Address:</span>
            <span className="font-medium text-right max-w-[180px] truncate">
              {task.customer?.address ||
                [
                  task.dropAddressSnapshot?.addressLine1,
                  task.dropAddressSnapshot?.addressLine2,
                  task.dropAddressSnapshot?.city,
                ]
                  .filter(Boolean)
                  .join(', ') ||
                'On file'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[var(--text-muted)] mb-1.5 text-center">
              ENTER 6-DIGIT CUSTOMER OTP
            </label>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, ''));
                setError('');
              }}
              placeholder="••••••"
              autoFocus
              className="w-full text-center text-3xl font-mono tracking-[0.4em] py-3 px-4 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] focus:outline-none focus:ring-2 focus:ring-[#FF5722] font-black"
            />
            <p className="mt-1.5 text-center text-[10px] text-[var(--text-muted)]">
              Ask the customer for the 6-digit handover code shown in their WYNKIE app.
            </p>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-2">
            <button
              type="submit"
              disabled={isVerifying || otp.length !== 6}
              className="w-full py-2.5 px-4 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-[#FF5722]/20 transition-all active:scale-[0.98]"
            >
              {isVerifying ? (
                <span>Verifying with Backend...</span>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirm Handover Proof</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 px-3 rounded-xl bg-[var(--bg-secondary)] hover:bg-zinc-200 dark:hover:bg-zinc-800 text-[var(--text-muted)] text-xs font-semibold"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

